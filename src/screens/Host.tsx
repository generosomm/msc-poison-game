import QRCode from 'qrcode'
import { useEffect, useRef, useState } from 'react'
import { Confetti } from '../components/Confetti'
import { XpWindow } from '../components/XpWindow'
import { formatCountdown, useServerNow } from '../lib/clock'
import { camCheckLeft } from '../lib/rounds'
import { Icon } from '../components/Icon'
import { setMusic, setSoundEffects, sfx, useLobbyMusic, useSoundPrefs } from '../lib/sound'
import { useCurrentRound, useLatestGame, useRoster, useRoundResults } from '../lib/live'
import type { Answer, Game, Player, Round, RoundResults } from '../lib/types'
import { supabase } from '../lib/supabase'
import { useOfficer, useSession } from '../lib/session'

// Screen-shared in Teams. Never query round_secrets here: the host is an
// officer, so the database would allow it, but everyone sees this screen.
export function Host() {
  const { session, ready } = useSession()
  const officer = useOfficer(session)

  if (!ready || officer === 'checking') {
    return (
      <XpWindow title="Host Screen">
        <p role="status">Loading…</p>
      </XpWindow>
    )
  }
  if (officer !== 'yes') {
    return (
      <XpWindow title="Host Screen">
        <p>
          The host screen is for officers. <a href="/admin">Sign in on the officer page</a> in this browser, then
          come back here.
        </p>
      </XpWindow>
    )
  }
  return (
    <>
      <HostStage />
      <HostTaskbar />
    </>
  )
}

/**
 * XP-style taskbar along the bottom of the shared screen: start pill, sound and
 * music switches, clock. In Teams, share with "Include computer sound" on.
 */
export function HostTaskbar() {
  const now = useServerNow(1000)
  const { sfx: sound, music } = useSoundPrefs()
  return (
    <footer className="taskbar">
      <span className="start-pill">MSC Poison Game</span>
      <span className="tray">
        <button
          type="button"
          className="tray-button"
          aria-pressed={sound}
          onClick={() => {
            setSoundEffects(!sound)
            if (!sound) window.setTimeout(sfx.start, 60)
          }}
          title={sound ? 'Mute sound effects' : 'Turn on sound effects'}
        >
          <Icon name={sound ? 'speaker' : 'muted'} size={16} />
          {sound ? 'Sound on' : 'Sound off'}
        </button>
        <button
          type="button"
          className="tray-button"
          aria-pressed={music}
          onClick={() => setMusic(!music)}
          title={music ? 'Stop the lobby music' : 'Play music while players join'}
        >
          <Icon name="music" size={16} />
          {music ? 'Music on' : 'Music off'}
        </button>
        <time className="tabular">
          {new Date(now).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}
        </time>
      </span>
    </footer>
  )
}

const joinUrl = `${window.location.origin}/`

function useQrDataUrl(text: string) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    QRCode.toDataURL(text, { margin: 1, width: 480, color: { dark: '#0a246a', light: '#ffffff' } }).then(setUrl)
  }, [text])
  return url
}

function HostStage() {
  const { game, loading } = useLatestGame(3000)
  const active = game && game.phase !== 'ended' ? game : null
  const { players, reload: reloadRoster } = useRoster(game?.id ?? null)
  const round = useCurrentRound(active?.phase === 'playing' ? active : null)
  const now = useServerNow()
  useLobbyMusic(active?.phase === 'lobby', false) // the shared window may be covered; keep playing

  if (loading) {
    return (
      <XpWindow title="Host Screen">
        <p role="status">Loading…</p>
      </XpWindow>
    )
  }

  if (game?.phase === 'ended') return <HostWinners game={game} players={players} />

  if (!active) {
    return (
      <XpWindow title="MSC Poison Game" wide>
        <p className="host-big">Starting soon</p>
      </XpWindow>
    )
  }

  if (active.phase === 'playing') {
    return round?.sudden_death ? (
      <HostSuddenDeath game={active} round={round} players={players} reloadRoster={reloadRoster} />
    ) : round ? (
      <HostRound game={active} round={round} players={players} />
    ) : (
      <XpWindow title={active.title} wide>
        <p className="host-big">Loading the round…</p>
      </XpWindow>
    )
  }

  return <HostLobby game={active} players={players} now={now} />
}

