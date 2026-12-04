// Past-game reports for officers: load the raw rows once, then work out every
// number in plain functions (buildReport), so the screen only draws.
import { supabase } from './supabase'
import type { Answer, Game, Player, Round } from './types'

export type ReportRound = Round & { poisonKeys: string[]; answers: Answer[] }
export type RawReport = { game: Game; rounds: ReportRound[]; players: Player[] }

export type AnswerGroup = { raw: string; count: number; poison: boolean }
export type RoundSummary = {
  round: ReportRound
  revealed: boolean
  aliveBefore: number
  answered: number
  out: Player[]
  /** Everyone still in once this round was over (the round's survivors). */
  stillIn: Player[]
  aliveAfter: number
  groups: AnswerGroup[]
}
export type PlayerResult = {
  player: Player
  winner: boolean
  /** Round number they went out in; null for winners and outs before any round. */
  outRound: number | null
  survived: number
  result: string
  answers: Record<string, string>
}
export type Report = {
  game: Game
  rounds: RoundSummary[]
  players: PlayerResult[]
  winners: Player[]
  startPlayers: number
  outBeforeRounds: number
  totalAnswers: number
  startedAt: number | null
  endedAt: number | null
}

export const OUT_REASON: Record<NonNullable<Player['eliminated_reason']>, string> = {
  poison: 'poison answer',
  no_answer: 'no answer',
  invalid: 'troll or invalid answer',
  cam: 'poison on camera',
  manual: 'by an officer',
}

/** Raw rows for one game. Answers load one round at a time to stay under the 1,000-row limit. */
export async function loadReport(gameId: string): Promise<RawReport> {
  const [game, rounds, players] = await Promise.all([
    supabase.from('games').select('*').eq('id', gameId).single(),
    supabase.from('rounds').select('*, round_secrets(poison, poison_keys)').eq('game_id', gameId).order('number'),
    supabase.from('players').select('*').eq('game_id', gameId).order('joined_at'),
  ])
  const failed = game.error ?? rounds.error ?? players.error
  if (failed) throw failed
  type Row = Round & { round_secrets: { poison: string; poison_keys: string[] | null } | null }
  const played = (rounds.data as Row[]).filter((r) => r.status !== 'draft')
  const answers = await Promise.all(
    played.map((r) =>
      supabase.from('answers').select('round_id, player_id, raw, normalized, submitted_at').eq('round_id', r.id),
    ),
  )
  const answerError = answers.find((a) => a.error)?.error
  if (answerError) throw answerError
  return {
    game: game.data as Game,
    players: players.data as Player[],
    rounds: played.map(({ round_secrets, ...r }, i) => ({
      ...r,
      poisonKeys: round_secrets?.poison_keys ?? [],
      answers: (answers[i].data ?? []) as Answer[],
    })),
  }
}

