import { useEffect, useMemo, useState } from 'react'
import { XpWindow } from '../components/XpWindow'
import { downloadCsv } from '../lib/csv'
import { friendlyError } from '../lib/errors'
import {
  awardLeaders,
  buildReport,
  loadPastGames,
  loadReport,
  OUT_REASON,
  type PastGame,
  type Report,
  reportCsvRows,
} from '../lib/report'

const when = (iso: string | number) =>
  new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

const minutes = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** Finished games, newest first. Loads only when an officer opens it, so it never slows the live controls. */
export function PastGames({ onOpen }: { onOpen: (gameId: string) => void }) {
  const [open, setOpen] = useState(false)
  const [games, setGames] = useState<PastGame[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let live = true
    loadPastGames()
      .then((list) => live && setGames(list))
      .catch((e) => live && setError(friendlyError(e)))
    return () => {
      live = false
    }
  }, [open])

  return (
    <details className="how-to past-games" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Past games and reports</summary>
      <div className="past-games-body">
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : !games ? (
          <p role="status">Loading past games…</p>
        ) : games.length === 0 ? (
          <p className="empty">No finished games yet. A game shows here once you end it.</p>
        ) : (
          <div className="listview">
            <table className="past-list">
              <thead>
                <tr>
                  <th scope="col">Game</th>
                  <th scope="col">Played</th>
                  <th scope="col">Players</th>
                  <th scope="col">Rounds</th>
                  <th scope="col">Winners</th>
                </tr>
              </thead>
              <tbody>
                {games.map(({ game, players, rounds, winners }) => (
                  <tr key={game.id} className="clickable" onClick={() => onOpen(game.id)}>
                    <td>
                      <button type="button" className="link-button" onClick={() => onOpen(game.id)}>
                        {game.title}
                      </button>
                    </td>
                    <td>{when(game.created_at)}</td>
                    <td className="tabular">{players}</td>
                    <td className="tabular">{rounds}</td>
                    <td className="tabular">{winners}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  )
}

/** One finished game, loaded once. */
export function GameReport({ gameId, onBack, liveGame }: { gameId: string; onBack: () => void; liveGame: boolean }) {
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    loadReport(gameId)
      .then((raw) => live && setReport(buildReport(raw)))
      .catch((e) => live && setError(friendlyError(e)))
    return () => {
      live = false
    }
  }, [gameId])

  if (!report) {
    return (
      <XpWindow title="Game report" wide>
        <BackBar onBack={onBack} liveGame={liveGame} />
        {error ? (
          <p className="error" role="alert">
            Could not load this game: {error}
          </p>
        ) : (
          <p role="status">Loading the report…</p>
        )}
      </XpWindow>
    )
  }
  return <ReportView report={report} onBack={onBack} liveGame={liveGame} />
}

function BackBar({ onBack, liveGame }: { onBack: () => void; liveGame: boolean }) {
  return (
    <div className="panel-head">
      <button type="button" onClick={onBack}>
        Back to control panel
      </button>
      {liveGame && <p className="notice-closed">A game is running. Its controls are one click away.</p>}
    </div>
  )
}

export function ReportView({ report, onBack, liveGame }: { report: Report; onBack: () => void; liveGame: boolean }) {
  const { game, rounds, winners } = report
  const played = rounds.filter((r) => r.revealed).length
  const length = report.startedAt && report.endedAt ? report.endedAt - report.startedAt : null

  return (
    <XpWindow title={`Game report: ${game.title}`} wide>
      <BackBar onBack={onBack} liveGame={liveGame} />

      <fieldset className="group">
        <legend>Summary</legend>
        <p className="report-date">
          Played {when(game.created_at)}
          {length !== null && length > 0 && <> · about {minutes(length)} from round 1 to the end</>}
        </p>
        <dl className="stats">
          <div>
            <dt>Players</dt>
            <dd className="tabular">{report.players.length}</dd>
          </div>
          <div>
            <dt>Rounds played</dt>
            <dd className="tabular">{played}</dd>
          </div>
          <div>
            <dt>Winners</dt>
            <dd className="tabular">{winners.length}</dd>
          </div>
          <div>
            <dt>Answers sent</dt>
            <dd className="tabular">{report.totalAnswers}</dd>
          </div>
        </dl>
        <div className="winners-box">
          <p>
            <strong>
              {winners.length === 0
                ? 'No winners: everyone was eliminated.'
                : `Final result: ${winners.length} ${winners.length === 1 ? 'winner' : 'winners'}`}
            </strong>
          </p>
          {winners.length > 0 && (
            <ul>
              {winners.map((p) => (
                <li key={p.id}>{p.full_name}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="row">
          <button type="button" onClick={() => downloadCsv(reportCsvRows(report), game.title, 'report')}>
            Export full report (CSV)
          </button>
          <span className="hint">One row per player: result, the round they went out, and every answer.</span>
        </div>
      </fieldset>

      <Awards report={report} />

      {rounds.length > 0 && <SurvivalChart report={report} />}

      <fieldset className="group">
        <legend>Round by round</legend>
        {rounds.length === 0 ? (
          <p className="empty">No rounds were played in this game.</p>
        ) : (
          rounds.map((s) => <RoundDetails key={s.round.id} summary={s} />)
        )}
      </fieldset>

      <PlayerResults report={report} />
    </XpWindow>
  )
}

/** Certificate picks: two counted awards, plus every one-of-a-kind answer for choosing the wittiest. */
function Awards({ report }: { report: Report }) {
  const [winnersOnly, setWinnersOnly] = useState(false)
  if (report.oneOfAKind.length === 0 && !report.players.some((r) => r.awards.crowd > 0)) {
    return (
      <fieldset className="group">
        <legend>Awards</legend>
        <p className="empty">No awards yet: they come from revealed text rounds with at least 3 answers.</p>
      </fieldset>
    )
  }
  const oneOfAKind = report.oneOfAKind
    .map((g) => ({ ...g, entries: winnersOnly ? g.entries.filter((e) => e.player.status === 'alive') : g.entries }))
    .filter((g) => g.entries.length > 0)
  const total = oneOfAKind.reduce((n, g) => n + g.entries.length, 0)
  // each player's one-of-a-kind answers, shown under Most unique so typos (bananna) are easy to spot
  const uniqueBy = new Map<string, string[]>()
  for (const g of report.oneOfAKind) for (const e of g.entries) uniqueBy.set(e.player.id, [...(uniqueBy.get(e.player.id) ?? []), e.raw])
  return (
    <fieldset className="group awards">
      <legend>Awards</legend>
      <p className="hint">
        For certificates. Counted from revealed text rounds; answers from players ruled out as trolls do not count.
      </p>
      <label className="check">
        <input type="checkbox" checked={winnersOnly} onChange={(e) => setWinnersOnly(e.target.checked)} /> Winners only
      </label>
      <div className="award-grid">
        <AwardList
          title="Most unique answers"
          about="Rounds where nobody else gave the same answer. Typos count too, so check their answers before awarding."
          leaders={awardLeaders(report.players, 'unique', winnersOnly)}
          award="unique"
          answers={uniqueBy}
        />
        <AwardList
          title="Crowd reader"
          about="Rounds where their answer was in the biggest group that was not the poison: close to the crowd, but safe."
          leaders={awardLeaders(report.players, 'crowd', winnersOnly)}
          award="crowd"
        />
      </div>
      <details className="how-to one-of-a-kind">
        <summary>
          Wittiest answer: pick from the one-of-a-kind answers (<span className="tabular">{total}</span>)
        </summary>
        {oneOfAKind.length === 0 ? (
          <p className="hint">None{winnersOnly ? ' from winners' : ''}.</p>
        ) : (
          oneOfAKind.map((g) => (
            <div key={g.round.id} className="one-of-a-kind-round">
              <p className="out-heading">
                Round {g.round.number} · {g.round.category}
              </p>
              <ul>
                {g.entries.map((e) => (
                  <li key={e.player.id}>
                    <strong>{e.raw}</strong> <span className="hint">· {e.player.full_name}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </details>
      <p className="hint">The full report CSV has these counts as columns for every player.</p>
    </fieldset>
  )
}

function AwardList({
  title,
  about,
  leaders,
  award,
  answers,
}: {
  title: string
  about: string
  leaders: Report['players']
  award: 'unique' | 'crowd'
  /** Optional: the answers behind each leader's count. */
  answers?: Map<string, string[]>
}) {
  return (
    <section className="award">
      <h3>{title}</h3>
      <p className="hint">{about}</p>
      {leaders.length === 0 ? (
        <p className="hint">Nobody yet.</p>
      ) : (
        <ol>
          {leaders.map((r) => (
            <li key={r.player.id}>
              <strong>{r.player.full_name}</strong>
              {r.winner && <span className="status alive">Winner</span>}{' '}
              <span className="award-count">
                <span className="tabular">
                  {r.awards[award]} of {r.awards.answered}
                </span>{' '}
                <span className="hint">rounds</span>
              </span>
              {answers?.get(r.player.id) && <span className="award-answers">{answers.get(r.player.id)!.join(', ')}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

/** Players left after each round, as bars. */
function SurvivalChart({ report }: { report: Report }) {
  const max = Math.max(report.startPlayers, 1)
  const steps = [
    { label: 'Start', left: report.startPlayers },
    // a round the game ended in before its reveal counts only if someone went out in it
    ...report.rounds
      .filter((s) => s.revealed || s.out.length > 0)
      .map((s) => ({ label: `Round ${s.round.number}`, left: s.aliveAfter })),
  ]
  return (
    <fieldset className="group">
      <legend>Players left after each round</legend>
      <ol className="survival">
        {steps.map((s) => (
          <li key={s.label}>
            <span className="survival-label">{s.label}</span>
            <span className="survival-track">
              <span className="survival-bar" style={{ width: `${(s.left / max) * 100}%` }} />
            </span>
            <span className="survival-count tabular">{s.left}</span>
          </li>
        ))}
      </ol>
      {report.outBeforeRounds > 0 && (
        <p className="hint">
          {report.outBeforeRounds} {report.outBeforeRounds === 1 ? 'player was' : 'players were'} taken out by an
          officer before round 1 and {report.outBeforeRounds === 1 ? 'is' : 'are'} not counted at the start.
        </p>
      )}
    </fieldset>
  )
}

function RoundDetails({ summary: s }: { summary: Report['rounds'][number] }) {
  const { round } = s
  const top = s.groups.slice(0, 10)
  return (
    <details className="how-to round-report">
      <summary>
        <span>
          Round {round.number} · {round.sudden_death ? 'Sudden death' : round.on_cam ? 'Camera (typed)' : round.mode === 'cam' ? 'Camera' : 'Text'} · {round.category}
        </span>
        <span className="round-meta">
          {s.revealed ? `${s.out.length} out · ${s.aliveAfter} left` : 'not revealed'}
        </span>
      </summary>
      <div className="round-report-body">
        <p>
          {round.sudden_death ? (
            <strong>{s.revealed ? 'Sudden death: the fastest answer won' : 'Sudden death, not revealed'}</strong>
          ) : (
            <>
              Poison:{' '}
              <strong>
                {!s.revealed ? 'not revealed (the game ended during this round)' : (round.revealed_answer ?? 'none picked')}
              </strong>
            </>
          )}
          {' · '}
          <span className="tabular">{s.aliveBefore}</span> playing,{' '}
          {round.mode === 'text' && (
            <>
              <span className="tabular">{s.answered}</span> answered,{' '}
            </>
          )}
          <span className="tabular">{s.out.length}</span> out, <span className="tabular">{s.aliveAfter}</span> left.
        </p>
        {round.mode === 'text' && top.length > 0 && (
          <div className="listview">
            <table>
              <thead>
                <tr>
                  <th scope="col">Answer</th>
                  <th scope="col">Players</th>
                </tr>
              </thead>
              <tbody>
                {top.map((g) => (
                  <tr key={g.raw} className={g.poison ? 'flag-poison' : undefined}>
                    <td>
                      {g.raw} {g.poison && <span className="status out">Poison</span>}
                    </td>
                    <td className="tabular">{g.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {s.groups.length > top.length && (
          <p className="hint">
            And {s.groups.length - top.length} more different answers (all of them are in the CSV export).
          </p>
        )}
        {s.out.length > 0 && (
          <>
            <p className="out-heading">Out this round</p>
            <ul className="out-list">
              {s.out.map((p) => (
                <li key={p.id}>
                  {p.full_name}
                  {p.eliminated_reason && p.eliminated_reason !== 'poison' && (
                    <span className="hint"> ({OUT_REASON[p.eliminated_reason]})</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        {s.revealed && (
          <details className="still-in">
            <summary>
              Still in after this round (<span className="tabular">{s.stillIn.length}</span>)
            </summary>
            {s.stillIn.length === 0 ? (
              <p className="hint">Nobody: everyone was out after this round.</p>
            ) : (
              <ul className="out-list">
                {s.stillIn.map((p) => (
                  <li key={p.id}>{p.full_name}</li>
                ))}
              </ul>
            )}
          </details>
        )}
      </div>
    </details>
  )
}

function PlayerResults({ report }: { report: Report }) {
  const [query, setQuery] = useState('')
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? report.players.filter((r) => r.player.full_name.toLowerCase().includes(q)) : report.players
  }, [query, report.players])
  return (
    <fieldset className="group">
      <legend>
        Every player (<span className="tabular">{report.players.length}</span>)
      </legend>
      <div className="row">
        <label htmlFor="report-search" className="visually-hidden">
          Search players
        </label>
        <input
          id="report-search"
          type="search"
          placeholder="Search name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="listview">
        {shown.length === 0 ? (
          <p className="empty">{report.players.length === 0 ? 'Nobody joined this game.' : `No player matches “${query}”.`}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Result</th>
                <th scope="col">Survived</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.player.id}>
                  <td>{r.player.full_name}</td>
                  <td>{r.winner ? <span className="status alive">Winner</span> : r.result}</td>
                  <td className="tabular">
                    {r.survived} {r.survived === 1 ? 'round' : 'rounds'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="hint">Players an officer removed with Remove are not in the report.</p>
    </fieldset>
  )
}
