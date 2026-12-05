export type Game = {
  id: string
  title: string
  phase: 'lobby' | 'playing' | 'ended'
  lobby_open: boolean
  join_deadline: string | null
  current_round_id: string | null
  target_winners: number | null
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
  eliminated_reason: 'poison' | 'no_answer' | 'invalid' | 'cam' | 'manual' | 'sudden_death' | null
  eliminated_round_id: string | null
  eliminated_at: string | null
  joined_at: string
}

/** How many players a round should take out: narrow = more (few likely answers), broad = fewer. */
export type Level = 'narrow' | 'medium' | 'broad'

export type Round = {
  id: string
  game_id: string
  number: number
  mode: 'text' | 'cam'
  category: string
  status: 'draft' | 'open' | 'closed' | 'revealed'
  started_at: string | null
  ends_at: string | null
  revealed_answer: string | null
  level: Level | null
  /** fastest answer from a player still in wins; everyone else still in goes out */
  sudden_death: boolean
  /** typed camera round: players hold an item up on camera AND type it; a text round underneath */
  on_cam: boolean
}

/** Officer view of a round: the round plus its secret (RLS: officers only). */
export type RoundWithSecret = Round & {
  round_secrets: { poison: string; poison_keys: string[] } | null
}

export type Answer = {
  round_id: string
  player_id: string
  raw: string
  normalized: string
  submitted_at: string
}

/** round_results(): what /host may show. Groups stay empty until the reveal. */
export type RoundResults = {
  status: Round['status']
  answered: number
  eliminated: number
  no_answer: number
  ruled_out: number
  groups: { answer: string; count: number; poison: boolean }[]
}
