// Development only (never in the live build): every player screen with sample
// data, so layouts can be checked on any screen size without joining a real game.
// Open /dev?s=round, add &long=1 for worst-case names and answers.
// /dev?s=host: the shared host screen mid-round (1280x720 check); s=hostlobby (60 names), s=hostreveal (12 answer groups,
// &long=1: 20 groups, compact), s=hostwin: winners. /dev?s=report: a 100-player game report. /dev?s=camtyped: a typed camera round. /dev?s=running: officer panel mid-round (&cam=1: typed camera round with its 30 s check).
import { useLayoutEffect } from 'react'
import { SoundButton } from '../components/SoundButton'
import { TitleBarControls } from '../components/titleBar'
import { buildReport, type RawReport, type ReportRound } from '../lib/report'
import type { Answer, Game, Player, Round } from '../lib/types'
import { ReportView } from '../screens/AdminHistory'
import { Roster } from '../screens/Admin'
import { RoundsPanel } from '../screens/AdminRounds'
import { HostLobby, HostRound, HostTaskbar, HostWinners } from '../screens/Host'
import { XpWindow } from '../components/XpWindow'
import type { RoundWithSecret } from '../lib/types'
import { Eliminated, GameOver, Joined, JoinForm, RoundScreen } from '../screens/Player'

const FAKE = '00000000-0000-4000-8000-000000000000'
const NOW = Date.now() // page load time; the preview timers count down from here

/** A made-up finished game the size of the event: 100 players, 12 rounds. */
function fakeReport(long: boolean) {
  const at = (min: number) => new Date(NOW - (90 - min) * 60_000).toISOString()
  const game: Game = {
    id: 'g',
    title: long ? 'MSC Poison Game: December General Assembly Grand Finals Edition' : 'MSC Poison Game',
    phase: 'ended',
    lobby_open: false,
    join_deadline: null,
    current_round_id: null,
    target_winners: 5,
    created_at: at(0),
    updated_at: at(80),
  }
  const players: Player[] = Array.from({ length: 100 }, (_, i) => ({
    id: `p${i}`,
    game_id: 'g',
    auth_uid: null,
    rejoin_allowed: false,
    full_name: long && i % 7 === 0 ? `Maria Clarissa Bernadette de los Santos-Villanueva ${i}` : `Player ${i + 1} Dela Cruz`,
    status: 'alive',
    eliminated_reason: null,
    eliminated_round_id: null,
    eliminated_at: null,
    joined_at: at(i % 10),
  }))
  const words = ['mango', 'banana', 'apple', 'durian', 'lanzones', 'Polytechnicuniversityofthephilippines', 'rambutan', 'guava', 'atis', 'chico', 'santol', 'kiwi']
  const rounds: ReportRound[] = []
  let alive = players.slice(1) // player 1 is taken out by an officer before round 1
  Object.assign(players[0], { status: 'eliminated', eliminated_reason: 'manual' })
  for (let n = 1; n <= 12 && alive.length > 5; n++) {
    const id = `r${n}`
    const cam = n % 4 === 0
    const answers: Answer[] = []
    const out: { p: Player; reason: Player['eliminated_reason'] }[] = []
    alive.forEach((p, i) => {
      if (cam) {
        if ((i + n) % 6 === 0) out.push({ p, reason: 'cam' })
        return
      }
      if ((i + n) % 23 === 0) return out.push({ p, reason: 'no_answer' })
      const w = words[(i * (n + 3)) % (long ? 12 : 9) % (i % 3 === 0 ? 2 : 12)] ?? 'mango'
      answers.push({ round_id: id, player_id: p.id, raw: w, normalized: w.toLowerCase(), submitted_at: at(n * 5) })
    })
    let poison: string | null = null
    if (!cam) {
      const counts = new Map<string, number>()
      answers.forEach((a) => counts.set(a.normalized, (counts.get(a.normalized) ?? 0) + 1))
      poison = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
      answers.filter((a) => a.normalized === poison).forEach((a) => out.push({ p: players.find((p) => p.id === a.player_id)!, reason: 'poison' }))
    }
    out.forEach(({ p, reason }) => Object.assign(p, { status: 'eliminated', eliminated_reason: reason, eliminated_round_id: id }))
    const gone = new Set(out.map((o) => o.p.id))
    alive = alive.filter((p) => !gone.has(p.id))
    rounds.push({
      id,
      game_id: 'g',
      number: n,
      mode: cam ? 'cam' : 'text',
      level: null,
      sudden_death: false,
      on_cam: false,
      category: long && n === 2 ? 'Something you would bring to a beach outing with your blockmates' : cam ? 'Gadget' : 'Fruit',
      status: 'revealed',
      started_at: at(n * 5),
      ends_at: at(n * 5 + 1),
      revealed_answer: cam ? 'Phone' : poison,
      poisonKeys: poison ? [poison] : [],
      answers,
    })
  }
  const raw: RawReport = { game, players, rounds }
  return buildReport(raw)
}

