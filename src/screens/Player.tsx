import { type FormEvent, useEffect, useState } from 'react'
import { Confetti } from '../components/Confetti'
import { Icon } from '../components/Icon'
import { MusicButton, SoundButton } from '../components/SoundButton'
import { TitleBarControls } from '../components/titleBar'
import { XpWindow } from '../components/XpWindow'
import { PrivacyNotice } from '../content/PrivacyNotice'
import { formatCountdown, serverNow, useServerNow } from '../lib/clock'
import { friendlyError } from '../lib/errors'
import { useCurrentRound, useGameStats, useLatestGame, useOwnAnswer, useOwnCamPhoto, useOwnPlayer } from '../lib/live'
import { CamCapture } from '../components/CamCapture'
import { useSession } from '../lib/session'
import { setSoundEffects, sfx, useLobbyMusic } from '../lib/sound'
import { supabase } from '../lib/supabase'
import type { Game, Player as PlayerRow, Round } from '../lib/types'

export function Player() {
  const { session, ready } = useSession()
  const { game, loading: gameLoading, failed } = useLatestGame()
  const uid = session?.user.is_anonymous ? session.user.id : null
  // The latest game even once ended, so winners still see their result.
  // While officers check cameras after a cam reveal, look for "you're out" every 3 s instead of 10 s.
  const [camCheck, setCamCheck] = useState(false)
  const { player, loading: playerLoading, setPlayer } = useOwnPlayer(
    game?.id ?? null,
    uid,
    game?.updated_at ?? null,
    camCheck ? 3000 : 10000,
  )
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

  if (game?.phase === 'ended' && player) return <GameOver game={game} player={player} />

  if (!game || game.phase === 'ended') {
    return (
      <XpWindow title="MSC Poison Game">
        <Flask />
        <p>
          {game?.phase === 'ended'
            ? 'This game has ended. Thanks for playing!'
            : 'No game is open yet. Keep this page open; it updates by itself when the host opens the lobby.'}
        </p>
      </XpWindow>
    )
  }

  if (!player) return <JoinForm game={game} onJoined={setPlayer} onBusy={setJoining} />
  return <Joined game={game} player={player} onCamCheck={setCamCheck} />
}

// A bubbling flask for the waiting screens.
function Flask() {
  return (
    <div className="flask" aria-hidden="true">
      <img src="/favicon.svg" alt="" width={72} height={72} />
      <span />
      <span />
      <span />
    </div>
  )
}

function useLobbyState(game: Game) {
  const now = useServerNow()
  const deadline = game.join_deadline ? Date.parse(game.join_deadline) : null
  const open = game.phase === 'lobby' && game.lobby_open && (deadline === null || now < deadline)
  return { open, remainingMs: open && deadline !== null ? deadline - now : null }
}

export function JoinForm({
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
  const [sounds, setSounds] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setSoundEffects(sounds) // inside the tap, so phones allow the audio to start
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
    const join = () => supabase.rpc('join_game', { p_full_name: name, p_consent: consent })
    let { data, error: joinError } = await join()
    let loginError: { message?: string } | null = null
    if (joinError?.code === '23503') {
      // This browser still holds a login that was deleted (cleanup before the lobby
      // opened). Start a fresh anonymous login and try once more.
      await supabase.auth.signOut({ scope: 'local' })
      ;({ error: loginError } = await supabase.auth.signInAnonymously())
      if (!loginError) ({ data, error: joinError } = await join())
    }
    setBusy(false)
    onBusy(false)
    if (loginError || joinError) setError(friendlyError(loginError ?? joinError))
    else {
      sfx.join()
      onJoined(data as PlayerRow)
    }
  }

  return (
    // the "Play game sounds" box below is the sound switch here; the title-bar one appears after joining
    <TitleBarControls.Provider value={null}>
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
          Joining isn&apos;t open right now. Waiting for the host to open the lobby? Keep this page open: it updates by
          itself. Already joined on another phone? Ask an officer to reset your device, then enter the exact same name.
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
        <label className="check">
          <input type="checkbox" checked={sounds} onChange={(e) => setSounds(e.target.checked)} />
          <span>Play game sounds (short beeps; mute any time with the speaker button).</span>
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
    </TitleBarControls.Provider>
  )
}