export function buildReport({ game, rounds, players }: RawReport): Report {
  // in the order they were played (officers can pick any queued round next), not by number
  const playedAt = (r: ReportRound) => (r.started_at ? Date.parse(r.started_at) : Number.MAX_SAFE_INTEGER)
  const sorted = [...rounds].sort((a, b) => playedAt(a) - playedAt(b) || a.number - b.number)
  const roundNo = new Map(sorted.map((r) => [r.id, r.number]))
  const playedIndex = new Map(sorted.map((r, i) => [r.id, i]))
  const out = players.filter((p) => p.status === 'eliminated')
  // out with no round (an officer took them out before round 1): never in any round
  const outBefore = out.filter((p) => !p.eliminated_round_id || !roundNo.has(p.eliminated_round_id))

  const byName = (x: Player, y: Player) => x.full_name.localeCompare(y.full_name, undefined, { numeric: true })
  const outBeforeIds = new Set(outBefore.map((p) => p.id))
  let inGame = players.filter((p) => !outBeforeIds.has(p.id))
  let alive = inGame.length
  const summaries: RoundSummary[] = sorted.map((round) => {
    const outHere = out.filter((p) => p.eliminated_round_id === round.id)
    const poison = new Set(round.poisonKeys)
    // older rounds may have no saved keys: whatever the "poison answer" players typed was the poison
    const poisonOut = new Set(outHere.filter((p) => p.eliminated_reason === 'poison').map((p) => p.id))
    const byKey = new Map<string, { raws: Map<string, number>; count: number; poison: boolean }>()
    for (const a of round.answers) {
      const g = byKey.get(a.normalized) ?? { raws: new Map(), count: 0, poison: poison.has(a.normalized) }
      g.count++
      g.raws.set(a.raw, (g.raws.get(a.raw) ?? 0) + 1)
      if (poisonOut.has(a.player_id)) g.poison = true
      byKey.set(a.normalized, g)
    }
    const groups = [...byKey.values()]
      .map((g) => ({
        raw: [...g.raws.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0][0],
        count: g.count,
        poison: g.poison,
      }))
      .sort((x, y) => y.count - x.count || x.raw.localeCompare(y.raw))
    const outIds = new Set(outHere.map((p) => p.id))
    inGame = inGame.filter((p) => !outIds.has(p.id))
    const summary: RoundSummary = {
      round,
      revealed: round.status === 'revealed',
      aliveBefore: alive,
      answered: round.answers.length,
      out: outHere.sort(byName),
      stillIn: [...inGame].sort(byName),
      aliveAfter: alive - outHere.length,
      groups,
    }
    alive = summary.aliveAfter
    return summary
  })

  const answersBy = new Map<string, Record<string, string>>()
  for (const r of sorted) {
    for (const a of r.answers) {
      const own = answersBy.get(a.player_id) ?? {}
      own[r.id] = a.raw
      answersBy.set(a.player_id, own)
    }
  }

  const revealedCount = sorted.filter((r) => r.status === 'revealed').length
  const results: PlayerResult[] = players.map((p) => {
    const winner = p.status === 'alive'
    const roundId = p.eliminated_round_id
    const outRound = !winner && roundId ? (roundNo.get(roundId) ?? null) : null
    const index = !winner && roundId ? playedIndex.get(roundId) : undefined
    const reason = p.eliminated_reason ? OUT_REASON[p.eliminated_reason] : 'out'
    return {
      player: p,
      winner,
      outRound,
      survived: winner ? revealedCount : (index ?? 0),
      result: winner ? 'Winner' : outRound ? `Out in round ${outRound}: ${reason}` : `Out before round 1: ${reason}`,
      answers: answersBy.get(p.id) ?? {},
    }
  })
  results.sort(
    (a, b) =>
      Number(b.winner) - Number(a.winner) ||
      (b.outRound ?? 0) - (a.outRound ?? 0) ||
      a.player.full_name.localeCompare(b.player.full_name, undefined, { numeric: true }),
  )

  const starts = sorted.map((r) => (r.started_at ? Date.parse(r.started_at) : NaN)).filter((t) => !Number.isNaN(t))
  return {
    game,
    rounds: summaries,
    players: results,
    winners: results.filter((r) => r.winner).map((r) => r.player),
    startPlayers: players.length - outBefore.length,
    outBeforeRounds: outBefore.length,
    totalAnswers: sorted.reduce((n, r) => n + r.answers.length, 0),
    startedAt: starts.length ? Math.min(...starts) : null,
    endedAt: game.phase === 'ended' ? Date.parse(game.updated_at) : null,
  }
}

/** Full report as CSV rows: one row per player, one column per round with their answer. */
export function reportCsvRows(report: Report): string[][] {
  const header = [
    'Full name',
    'Result',
    'Out in round',
    'Rounds survived',
    'Joined at',
    ...report.rounds.map((s) => `Round ${s.round.number}: ${s.round.category}`),
  ]
  const rows = report.players.map((r) => [
    r.player.full_name,
    r.result,
    r.outRound ? String(r.outRound) : '',
    String(r.survived),
    new Date(r.player.joined_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }),
    ...report.rounds.map((s) => {
      const stillIn = r.winner || (r.outRound !== null && r.outRound >= s.round.number)
      return r.answers[s.round.id] ?? (stillIn && s.round.mode === 'cam' ? '(camera)' : '')
    }),
  ])
  return [header, ...rows]
}

export type PastGame = { game: Game; players: number; winners: number; rounds: number }

/** Ended games, newest first, with their counts. */
export async function loadPastGames(): Promise<PastGame[]> {
  const games = await supabase
    .from('games')
    .select('*')
    .eq('phase', 'ended')
    .order('created_at', { ascending: false })
    .limit(100)
  if (games.error) throw games.error
  const list = games.data as Game[]
  if (list.length === 0) return []
  const ids = list.map((g) => g.id)
  const [stats, rounds] = await Promise.all([
    supabase.from('game_stats').select('game_id, player_count, alive_count').in('game_id', ids),
    supabase.from('rounds').select('game_id').in('game_id', ids).eq('status', 'revealed'),
  ])
  if (stats.error) throw stats.error
  if (rounds.error) throw rounds.error
  const statBy = new Map(stats.data.map((s) => [s.game_id as string, s]))
  return list.map((game) => ({
    game,
    players: statBy.get(game.id)?.player_count ?? 0,
    winners: statBy.get(game.id)?.alive_count ?? 0,
    rounds: rounds.data.filter((r) => r.game_id === game.id).length,
  }))
}
