import { type FormEvent, useEffect, useState } from 'react'
import { XpWindow } from '../components/XpWindow'
import { formatCountdown, serverNow, useServerNow } from '../lib/clock'
import { downloadRosterCsv } from '../lib/csv'
import { isOfficerName } from '../lib/officers'
import { useAction } from '../lib/useAction'
import { ConfirmButton } from '../components/ConfirmButton'
import { useLatestGame, useRoster, useRounds } from '../lib/live'
import { useCurrentEmail, useOfficer, useSession } from '../lib/session'
import { supabase } from '../lib/supabase'
import type { Game, Player } from '../lib/types'
import { GameReport, PastGames } from './AdminHistory'
import { RoundsPanel } from './AdminRounds'

export function Admin() {
  const { session, ready } = useSession()
  const officer = useOfficer(session)
  const email = useCurrentEmail(session)

  if (!ready) {
    return (
      <XpWindow title="Officer Control Panel">
        <p role="status">Loading…</p>
      </XpWindow>
    )
  }
  if (officer === 'signed-out') return <SignIn />
  if (officer === 'checking') {
    return (
      <XpWindow title="Officer Control Panel">
        <p role="status">Checking officer access…</p>
      </XpWindow>
    )
  }
  if (officer === 'no') {
    return (
      <XpWindow title="Officer Control Panel">
        <p className="error" role="alert">
          {email} is not on the officer list. Ask Merwin to add you, then sign in again.
        </p>
        <SignOut />
      </XpWindow>
    )
  }
  return <ControlPanel email={email} />
}

function SignOut() {
  return (
    <button type="button" onClick={() => supabase.auth.signOut()}>
      Sign out
    </button>
  )
}

