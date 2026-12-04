import { type FormEvent, useState } from 'react'
import { XpWindow } from '../components/XpWindow'
import { formatCountdown, serverNow, useServerNow } from '../lib/clock'
import { downloadRosterCsv } from '../lib/csv'
import { friendlyError } from '../lib/errors'
import { useLatestGame, useRoster } from '../lib/live'
import { useOfficer, useSession } from '../lib/session'
import { supabase } from '../lib/supabase'
import type { Game, Player } from '../lib/types'

export function Admin() {
  const { session, ready } = useSession()
  const officer = useOfficer(session)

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
          {session?.user.email} is not on the officer list. Ask Merwin to add you, then sign in again.
        </p>
        <SignOut />
      </XpWindow>
    )
  }
  return <ControlPanel email={session?.user.email ?? ''} />
}

function SignOut() {
  return (
    <button type="button" onClick={() => supabase.auth.signOut()}>
      Sign out
    </button>
  )
}

/** Runs an officer RPC and reports a friendly error. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(fn: string, args: Record<string, unknown> = {}) {
    setBusy(true)
    setError(null)
    const { error: rpcError } = await supabase.rpc(fn, args)
    setBusy(false)
    if (rpcError) setError(friendlyError(rpcError))
    return !rpcError
  }
  return { busy, error, run }
}

function ControlPanel({ email }: { email: string }) {
  const { game, loading, reload } = useLatestGame()
  const active = game && game.phase !== 'ended' ? game : null

  return (
    <XpWindow title="Officer Control Panel" wide>
      <div className="panel-head">
        <p>
          Signed in as <strong>{email}</strong>
        </p>
        <div className="row">
          <a className="button-link" href="/host" target="_blank" rel="noreferrer">
            Open host screen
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
  return (
    <>
      <GameControls game={game} players={players} onChange={onChange} />
      <Roster title={game.title} players={players} />
    </>
  )
}

function GameControls({ game, players, onChange }: { game: Game; players: Player[]; onChange: () => void }) {
  const { busy, error, run } = useAction()
  const now = useServerNow()
  const [minutes, setMinutes] = useState(10)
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
  async function endGame() {
    if (!window.confirm(`End "${game.title}"? Players will see "game over" and nobody can join.`)) return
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
      <div className="row end">
        <button type="button" className="danger" disabled={busy} onClick={endGame}>
          End game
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

const REASON_LABEL: Record<NonNullable<Player['eliminated_reason']>, string> = {
  poison: 'poison answer',
  no_answer: 'no answer',
  invalid: 'invalid answer',
  cam: 'cam round',
  manual: 'by officer',
}

function Roster({ title, players }: { title: string; players: Player[] }) {
  const { busy, error, run } = useAction()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = q ? players.filter((p) => p.full_name.toLowerCase().includes(q)) : players

  async function resetDevice(player: Player) {
    const ok = window.confirm(
      `Reset ${player.full_name}'s device? Their current phone loses access, and they can rejoin on any device by entering the same name, even with the lobby locked.`,
    )
    if (ok) await run('reset_player_device', { p_player_id: player.id })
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
          <table>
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
                  <td>{p.full_name}</td>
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
                  <td>
                    <button
                      type="button"
                      className="small"
                      disabled={busy || p.rejoin_allowed}
                      onClick={() => resetDevice(p)}
                    >
                      Reset device
                    </button>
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