export function Joined({
  game,
  player,
  onCamCheck,
}: {
  game: Game
  player: PlayerRow
  onCamCheck: (checking: boolean) => void
}) {
  const { remainingMs } = useLobbyState(game)
  const stats = useGameStats(game.id, false, game.updated_at)
  const round = useCurrentRound(game.phase === 'playing' ? game : null)
  useLobbyMusic(game.phase === 'lobby' && player.status === 'alive')
  const camCheck = player.status === 'alive' && round?.mode === 'cam' && round.status === 'revealed'
  useEffect(() => {
    onCamCheck(camCheck)
    return () => onCamCheck(false)
  }, [camCheck, onCamCheck])

  if (player.status === 'eliminated') return <Eliminated player={player} round={round} />

  if (game.phase === 'playing') {
    if (!round) {
      return (
        <XpWindow title="MSC Poison Game">
          <p role="status">Loading the round…</p>
        </XpWindow>
      )
    }
    return <RoundScreen game={game} player={player} round={round} alive={stats?.alive_count ?? null} />
  }

  return (
    // lobby only: a music switch next to the speaker in the title bar
    <TitleBarControls.Provider
      value={
        <>
          <MusicButton />
          <SoundButton />
        </>
      }
    >
    <XpWindow title="New hardware found">
      <Flask />
      <p>
        <strong>{player.full_name}</strong>, you&apos;re in!
      </p>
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
      <HowToPlay target={game.target_winners} />
      <About />
      <p className="hint">Keep this page open. If you switch apps, it catches up when you come back. Tap the note in the title bar for lobby music.</p>
    </XpWindow>
    </TitleBarControls.Provider>
  )
}

/** Who made this and how: for the curious. */
function About() {
  return (
    <details className="how-to about">
      <summary>About this game</summary>
      <div className="about-body">
        <p>
          <strong>MSC Poison Game</strong> was built from scratch by Merwin Generoso for the MSC NU Laguna Gaming
          Committee.
        </p>
        <ul>
          <li>React and TypeScript draw every screen you see.</li>
          <li>Supabase (a Postgres database with live updates) keeps up to 100 phones in sync, each in under a second.</li>
          <li>The Windows XP look is hand-written CSS, and every sound is made live in your browser: no audio files.</li>
        </ul>
        <p>Curious how it works, or want to build things like this? Ask us in the Teams chat and join MSC NU Laguna.</p>
      </div>
    </details>
  )
}

function HowToPlay({ target }: { target: number | null }) {
  return (
    <details className="how-to">
      <summary>How to play</summary>
      <ol>
        <li>Each round shows a category, like "Fruit". Type one answer before the timer ends.</li>
        <li>The most common answer is the poison. If everyone thinks like you, you are out, so pick one nobody else will.</li>
        <li>No answer in time also means you are out.</li>
        <li>In camera rounds, show your answer on camera instead. Officers check the call.</li>
        <li>
          {target
            ? `The last ${target} ${target === 1 ? 'player' : 'players'} standing win.`
            : 'The last players standing win.'}
        </li>
      </ol>
    </details>
  )
}

const OUT_REASON: Record<NonNullable<PlayerRow['eliminated_reason']>, string> = {
  poison: 'Your answer was the poison.',
  no_answer: 'No answer arrived before the timer ended.',
  invalid: 'An officer ruled your answer out.',
  cam: 'An officer saw the poison on your camera.',
  manual: 'An officer took you out of the game.',
  sudden_death: 'Someone else answered faster in sudden death.',
}

