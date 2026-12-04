export type Game = {
  id: string
  title: string
  phase: 'lobby' | 'playing' | 'ended'
  lobby_open: boolean
  join_deadline: string | null
  current_round_id: string | null
  created_at: string
  updated_at: string
}

/** Live counts, kept apart from games so joins do not nudge every player (migration 004). */
export type GameStats = {
  game_id: string
  player_count: number
  alive_count: number
  updated_at: string
}

export type Player = {
  id: string
  game_id: string
  auth_uid: string | null
  rejoin_allowed: boolean
  full_name: string
  status: 'alive' | 'eliminated'
  eliminated_reason: 'poison' | 'no_answer' | 'invalid' | 'cam' | 'manual' | null
  eliminated_round_id: string | null
  joined_at: string
}