export function Gallery() {
  const q = new URLSearchParams(window.location.search)
  const s = q.get('s') ?? 'join'
  const long = q.get('long') === '1'
  // the host screen's wider desktop
  useLayoutEffect(() => {
    document.querySelector('main')?.classList.toggle('desktop-host', s.startsWith('host'))
  }, [s])
  if (s.startsWith('host')) return <HostPreview s={s} long={long} />
  if (s === 'next' || s === 'running') {
    // officer Next round panel mid-game: round 2 revealed (3 of 60 out), four rounds queued
    // &msc=1: 7 still in, 3 of them MSC officers (officers cannot win)
    const msc = q.get('msc') === '1'
    const ps: Player[] = Array.from({ length: 60 }, (_, i) => ({
      id: `p${i}`, game_id: 'g', auth_uid: null, rejoin_allowed: false, full_name: msc && i >= 57 ? `MSC Officer ${i - 56}` : `Player ${i + 1}`,
      status: i < 3 || (msc && i < 53) ? 'eliminated' : 'alive', eliminated_reason: i < 3 ? 'poison' : null,
      eliminated_round_id: i < 3 ? 'r2' : null, eliminated_at: null, joined_at: new Date(NOW).toISOString(),
    }))
    const mk = (n: number, status: Round['status'], category: string, mode: Round['mode'] = 'text', level: Round['level'] = null): RoundWithSecret => ({
      id: `r${n}`, game_id: 'g', number: n, mode, category, status, level, sudden_death: false, on_cam: false, started_at: null, ends_at: null,
      revealed_answer: status === 'revealed' ? 'mango' : null, round_secrets: mode === 'cam' ? { poison: 'Guitar', poison_keys: ['guitar'] } : null,
    })
    // running: round 2 open for 8 s more, nobody answered yet (close-early and no-poison confirms)
    const r2 = s === 'running' ? { ...mk(2, 'open', 'A drink'), on_cam: q.get('cam') === '1', started_at: new Date(NOW - 60_000).toISOString(), ends_at: new Date(NOW + 8_000).toISOString() } : mk(2, 'revealed', 'A drink')
    const rs = [mk(1, 'revealed', 'A TV show'), r2, mk(3, 'draft', 'A campus building', 'text', 'medium'),
      mk(4, 'draft', 'A number from 1 to 5', 'text', 'narrow'), mk(5, 'draft', 'Musical instrument', 'cam'), mk(6, 'draft', 'A primary color', 'text', 'narrow'),
      mk(7, 'draft', 'A movie', 'text', 'broad'), mk(8, 'draft', 'Something you would see at a beach outing with your blockmates', 'text', 'broad')]
    const g: Game = { id: 'g', title: 'MSC Poison Game', phase: 'playing', lobby_open: false, join_deadline: null, current_round_id: 'r2', target_winners: 5, created_at: new Date(NOW).toISOString(), updated_at: new Date(NOW).toISOString() }
    return (
      <XpWindow title="Officer Control Panel" wide>
        <RoundsPanel game={g} players={ps} rounds={rs} reload={() => {}} />
        {msc && <Roster title="Dev" players={ps} outReason="manual" />}
      </XpWindow>
    )
  }
  if (s === 'report') return <ReportView report={fakeReport(long)} onBack={() => {}} liveGame={false} />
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
    status: s === 'out' || s === 'lost' || s === 'sdout' ? 'eliminated' : 'alive',
    eliminated_reason: s === 'out' ? 'poison' : s === 'sdout' ? 'sudden_death' : null,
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
    status: s === 'survived' || s === 'camcheck' || s === 'out' || s === 'sdwin' || s === 'sdout' ? 'revealed' : 'open',
    // sd = sudden-death lead-in (3-2-1, loops in the gallery), sdopen = answering
    started_at: iso(s === 'sd' ? 3_000 : -10_000),
    ends_at: iso(s === 'urgent' ? 4_000 : s.startsWith('sd') ? 15_000 : 110_000),
    revealed_answer: s.startsWith('sd') ? null : poison,
    level: null,
    sudden_death: s.startsWith('sd'),
    on_cam: s === 'camtyped',
  }
  const noop = () => {}
  const screen =
    s === 'join' ? (
      <JoinForm game={game} onJoined={noop} onBusy={noop} />
    ) : s === 'lobby' ? (
      <Joined game={game} player={player} onCamCheck={noop} />
    ) : s === 'out' || s === 'sdout' ? (
      <Eliminated player={player} round={round} />
    ) : s === 'won' || s === 'lost' ? (
      <GameOver game={game} player={player} />
    ) : (
      <RoundScreen game={game} player={player} round={round} alive={42} />
    )
  return <TitleBarControls.Provider value={<SoundButton />}>{screen}</TitleBarControls.Provider>
}

