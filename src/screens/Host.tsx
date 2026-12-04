import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { XpWindow } from '../components/XpWindow'
import { formatCountdown, useServerNow } from '../lib/clock'
import { useLatestGame, useRoster } from '../lib/live'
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
  return <HostStage />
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
  const { game, loading } = useLatestGame()
  const active = game && game.phase !== 'ended' ? game : null
  const { players } = useRoster(active?.id ?? null)
  const now = useServerNow()
  const qr = useQrDataUrl(joinUrl)

  if (loading) {
    return (
      <XpWindow title="Host Screen">
        <p role="status">Loading…</p>
      </XpWindow>
    )
  }

  if (!active) {
    return (
      <XpWindow title="MSC Poison Game" wide>
        <p className="host-big">{game?.phase === 'ended' ? 'Thanks for playing!' : 'Starting soon'}</p>
      </XpWindow>
    )
  }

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
          <span className="tabular">{active.player_count}</span>{' '}
          {active.player_count === 1 ? 'player' : 'players'} joined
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
