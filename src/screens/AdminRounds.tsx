import { type FormEvent, useMemo, useRef, useState } from 'react'
import { ConfirmButton } from '../components/ConfirmButton'
import { formatCountdown, useServerNow } from '../lib/clock'
import { useAnswers } from '../lib/live'
import { parseRounds } from '../lib/rounds'
import type { Answer, Game, Player, Round, RoundWithSecret } from '../lib/types'
import { useAction } from '../lib/useAction'

const SECONDS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 300, 600]
const MAX_SECONDS = 600 // the server accepts 5 to 600 seconds
const GRACE_MS = 2000 // same grace the server gives late answers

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
      {running ? (
        <RunningRound round={running} players={players} onChange={reload} />
      ) : (
        <>
          {current?.status === 'revealed' && <RevealedRound round={current} players={players} onChange={reload} />}
          <NextRound
            drafts={drafts}
            hasRounds={rounds.length > 0}
            onChange={reload}
            pace={lastRevealed ? { number: lastRevealed.number, out: lastOut, before: alive + lastOut } : null}
            alive={alive}
            target={target}
          />
        </>
      )}
      <RoundList rounds={rounds} currentId={game.current_round_id} onChange={reload} />
      <AddRounds gameId={game.id} onChange={reload} />
    </>
  )
}

function poisonLabel(r: RoundWithSecret) {
  const s = r.round_secrets
  if (!s) return r.mode === 'text' ? 'the most common answer (you pick it at the reveal)' : '(hidden)'
  return s.poison
}

