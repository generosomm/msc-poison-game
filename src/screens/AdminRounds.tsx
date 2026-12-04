import { useMemo, useState } from 'react'
import { ConfirmButton } from '../components/ConfirmButton'
import { formatCountdown, useServerNow } from '../lib/clock'
import { useAnswers } from '../lib/live'
import { parseRounds } from '../lib/rounds'
import type { Answer, Game, Player, Round, RoundWithSecret } from '../lib/types'
import { useAction } from '../lib/useAction'

const SECONDS = [10, 15, 20, 30, 45, 60, 90, 120]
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
  const nextDraft = rounds.find((r) => r.status === 'draft') ?? null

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
          <NextRound round={nextDraft} hasRounds={rounds.length > 0} onChange={reload} />
        </>
      )}
      <RoundList rounds={rounds} currentId={game.current_round_id} onChange={reload} />
      <AddRounds gameId={game.id} onChange={reload} />
    </>
  )
}

function poisonLabel(r: RoundWithSecret) {
  const s = r.round_secrets
  if (!s) return '(hidden)'
  return s.poison
}

function NextRound({
  round,
  hasRounds,
  onChange,
}: {
  round: RoundWithSecret | null
  hasRounds: boolean
  onChange: () => void
}) {
  const { busy, error, run } = useAction()
  const [seconds, setSeconds] = useState(20)
  if (!round) {
    return (
      <fieldset className="group">
        <legend>Next round</legend>
        <p className="empty">
          {hasRounds ? 'All rounds are done. Add more below, or end the game.' : 'No rounds yet. Paste them below.'}
        </p>
      </fieldset>
    )
  }
  async function start() {
    if (await run('start_round', { p_round_id: round!.id, p_seconds: seconds })) onChange()
  }
  return (
    <fieldset className="group next-round">
      <legend>Next round</legend>
      <p className="round-title">
        Round {round.number} · <span className={`mode mode-${round.mode}`}>{round.mode === 'cam' ? 'Cam' : 'Text'}</span>{' '}
        · <strong>{round.category}</strong>
      </p>
      <p className="secret">
        Poison: <strong>{poisonLabel(round)}</strong>
      </p>
      <div className="row">
        <label htmlFor="round-seconds">Timer</label>
        <select id="round-seconds" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>
          {SECONDS.map((s) => (
            <option key={s} value={s}>
              {s} seconds
            </option>
          ))}
        </select>
        <button type="button" className="primary" disabled={busy} onClick={start}>
          {busy ? 'Starting…' : `Start round ${round.number}`}
        </button>
      </div>
      <p className="hint">Starting locks the lobby. Players see the category and the timer right away.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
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

  async function closeEarly() {
    if (await run('close_round', { p_round_id: round.id })) onChange()
  }
  async function reveal() {
    if (await run('reveal_round', { p_round_id: round.id })) onChange()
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
              {answers.length} / {alive}
            </dd>
          </div>
        )}
      </dl>
      {round.mode === 'cam' && (
        <p className="hint">
          Players show their answer on camera. Reveal when the timer ends, then mark everyone showing the poison as
          Out in the player list.
        </p>
      )}
      <div className="row">
        {!timerDone && (
          <button type="button" disabled={busy} onClick={closeEarly}>
            Close answers early
          </button>
        )}
        <button type="button" className="primary" disabled={busy || !canReveal} onClick={reveal}>
          {busy ? 'Revealing…' : canReveal ? 'Reveal the poison' : 'Reveal (after the timer)'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {round.mode === 'text' && (
        <>
          <AnswerReview round={round} answers={answers} players={players} onChange={reloadAnswers} />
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
  answers,
  players,
  onChange,
}: {
  round: RoundWithSecret
  answers: Answer[]
  players: Player[]
  onChange: () => void
}) {
  const { busy, error, run } = useAction()
  const groups = useMemo(() => groupAnswers(answers, round.round_secrets?.poison_keys ?? []), [answers, round])
  const outIds = useMemo(() => new Set(players.filter((p) => p.status === 'eliminated').map((p) => p.id)), [players])
  const isOut = (g: Group) => answers.filter((a) => a.normalized === g.normalized).every((a) => outIds.has(a.player_id))
  const poisonCount = groups.filter((g) => g.flag === 'poison').reduce((n, g) => n + g.count, 0)

  async function eliminateGroup(g: Group) {
    if ((await run('eliminate_answer_group', { p_round_id: round.id, p_normalized: g.normalized })) !== undefined) onChange()
  }

  return (
    <div className="answer-review">
      <p>
        <strong>Answers</strong> ({groups.length} different, updates every 2 s).{' '}
        {poisonCount > 0 && (
          <span className="status out">
            {poisonCount} will be out on reveal
          </span>
        )}
      </p>
      <p className="hint">
        "Poison" groups are eliminated by the reveal. "Check" means the answer contains the poison word but is not an
        exact match: eliminate it by hand if it should count. Use "Out: troll" for joke or rude answers.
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
                <th scope="col">Answer</th>
                <th scope="col">Count</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <tr key={g.normalized} className={g.flag ? `flag-${g.flag}` : undefined}>
                  <td>
                    {g.sample}
                    {g.flag === 'poison' && <span className="status out">Poison</span>}
                    {g.flag === 'check' && <span className="status waiting">Check</span>}
                  </td>
                  <td className="tabular">{g.count}</td>
                  <td>
                    {g.flag !== 'poison' && isOut(g) ? (
                      <span className="status out">Out</span>
                    ) : g.flag !== 'poison' && (
                      <ConfirmButton
                        className="small"
                        disabled={busy}
                        confirmLabel={`Eliminate ${g.count}?`}
                        onConfirm={() => eliminateGroup(g)}
                      >
                        {g.flag === 'check' ? 'Out: counts as poison' : 'Out: troll'}
                      </ConfirmButton>
                    )}
                  </td>
                </tr>
              ))}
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
        The poison was <strong>{round.revealed_answer}</strong>. Out this round:{' '}
        <strong className="tabular">{out}</strong>. Still alive: <strong className="tabular">{alive}</strong>.
      </p>
      {round.mode === 'cam' && (
        <p className="hint">Mark everyone who showed the poison as Out in the player list below.</p>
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
        p_poison: r.poison,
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
    <fieldset className="group">
      <legend>Add rounds</legend>
      <label htmlFor="round-paste">
        One round per line: <code>text | category | poison | other spellings; separated; by semicolons</code>. Use{' '}
        <code>cam</code> instead of <code>text</code> for a camera round. You can paste straight from a sheet.
      </label>
      <textarea
        id="round-paste"
        rows={5}
        spellCheck={false}
        placeholder={'text | NU-L Office | SDAO | student development and activities office\ncam | Musical instrument | Guitar'}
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
    </fieldset>
  )
}
