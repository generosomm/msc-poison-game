import { type FormEvent, useState } from 'react'
import { XpWindow } from '../components/XpWindow'
import { PrivacyNotice } from '../content/PrivacyNotice'
import { formatCountdown, useServerNow } from '../lib/clock'
import { friendlyError } from '../lib/errors'
import { useGameStats, useLatestGame, useOwnPlayer } from '../lib/live'
import { useSession } from '../lib/session'
import { supabase } from '../lib/supabase'
import type { Game, Player as PlayerRow } from '../lib/types'

export function Player() {
  const { session, ready } = useSession()
  const { game, loading: gameLoading, failed } = useLatestGame()
  const uid = session?.user.is_anonymous ? session.user.id : null
  const activeGameId = game && game.phase !== 'ended' ? game.id : null
  const { player, loading: playerLoading, setPlayer } = useOwnPlayer(activeGameId, uid, game?.updated_at ?? null)
  // Signing in mid-join changes the session; keep the form up instead of a loading flash.
  const [joining, setJoining] = useState(false)

  if (!ready || gameLoading || (playerLoading && !joining)) {
    return (
      <XpWindow title="MSC Poison Game">
        <p role="status">Connecting to the game…</p>
      </XpWindow>
    )
  }

  if (session && !session.user.is_anonymous) {
    return (
      <XpWindow title="Officer account detected">
        <p>
          This browser is signed in as an officer ({session.user.email}), so it cannot join as a player. Open
          the game in a private window to play, or sign out here.
        </p>
        <div className="actions">
          <button type="button" onClick={() => supabase.auth.signOut()}>
            Sign out
          </button>
        </div>
      </XpWindow>
    )
  }

  if (failed && !game) {
    return (
      <XpWindow title="MSC Poison Game">
        <p className="error" role="alert">
          Could not reach the game server. Check your connection; this page retries when you come back to it.
        </p>
      </XpWindow>
    )
  }

  if (!game || !activeGameId) {
    return (
      <XpWindow title="MSC Poison Game">
        <p>
          {game?.phase === 'ended'
            ? 'This game has ended. Thanks for playing!'
            : 'No game is open yet. Keep this page open; it updates by itself when the host opens the lobby.'}
        </p>
      </XpWindow>
    )
  }

  if (!player) return <JoinForm game={game} onJoined={setPlayer} onBusy={setJoining} />
  return <Joined game={game} player={player} />
}

function useLobbyState(game: Game) {
  const now = useServerNow()
  const deadline = game.join_deadline ? Date.parse(game.join_deadline) : null
  const open = game.phase === 'lobby' && game.lobby_open && (deadline === null || now < deadline)
  return { open, remainingMs: open && deadline !== null ? deadline - now : null }
}

function JoinForm({
  game,
  onJoined,
  onBusy,
}: {
  game: Game
  onJoined: (p: PlayerRow) => void
  onBusy: (busy: boolean) => void
}) {
  const { open, remainingMs } = useLobbyState(game)
  const [name, setName] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    onBusy(true)
    setError(null)
    const { data: current } = await supabase.auth.getSession()
    if (!current.session) {
      const { error: signInError } = await supabase.auth.signInAnonymously()
      if (signInError) {
        setBusy(false)
        onBusy(false)
        setError(friendlyError(signInError))
        return
      }
    }
    const { data, error: joinError } = await supabase.rpc('join_game', {
      p_full_name: name,
      p_consent: consent,
    })
    setBusy(false)
    onBusy(false)
    if (joinError) setError(friendlyError(joinError))
    else onJoined(data as PlayerRow)
  }

  return (
    <XpWindow title="Join the MSC Poison Game">
      {open ? (
        <p>
          Enter your full name as it appears in Teams.
          {remainingMs !== null && (
            <>
              {' '}
              Joining closes in <strong className="tabular">{formatCountdown(remainingMs)}</strong>.
            </>
          )}
        </p>
      ) : (
        <p className="notice-closed">
          Joining is closed for new players. Already joined on another phone? Ask an officer to reset your device,
          then enter the exact same name.
        </p>
      )}
      <form className="form" onSubmit={onSubmit}>
        <label htmlFor="full-name">Full name</label>
        <input
          id="full-name"
          autoComplete="name"
          autoCapitalize="words"
          required
          minLength={2}
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <PrivacyNotice />
        <label className="check">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I have read the Data Privacy Notice and agree to it.</span>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy || !consent || name.trim().length < 2}>
            {busy ? 'Joining…' : 'Join game'}
          </button>
        </div>
      </form>
    </XpWindow>
  )
}

function Joined({ game, player }: { game: Game; player: PlayerRow }) {
  const { remainingMs } = useLobbyState(game)
  const stats = useGameStats(game.id, false)

  if (player.status === 'eliminated') {
    return (
      <XpWindow title="Critical Error" tone="error">
        <p>
          <strong>{player.full_name}.exe</strong> has encountered a problem and needs to close.
        </p>
        <p>You have been eliminated. Stay in the call and cheer for the survivors!</p>
      </XpWindow>
    )
  }

  return (
    <XpWindow title="New hardware found">
      <p>
        <strong>{player.full_name}</strong>, you&apos;re in!
      </p>
      {game.phase === 'lobby' ? (
        <p>
          Waiting for the host to start.
          {stats && (
            <>
              {' '}
              <span className="tabular">{stats.player_count}</span>{' '}
              {stats.player_count === 1 ? 'player has' : 'players have'} joined.
            </>
          )}
          {remainingMs !== null && (
            <>
              {' '}
              Joining closes in <span className="tabular">{formatCountdown(remainingMs)}</span>.
            </>
          )}
        </p>
      ) : (
        <p>
          The game is on.
          {stats && (
            <>
              {' '}
              <span className="tabular">{stats.alive_count}</span> of{' '}
              <span className="tabular">{stats.player_count}</span> players still alive.
            </>
          )}{' '}
          Rounds appear here.
        </p>
      )}
      <p className="hint">Keep this page open. If you switch apps, it catches up when you come back.</p>
    </XpWindow>
  )
}