/** Lobby on the shared screen: QR code, join address, countdown and the names of everyone who joined. */
export function HostLobby({ game: active, players, now }: { game: Game; players: Player[]; now: number }) {
  const qr = useQrDataUrl(joinUrl)
  const deadline = active.join_deadline ? Date.parse(active.join_deadline) : null
  const joinable = active.phase === 'lobby' && active.lobby_open && (deadline === null || now < deadline)

  return (
    <XpWindow title={active.title} wide>
      <div className="host-lobby">
        <div className="host-join">
          {qr && <img className="qr" src={qr} alt={`QR code that opens ${joinUrl}`} width={240} height={240} />}
          <div>
            <p className="host-label">Join on your phone</p>
            <p className="host-url">{joinUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')}</p>
            <p className="host-status">
              {joinable
                ? deadline
                  ? `Joining closes in ${formatCountdown(deadline - now)}`
                  : 'Joining is open'
                : active.phase === 'lobby'
                  ? 'Joining is closed'
                  : 'Game in progress'}
            </p>
          </div>
        </div>
        <p className="host-count">
          <span className="tabular">{players.length}</span>{' '}
          {players.length === 1 ? 'player' : 'players'} joined
        </p>
        <ul className="name-chips" aria-label="Players who joined">
          {players.map((p) => (
            <li key={p.id}>{p.full_name}</li>
          ))}
        </ul>
      </div>
    </XpWindow>
  )
}

// poison + up to this many other bars; the rest of the answers become chips
const BAR_LIMIT = 6
// more answer groups than this: smaller headings so 100 players fit a 1280x800 share
const COMPACT_AFTER = 12

export function HostRound({
  game,
  round,
  players,
  previewResults,
}: {
  game: Game
  round: Round
  players: Player[]
  /** dev gallery only: sample answer groups instead of the live results */
  previewResults?: RoundResults
}) {
  const now = useServerNow(250)
  const liveResults = useRoundResults(round, game.updated_at)
  const results = previewResults ?? liveResults
  const alive = players.filter((p) => p.status === 'alive').length
  // answers from players taken out this round (Out: troll) still count in results.answered;
  // subtracting everyone out this round never overstates how many players still in have answered
  const outThisRound = players.filter((p) => p.eliminated_round_id === round.id).length
  const endsAt = round.ends_at ? Date.parse(round.ends_at) : now
  const remaining = endsAt - now
  const timeUp = round.status !== 'open' || remaining <= 0
  const revealed = round.status === 'revealed'
  // spellings the officers grouped as the poison (mango + mangga) show as one bar
  const raw = results?.groups ?? []
  const poisonParts = raw.filter((g) => g.poison)
  const groups =
    poisonParts.length > 1
      ? [
          {
            answer: poisonParts.map((g) => g.answer).join(' / '),
            count: poisonParts.reduce((n, g) => n + g.count, 0),
            poison: true,
          },
          ...raw.filter((g) => !g.poison),
        ]
      : raw
  const maxCount = Math.max(1, ...groups.map((g) => g.count))
  // Bars for the poison and the biggest groups; every other answer as a chip,
  // so the screen adds up to everyone who played the round.
  const bars = groups.filter((g, i) => g.poison || (g.count >= 2 && i < BAR_LIMIT))
  const others = groups.filter((g) => !bars.includes(g))
  const secondsLeft = timeUp ? 0 : Math.ceil(remaining / 1000)
  useRoundSounds(round, secondsLeft)
  // typed camera rounds: officers check cameras and pick the poison, same countdown as their screen
  const checkLeft = timeUp ? camCheckLeft(round, now) : 0

  return (
    <XpWindow title={`${game.title}: Round ${round.number}`} wide>
      <div className={`host-round${revealed && groups.length > COMPACT_AFTER ? ' compact' : ''}`}>
        <p className="host-label">
          Round {round.number} ·{' '}
          {round.mode === 'cam'
            ? 'Show it on camera'
            : round.on_cam && !round.sudden_death
              ? 'Show it on camera and type what it is'
              : 'Type your answer on your phone'}
        </p>
        <p className="host-category">{round.category}</p>
        {revealed ? (
          <div className="host-reveal">
            <p className="host-label">{round.revealed_answer ? 'The poison was…' : 'No poison this round!'}</p>
            {round.revealed_answer && <p className="host-poison">{round.revealed_answer}</p>}
            <p className="host-count">
              {round.mode === 'text' && results && (
                <>
                  <span className="tabular">{results.eliminated}</span> out this round ·{' '}
                </>
              )}
              <span className="tabular">{alive}</span> still alive
              {game.target_winners && ` · top ${game.target_winners} win`}
            </p>
            {game.target_winners && alive > 0 && alive <= game.target_winners && (
              <p className="host-final">We have our final {alive}!</p>
            )}
            {round.mode === 'text' && results && bars.length > 0 && (
              <ul className="answer-bars" aria-label="Most common answers">
                {bars.map((g) => (
                  <li key={g.answer} className={g.poison ? 'poison' : undefined}>
                    <span className="bar-label">{g.answer}</span>
                    <span className="bar" style={{ width: `${(g.count / maxCount) * 100}%` }} />
                    <span className="bar-count tabular">{g.count}</span>
                  </li>
                ))}
              </ul>
            )}
            {round.mode === 'text' && results && others.length > 0 && (
              <ul className="name-chips answer-chips" aria-label="Other answers">
                {others.map((g) => (
                  <li key={g.answer}>
                    {g.answer}
                    {g.count > 1 && <span className="tabular"> ×{g.count}</span>}
                  </li>
                ))}
              </ul>
            )}
            {round.mode === 'text' && results && (results.no_answer > 0 || results.ruled_out > 0) && (
              <p className="answer-tally">
                {[
                  results.no_answer > 0 && `${results.no_answer} sent no answer`,
                  results.ruled_out > 0 && `${results.ruled_out} ruled out by officers`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        ) : (
          <>
            <p className={`host-timer tabular${!timeUp && remaining < 5000 ? ' urgent' : ''}`} key={secondsLeft <= 5 ? secondsLeft : 't'}>
              {checkLeft > 0 ? formatCountdown(checkLeft) : timeUp ? "Time's up!" : formatCountdown(remaining)}
            </p>
            {checkLeft > 0 && (
              <p className="host-label">Officers are checking the cameras and picking the poison. Keep your item up!</p>
            )}
            <p className="host-count">
              {round.mode === 'text' && results ? (
                !timeUp && alive > 0 && results.answered - outThisRound >= alive ? (
                  <strong className="host-all-in">Everyone answered!</strong>
                ) : (
                  <>
                    <span className="tabular">{results.answered}</span> of <span className="tabular">{alive}</span>{' '}
                    answered
                  </>
                )
              ) : (
                <>
                  <span className="tabular">{alive}</span> {alive === 1 ? 'player' : 'players'} still alive
                </>
              )}
              {game.target_winners && !timeUp && ` · top ${game.target_winners} win`}
              {timeUp && ' · revealing soon…'}
            </p>
          </>
        )}
      </div>
    </XpWindow>
  )
}

/**
 * Sudden death on the shared screen: face-off names, a 3-2-1 lead-in, the category,
 * "X of N answered" (never who was first, until the reveal), then the winner and
 * every answer with its time.
 */
function HostSuddenDeath({
  game,
  round,
  players,
  reloadRoster,
}: {
  game: Game
  round: Round
  players: Player[]
  reloadRoster: () => Promise<void>
}) {
  const now = useServerNow(100)
  const results = useRoundResults(round, game.updated_at)
  const answers = useRevealedAnswers(round, reloadRoster)
  const startsAt = round.started_at ? Date.parse(round.started_at) : now
  const endsAt = round.ends_at ? Date.parse(round.ends_at) : now
  const revealed = round.status === 'revealed'
  const leadIn = round.status === 'open' && now < startsAt
  const remaining = endsAt - now
  const timeUp = round.status !== 'open' || remaining <= 0
  const leadInLeft = leadIn ? Math.ceil((startsAt - now) / 1000) : 0
  const secondsLeft = !leadIn && !timeUp ? Math.ceil(remaining / 1000) : 0
  // finalists: still in, or went out in this very round (after the reveal)
  const finalists = players.filter(
    (p) => p.status === 'alive' || (p.eliminated_round_id === round.id && p.eliminated_reason !== 'invalid'),
  )
  const alive = players.filter((p) => p.status === 'alive').length
  const outThisRound = players.filter((p) => p.eliminated_round_id === round.id).length
  const byId = new Map(players.map((p) => [p.id, p]))
  // answers from players ruled out as trolls never show on the shared screen
  const ranked = (answers ?? []).filter((a) => {
    const p = byId.get(a.player_id)
    return p && !(p.eliminated_round_id === round.id && p.eliminated_reason !== 'sudden_death' && p.eliminated_reason !== 'no_answer')
  })
  const winner = ranked[0] ? byId.get(ranked[0].player_id) : undefined
  const answeredIds = new Set(ranked.map((a) => a.player_id))
  const missing = finalists.filter((p) => !answeredIds.has(p.id))
  // a beat of suspense before the winner's name
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    if (!revealed || answers === null) return
    const id = window.setTimeout(() => setShown(round.id), 1800)
    return () => window.clearTimeout(id)
  }, [revealed, answers, round.id])
  const showWinner = revealed && shown === round.id
  // a reveal leaves at most 1 player in; more than 1 afterwards means an officer pressed Undo
  const undone = showWinner && alive > 1

  useEffect(() => {
    if (leadInLeft > 0 && leadInLeft <= 3) sfx.tick()
  }, [leadInLeft])
  const started = round.status === 'open' && !leadIn
  useEffect(() => {
    if (started) sfx.start()
  }, [started, round.id])
  useEffect(() => {
    if (secondsLeft > 0 && secondsLeft <= 5) sfx.tick()
  }, [secondsLeft])
  useEffect(() => {
    if (showWinner) sfx.win()
  }, [showWinner])

  const seconds = (a: Answer) => ((Date.parse(a.submitted_at) - startsAt) / 1000).toFixed(2)
  const gap = (a: Answer) => ((Date.parse(a.submitted_at) - Date.parse(ranked[0].submitted_at)) / 1000).toFixed(2)

  return (
    <XpWindow title={`${game.title}: Sudden death`} tone="error" wide>
      <div className="host-round host-sudden">
        <p className="sudden-banner host-sudden-banner">Sudden death</p>
        {(!showWinner || undone) && (
          <ul className="face-off" aria-label="Finalists">
            {finalists.map((p, i) => (
              <li key={p.id}>
                {i > 0 && <span className="face-off-vs" aria-hidden="true">vs</span>}
                <span className="face-off-name">{p.full_name}</span>
              </li>
            ))}
          </ul>
        )}
        {leadIn ? (
          <>
            <p className="host-label">Fastest answer wins. The category appears in…</p>
            <p className="host-timer urgent tabular sudden-count" key={leadInLeft}>
              {leadInLeft}
            </p>
          </>
        ) : !revealed ? (
          <>
            <p className="host-category">{round.category}</p>
            <p className={`host-timer tabular${!timeUp && remaining < 5000 ? ' urgent' : ''}`} key={secondsLeft <= 5 ? secondsLeft : 't'}>
              {timeUp ? "Time's up!" : formatCountdown(remaining)}
            </p>
            <p className="host-count">
              {results && !timeUp && alive > 0 && results.answered - outThisRound >= alive ? (
                <strong className="host-all-in">Everyone answered!</strong>
              ) : (
                <>
                  <span className="tabular">{results?.answered ?? 0}</span> of <span className="tabular">{alive}</span> answered
                </>
              )}
              {' · fastest answer wins'}
            </p>
          </>
        ) : !showWinner ? (
          <>
            <p className="host-category">{round.category}</p>
            <p className="host-big sudden-suspense">And the winner is…</p>
          </>
        ) : undone ? (
          <p className="host-big">Round undone. Get ready for another sudden death!</p>
        ) : (
          <div className="host-reveal">
            {winner && <Confetti />}
            <p className="host-label">{winner ? 'Fastest answer wins' : 'Nobody answered in time!'}</p>
            {winner && <p className="host-winner">{winner.full_name}</p>}
            {ranked.length > 0 && (
              <ol className="sudden-times" aria-label="Answers, fastest first">
                {ranked.map((a, i) => (
                  <li key={a.player_id} className={i === 0 ? 'first' : undefined}>
                    <span className="sudden-name">{byId.get(a.player_id)?.full_name}</span>
                    <span className="sudden-answer">{a.raw}</span>
                    <span className="sudden-time tabular">{i === 0 ? `${seconds(a)} s` : `+${gap(a)} s`}</span>
                  </li>
                ))}
              </ol>
            )}
            {missing.length > 0 && (
              <p className="answer-tally">No answer: {missing.map((p) => p.full_name).join(', ')}</p>
            )}
          </div>
        )}
      </div>
    </XpWindow>
  )
}

/**
 * Answers with times, loaded once the round is revealed (never during the round).
 * The roster is re-read at the same moment: a troll ruled out a second before the
 * reveal must already show as out, or the shared screen could crown them.
 */
function useRevealedAnswers(round: Round, reloadRoster: () => Promise<void>) {
  const revealed = round.status === 'revealed'
  const [state, setState] = useState<{ roundId: string; answers: Answer[] } | null>(null)
  useEffect(() => {
    if (!revealed) return
    let cancelled = false
    const answers = supabase
      .from('answers')
      .select('round_id, player_id, raw, normalized, submitted_at')
      .eq('round_id', round.id)
      .order('submitted_at')
      .order('player_id')
    Promise.all([answers, reloadRoster()]).then(([{ data, error }]) => {
      if (!cancelled && !error && data) setState({ roundId: round.id, answers: data as Answer[] })
    })
    return () => {
      cancelled = true
    }
  }, [revealed, round.id, reloadRoster])
  return revealed && state?.roundId === round.id ? state.answers : null
}

export function HostWinners({ game, players }: { game: Game; players: Player[] }) {
  const winners = players.filter((p) => p.status === 'alive')
  useEffect(() => {
    sfx.win()
  }, [game.id])
  return (
    <XpWindow title={`${game.title}: Results`} wide>
      <div className="host-round">
        {winners.length > 0 && <Confetti />}
        {winners.length > 0 ? (
          <>
            <p className="host-label">{winners.length === 1 ? 'Our winner' : `Our ${winners.length} winners`}</p>
            <ul className="name-chips winners" aria-label="Winners">
              {winners.map((p) => (
                <li key={p.id}>{p.full_name}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="host-big">No survivors this time!</p>
        )}
        <p className="host-count">Thanks for playing the MSC Poison Game!</p>
      </div>
    </XpWindow>
  )
}

/** Start chime, last-5-seconds ticks, and the reveal chord (timed with the poison pop-in). */
function useRoundSounds(round: Round, secondsLeft: number) {
  const last = useRef<{ id: string; status: Round['status'] } | null>(null)
  useEffect(() => {
    const prev = last.current
    last.current = { id: round.id, status: round.status }
    if (!prev) return
    if (round.status === 'open' && (prev.id !== round.id || prev.status !== 'open')) sfx.start()
    if (round.status === 'revealed' && prev.status !== 'revealed') {
      const id = window.setTimeout(sfx.reveal, 1100)
      return () => window.clearTimeout(id)
    }
  }, [round.id, round.status])
  useEffect(() => {
    if (round.status === 'open' && secondsLeft > 0 && secondsLeft <= 5) sfx.tick()
  }, [secondsLeft, round.status])
}
