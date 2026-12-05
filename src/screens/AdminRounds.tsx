import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmButton } from '../components/ConfirmButton'
import { formatCountdown, useServerNow } from '../lib/clock'
import { type Group, type Merges, groupAnswers, mergeGroups, revealKeys, ungroup } from '../lib/answerGroups'
import { useAnswers } from '../lib/live'
import { isOfficerName } from '../lib/officers'
import { camCheckLeft, parseRounds } from '../lib/rounds'
import { supabase } from '../lib/supabase'
import type { Answer, Game, Level, Player, Round, RoundWithSecret } from '../lib/types'
import { useAction } from '../lib/useAction'

/** Round levels, in the order officers see them. */
const LEVELS: { key: Level; label: string }[] = [
  { key: 'narrow', label: 'Narrow' },
  { key: 'medium', label: 'Medium' },
  { key: 'broad', label: 'Broad' },
]
const LEVEL_LABEL: Record<Level, string> = { narrow: 'Narrow', medium: 'Medium', broad: 'Broad' }

type RoundKind = { mode: 'text' | 'cam'; on_cam?: boolean }
/** Typed camera rounds are text rounds underneath, flagged on_cam. */
const modeName = (r: RoundKind) => (r.on_cam ? 'Cam (typed)' : r.mode === 'cam' ? 'Cam' : 'Text')
const modeClass = (r: RoundKind) => `mode mode-${r.on_cam ? 'cam' : r.mode}`
/** create_round arguments for a round type. A camera round with no poison item is a typed camera
 *  round: players show the item and type it, and the most common typed item is the poison. */
function roundKindArgs(mode: 'text' | 'cam', poison: string | null) {
  const p = poison?.trim() || null
  if (mode === 'cam' && !p) return { p_mode: 'text', p_poison: null, p_on_cam: true }
  return { p_mode: mode, p_poison: mode === 'cam' ? p : null, p_on_cam: false }
}

/** A ready-made round from round_presets (officers only; the list is kept out of the site's code). */
type Preset = { id: string; level: Level; mode: 'text' | 'cam'; category: string; poison: string | null; answers: string[] }

function usePresets() {
  const [presets, setPresets] = useState<Preset[]>([])
  const query = () => supabase.from('round_presets').select('id, level, mode, category, poison, answers').order('position')
  const reload = useCallback(async () => {
    const { data } = await query()
    if (data) setPresets(data as Preset[])
  }, [])
  useEffect(() => {
    let live = true
    query().then(({ data }) => {
      if (live && data) setPresets(data as Preset[])
    })
    return () => {
      live = false
    }
  }, [])
  return { presets, reload }
}

const SECONDS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 600]
const MAX_SECONDS = 600 // the server accepts 5 to 600 seconds
const GRACE_MS = 2000 // same grace the server gives late answers
const SUDDEN_DEATH_MAX = 5 // offer sudden death when this many players or fewer are left

/** Officer round controls: run the current round, start the next one, load more. */
export function RoundsPanel({
  game,
  players,
  rounds,
  reload,
}: {
  game: Game
  players: Player[]
  rounds: RoundWithSecret[]
  reload: () => void
}) {
  const current = rounds.find((r) => r.id === game.current_round_id) ?? null
  const running = current && (current.status === 'open' || current.status === 'closed') ? current : null
  const drafts = rounds.filter((r) => r.status === 'draft')
  // pace: how the last revealed round went (players still in now + those it took out)
  const lastRevealed =
    rounds
      .filter((r) => r.status === 'revealed')
      .sort((a, b) => Date.parse(b.started_at ?? '') - Date.parse(a.started_at ?? '') || b.number - a.number)[0] ?? null
  const lastOut = lastRevealed ? players.filter((p) => p.eliminated_round_id === lastRevealed.id).length : 0

  const alive = players.filter((p) => p.status === 'alive').length
  const target = game.target_winners
  return (
    <>
      {target && !running && current?.status === 'revealed' && alive > 0 && alive <= target && (
        <p className="target-reached" role="status">
          {alive === target
            ? `Target reached: ${alive} ${alive === 1 ? 'player is' : 'players are'} left. End the game to crown them, or keep playing.`
            : `Only ${alive} left, fewer than the target of ${target}. End the game with ${alive} ${alive === 1 ? 'winner' : 'winners'}, or undo the last round and play another.`}
        </p>
      )}
      {running?.sudden_death ? (
        <SuddenDeathRunning round={running} players={players} onChange={reload} />
      ) : running ? (
        <RunningRound round={running} players={players} onChange={reload} />
      ) : (
        <>
          {current?.status === 'revealed' && <RevealedRound round={current} players={players} onChange={reload} />}
          <NextRound
            drafts={drafts}
            nextNumber={rounds.reduce((n, r) => (r.status === 'draft' ? n : Math.max(n, r.number)), 0) + 1}
            hasRounds={rounds.length > 0}
            onChange={reload}
            pace={lastRevealed ? { number: lastRevealed.number, out: lastOut, before: alive + lastOut } : null}
            alive={alive}
            officersIn={players.filter((p) => p.status === 'alive' && isOfficerName(p.full_name)).length}
            target={target}
          />
        </>
      )}
      <RoundList rounds={rounds} currentId={game.current_round_id} onChange={reload} />
      <AddRounds gameId={game.id} rounds={rounds} onChange={reload} />
    </>
  )
}

function poisonLabel(r: RoundWithSecret) {
  const s = r.round_secrets
  if (r.sudden_death) return 'none: fastest answer wins'
  if (!s) return r.mode === 'text' ? 'the most common answer (you pick it at the reveal)' : '(hidden)'
  return s.poison
}