// A game report lives at /admin#report-<id>, so the browser Back button returns to the controls.
const reportFromHash = () => window.location.hash.match(/^#report-([0-9a-f-]{36})$/)?.[1] ?? null

function ControlPanel({ email }: { email: string }) {
  const { game, loading, reload } = useLatestGame(3000)
  const active = game && game.phase !== 'ended' ? game : null
  const [reportId, setReportId] = useState(reportFromHash)
  useEffect(() => {
    const sync = () => {
      setReportId(reportFromHash())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  if (reportId) {
    return <GameReport gameId={reportId} liveGame={!!active} onBack={() => (window.location.hash = '')} />
  }

  return (
    <XpWindow title="Officer Control Panel" wide>
      <div className="panel-head">
        <p>
          Signed in as <strong>{email}</strong>
        </p>
        <div className="row">
          {/* Its own window, never a tab next to this page: Teams window-sharing shows the active tab,
              and this page lists every poison. Falls back to a normal new tab if popups are blocked. */}
          <a
            className="button-link"
            href="/host"
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              const win = window.open('/host', 'msc-host', 'popup,width=1280,height=800')
              if (win) e.preventDefault()
            }}
          >
            Open host screen (new window)
          </a>
          <SignOut />
        </div>
      </div>
      {loading ? (
        <p role="status">Loading game…</p>
      ) : active ? (
        <ActiveGame game={active} onChange={reload} />
      ) : (
        <NewGame lastGame={game} onCreated={reload} />
      )}
      <PastGames onOpen={(id) => (window.location.hash = `report-${id}`)} />
    </XpWindow>
  )
}

function NewGame({ lastGame, onCreated }: { lastGame: Game | null; onCreated: () => void }) {
  const { busy, error, run } = useAction()
  const [title, setTitle] = useState('MSC Poison Game')

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (await run('create_game', { p_title: title })) onCreated()
  }

  return (
    <fieldset className="group">
      <legend>Start a game</legend>
      <p>{lastGame ? `"${lastGame.title}" has ended.` : 'No game has been created yet.'} Create one to open its lobby.</p>
      {lastGame && <LastWinners game={lastGame} />}
      <form className="row" onSubmit={onSubmit}>
        <label htmlFor="game-title" className="visually-hidden">
          Game title
        </label>
        <input id="game-title" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Creating…' : 'Create game'}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  )
}

/** Winners (alive players) of the game that just ended, for prizes. */
function LastWinners({ game }: { game: Game }) {
  const { players } = useRoster(game.id)
  const winners = players.filter((p) => p.status === 'alive')
  if (players.length === 0) return null
  return (
    <div className="winners-box">
      <p>
        <strong>
          {winners.length === 0 ? 'No winners: everyone was eliminated.' : `Winners (${winners.length}):`}
        </strong>
      </p>
      {winners.length > 0 && (
        <ul>
          {winners.map((p) => (
            <li key={p.id}>{p.full_name}</li>
          ))}
        </ul>
      )}
      <button type="button" className="small" onClick={() => downloadRosterCsv(players, game.title)}>
        Export final roster CSV
      </button>
    </div>
  )
}

const DEADLINE_OPTIONS = [
  { label: 'No time limit', minutes: 0 },
  { label: '5 minutes', minutes: 5 },
  { label: '10 minutes', minutes: 10 },
  { label: '15 minutes', minutes: 15 },
  { label: '30 minutes', minutes: 30 },
]

/** One roster subscription per officer screen feeds both the counts and the table. */
function ActiveGame({ game, onChange }: { game: Game; onChange: () => void }) {
  const { players } = useRoster(game.id)
  const { rounds, reload } = useRounds(game.id, game.updated_at)
  const current = rounds.find((r) => r.id === game.current_round_id)
  const outReason = current?.mode === 'cam' ? 'cam' : 'manual'
  return (
    <>
      {/* remount when another officer changes the target, so the input shows the saved value */}
      <GameControls key={game.target_winners ?? 'none'} game={game} players={players} onChange={onChange} />
      <RoundsPanel game={game} players={players} rounds={rounds} reload={reload} />
      <Roster title={game.title} players={players} outReason={outReason} />
    </>
  )
}

function GameControls({ game, players, onChange }: { game: Game; players: Player[]; onChange: () => void }) {
  const { busy, error, run } = useAction()
  const now = useServerNow()
  const [minutes, setMinutes] = useState(10)
  const [target, setTarget] = useState(game.target_winners?.toString() ?? '')
  const deadline = game.join_deadline ? Date.parse(game.join_deadline) : null
  const joinable = game.phase === 'lobby' && game.lobby_open && (deadline === null || now < deadline)

  const lobbyStatus =
    game.phase !== 'lobby'
      ? 'Locked (game started)'
      : !game.lobby_open
        ? 'Closed'
        : joinable
          ? deadline
            ? `Open, closes in ${formatCountdown(deadline - now)}`
            : 'Open, no time limit'
          : 'Closed (time limit passed)'

  async function openLobby() {
    const until = minutes ? new Date(serverNow() + minutes * 60_000).toISOString() : null
    if (await run('set_lobby', { p_game_id: game.id, p_open: true, p_deadline: until })) onChange()
  }
  async function lockLobby() {
    if (await run('set_lobby', { p_game_id: game.id, p_open: false, p_deadline: null })) onChange()
  }
  async function saveTarget(value: string) {
    const n = value.trim() === '' ? null : Number(value)
    if (await run('set_target_winners', { p_game_id: game.id, p_target: n })) onChange()
  }
  async function endGame() {
    if (await run('end_game', { p_game_id: game.id })) onChange()
  }

  return (
    <fieldset className="group">
      <legend>{game.title}</legend>
      <dl className="stats">
        <div>
          <dt>Players</dt>
          <dd className="tabular">{players.length}</dd>
        </div>
        <div>
          <dt>Alive</dt>
          <dd className="tabular">{players.filter((p) => p.status === 'alive').length}</dd>
        </div>
        <div>
          <dt>Lobby</dt>
          <dd>{lobbyStatus}</dd>
        </div>
      </dl>
      {game.phase === 'lobby' && (
        <div className="row">
          <label htmlFor="deadline">Join time limit</label>
          <select id="deadline" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {DEADLINE_OPTIONS.map((o) => (
              <option key={o.minutes} value={o.minutes}>
                {o.label}
              </option>
            ))}
          </select>
          <button type="button" className="primary" disabled={busy} onClick={openLobby}>
            {joinable ? 'Restart timer' : 'Open lobby'}
          </button>
          <button type="button" disabled={busy || !game.lobby_open} onClick={lockLobby}>
            Lock lobby
          </button>
        </div>
      )}
      <div className="row">
        <label htmlFor="target-winners">Number of winners</label>
        <input
          id="target-winners"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          placeholder="not set"
          className="narrow"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
        <button
          type="button"
          disabled={busy || target === (game.target_winners?.toString() ?? '')}
          onClick={() => saveTarget(target)}
        >
          {target.trim() === '' && game.target_winners ? 'Clear target' : 'Set'}
        </button>
        <span className="hint">
          {game.target_winners
            ? `Playing until ${game.target_winners} ${game.target_winners === 1 ? 'player is' : 'players are'} left. You end the game yourself.`
            : 'Optional. Players and the host screen see it.'}
        </span>
      </div>
      <div className="row end">
        <ConfirmButton className="danger" disabled={busy} confirmLabel="End now? Alive players win" onConfirm={endGame}>
          End game
        </ConfirmButton>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  )
}

const REASON_LABEL: Record<NonNullable<Player['eliminated_reason']>, string> = {
  poison: 'poison answer',
  no_answer: 'no answer',
  invalid: 'invalid answer',
  cam: 'cam round',
  manual: 'by officer',
  sudden_death: 'sudden death',
}

export function Roster({
  title,
  players,
  outReason,
}: {
  title: string
  players: Player[]
  outReason: 'cam' | 'manual'
}) {
  const { busy, error, run } = useAction()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = q ? players.filter((p) => p.full_name.toLowerCase().includes(q)) : players

  const act = (fn: string, player: Player, extra: Record<string, unknown> = {}) =>
    void run(fn, { p_player_id: player.id, ...extra })
  const alive = players.filter((p) => p.status === 'alive')
  const officersIn = alive.filter((p) => isOfficerName(p.full_name))
  // officers can play but cannot win: put them all out before sudden death
  async function officersOut() {
    for (const p of officersIn) {
      if ((await run('eliminate_player', { p_player_id: p.id, p_reason: 'manual' })) === undefined) return
    }
  }

  return (
    <fieldset className="group">
      <legend>
        Players (<span className="tabular">{players.length}</span>)
      </legend>
      <div className="row">
        <label htmlFor="roster-search" className="visually-hidden">
          Search players
        </label>
        <input
          id="roster-search"
          type="search"
          placeholder="Search name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" disabled={players.length === 0} onClick={() => downloadRosterCsv(players, title)}>
          Export CSV
        </button>
      </div>
      <div className="row">
        <span className="tabular">
          Still in: {alive.length}
          {officersIn.length > 0 && ` (${officersIn.length} MSC officer${officersIn.length === 1 ? '' : 's'})`}
        </span>
        {officersIn.length > 0 && (
          <ConfirmButton
            className="small danger"
            disabled={busy}
            confirmLabel={`Put out ${officersIn.map((p) => p.full_name).join(', ')}?`}
            onConfirm={() => void officersOut()}
          >
            Put MSC officers out ({officersIn.length})
          </ConfirmButton>
        )}
      </div>
      <p className="hint">
        <strong>MSC officers</strong> (name starts with MSC) can play but cannot win: put them out before sudden
        death. <strong>Out</strong>: eliminate (cam round or by hand). <strong>Reset device</strong>: the player changed phones
        or browsers. <strong>Remove</strong>: takes a fake or rude name off the list and the host screen.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="listview">
        {players.length === 0 ? (
          <p className="empty">No players yet. Open the lobby and share the link or the host screen QR code.</p>
        ) : shown.length === 0 ? (
          <p className="empty">No player matches “{query}”.</p>
        ) : (
          <table className="roster">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Status</th>
                <th scope="col">Joined</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.full_name}
                    {isOfficerName(p.full_name) && <span className="status waiting">Officer</span>}
                  </td>
                  <td>
                    {p.status === 'alive' ? (
                      <span className="status alive">Alive</span>
                    ) : (
                      <span className="status out">
                        Out{p.eliminated_reason ? `: ${REASON_LABEL[p.eliminated_reason]}` : ''}
                      </span>
                    )}
                    {p.rejoin_allowed && <span className="status waiting">Waiting to rejoin</span>}
                  </td>
                  <td className="tabular">
                    {new Date(p.joined_at).toLocaleTimeString('en-PH', {
                      timeZone: 'Asia/Manila',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </td>
                  <td className="row-actions">
                    {p.status === 'alive' ? (
                      <button
                        type="button"
                        className="small danger"
                        disabled={busy}
                        onClick={() => act('eliminate_player', p, { p_reason: outReason })}
                      >
                        Out
                      </button>
                    ) : (
                      <button type="button" className="small" disabled={busy} onClick={() => act('revive_player', p)}>
                        Revive
                      </button>
                    )}
                    <ConfirmButton
                      className="small"
                      disabled={busy || p.rejoin_allowed}
                      confirmLabel="Reset? Click again"
                      onConfirm={() => act('reset_player_device', p)}
                    >
                      Reset device
                    </ConfirmButton>
                    <ConfirmButton
                      className="small"
                      disabled={busy}
                      confirmLabel="Remove? Click again"
                      onConfirm={() => act('remove_player', p)}
                    >
                      Remove
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </fieldset>
  )
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) {
      setError(
        error.status === 400
          ? 'Wrong email or password. Check both and try again.'
          : 'Could not reach the server. Check your connection and try again.',
      )
    }
  }

  return (
    <XpWindow title="Officer Sign In">
      <form className="form" onSubmit={onSubmit}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </XpWindow>
  )
}