export function Eliminated({ player, round }: { player: PlayerRow; round: Round | null }) {
  const thisRound = round && round.id === player.eliminated_round_id ? round : null
  useEffect(() => {
    // Buzz and sound only when it just happened, not on every reload of the out screen.
    const fresh = player.eliminated_at && serverNow() - Date.parse(player.eliminated_at) < 30_000
    if (!fresh) return
    navigator.vibrate?.([200, 100, 200]) // Android buzz; iPhones ignore it
    sfx.out()
  }, [player.eliminated_at])
  return (
    <XpWindow title="Critical Error" tone="error">
      <div className="error-dialog">
        <span className="error-icon" aria-hidden="true">
          <Icon name="close" size={24} stroke={3} />
        </span>
        <div>
          <p>
            <strong>{player.full_name}.exe</strong> has encountered a problem and needs to close.
          </p>
          <p>
            {player.eliminated_reason ? OUT_REASON[player.eliminated_reason] : 'You have been eliminated.'}
            {thisRound?.revealed_answer && (
              <>
                {' '}
                The poison was <strong>{thisRound.revealed_answer}</strong>.
              </>
            )}
          </p>
        </div>
      </div>
      <p>Stay in the call and cheer for the survivors! If this looks wrong, message an officer in the Teams chat.</p>
      {round && round.status !== 'revealed' && (
        <p className="hint">
          Now playing: round {round.number}, {round.category}.
        </p>
      )}
    </XpWindow>
  )
}