function NextRound({
  drafts,
  nextNumber,
  hasRounds,
  onChange,
  pace,
  alive,
  officersIn,
  target,
}: {
  drafts: RoundWithSecret[]
  /** the number the round gets when it starts: rounds are numbered in play order */
  nextNumber: number
  hasRounds: boolean
  onChange: () => void
  pace: { number: number; out: number; before: number } | null
  alive: number
  /** MSC officers still in: they can play but cannot win */
  officersIn: number
  target: number | null
}) {
  const { busy, error, run } = useAction()
  const [seconds, setSeconds] = useState(120)
  const [custom, setCustom] = useState<string | null>(null) // typed seconds when "Custom" is picked
  const timer = custom === null ? seconds : Number(custom)
  const timerOk = Number.isInteger(timer) && timer >= 5 && timer <= MAX_SECONDS
  // any queued round can go next; the first one in the list until an officer picks another
  const [pickedId, setPickedId] = useState<string | null>(null)
  const round = drafts.find((r) => r.id === pickedId) ?? drafts[0] ?? null
  // a few players left: offer sudden death (fastest answer wins) so the game ends with 1 winner
  const [suddenDeath, setSuddenDeath] = useState(false)
  const sdOffered = alive >= 2 && alive <= SUDDEN_DEATH_MAX
  const sd = sdOffered && suddenDeath && round?.mode === 'text'
  if (!round) {
    return (
      <fieldset className="group">
        <legend>Next round</legend>
        <p className="empty">
          {hasRounds ? 'All rounds are done. Add more below, or end the game.' : 'No rounds yet. Add them below.'}
        </p>
      </fieldset>
    )
  }
  async function start() {
    if (!timerOk) return
    const ok = sd
      ? await run('start_sudden_death', { p_round_id: round!.id, p_seconds: timer })
      : await run('start_round', { p_round_id: round!.id, p_seconds: timer })
    if (ok) {
      setSuddenDeath(false)
      onChange()
    }
  }
  return (
    <fieldset className="group next-round">
      <legend>Next round</legend>
      {pace && <PaceNote pace={pace} alive={alive} target={target} />}
      {drafts.length > 1 && <PlayNext drafts={drafts} pickedId={round.id} onPick={setPickedId} />}
      <p className="round-title">
        Round {nextNumber} · <span className={modeClass(round)}>{modeName(round)}</span>{' '}
        {round.level && <span className={`level level-${round.level}`}>{LEVEL_LABEL[round.level]}</span>}{' '}
        · <strong>{round.category}</strong>
      </p>
      {sd ? (
        <p className="secret sudden-note">
          <strong>Sudden death:</strong> the fastest answer from a player still in wins; everyone else still in goes out.
        </p>
      ) : (
        <p className="secret">
          Poison: <strong>{poisonLabel(round)}</strong>
        </p>
      )}
      {sdOffered && (
        <div className="sudden-option">
          <label>
            <input
              type="checkbox"
              checked={suddenDeath}
              onChange={(e) => {
                setSuddenDeath(e.target.checked)
                setCustom(null)
                setSeconds(e.target.checked ? 15 : 120)
              }}
            />{' '}
            Play this as <strong>sudden death</strong> (only <span className="tabular">{alive}</span> left: fastest answer wins)
          </label>
          {suddenDeath && round.mode !== 'text' && (
            <p className="error" role="alert">
              Sudden death needs a text round. Pick a text round above, or add one (quick add, Text).
            </p>
          )}
          {sd && (
            <p className="hint">
              Before you press Start, tell the finalists in Teams: keep the game page open on screen. Phones and the
              host count down 3-2-1, then the category appears and the fastest answer wins. Undo round works as usual.
            </p>
          )}
        </div>
      )}
      {officersIn > 0 && alive - officersIn <= SUDDEN_DEATH_MAX && (
        <p className="error" role="alert">
          {alive - officersIn} {alive - officersIn === 1 ? 'member is' : 'members are'} left, plus {officersIn} MSC{' '}
          {officersIn === 1 ? 'officer' : 'officers'}. Officers cannot win: press <strong>Put MSC officers out</strong>{' '}
          in the Players list before sudden death.
        </p>
      )}
      <div className="row">
        <label htmlFor="round-seconds">Timer</label>
        <select
          id="round-seconds"
          value={custom === null ? seconds : 'custom'}
          onChange={(e) => {
            if (e.target.value === 'custom') return setCustom(String(seconds))
            setCustom(null)
            setSeconds(Number(e.target.value))
          }}
        >
          {SECONDS.map((s) => (
            <option key={s} value={s}>
              {s < 60 ? `${s} seconds` : s % 60 === 0 ? `${s / 60} minute${s === 60 ? '' : 's'}` : `${Math.floor(s / 60)} min ${s % 60} s`}
            </option>
          ))}
          <option value="custom">Custom…</option>
        </select>
        {custom !== null && (
          <>
            <label htmlFor="round-seconds-custom" className="visually-hidden">
              Timer in seconds
            </label>
            <input
              id="round-seconds-custom"
              className="narrow"
              type="number"
              inputMode="numeric"
              min={5}
              max={MAX_SECONDS}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
            <span className="hint">seconds (5 to {MAX_SECONDS})</span>
          </>
        )}
        <button type="button" className="primary" disabled={busy || !timerOk} onClick={start}>
          {busy ? 'Starting…' : sd ? `Start sudden death` : `Start round ${nextNumber}`}
        </button>
      </div>
      <p className="hint">
        {sd
          ? 'The round opens 5 seconds after you press Start, on every phone at once.'
          : 'Starting locks the lobby. Players see the category and the timer right away.'}
        {!sd && drafts.length > 1 &&
          ' Pick any queued round above. Narrow: few likely answers, so more players go out. Broad: many answers, so fewer go out.'}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  )
}

/** Queued rounds in one short dropdown per level, so officers find a narrow or broad one fast. */
function PlayNext({
  drafts,
  pickedId,
  onPick,
}: {
  drafts: RoundWithSecret[]
  pickedId: string
  onPick: (id: string) => void
}) {
  const groups = [
    ...LEVELS.map((l) => ({ key: l.key as string, label: l.label, items: drafts.filter((d) => d.level === l.key) })),
    { key: 'none', label: 'No level', items: drafts.filter((d) => !d.level) },
  ].filter((g) => g.items.length > 0)
  return (
    <fieldset className="play-next">
      <legend>Play next</legend>
      {groups.map((g) => {
        const holds = g.items.some((d) => d.id === pickedId)
        return (
          <div key={g.key} className={holds ? 'play-next-group picked' : 'play-next-group'}>
            <label htmlFor={`next-${g.key}`}>
              {g.label} (<span className="tabular">{g.items.length}</span>)
            </label>
            <select id={`next-${g.key}`} value={holds ? pickedId : ''} onChange={(e) => e.target.value && onPick(e.target.value)}>
              {!holds && <option value="">Pick one…</option>}
              {g.items.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.mode === 'cam' || d.on_cam ? 'Cam: ' : ''}
                  {d.category}
                </option>
              ))}
            </select>
          </div>
        )
      })}
    </fieldset>
  )
}

/** How the last round went and how far the game is from its winner target. */
function PaceNote({
  pace,
  alive,
  target,
}: {
  pace: { number: number; out: number; before: number }
  alive: number
  target: number | null
}) {
  const share = pace.before > 0 ? pace.out / pace.before : 0
  const toGo = target ? alive - target : null
  const advice =
    (toGo !== null && toGo <= 0) || alive <= 1
      ? null
      : share < 0.1
        ? 'Few went out: pick a Narrow round next (only a few likely answers, like a number from 1 to 10).'
        : share > 0.5
          ? 'Many went out: pick a Broad round next so the game lasts.'
          : null
  return (
    <p className="pace-note" role="status">
      Round {pace.number}: <strong className="tabular">{pace.out}</strong> of{' '}
      <span className="tabular">{pace.before}</span> went out. <span className="tabular">{alive}</span> still in
      {toGo !== null && toGo > 0 && (
        <>
          ; <strong className="tabular">{toGo}</strong> more to go out to reach {target}{' '}
          {target === 1 ? 'winner' : 'winners'}
        </>
      )}
      .{advice && <> {advice}</>}
    </p>
  )
}