/** The shared host screen with sample data. */
function HostPreview({ s, long }: { s: string; long: boolean }) {
  const total = s === 'hostlobby' ? 60 : 100
  const ps: Player[] = Array.from({ length: total }, (_, i) => ({
    id: `p${i}`, game_id: 'g', auth_uid: null, rejoin_allowed: false,
    full_name: long && i % 9 === 0 ? `Maria Clarissa Bernadette de los Santos-Villanueva ${i}` : `Player ${i + 1} Dela Cruz`,
    status: s === 'hostlobby' ? 'alive' : i < (s === 'hostwin' ? 95 : s === 'hostreveal' ? 40 : 62) ? 'eliminated' : 'alive',
    eliminated_reason: null, eliminated_round_id: null, eliminated_at: null, joined_at: new Date(NOW).toISOString(),
  }))
  const g: Game = {
    id: 'g', title: 'MSC Poison Game', phase: s === 'hostwin' ? 'ended' : s === 'hostlobby' ? 'lobby' : 'playing', lobby_open: true,
    join_deadline: new Date(NOW + 9 * 60_000).toISOString(), current_round_id: FAKE, target_winners: 5,
    created_at: new Date(NOW).toISOString(), updated_at: new Date(NOW).toISOString(),
  }
  const revealed = s === 'hostreveal'
  const r: Round = {
    id: FAKE, game_id: 'g', number: 4, mode: 'text', level: null, sudden_death: false, on_cam: false,
    category: long ? 'Something you would bring to a beach outing with your blockmates' : 'A fruit', status: revealed ? 'revealed' : 'open',
    started_at: new Date(NOW - 13_000).toISOString(), ends_at: new Date(NOW + 47_000).toISOString(), revealed_answer: revealed ? 'mango' : null,
  }
  const fruits = ['mango', 'banana', 'apple', 'durian', 'lanzones', 'rambutan', 'guava', 'atis', 'chico', 'santol', 'kiwi', 'papaya',
    'pineapple', 'calamansi', 'jackfruit', 'watermelon', 'grapes', 'strawberry', 'avocado', 'Polytechnicuniversityofthephilippines']
  const groups = fruits.slice(0, long ? 20 : 12).map((answer, i) => ({ answer, count: i === 0 ? 22 : Math.max(1, 14 - i * 2), poison: i === 0 }))
  const results = { status: r.status, answered: 92, eliminated: 22, no_answer: 3, ruled_out: 1, groups }
  return (
    <>
      {s === 'hostwin' ? (
        <HostWinners game={g} players={ps} />
      ) : s === 'hostlobby' ? (
        <HostLobby game={g} players={ps} now={NOW} />
      ) : (
        <HostRound game={g} round={r} players={ps} previewResults={revealed ? results : undefined} />
      )}
      <HostTaskbar />
    </>
  )
}