export function RoundScreen({
  game,
  player,
  round,
  alive,
}: {
  game: Game
  player: PlayerRow
  round: Round
  alive: number | null
}) {
  const now = useServerNow(250)
  const { answer, loaded, reload } = useOwnAnswer(round.id, player.id, game.updated_at)
  const endsAt = round.ends_at ? Date.parse(round.ends_at) : now
  const remaining = endsAt - now
  const timeUp = round.status !== 'open' || remaining <= 0
  const title = `Round ${round.number}: ${round.category}`
  const revealed = round.status === 'revealed'
  const survived = revealed && round.mode === 'text' // cam rounds: officers are still checking cameras
  // sudden death opens a few seconds after the officer clicks Start, so every phone has it in time
  const startsAt = round.sudden_death && round.started_at ? Date.parse(round.started_at) : 0
  const leadIn = round.status === 'open' && now < startsAt
  const open = round.status === 'open' && !timeUp && !leadIn
  const secondsLeft = open ? Math.ceil(remaining / 1000) : 0
  const leadInLeft = leadIn ? Math.ceil((startsAt - now) / 1000) : 0
  useEffect(() => {
    if (open) sfx.start()
  }, [round.id, open]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (secondsLeft > 0 && secondsLeft <= 5) sfx.tick()
  }, [secondsLeft])
  useEffect(() => {
    if (leadInLeft > 0 && leadInLeft <= 3) sfx.tick()
  }, [leadInLeft])
  // After a sudden-death reveal the round can arrive before this phone learns it lost:
  // hold a neutral "and the winner is…" for a moment so a loser never sees "you won".
  const [winnerShown, setWinnerShown] = useState<string | null>(null)
  const sdRevealed = revealed && round.sudden_death
  useEffect(() => {
    if (!sdRevealed) return
    const timer = setTimeout(() => setWinnerShown(round.id), 2000)
    return () => clearTimeout(timer)
  }, [sdRevealed, round.id])
  useEffect(() => {
    if (!survived || round.sudden_death) return
    // One short happy buzz on Android. Delayed: the round can arrive before this
    // phone learns it was eliminated, and the switch to the out screen cancels it.
    const timer = setTimeout(() => {
      navigator.vibrate?.(60)
      sfx.survive()
    }, 700)
    return () => clearTimeout(timer)
  }, [survived, round.sudden_death])
  useEffect(() => {
    if (winnerShown !== round.id) return
    navigator.vibrate?.([80, 60, 80])
    sfx.survive()
  }, [winnerShown, round.id])

  if (revealed && round.mode === 'cam') {
    return (
      <XpWindow title={`Round ${round.number}: checking cameras`}>
        <div className="result-safe result-check">
          <span className="check-icon" aria-hidden="true">
            <Icon name="eye" size={24} />
          </span>
          <div>
            <p className="big-line">Keep it on camera</p>
            <p>
              The poison was <strong>{round.revealed_answer}</strong>. Officers are checking the photos and cameras
              now. If you showed it, this screen changes in a few seconds.
            </p>
          </div>
        </div>
        <p className="hint">
          {alive !== null && (
            <>
              <span className="tabular">{alive}</span> {alive === 1 ? 'player is' : 'players are'} still in.{' '}
            </>
          )}
          Still here when the next round starts? You survived.
        </p>
      </XpWindow>
    )
  }

  if (sdRevealed && winnerShown !== round.id) {
    return (
      <XpWindow title="Sudden death" tone="error">
        <p className="sudden-banner">And the winner is…</p>
        <p role="status">Watch the host screen!</p>
      </XpWindow>
    )
  }

  if (sdRevealed) {
    return (
      <XpWindow title="Sudden death: you won!">
        <div className="result-safe">
          <span className="safe-icon" aria-hidden="true">
            <Icon name="check" size={24} stroke={3} />
          </span>
          <div>
            <p className="big-line">You were the fastest!</p>
            <p>You won the sudden death. Watch the host screen!</p>
          </div>
        </div>
      </XpWindow>
    )
  }

  if (leadIn) {
    return (
      <XpWindow title="Sudden death" tone="error">
        <p className="sudden-banner">Sudden death</p>
        <p>Fastest answer wins. The category shows when the countdown ends: type fast and press Send.</p>
        <p className="countdown urgent tabular sudden-count" key={leadInLeft} aria-live="assertive">
          {leadInLeft}
        </p>
      </XpWindow>
    )
  }

  if (revealed) {
    return (
      <XpWindow title={`Round ${round.number} complete`}>
        <div className="result-safe">
          <span className="safe-icon" aria-hidden="true">
            <Icon name="check" size={24} stroke={3} />
          </span>
          <div>
            <p className="big-line">You survived!</p>
            <p>
              {round.revealed_answer ? (
                <>
                  The poison was <strong>{round.revealed_answer}</strong>.
                </>
              ) : (
                'No poison this round: everyone thought of something different.'
              )}
              {alive !== null && (
                <>
                  {' '}
                  <span className="tabular">{alive}</span> {alive === 1 ? 'player is' : 'players are'} still in
                  {game.target_winners ? `; the last ${game.target_winners} win` : ''}.
                </>
              )}
            </p>
          </div>
        </div>
        <p className="hint">Get ready for the next round.</p>
      </XpWindow>
    )
  }

  return (
    <XpWindow title={round.sudden_death ? 'Sudden death: fastest answer wins' : title} tone={round.sudden_death ? 'error' : undefined}>
      {round.sudden_death && <p className="sudden-banner">Sudden death</p>}
      <p className="category-line">
        {round.mode === 'cam' ? 'Show on camera:' : 'Category:'} <strong>{round.category}</strong>
      </p>
      <p
        className={`countdown tabular${!timeUp && remaining < 5000 ? ' urgent' : ''}`}
        key={!timeUp && remaining < 5000 ? Math.ceil(remaining / 1000) : 't'}
        aria-live="off"
      >
        {timeUp ? "Time's up!" : formatCountdown(remaining)}
      </p>
      {round.mode === 'cam' ? (
        <CamRound roundId={round.id} playerId={player.id} timeUp={timeUp} />
      ) : answer ? (
        <p className="locked-in">
          <span className="lock-check" aria-hidden="true">
            <Icon name="check" size={14} stroke={3.4} />
          </span>{' '}
          Locked in: <strong>{answer.raw}</strong>.{' '}
          {round.sudden_death ? 'The fastest answer wins. Watch the host screen…' : timeUp ? 'Waiting for the reveal…' : 'Wait for the timer.'}
        </p>
      ) : timeUp ? (
        <p className="error">No answer was sent this round. Waiting for the reveal…</p>
      ) : loaded ? (
        <AnswerForm roundId={round.id} onSent={reload} />
      ) : (
        <p role="status">Checking your answer…</p>
      )}
    </XpWindow>
  )
}