function RunningRound({
  round,
  players,
  onChange,
}: {
  round: RoundWithSecret
  players: Player[]
  onChange: () => void
}) {
  const now = useServerNow(250)
  const { busy, error, run } = useAction()
  const { answers, reload: reloadAnswers } = useAnswers(round.mode === 'text' ? round.id : null, true)
  const endsAt = round.ends_at ? Date.parse(round.ends_at) : now
  const remaining = endsAt - now
  const timerDone = round.status === 'closed' || remaining <= 0
  // typed camera rounds: a 30 s check window after answers close, then Reveal unlocks
  const checkLeft = camCheckLeft(round, now)
  const checking = timerDone && checkLeft > 0
  const canReveal = (round.status === 'closed' || now >= endsAt + GRACE_MS) && checkLeft === 0
  const alive = players.filter((p) => p.status === 'alive').length

  // Crowd poison (S06): the groups that count as the poison. Until an officer
  // touches a checkbox it follows the answers live: the most common group(s),
  // or the preset poison spellings if this round has one.
  const secret = round.round_secrets
  const [mergeStore, setMergeStore] = useState(() => ({ roundId: round.id, merges: loadMerges(round.id) }))
  const merges = mergeStore.roundId === round.id ? mergeStore.merges : loadMerges(round.id)
  function saveMerges(next: Merges) {
    try {
      localStorage.setItem(`msc-merges:${round.id}`, JSON.stringify(next))
    } catch {
      // storage full or blocked: the groups still work until a reload
    }
    setMergeStore({ roundId: round.id, merges: next })
  }
  const groups = useMemo(() => groupAnswers(answers, secret?.poison_keys ?? [], merges), [answers, secret, merges])
  const listed = useAnswerList(round.category, round.mode === 'text')
  const outIds = useMemo(() => new Set(players.filter((p) => p.status === 'eliminated').map((p) => p.id)), [players])
  // answers from players still in (a troll taken out mid-round no longer counts)
  const aliveAnswered = answers.filter((a) => !outIds.has(a.player_id)).length
  const everyoneIn = round.mode === 'text' && !timerDone && alive > 0 && aliveAnswered >= alive
  const liveGroups = useMemo(
    () => groups.filter((g) => !answers.filter((a) => g.keys.includes(a.normalized)).every((a) => outIds.has(a.player_id))),
    [groups, answers, outIds],
  )
  const autoPick = useMemo(() => {
    if (secret) return new Set(liveGroups.filter((g) => g.flag === 'poison').map((g) => g.normalized))
    const top = Math.max(0, ...liveGroups.map((g) => g.count))
    return new Set(top >= 2 ? liveGroups.filter((g) => g.count === top).map((g) => g.normalized) : [])
  }, [liveGroups, secret])
  const [manual, setManual] = useState<{ roundId: string; keys: Set<string> } | null>(null)
  const chosen = manual?.roundId === round.id ? manual.keys : autoPick
  const picked = new Set(liveGroups.filter((g) => chosen.has(g.normalized)).map((g) => g.normalized))
  const pickedCount = liveGroups.filter((g) => picked.has(g.normalized)).reduce((n, g) => n + g.count, 0)
  function togglePick(key: string) {
    const next = new Set(picked)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setManual({ roundId: round.id, keys: next })
  }
  // group spellings of the same answer: counts add up, one Poison tick covers them all
  function groupRows(roots: string[]) {
    if (roots.length < 2) return
    saveMerges(mergeGroups(merges, roots))
    // a hand tick on any of them carries over to the new group
    if (manual?.roundId === round.id && roots.some((r) => manual.keys.has(r))) {
      setManual({ roundId: round.id, keys: new Set([...manual.keys, roots[0]]) })
    }
  }
  function ungroupRow(g: Group) {
    saveMerges(ungroup(merges, g.normalized))
    if (manual?.roundId === round.id && manual.keys.has(g.normalized)) {
      setManual({ roundId: round.id, keys: new Set([...manual.keys, ...g.keys]) })
    }
  }

  async function closeEarly() {
    if (await run('close_round', { p_round_id: round.id })) onChange()
  }
  async function reveal() {
    // every spelling in each picked group goes out, not just the group's first spelling
    const args =
      round.mode === 'text' ? { p_round_id: round.id, p_poison_keys: revealKeys(liveGroups, picked) } : { p_round_id: round.id }
    if (await run('reveal_round', args)) onChange()
  }

  return (
    <fieldset className="group running-round">
      <legend>
        Round {round.number} is {timerDone ? 'waiting for the reveal' : 'running'}
      </legend>
      <p className="round-title">
        <span className={modeClass(round)}>{modeName(round)}</span> ·{' '}
        <strong>{round.category}</strong>
      </p>
      <p className="secret">
        Poison: <strong>{poisonLabel(round)}</strong>
        {round.round_secrets && round.round_secrets.poison_keys.length > 1 && (
          <span className="hint"> (also matches {round.round_secrets.poison_keys.length - 1} other spelling(s))</span>
        )}
      </p>
      <dl className="stats">
        <div>
          <dt>Time left</dt>
          <dd className={`tabular big-timer${!timerDone && remaining < 5000 ? ' urgent' : ''}`}>
            {timerDone ? "Time's up" : formatCountdown(remaining)}
          </dd>
        </div>
        {checking && (
          <div>
            <dt>Camera check</dt>
            <dd className="tabular big-timer">{formatCountdown(checkLeft)}</dd>
          </div>
        )}
        {round.mode === 'text' && (
          <div>
            <dt>Answered</dt>
            <dd className="tabular">
              {aliveAnswered} / {alive}
            </dd>
          </div>
        )}
      </dl>
      {everyoneIn && (
        <p className="everyone-in" role="status">
          Everyone still in has answered. Close answers now to reveal without waiting for the timer.
        </p>
      )}
      {round.mode === 'cam' && (
        <p className="hint">
          Players show their answer on camera. Reveal when the timer ends, then mark everyone showing the poison as
          Out in the player list. <JumpToRoster />
        </p>
      )}
      {round.on_cam && !round.sudden_death && (
        <p className="hint cam-check">
          Typed camera round: players hold the item up on camera and type what it is. <strong>Before the reveal</strong>,
          camera officers check each camera against the typed answer (Every player's answer, below) and mark anyone
          whose camera does not match, or shows nothing, as Out in the player list. Host: reveal only when they say
          done. <JumpToRoster />
        </p>
      )}
      <div className="row">
        {!timerDone &&
          (everyoneIn || round.mode !== 'text' ? (
            <button type="button" className={everyoneIn ? 'primary' : undefined} disabled={busy} onClick={closeEarly}>
              {everyoneIn ? 'Close answers now' : 'Close answers early'}
            </button>
          ) : (
            // Dec 5 test: a one-click early close put out a player who was still typing
            <ConfirmButton
              disabled={busy}
              onConfirm={closeEarly}
              confirmLabel={`Close? ${Math.max(0, alive - aliveAnswered)} not answered yet (they go out)`}
            >
              Close answers early
            </ConfirmButton>
          ))}
        {busy || !canReveal || round.mode !== 'text' || picked.size > 0 ? (
          <button type="button" className="primary" disabled={busy || !canReveal} onClick={reveal}>
            {busy
              ? 'Revealing…'
              : checking
                ? `Reveal (after the camera check, ${formatCountdown(checkLeft)})`
                : !canReveal
                  ? 'Reveal (after the timer)'
                  : 'Reveal the poison'}
          </button>
        ) : (
          // nothing ticked: confirm, so a stray click cannot skip the poison
          <ConfirmButton
            className="primary"
            onConfirm={reveal}
            confirmLabel="Reveal with no poison? Nobody goes out for the poison"
          >
            Reveal (no poison this round)
          </ConfirmButton>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {round.mode === 'text' && (
        <>
          <AnswerReview
            round={round}
            groups={groups}
            live={liveGroups}
            picked={picked}
            pickedCount={pickedCount}
            onToggle={togglePick}
            onGroup={groupRows}
            onUngroup={ungroupRow}
            listed={listed}
            onChange={reloadAnswers}
          />
          <PlayerAnswers round={round} answers={answers} players={players} />
        </>
      )}
    </fieldset>
  )
}

/** Officer view of a sudden-death round: answers in arrival order, trolls out, reveal the winner. */
function SuddenDeathRunning({
  round,
  players,
  onChange,
}: {
  round: RoundWithSecret
  players: Player[]
  onChange: () => void
}) {
  const now = useServerNow(250)
  const { busy, error, run } = useAction()
  const { answers, reload: reloadAnswers } = useAnswers(round.id, true)
  const startsAt = round.started_at ? Date.parse(round.started_at) : now
  const endsAt = round.ends_at ? Date.parse(round.ends_at) : now
  const leadIn = round.status === 'open' && now < startsAt
  const remaining = endsAt - now
  const timerDone = round.status === 'closed' || remaining <= 0
  const canReveal = round.status === 'closed' || now >= endsAt + GRACE_MS
  const stillIn = players.filter((p) => p.status === 'alive')
  const byId = new Map(players.map((p) => [p.id, p]))
  // same order the server uses: earliest answer, then player id
  const ranked = answers
    .filter((a) => byId.get(a.player_id)?.status === 'alive')
    .sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at) || a.player_id.localeCompare(b.player_id))
  const answered = new Set(ranked.map((a) => a.player_id))
  const waiting = stillIn.filter((p) => !answered.has(p.id))
  const everyoneIn = !timerDone && !leadIn && stillIn.length > 0 && waiting.length === 0
  const winner = ranked[0]
  const secs = (a: Answer) => ((Date.parse(a.submitted_at) - startsAt) / 1000).toFixed(2)

  async function closeEarly() {
    if (await run('close_round', { p_round_id: round.id })) onChange()
  }
  async function reveal() {
    if (await run('reveal_sudden_death', { p_round_id: round.id })) onChange()
  }
  async function troll(a: Answer) {
    if ((await run('eliminate_player', { p_player_id: a.player_id, p_reason: 'invalid' })) !== undefined) {
      reloadAnswers()
      onChange()
    }
  }

  return (
    <fieldset className="group running-round sudden-running">
      <legend>Sudden death (round {round.number}) is {leadIn ? 'about to start' : timerDone ? 'waiting for the reveal' : 'running'}</legend>
      <p className="round-title">
        <span className="sudden-tag">Sudden death</span> · <strong>{round.category}</strong>
      </p>
      <dl className="stats">
        <div>
          <dt>{leadIn ? 'Opens in' : 'Time left'}</dt>
          <dd className={`tabular big-timer${!timerDone && remaining < 5000 ? ' urgent' : ''}`}>
            {leadIn ? `${Math.ceil((startsAt - now) / 1000)} s` : timerDone ? "Time's up" : formatCountdown(remaining)}
          </dd>
        </div>
        <div>
          <dt>Answered</dt>
          <dd className="tabular">
            {ranked.length} / {stillIn.length}
          </dd>
        </div>
      </dl>
      {everyoneIn && (
        <p className="everyone-in" role="status">
          Everyone still in has answered. Check the answers, then close and reveal.
        </p>
      )}
      <div className="listview">
        <table>
          <caption className="visually-hidden">Answers, fastest first</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Name</th>
              <th scope="col">Answer</th>
              <th scope="col">Time</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((a, i) => (
              <tr key={a.player_id} className={i === 0 ? 'current' : undefined}>
                <td className="tabular">{i + 1}</td>
                <td>{byId.get(a.player_id)?.full_name}</td>
                <td>{a.raw}</td>
                <td className="tabular">{secs(a)} s</td>
                <td>
                  <ConfirmButton className="small" disabled={busy} confirmLabel="Rule out?" onConfirm={() => troll(a)}>
                    Out: troll
                  </ConfirmButton>
                </td>
              </tr>
            ))}
            {waiting.map((p) => (
              <tr key={p.id}>
                <td />
                <td>{p.full_name}</td>
                <td>
                  <span className="hint">{leadIn ? 'waiting for the start' : timerDone ? 'no answer' : 'no answer yet'}</span>
                </td>
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Rule out a joke or off-category answer with <strong>Out: troll</strong> before the reveal: the next fastest then
        wins. The host screen shows only how many answered until you reveal.
      </p>
      <div className="row">
        {!timerDone && !leadIn && (
          <button type="button" className={everyoneIn ? 'primary' : undefined} disabled={busy} onClick={closeEarly}>
            {everyoneIn ? 'Close answers now' : 'Close answers early'}
          </button>
        )}
        <button type="button" className="primary" disabled={busy || !canReveal} onClick={reveal}>
          {busy
            ? 'Revealing…'
            : !canReveal
              ? 'Reveal the winner (after the timer)'
              : winner
                ? `Reveal: ${byId.get(winner.player_id)?.full_name} wins (${winner.raw}, ${secs(winner)} s)`
                : 'Reveal (nobody answered: everyone still in goes out)'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  )
}

/** Validated answers (Nichole, Dec 5): the answer list of the ready-made text category with this round's name. */
function useAnswerList(category: string, on: boolean) {
  const [found, setFound] = useState<{ category: string; keys: Set<string> } | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    // read again every 20 s, so a list saved during the round still counts
    const load = () =>
      supabase
        .from('round_presets')
        .select('category, answer_keys')
        .eq('mode', 'text')
        .then(({ data }) => {
        if (!live) return
        const name = category.trim().toLowerCase()
        const keys = new Set<string>()
        for (const p of (data ?? []) as { category: string; answer_keys: string[] }[]) {
          if (p.category.trim().toLowerCase() === name) p.answer_keys.forEach((k) => keys.add(k))
        }
        setFound({ category, keys })
      })
    load()
    const id = window.setInterval(load, 20_000)
    return () => {
      live = false
      window.clearInterval(id)
    }
  }, [category, on])
  return found?.category === category ? found.keys : new Set<string>()
}

/** Spelling groups made on this officer screen, kept across a reload for the round. */
function loadMerges(roundId: string): Merges {
  try {
    return JSON.parse(localStorage.getItem(`msc-merges:${roundId}`) ?? '{}') as Merges
  } catch {
    return {}
  }
}

function AnswerReview({
  round,
  groups,
  live,
  picked,
  pickedCount,
  onToggle,
  onGroup,
  onUngroup,
  listed,
  onChange,
}: {
  round: RoundWithSecret
  groups: Group[]
  live: Group[]
  picked: Set<string>
  pickedCount: number
  onToggle: (key: string) => void
  onGroup: (roots: string[]) => void
  onUngroup: (g: Group) => void
  /** answer keys on this category's answer list (empty: no list, one table as before) */
  listed: Set<string>
  onChange: () => void
}) {
  const { busy, error, run } = useAction()
  const liveKeys = new Set(live.map((g) => g.normalized))
  const pickedNames = live.filter((g) => picked.has(g.normalized)).map((g) => g.sample)
  // rows ticked in the Group column (biggest first, so the group keeps the most common spelling's key)
  const [toGroup, setToGroup] = useState<Set<string>>(new Set())
  const selected = groups.filter((g) => toGroup.has(g.normalized) && liveKeys.has(g.normalized)).map((g) => g.normalized)
  // with an answer list: answers not on it first (officers check those), listed ones below
  const onList = (g: Group) => listed.size > 0 && g.keys.every((k) => listed.has(k))
  const toCheck = groups.filter((g) => !onList(g))
  const fine = groups.filter(onList)
  const ordered = [...toCheck, ...fine]

  async function eliminateGroup(g: Group) {
    // a grouped row: rule out each spelling, one after another
    for (const key of g.keys) {
      if ((await run('eliminate_answer_group', { p_round_id: round.id, p_normalized: key })) === undefined) break
    }
    onChange()
  }

  return (
    <div className="answer-review">
      <p>
        <strong>Answers</strong> ({groups.length} different, updates every 2 s).{' '}
        {pickedCount > 0 ? (
          <span className="status out">
            {pickedNames.join(' + ')}: {pickedCount} will be out on reveal
          </span>
        ) : (
          groups.length > 0 && <span className="status waiting">No poison picked yet</span>
        )}
      </p>
      <p className="hint">
        1. <strong>Out: troll</strong> for joke, rude or off-category answers. 2. Same answer, different spelling (mango,
        mangga, apple mango)? Tick <strong>Group</strong> on each, then <strong>Group as one answer</strong>: their counts
        add up. Groups are on this screen only. 3. <strong>Poison</strong> is ticked for you on the most common answer (a tie
        ticks both); change it if needed. 4. Reveal.
      </p>
      <div className="row group-tools">
        <button type="button" disabled={selected.length < 2} onClick={() => (onGroup(selected), setToGroup(new Set()))}>
          Group as one answer (<span className="tabular">{selected.length}</span>)
        </button>
        {toGroup.size > 0 && (
          <button type="button" onClick={() => setToGroup(new Set())}>
            Clear
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="listview">
        {groups.length === 0 ? (
          <p className="empty">No answers yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Poison</th>
                <th scope="col">Answer</th>
                <th scope="col">Count</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((g, i) => {
                const isLive = liveKeys.has(g.normalized)
                const isPicked = picked.has(g.normalized)
                const split =
                  listed.size === 0 ? null : i === 0 && toCheck.length > 0 ? (
                    <tr className="list-split" key="split-check">
                      <th colSpan={5} scope="rowgroup">
                        Not on the answer list: check these (<span className="tabular">{toCheck.length}</span>)
                      </th>
                    </tr>
                  ) : i === toCheck.length ? (
                    <tr className="list-split list-ok" key="split-ok">
                      <th colSpan={5} scope="rowgroup">
                        On the answer list (<span className="tabular">{fine.length}</span>): no need to check
                      </th>
                    </tr>
                  ) : null
                return [
                  split,
                  <tr key={g.normalized} className={isPicked ? 'flag-poison' : g.flag === 'check' ? 'flag-check' : undefined}>
                    <td>
                      <input
                        type="checkbox"
                        className="group-pick"
                        aria-label={`Group: ${g.sample}`}
                        checked={toGroup.has(g.normalized)}
                        disabled={!isLive}
                        onChange={(e) => {
                          const next = new Set(toGroup)
                          if (e.target.checked) next.add(g.normalized)
                          else next.delete(g.normalized)
                          setToGroup(next)
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Poison: ${g.sample}`}
                        checked={isPicked}
                        disabled={!isLive}
                        onChange={() => onToggle(g.normalized)}
                      />
                    </td>
                    <td>
                      {g.sample}
                      {g.flag === 'check' && !isPicked && <span className="status waiting">Check</span>}
                      {g.keys.length > 1 && (
                        <button type="button" className="small" onClick={() => onUngroup(g)}>
                          Ungroup
                        </button>
                      )}
                    </td>
                    <td className="tabular">{g.count}</td>
                    <td>
                      {!isLive ? (
                        <span className="status out">Out</span>
                      ) : (
                        !isPicked && (
                          <ConfirmButton
                            className="small"
                            disabled={busy}
                            confirmLabel={`Eliminate ${g.count}?`}
                            onConfirm={() => eliminateGroup(g)}
                          >
                            Out: troll
                          </ConfirmButton>
                        )
                      )}
                    </td>
                  </tr>,
                ]
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

const OUT_LABEL: Record<NonNullable<Player['eliminated_reason']>, string> = {
  poison: 'Out: poison',
  no_answer: 'Out: no answer',
  invalid: 'Out: troll',
  cam: 'Out: cam',
  manual: 'Out: by hand',
  sudden_death: 'Out: slower',
}

/** Officers only: every player in this round with their answer, sorted by answer so groups sit together. */
function PlayerAnswers({ round, answers, players }: { round: Round; answers: Answer[]; players: Player[] }) {
  const [query, setQuery] = useState('')
  const rows = useMemo(() => {
    const byPlayer = new Map(answers.map((a) => [a.player_id, a]))
    return players
      .filter((p) => byPlayer.has(p.id) || p.status === 'alive' || p.eliminated_round_id === round.id)
      .map((p) => ({ player: p, answer: byPlayer.get(p.id) ?? null }))
      .sort(
        (a, b) =>
          (a.answer?.normalized ?? '￿').localeCompare(b.answer?.normalized ?? '￿') ||
          a.player.full_name.localeCompare(b.player.full_name),
      )
  }, [answers, players, round.id])
  const q = query.trim().toLowerCase()
  const shown = q
    ? rows.filter((r) => r.player.full_name.toLowerCase().includes(q) || r.answer?.raw.toLowerCase().includes(q))
    : rows
  return (
    <details className="player-answers">
      <summary>
        Every player's answer (<span className="tabular">{rows.length}</span>)
      </summary>
      <input
        type="search"
        aria-label="Search name or answer"
        placeholder="Search name or answer"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="listview">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Answer</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ player, answer }) => (
              <tr key={player.id}>
                <td>{player.full_name}</td>
                <td>{answer ? answer.raw : <span className="hint">no answer</span>}</td>
                <td>
                  {player.status === 'alive' ? (
                    <span className="status alive">Alive</span>
                  ) : (
                    <span className="status out">
                      {player.eliminated_reason ? OUT_LABEL[player.eliminated_reason] : 'Out'}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function RevealedRound({
  round,
  players,
  onChange,
}: {
  round: RoundWithSecret
  players: Player[]
  onChange: () => void
}) {
  const { busy, error, run } = useAction()
  const { answers } = useAnswers(round.mode === 'text' ? round.id : null, false)
  const out = players.filter((p) => p.eliminated_round_id === round.id).length
  // undo brings back everyone out this round except answers an officer ruled out as trolls
  const undoable = players.filter((p) => p.eliminated_round_id === round.id && p.eliminated_reason !== 'invalid').length
  const alive = players.filter((p) => p.status === 'alive').length
  // sudden death: the reveal stands while the players it took out are still out (Undo revives them)
  const sdStands = players.some(
    (p) => p.eliminated_round_id === round.id && (p.eliminated_reason === 'sudden_death' || p.eliminated_reason === 'no_answer'),
  )
  const sdWinner = sdStands && alive === 1 ? players.find((p) => p.status === 'alive') : undefined

  async function undo() {
    if ((await run('undo_round', { p_round_id: round.id })) !== undefined) onChange()
  }

  return (
    <fieldset className="group">
      <legend>Round {round.number} revealed</legend>
      <p>
        {round.sudden_death && !sdStands ? (
          <>Sudden death undone: those players are back in. Play another sudden death.</>
        ) : round.sudden_death ? (
          <>
            Sudden death winner: <strong>{sdWinner?.full_name ?? 'nobody (no answers)'}</strong>.
            {sdWinner && ' Press End game to crown them.'}
          </>
        ) : (
          <>
            The poison was <strong>{round.revealed_answer ?? 'none (no answer picked)'}</strong>.
          </>
        )}{' '}
        Out this round:{' '}
        <strong className="tabular">{out}</strong>. Still alive: <strong className="tabular">{alive}</strong>.
      </p>
      {round.mode === 'cam' && (
        <p className="hint">
          Mark everyone who showed the poison as Out in the player list below. <JumpToRoster />
        </p>
      )}
      {alive === 0 && players.length > 0 && (
        <p className="error" role="alert">
          Everyone is out. Undo this round to bring them all back, then play another round.
        </p>
      )}
      <div className="row">
        <ConfirmButton
          disabled={busy}
          confirmLabel={`Revive ${undoable}?`}
          onConfirm={undo}
        >
          Undo round {round.number}
        </ConfirmButton>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {round.mode === 'text' && <PlayerAnswers round={round} answers={answers} players={players} />}
    </fieldset>
  )
}

const STATUS_LABEL = { draft: 'Not started', open: 'Running', closed: 'Time up', revealed: 'Revealed' } as const

function RoundList({
  rounds,
  currentId,
  onChange,
}: {
  rounds: RoundWithSecret[]
  currentId: string | null
  onChange: () => void
}) {
  const { busy, error, run } = useAction()
  if (rounds.length === 0) return null
  async function remove(id: string) {
    if (await run('delete_round', { p_round_id: id })) onChange()
  }
  async function setLevel(id: string, level: Level | null) {
    if (await run('set_round_level', { p_round_id: id, p_level: level })) onChange()
  }
  return (
    <fieldset className="group">
      <legend>
        All rounds (<span className="tabular">{rounds.length}</span>)
      </legend>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="listview">
        <table>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Mode</th>
              <th scope="col">Category</th>
              <th scope="col">Level</th>
              <th scope="col">Poison</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((r) => (
              <tr key={r.id} className={r.id === currentId ? 'current' : undefined}>
                <td className="tabular">{r.number}</td>
                <td>
                  {modeName(r)}
                  {r.sudden_death && <span className="sudden-tag"> Sudden death</span>}
                </td>
                <td>{r.category}</td>
                <td>
                  {r.status === 'draft' ? (
                    <select
                      className="level-select"
                      aria-label={`Level of round ${r.number}`}
                      disabled={busy}
                      value={r.level ?? ''}
                      onChange={(e) => setLevel(r.id, (e.target.value || null) as Level | null)}
                    >
                      <option value="">No level</option>
                      {LEVELS.map((l) => (
                        <option key={l.key} value={l.key}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  ) : r.level ? (
                    LEVEL_LABEL[r.level]
                  ) : (
                    <span className="hint">none</span>
                  )}
                </td>
                <td>
                  {poisonLabel(r)}
                  {r.round_secrets && r.round_secrets.poison_keys.length > 1 && (
                    <span className="hint"> +{r.round_secrets.poison_keys.length - 1}</span>
                  )}
                </td>
                <td>{STATUS_LABEL[r.status]}</td>
                <td>
                  {r.status === 'draft' && (
                    <ConfirmButton className="small" disabled={busy} confirmLabel="Delete?" onConfirm={() => remove(r.id)}>
                      Delete
                    </ConfirmButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </fieldset>
  )
}

function AddRounds({ gameId, rounds, onChange }: { gameId: string; rounds: RoundWithSecret[]; onChange: () => void }) {
  const [bulk, setBulk] = useState(false)
  const { presets, reload: reloadPresets } = usePresets()
  // ready-made rounds this game does not have yet (same category, any case)
  const unused = useMemo(() => {
    const have = new Set(rounds.map((r) => r.category.trim().toLowerCase()))
    return presets.filter((p) => !have.has(p.category.trim().toLowerCase()))
  }, [presets, rounds])
  return (
    <fieldset className="group">
      <legend>Add rounds</legend>
      <ReadyMade gameId={gameId} presets={presets} unused={unused} onChange={onChange} onEdited={reloadPresets} />
      <QuickRound gameId={gameId} unused={unused} onChange={onChange} />
      <div className="row bulk-toggle">
        <button type="button" className="small" aria-expanded={bulk} aria-controls="bulk-rounds" onClick={() => setBulk(!bulk)}>
          {bulk ? 'Hide bulk add' : 'Bulk add (paste many rounds)'}
        </button>
      </div>
      {bulk && <BulkRounds gameId={gameId} onChange={onChange} />}
    </fieldset>
  )
}

/** The ready-made list: add a whole level (or all of it) in one go. Skips categories this game already has. */
function ReadyMade({
  gameId,
  presets,
  unused,
  onChange,
  onEdited,
}: {
  gameId: string
  presets: Preset[]
  unused: Preset[]
  onChange: () => void
  onEdited: () => Promise<void>
}) {
  const { busy, error, setError, run } = useAction()
  const [progress, setProgress] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  async function add(list: Preset[]) {
    setError(null)
    let done = 0
    for (const p of list) {
      setProgress(`Adding ${done + 1} of ${list.length}…`)
      const ok = await run('create_round', {
        p_game_id: gameId,
        ...roundKindArgs(p.mode, p.poison),
        p_category: p.category,
        p_aliases: [],
        p_level: p.level,
      })
      if (!ok) break
      done++
    }
    setProgress(done ? `Added ${done} ready-made round${done === 1 ? '' : 's'}.` : null)
    onChange()
  }

  const byMode = (['text', 'cam'] as const)
    .map((m) => {
      const items = unused.filter((p) => p.mode === m)
      return {
        mode: m,
        label: m === 'cam' ? 'Camera' : 'Text',
        items,
        levels: LEVELS.map((l) => ({ ...l, items: items.filter((p) => p.level === l.key) })),
      }
    })
    .filter((g) => g.items.length > 0)
  return (
    <div className="ready-made">
      <div className="ready-made-head">
        <p className="ready-made-title">Ready-made rounds</p>
        <button
          type="button"
          className="small"
          aria-expanded={editing}
          aria-controls="preset-editor"
          onClick={() => setEditing(!editing)}
        >
          {editing ? 'Done editing' : 'Edit list'}
        </button>
      </div>
      {editing && <PresetEditor presets={presets} onEdited={onEdited} />}
      {presets.length === 0 ? (
        <p className="hint">The ready-made list is empty. Press Edit list to add categories.</p>
      ) : unused.length === 0 ? (
        <p className="hint">All ready-made rounds are already in this game.</p>
      ) : (
        byMode.map((g) => (
          <div key={g.mode} className="row ready-made-row">
            <span className={`mode mode-${g.mode}`}>{g.label}</span>
            {g.levels.map(
              (l) =>
                l.items.length > 0 && (
                  <ConfirmButton
                    key={l.key}
                    disabled={busy}
                    confirmLabel={`Add ${l.items.length} ${g.label.toLowerCase()} ${l.label.toLowerCase()}?`}
                    onConfirm={() => add(l.items)}
                  >
                    {l.label} ({l.items.length})
                  </ConfirmButton>
                ),
            )}
            <ConfirmButton
              disabled={busy}
              confirmLabel={`Add all ${g.items.length} ${g.label.toLowerCase()}?`}
              onConfirm={() => add(g.items)}
            >
              All {g.label.toLowerCase()} ({g.items.length})
            </ConfirmButton>
          </div>
        ))
      )}
      {progress && <p role="status">{progress}</p>}
      <p className="hint">
        Adds them as queued rounds with their level. Text rounds are for the text game, camera rounds for the camera
        game. Delete or change any of them below.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Edit the ready-made list (officers only, saved in the database for every game).
 * Text and camera presets are edited apart (two separate games). Per row: rename, change level,
 * delete; cam rows also have the poison item. Tick rows or Select all, then Delete selected.
 * Add one at a time, or Add many (paste one per line). Rounds already added to a game do not change.
 */
type PresetInput = { id: string | null; mode: Mode; level: Level; category: string; poison: string | null }
type Mode = 'text' | 'cam'

function PresetEditor({ presets, onEdited }: { presets: Preset[]; onEdited: () => Promise<void> }) {
  const { busy, error, setError, run } = useAction()
  const [mode, setMode] = useState<Mode>('text')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // which row or box the last error belongs to, so it shows right where the officer typed
  const [errorAt, setErrorAt] = useState<string | null>(null)
  const errorFor = (key: string) => (errorAt === key ? error : null)
  const clearError = () => setError(null)
  const shown = presets.filter((p) => p.mode === mode)
  const picked = shown.filter((p) => selected.has(p.id))
  const allPicked = shown.length > 0 && picked.length === shown.length
  const camLabel = mode === 'cam' ? 'camera' : 'text'

  function pickMode(next: Mode) {
    setMode(next)
    setSelected(new Set())
    setError(null)
  }
  function tick(ids: string[], on: boolean) {
    setSelected((old) => {
      const next = new Set(old)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  async function save(input: PresetInput) {
    setError(null)
    setErrorAt(input.id ?? `new-${input.level}`)
    const saved = await run<Preset>('save_round_preset', {
      p_id: input.id,
      p_level: input.level,
      p_category: input.category,
      p_mode: input.mode,
      p_poison: input.poison,
    })
    await onEdited()
    return saved ?? null
  }
  async function remove(id: string) {
    setError(null)
    setErrorAt(id)
    await run('delete_round_preset', { p_id: id })
    await onEdited()
  }
  async function removeSelected() {
    setError(null)
    setErrorAt('bulk')
    const n = await run<number>('delete_round_presets', { p_ids: picked.map((p) => p.id) })
    if (n !== undefined) setSelected(new Set())
    await onEdited()
  }
  /** Adds pasted lines one by one; skips ones already in this level (any case). Stops at the first error. */
  async function addMany(level: Level, lines: { category: string; poison: string | null }[]) {
    setError(null)
    setErrorAt(`many-${level}`)
    const have = new Set(presets.filter((p) => p.level === level).map((p) => p.category.toLowerCase()))
    let added = 0
    let skipped = 0
    for (const line of lines) {
      const key = line.category.replace(/\s+/g, ' ').trim().toLowerCase()
      if (have.has(key)) {
        skipped++
        continue
      }
      const ok = await run('save_round_preset', {
        p_id: null,
        p_level: level,
        p_category: line.category,
        p_mode: mode,
        p_poison: line.poison,
      })
      if (ok === undefined) break
      have.add(key)
      added++
    }
    await onEdited()
    return { added, skipped }
  }

  return (
    <div id="preset-editor" className="preset-editor">
      <div className="mode-switch" role="group" aria-label="Which ready-made rounds to edit">
        <button type="button" aria-pressed={mode === 'text'} onClick={() => pickMode('text')}>
          Text rounds (<span className="tabular">{presets.filter((p) => p.mode === 'text').length}</span>)
        </button>
        <button type="button" aria-pressed={mode === 'cam'} onClick={() => pickMode('cam')}>
          Camera rounds (<span className="tabular">{presets.filter((p) => p.mode === 'cam').length}</span>)
        </button>
      </div>
      <p className="hint">
        {mode === 'cam'
          ? 'Camera rounds: leave the poison item empty and players type what they show, so the most common item is the poison; or type the poison item(s) yourself, several with commas (secret: only officers see it). '
          : ''}
        Changes are saved for every game right away. Rounds already added to a game do not change; delete or fix those
        in All rounds.
      </p>
      <div className="preset-tools">
        <label className="preset-check">
          <input
            type="checkbox"
            checked={allPicked}
            disabled={shown.length === 0 || busy}
            onChange={(e) =>
              tick(
                shown.map((p) => p.id),
                e.target.checked,
              )
            }
          />
          <span>
            Select all {camLabel} (<span className="tabular">{shown.length}</span>)
          </span>
        </label>
        <ConfirmButton
          className="small"
          disabled={busy || picked.length === 0}
          confirmLabel={`Delete ${picked.length}? (can't undo)`}
          onConfirm={removeSelected}
        >
          Delete selected (<span className="tabular">{picked.length}</span>)
        </ConfirmButton>
        {picked.length > 0 && (
          <button type="button" className="small" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
        )}
      </div>
      {error && errorAt && !presets.some((p) => p.id === errorAt) && !/^(new|many)-/.test(errorAt) && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {mode === 'cam' && shown.length === 0 && (
        <p className="hint">No ready-made camera rounds yet. Add them below: the category, and the poison item(s) only if officers pick it.</p>
      )}
      {LEVELS.map((l) => {
        const items = shown.filter((p) => p.level === l.key)
        const levelPicked = items.length > 0 && items.every((p) => selected.has(p.id))
        return (
          <section key={l.key} className="preset-level" aria-labelledby={`preset-head-${l.key}`}>
            <div className="preset-level-head">
              <h3 id={`preset-head-${l.key}`} className={`level level-${l.key}`}>
                {l.label} (<span className="tabular">{items.length}</span>)
              </h3>
              {items.length > 0 && (
                <label className="preset-check">
                  <input
                    type="checkbox"
                    checked={levelPicked}
                    disabled={busy}
                    onChange={(e) =>
                      tick(
                        items.map((p) => p.id),
                        e.target.checked,
                      )
                    }
                  />
                  Select all {l.label.toLowerCase()}
                </label>
              )}
            </div>
            <ul className="preset-list">
              {items.map((p) => (
                <PresetRow
                  key={p.id}
                  preset={p}
                  busy={busy}
                  error={errorFor(p.id)}
                  checked={selected.has(p.id)}
                  onCheck={(on) => tick([p.id], on)}
                  onSave={save}
                  onDelete={remove}
                  onTyping={clearError}
                />
              ))}
            </ul>
            <NewPreset
              key={`${mode}-${l.key}`}
              mode={mode}
              level={l.key}
              label={l.label}
              busy={busy}
              error={errorFor(`new-${l.key}`)}
              onSave={save}
              onTyping={clearError}
            />
            <AddMany
              key={`many-${mode}-${l.key}`}
              mode={mode}
              level={l.key}
              label={l.label}
              busy={busy}
              error={errorFor(`many-${l.key}`)}
              onAdd={addMany}
            />
          </section>
        )
      })}
    </div>
  )
}

function PresetRow({
  preset,
  busy,
  error,
  checked,
  onCheck,
  onSave,
  onDelete,
  onTyping,
}: {
  preset: Preset
  busy: boolean
  error: string | null
  checked: boolean
  onCheck: (on: boolean) => void
  onSave: (input: PresetInput) => Promise<Preset | null>
  onDelete: (id: string) => Promise<void>
  onTyping: () => void
}) {
  const cam = preset.mode === 'cam'
  const [category, setCategory] = useState(preset.category)
  const [poison, setPoison] = useState(preset.poison ?? '')
  const [level, setLevel] = useState<Level>(preset.level)
  const changed =
    category.trim() !== preset.category || level !== preset.level || (cam && poison.trim() !== (preset.poison ?? ''))
  const ready = category.trim() !== ''
  function typed() {
    if (error) onTyping()
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!changed || !ready) return
    const saved = await onSave({ id: preset.id, mode: preset.mode, level, category, poison: cam ? poison : null })
    // show the text as the server saved it (spaces collapsed), so Save/Cancel go away
    if (saved) {
      setCategory(saved.category)
      setPoison(saved.poison ?? '')
    }
  }
  return (
    <li>
      <form className={`preset-row${cam ? ' preset-cam' : ''}`} onSubmit={submit}>
        <input
          type="checkbox"
          className="preset-pick"
          aria-label={`Select ${preset.category}`}
          checked={checked}
          onChange={(e) => onCheck(e.target.checked)}
        />
        <input
          aria-label={`Category: ${preset.category}`}
          value={category}
          maxLength={80}
          onChange={(e) => {
            setCategory(e.target.value)
            typed()
          }}
        />
        {cam && (
          <input
            className="preset-poison"
            aria-label={`Poison item of ${preset.category}`}
            placeholder="Poison: players decide"
            value={poison}
            maxLength={80}
            onChange={(e) => {
              setPoison(e.target.value)
              typed()
            }}
          />
        )}
        <select
          aria-label={`Level of ${preset.category}`}
          value={level}
          onChange={(e) => {
            setLevel(e.target.value as Level)
            typed()
          }}
        >
          {LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
        {changed ? (
          <>
            <button type="submit" className="small primary" disabled={busy || !ready}>
              Save
            </button>
            <button
              type="button"
              className="small"
              onClick={() => {
                setCategory(preset.category)
                setPoison(preset.poison ?? '')
                setLevel(preset.level)
                typed()
              }}
            >
              Cancel
            </button>
          </>
        ) : (
          <ConfirmButton className="small" disabled={busy} confirmLabel="Delete?" onConfirm={() => onDelete(preset.id)}>
            Delete
          </ConfirmButton>
        )}
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!cam && <PresetAnswers preset={preset} />}
    </li>
  )
}

/** The validated answers of one text category: comma separated, saved on their own. */
function PresetAnswers({ preset }: { preset: Preset }) {
  const { busy, error, run } = useAction()
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState(preset.answers ?? [])
  const [text, setText] = useState(saved.join(', '))
  async function save() {
    const row = await run<Preset>('set_preset_answers', { p_id: preset.id, p_answers: text })
    if (row) {
      setSaved(row.answers)
      setText(row.answers.join(', '))
      setOpen(false)
    }
  }
  return (
    <div className="preset-answers">
      <button type="button" className="small" aria-expanded={open} onClick={() => setOpen(!open)}>
        Answer list (<span className="tabular">{saved.length}</span>)
      </button>
      {open && (
        <>
          <label>
            Accepted answers for {preset.category}, separated by commas. During a round, answers not on this list show first
            for checking.
            <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Jeepney, Tricycle, Bus" />
          </label>
          <div className="row">
            <button type="button" className="small primary" disabled={busy} onClick={save}>
              Save answer list
            </button>
            <button type="button" className="small" onClick={() => (setText(saved.join(', ')), setOpen(false))}>
              Cancel
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </div>
  )
}

function NewPreset({
  mode,
  level,
  label,
  busy,
  error,
  onSave,
  onTyping,
}: {
  mode: Mode
  level: Level
  label: string
  busy: boolean
  error: string | null
  onSave: (input: PresetInput) => Promise<Preset | null>
  onTyping: () => void
}) {
  const cam = mode === 'cam'
  const [category, setCategory] = useState('')
  const [poison, setPoison] = useState('')
  const ready = category.trim() !== ''
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    if (await onSave({ id: null, mode, level, category, poison: cam ? poison : null })) {
      setCategory('')
      setPoison('')
    }
  }
  return (
    <>
      <form className={`preset-row preset-new${cam ? ' preset-cam' : ''}`} onSubmit={submit}>
        <input
          aria-label={`New ${label.toLowerCase()} ${cam ? 'camera ' : ''}category`}
          placeholder={`Add a ${label.toLowerCase()} category`}
          value={category}
          maxLength={80}
          onChange={(e) => {
            setCategory(e.target.value)
            if (error) onTyping()
          }}
        />
        {cam && (
          <input
            className="preset-poison"
            aria-label={`Poison item of the new ${label.toLowerCase()} category`}
            placeholder="Poison: players decide"
            value={poison}
            maxLength={80}
            onChange={(e) => {
              setPoison(e.target.value)
              if (error) onTyping()
            }}
          />
        )}
        <button type="submit" className="small" disabled={busy || !ready}>
          Add
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

/** Paste many categories into one level, one per line (camera: "category | poison item"). */
function AddMany({
  mode,
  level,
  label,
  busy,
  error,
  onAdd,
}: {
  mode: Mode
  level: Level
  label: string
  busy: boolean
  error: string | null
  onAdd: (level: Level, lines: { category: string; poison: string | null }[]) => Promise<{ added: number; skipped: number }>
}) {
  const cam = mode === 'cam'
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const id = `add-many-${mode}-${level}`

  async function submit(e: FormEvent) {
    e.preventDefault()
    setNote(null)
    setProblem(null)
    const lines: { category: string; poison: string | null }[] = []
    const rows = text.split('\n')
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i].trim()
      if (!row) continue
      if (cam) {
        const bar = row.indexOf('|')
        const category = bar < 0 ? row : row.slice(0, bar).trim()
        const poison = bar < 0 ? '' : row.slice(bar + 1).trim()
        if (!category) {
          setProblem(`Line ${i + 1} has no category before the |`)
          return
        }
        lines.push({ category, poison: poison || null })
      } else {
        lines.push({ category: row, poison: null })
      }
    }
    if (lines.length === 0) return
    const tooLong = lines.find((l) => l.category.length > 80 || (l.poison ?? '').length > 80)
    if (tooLong) {
      setProblem(`Too long (80 characters at most): ${tooLong.category.slice(0, 40)}…`)
      return
    }
    const { added, skipped } = await onAdd(level, lines)
    setNote(
      `Added ${added}.` + (skipped ? ` Skipped ${skipped} already in ${label.toLowerCase()}.` : '') +
        (added + skipped < lines.length ? ' Stopped at an error, see below.' : ''),
    )
    if (added + skipped === lines.length) setText('')
  }

  if (!open) {
    return (
      <button type="button" className="small preset-many-toggle" aria-expanded={false} onClick={() => setOpen(true)}>
        Add many {label.toLowerCase()}…
      </button>
    )
  }
  return (
    <form id={id} className="preset-many" onSubmit={submit}>
      <label htmlFor={`${id}-text`}>
        Add many {label.toLowerCase()} {cam ? 'camera ' : ''}categories, one per line
        {cam ? ' (just the category = players decide, or category | poison items)' : ''}
      </label>
      <textarea
        id={`${id}-text`}
        rows={5}
        value={text}
        placeholder={cam ? 'Something you can wear\nSomething for rainy days | Umbrella, Raincoat' : 'One category per line'}
        onChange={(e) => {
          setText(e.target.value)
          setProblem(null)
        }}
      />
      <div className="row">
        <button type="submit" className="small primary" disabled={busy || !text.trim()}>
          Add all
        </button>
        <button
          type="button"
          className="small"
          onClick={() => {
            setOpen(false)
            setNote(null)
            setProblem(null)
          }}
        >
          Close
        </button>
        {note && <span role="status">{note}</span>}
      </div>
      {(problem || error) && (
        <p className="error" role="alert">
          {problem ?? error}
        </p>
      )}
    </form>
  )
}

/** One round at a time: pick the type and level, type the category (or pick a suggestion), press Enter.
 *  Type and level stay for the next one. */
function QuickRound({ gameId, unused, onChange }: { gameId: string; unused: Preset[]; onChange: () => void }) {
  const { busy, error, setError, run } = useAction()
  const [mode, setMode] = useState<'text' | 'cam'>('text')
  const [level, setLevel] = useState<Level | ''>('medium')
  const suggestions = unused.filter((p) => p.mode === mode && (level === '' || p.level === level))
  const [category, setCategory] = useState('')
  const [poison, setPoison] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const categoryRef = useRef<HTMLInputElement>(null)
  const ready = category.trim() !== ''

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!ready || busy) return
    setError(null)
    const ok = await run('create_round', {
      p_game_id: gameId,
      ...roundKindArgs(mode, poison),
      p_category: category.trim(),
      p_aliases: [],
      p_level: level || null,
    })
    if (!ok) return
    const kind = mode === 'text' ? 'text' : poison.trim() ? 'camera' : 'typed camera'
    setAdded(`Added: ${level ? `${LEVEL_LABEL[level]} ` : ''}${kind} round, ${category.trim()}.`)
    setCategory('')
    setPoison('')
    onChange()
    categoryRef.current?.focus() // ready for the next one
  }

  function pick(next: 'text' | 'cam') {
    setMode(next)
    setAdded(null)
    categoryRef.current?.focus()
  }

  return (
    <form className="form quick-round" onSubmit={add}>
      <div className="mode-switch" role="group" aria-label="Round type">
        <button type="button" aria-pressed={mode === 'text'} onClick={() => pick('text')}>
          Text round
        </button>
        <button type="button" aria-pressed={mode === 'cam'} onClick={() => pick('cam')}>
          Camera round
        </button>
      </div>
      <p className="hint">
        {mode === 'text'
          ? 'Players type an answer. The most common answer becomes the poison; you pick it at the reveal.'
          : 'Players hold an item up on camera AND type what it is. Leave the poison item empty and the most common typed item becomes the poison (you pick it at the reveal, like text). Or type the poison item yourself; several with commas: Hat, Cap.'}
      </p>
      <label htmlFor="quick-level">Level</label>
      <select id="quick-level" value={level} onChange={(e) => setLevel(e.target.value as Level | '')}>
        <option value="narrow">Narrow: few likely answers, more players go out</option>
        <option value="medium">Medium</option>
        <option value="broad">Broad: many answers, fewer players go out</option>
        <option value="">No level</option>
      </select>
      <label htmlFor="quick-category">Category</label>
      <input
        id="quick-category"
        ref={categoryRef}
        maxLength={80}
        autoComplete="off"
        list={suggestions.length ? 'quick-suggestions' : undefined}
        placeholder={mode === 'text' ? 'e.g. Fruit' : 'e.g. Musical instrument'}
        value={category}
        onChange={(e) => {
          setCategory(e.target.value)
          setAdded(null)
          // a ready-made camera category brings its poison item along
          const hit = mode === 'cam' ? suggestions.find((p) => p.category === e.target.value) : undefined
          if (hit?.poison) setPoison(hit.poison)
        }}
      />
      {suggestions.length > 0 && (
        <>
          <datalist id="quick-suggestions">
            {suggestions.map((p) => (
              <option key={p.category} value={p.category} />
            ))}
          </datalist>
          <p className="hint">
            Start typing or press ↓ in the box to pick from <span className="tabular">{suggestions.length}</span> ready-made
            {level ? ` ${LEVEL_LABEL[level].toLowerCase()}` : ''} categories, or type your own.
          </p>
        </>
      )}
      {mode === 'cam' && (
        <>
          <label htmlFor="quick-poison">Poison item(s), optional (empty = players decide)</label>
          <input
            id="quick-poison"
            maxLength={80}
            autoComplete="off"
            placeholder="e.g. Hat, Cap"
            value={poison}
            onChange={(e) => setPoison(e.target.value)}
          />
        </>
      )}
      <div className="row">
        <button type="submit" className="primary" disabled={busy || !ready}>
          {busy ? 'Adding…' : 'Add round'}
        </button>
        {added && (
          <span role="status" className="added-note">
            {added}
          </span>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

/** Many rounds at once, pasted one per line (from a sheet works too). */
function BulkRounds({ gameId, onChange }: { gameId: string; onChange: () => void }) {
  const { busy, error, setError, run } = useAction()
  const [text, setText] = useState('')
  const [progress, setProgress] = useState<string | null>(null)
  const [level, setLevel] = useState<Level | ''>('')
  const parsed = useMemo(() => parseRounds(text, level || null), [text, level])

  async function add() {
    setError(null)
    let done = 0
    for (const r of parsed.rounds) {
      setProgress(`Adding ${done + 1} of ${parsed.rounds.length}…`)
      const ok = await run('create_round', {
        p_game_id: gameId,
        ...roundKindArgs(r.mode, r.poison || null),
        p_category: r.category,
        p_aliases: r.aliases,
        p_level: r.level,
      })
      if (!ok) break
      done++
    }
    setProgress(done ? `Added ${done} round${done === 1 ? '' : 's'}.` : null)
    if (done === parsed.rounds.length) setText('')
    onChange()
  }

  return (
    <div id="bulk-rounds" className="bulk-rounds">
      <label htmlFor="round-paste">
        One round per line. Text round: <code>text | category</code> (the most common answer becomes the poison;
        you pick it at the reveal). Camera round: <code>cam | category</code> (players type what they show) or <code>cam | category | poison item</code>. Put a level first to
        group it: <code>narrow | text | A planet</code>. You can paste straight from a sheet.
      </label>
      <div className="row">
        <label htmlFor="bulk-level">Level for lines without one</label>
        <select id="bulk-level" value={level} onChange={(e) => setLevel(e.target.value as Level | '')}>
          <option value="">No level</option>
          {LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <textarea
        id="round-paste"
        rows={5}
        spellCheck={false}
        placeholder={'text | Fruit\ntext | NU-L Office\ncam | Musical instrument | Guitar'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {parsed.errors.length > 0 && (
        <ul className="error">
          {parsed.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy || parsed.rounds.length === 0 || parsed.errors.length > 0}
          onClick={add}
        >
          {parsed.rounds.length ? `Add ${parsed.rounds.length} round${parsed.rounds.length === 1 ? '' : 's'}` : 'Add rounds'}
        </button>
        {progress && <span role="status">{progress}</span>}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** Cam rounds: the player list is at the bottom of the page; jump straight to its search box. */
function JumpToRoster() {
  return (
    <button
      type="button"
      className="small"
      onClick={() => {
        const search = document.getElementById('roster-search') as HTMLInputElement | null
        search?.scrollIntoView({ block: 'center' })
        search?.focus({ preventScroll: true })
        search?.select() // type the next name straight away
      }}
    >
      Find players to mark out
    </button>
  )
}
