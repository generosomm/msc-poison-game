// Development only (never in the live build): every player screen with sample
// data, so layouts can be checked on any screen size without joining a real game.
// Open /dev?s=round, add &long=1 for worst-case names and answers.
import { SoundButton } from '../components/SoundButton'
import { TitleBarControls } from '../components/titleBar'
import type { Game, Player, Round } from '../lib/types'
import { Eliminated, GameOver, Joined, JoinForm, RoundScreen } from '../screens/Player'

const FAKE = '00000000-0000-4000-8000-000000000000'
const NOW = Date.now() // page load time; the preview timers count down from here

export function Gallery() {
  const q = new URLSearchParams(window.location.search)
  const s = q.get('s') ?? 'join'
  const long = q.get('long') === '1'
  const now = NOW
  const iso = (ms: number) => new Date(now + ms).toISOString()
  const name = long ? 'Maria Clarissa Bernadette de los Santos-Villanueva' : 'Juan Dela Cruz'
  const category = long ? 'Something you would bring to a beach outing with your blockmates' : 'Fruit'
  const poison = long ? 'Polytechnicuniversityofthephilippines' : 'mango'
  const game: Game = {
    id: FAKE,
    title: 'MSC Poison Game',
    phase: s === 'lobby' || s === 'join' ? 'lobby' : s === 'won' || s === 'lost' ? 'ended' : 'playing',
    lobby_open: true,
    join_deadline: iso(9 * 60_000),
    current_round_id: FAKE,
    target_winners: 5,
    created_at: iso(-60_000),
    updated_at: iso(-60_000),
  }
  const player: Player = {
    id: FAKE,
    game_id: FAKE,
    auth_uid: FAKE,
    rejoin_allowed: false,
    full_name: name,
    status: s === 'out' || s === 'lost' ? 'eliminated' : 'alive',
    eliminated_reason: s === 'out' ? 'poison' : null,
    eliminated_round_id: FAKE,
    eliminated_at: iso(-60_000),
    joined_at: iso(-120_000),
  }
  const round: Round = {
    id: FAKE,
    game_id: FAKE,
    number: 3,
    mode: s === 'cam' || s === 'camcheck' ? 'cam' : 'text',
    category,
    status: s === 'survived' || s === 'camcheck' || s === 'out' ? 'revealed' : 'open',
    started_at: iso(-10_000),
    ends_at: iso(s === 'urgent' ? 4_000 : 110_000),
    revealed_answer: poison,
  }
  const noop = () => {}
  const screen =
    s === 'join' ? (
      <JoinForm game={game} onJoined={noop} onBusy={noop} />
    ) : s === 'lobby' ? (
      <Joined game={game} player={player} onCamCheck={noop} />
    ) : s === 'out' ? (
      <Eliminated player={player} round={round} />
    ) : s === 'won' || s === 'lost' ? (
      <GameOver game={game} player={player} />
    ) : (
      <RoundScreen game={game} player={player} round={round} alive={42} />
    )
  return <TitleBarControls.Provider value={<SoundButton />}>{screen}</TitleBarControls.Provider>
}