function NextRound({
  drafts,
  hasRounds,
  onChange,
  pace,
  alive,
  target,
}: {
  drafts: RoundWithSecret[]
  hasRounds: boolean
  onChange: () => void
  pace: { number: number; out: number; before: number } | null
  alive: number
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
    if (timerOk && (await run('start_round', { p_round_id: round!.id, p_seconds: timer }))) onChange()
  }
  return (
    <fieldset className="group next-round">
      <legend>Next round</legend>
      {pace && <PaceNote pace={pace} alive={alive} target={target} />}
      {drafts.length > 1 && (
        <div className="row">
          <label htmlFor="next-pick">Play next</label>
          <select id="next-pick" value={round.id} onChange={(e) => setPickedId(e.target.value)}>
            {drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.number}. {d.mode === 'cam' ? 'Cam' : 'Text'}: {d.category}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="round-title">
        Round {round.number} · <span className={`mode mode-${round.mode}`}>{round.mode === 'cam' ? 'Cam' : 'Text'}</span>{' '}
        · <strong>{round.category}</strong>
      </p>
      <p className="secret">
        Poison: <strong>{poisonLabel(round)}</strong>
      </p>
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
          {busy ? 'Starting…' : `Start round ${round.number}`}
        </button>
      </div>
      <p className="hint">
        Starting locks the lobby. Players see the category and the timer right away.
        {drafts.length > 1 && ' Pick any queued round above: a broad category if too many are going out, a narrow one if nobody is.'}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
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
    toGo !== null && toGo <= 0
      ? null
      : share < 0.1
        ? 'Few went out: try a narrower category (only a few likely answers, like a number from 1 to 10).'
        : share > 0.5
          ? 'Many went out: try a broader category so the game lasts.'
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
  const canReveal = round.status === 'closed' || now >= endsAt + GRACE_MS
  const alive = players.filter((p) => p.status === 'alive').length

  // Crowd poison (S06): the groups that count as the poison. Until an officer
  // touches a checkbox it follows the answers live: the most common group(s),
  // or the preset poison spellings if this round has one.
  const secret = round.round_secrets
  const groups = useMemo(() => groupAnswers(answers, secret?.poison_keys ?? []), [answers, secret])
  const outIds = useMemo(() => new Set(players.filter((p) => p.status === 'eliminated').map((p) => p.id)), [players])
  // answers from players still in (a troll taken out mid-round no longer counts)
  const aliveAnswered = answers.filter((a) => !outIds.has(a.player_id)).length
  const everyoneIn = round.mode === 'text' && !timerDone && alive > 0 && aliveAnswered >= alive
  const liveGroups = useMemo(
    () => groups.filter((g) => !answers.filter((a) => a.normalized === g.normalized).every((a) => outIds.has(a.player_id))),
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

  async function closeEarly() {
    if (await run('close_round', { p_round_id: round.id })) onChange()
  }
  async function reveal() {
    const args = round.mode === 'text' ? { p_round_id: round.id, p_poison_keys: [...picked] } : { p_round_id: round.id }
    if (await run('reveal_round', args)) onChange()
  }

  return (
    <fieldset className="group running-round">
      <legend>
        Round {round.number} is {timerDone ? 'waiting for the reveal' : 'running'}
      </legend>
      <p className="round-title">
        <span className={`mode mode-${round.mode}`}>{round.mode === 'cam' ? 'Cam' : 'Text'}</span> ·{' '}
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
      <div className="row">
        {!timerDone && (
          <button type="button" className={everyoneIn ? 'primary' : undefined} disabled={busy} onClick={closeEarly}>
            {everyoneIn ? 'Close answers now' : 'Close answers early'}
          </button>
        )}
        <button type="button" className="primary" disabled={busy || !canReveal} onClick={reveal}>
          {busy
            ? 'Revealing…'
            : !canReveal
              ? 'Reveal (after the timer)'
              : round.mode === 'text' && picked.size === 0
                ? 'Reveal (no poison this round)'
                : 'Reveal the poison'}
        </button>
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
            onChange={reloadAnswers}
          />
          <PlayerAnswers round={round} answers={answers} players={players} />
        </>
      )}
    </fieldset>
  )
}

type Group = { normalized: string; sample: string; count: number; flag: 'poison' | 'check' | null }

/** Rough English singular per word ("mangoes" -> "mango", "dogs" -> "dog") for the Check flag. */
const singular = (text: string) =>
  text
    .split(' ')
    .map((w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w))
    .join(' ')

function groupAnswers(answers: Answer[], keys: string[]): Group[] {
  const byKey = new Map<string, Answer[]>()
  for (const a of answers) byKey.set(a.normalized, [...(byKey.get(a.normalized) ?? []), a])
  const groups: Group[] = []
  for (const [normalized, list] of byKey) {
    const raws = new Map<string, number>()
    for (const a of list) raws.set(a.raw, (raws.get(a.raw) ?? 0) + 1)
    const sample = [...raws.entries()].sort((x, y) => y[1] - x[1])[0][0]
    const padded = ` ${normalized} `
    const flag = keys.includes(normalized)
      ? 'poison'
      : keys.some(
            (k) =>
              padded.includes(` ${k} `) || ` ${k} `.includes(padded) || singular(normalized) === singular(k),
          )
        ? 'check'
        : null
    groups.push({ normalized, sample, count: list.length, flag })
  }
  return groups.sort((a, b) => b.count - a.count || a.normalized.localeCompare(b.normalized))
}

function AnswerReview({
  round,
  groups,
  live,
  picked,
  pickedCount,
  onToggle,
  onChange,
}: {
  round: RoundWithSecret
  groups: Group[]
  live: Group[]
  picked: Set<string>
  pickedCount: number
  onToggle: (key: string) => void
  onChange: () => void
}) {
  const { busy, error, run } = useAction()
  const liveKeys = new Set(live.map((g) => g.normalized))
  const pickedNames = live.filter((g) => picked.has(g.normalized)).map((g) => g.sample)

  async function eliminateGroup(g: Group) {
    if ((await run('eliminate_answer_group', { p_round_id: round.id, p_normalized: g.normalized })) !== undefined) onChange()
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
        1. <strong>Out: troll</strong> for joke, rude or off-category answers. 2. Tick <strong>Poison</strong> on the most
        common answer (ticked for you; a tie ticks both). Tick its other spellings too, like mango + mangga + manggo, so
        they count as one. 3. Reveal.
      </p>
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
                <th scope="col">Poison</th>
                <th scope="col">Answer</th>
                <th scope="col">Count</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => {
                const isLive = liveKeys.has(g.normalized)
                const isPicked = picked.has(g.normalized)
                return (
                  <tr key={g.normalized} className={isPicked ? 'flag-poison' : g.flag === 'check' ? 'flag-check' : undefined}>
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
                  </tr>
                )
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

  async function undo() {
    if ((await run('undo_round', { p_round_id: round.id })) !== undefined) onChange()
  }

  return (
    <fieldset className="group">
      <legend>Round {round.number} revealed</legend>
      <p>
        The poison was <strong>{round.revealed_answer ?? 'none (no answer picked)'}</strong>. Out this round:{' '}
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
                <td>{r.mode === 'cam' ? 'Cam' : 'Text'}</td>
                <td>{r.category}</td>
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

function AddRounds({ gameId, onChange }: { gameId: string; onChange: () => void }) {
  const [bulk, setBulk] = useState(false)
  return (
    <fieldset className="group">
      <legend>Add rounds</legend>
      <QuickRound gameId={gameId} onChange={onChange} />
      <div className="row bulk-toggle">
        <button type="button" className="small" aria-expanded={bulk} aria-controls="bulk-rounds" onClick={() => setBulk(!bulk)}>
          {bulk ? 'Hide bulk add' : 'Bulk add (paste many rounds)'}
        </button>
      </div>
      {bulk && <BulkRounds gameId={gameId} onChange={onChange} />}
    </fieldset>
  )
}

/** One round at a time: pick the type, type the category, press Enter. The type stays for the next one. */
function QuickRound({ gameId, onChange }: { gameId: string; onChange: () => void }) {
  const { busy, error, setError, run } = useAction()
  const [mode, setMode] = useState<'text' | 'cam'>('text')
  const [category, setCategory] = useState('')
  const [poison, setPoison] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const categoryRef = useRef<HTMLInputElement>(null)
  const ready = category.trim() !== '' && (mode === 'text' || poison.trim() !== '')

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!ready || busy) return
    setError(null)
    const ok = await run('create_round', {
      p_game_id: gameId,
      p_mode: mode,
      p_category: category.trim(),
      p_poison: mode === 'cam' ? poison.trim() : null,
      p_aliases: [],
    })
    if (!ok) return
    setAdded(`Added: ${mode === 'cam' ? 'Camera' : 'Text'} round, ${category.trim()}.`)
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
          : 'Players show an item on camera. Anyone showing the poison item is out.'}
      </p>
      <label htmlFor="quick-category">Category</label>
      <input
        id="quick-category"
        ref={categoryRef}
        maxLength={80}
        autoComplete="off"
        placeholder={mode === 'text' ? 'e.g. Fruit' : 'e.g. Musical instrument'}
        value={category}
        onChange={(e) => {
          setCategory(e.target.value)
          setAdded(null)
        }}
      />
      {mode === 'cam' && (
        <>
          <label htmlFor="quick-poison">Poison item (players showing this are out)</label>
          <input
            id="quick-poison"
            maxLength={80}
            autoComplete="off"
            placeholder="e.g. Guitar"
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
  const parsed = useMemo(() => parseRounds(text), [text])

  async function add() {
    setError(null)
    let done = 0
    for (const r of parsed.rounds) {
      setProgress(`Adding ${done + 1} of ${parsed.rounds.length}…`)
      const ok = await run('create_round', {
        p_game_id: gameId,
        p_mode: r.mode,
        p_category: r.category,
        p_poison: r.poison || null,
        p_aliases: r.aliases,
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
        you pick it at the reveal). Camera round: <code>cam | category | poison item</code>. You can paste straight
        from a sheet.
      </label>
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