/** Cam round: one photo taken in the page, plus the item on the Teams camera as before. */
function CamRound({ roundId, playerId, timeUp }: { roundId: string; playerId: string; timeUp: boolean }) {
  const { sent, loaded, reload } = useOwnCamPhoto(roundId, playerId)
  const [sentPhoto, setSentPhoto] = useState<{ roundId: string; photo: string } | null>(null)
  const mine = sentPhoto?.roundId === roundId ? sentPhoto.photo : null
  if (sent || mine) {
    return (
      <div className="cam-sent">
        {mine && <img src={mine} alt="The photo you sent" />}
        <p className="locked-in">
          <span className="lock-check" aria-hidden="true">
            <Icon name="check" size={14} stroke={3.4} />
          </span>{' '}
          Photo sent. Keep your answer on camera too. {timeUp ? 'The host reveals the poison next.' : 'Wait for the timer.'}
        </p>
      </div>
    )
  }
  if (timeUp) return <p className="error">No photo was sent this round. Keep your answer on camera; the host reveals the poison next.</p>
  if (!loaded) return <p role="status">Checking your photo…</p>
  return (
    <>
      <p>Take a photo of your answer and send it before the timer ends. Show it on your Teams camera too.</p>
      <CamCapture
        roundId={roundId}
        onSent={(photo) => {
          setSentPhoto({ roundId, photo })
          void reload()
        }}
      />
    </>
  )
}

function AnswerForm({ roundId, onSent }: { roundId: string; onSent: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const { error: rpcError } = await supabase.rpc('submit_answer', { p_round_id: roundId, p_answer: text })
    setBusy(false)
    if (rpcError) {
      setError(friendlyError(rpcError))
      if (rpcError.message.includes('already_submitted')) onSent()
      return
    }
    navigator.vibrate?.(30)
    onSent()
  }

  return (
    <form className="form answer-form" onSubmit={onSubmit}>
      <label htmlFor="answer">Your answer (one try only)</label>
      <input
        id="answer"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
        maxLength={60}
        required
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy || !/[\p{L}\p{N}]/u.test(text)}>
          {busy ? 'Sending…' : 'Lock in answer'}
        </button>
      </div>
    </form>
  )
}

export function GameOver({ game, player }: { game: Game; player: PlayerRow }) {
  const stats = useGameStats(game.id, false, game.updated_at)
  const won = player.status === 'alive'
  useEffect(() => {
    if (won) sfx.win()
  }, [won])
  if (won) {
    return (
      <XpWindow title="Congratulations!">
        <Confetti />
        <div className="result-safe">
          <span className="safe-icon" aria-hidden="true">
            <Icon name="star" size={24} stroke={2.4} />
          </span>
          <div>
            <p className="big-line">You won!</p>
            <p>
              <strong>{player.full_name}</strong> survived every round of {game.title}
              {stats && stats.alive_count > 1 && (
                <>
                  , together with <span className="tabular">{stats.alive_count - 1}</span> other
                  {stats.alive_count - 1 === 1 ? ' winner' : ' winners'}
                </>
              )}
              .
            </p>
          </div>
        </div>
        <p className="hint">Stay in the call for the host's announcement.</p>
        <About />
      </XpWindow>
    )
  }
  return (
    <XpWindow title="Shutting down">
      <p className="big-line">Game over</p>
      <p>Thanks for playing {game.title}, {player.full_name}! See you at the next MSC event.</p>
      <About />
    </XpWindow>
  )
}
