import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { Answer, Game, GameStats, Player, Round, RoundResults, RoundWithSecret } from './types'

/**
 * Re-runs `load` on start, on any realtime change matched by `filter`,
 * when the channel (re)connects, when the tab becomes visible again, and
 * every `pollMs` while visible. Phones drop websockets in the background and
 * missed changes are not replayed, so refetching is the source of truth;
 * realtime is only a nudge.
 *
 * Realtime budget (Supabase Free: 100 messages/s, one change to N subscribers
 * = N messages): only games and game_stats are published. Everyone watches
 * games, which changes only on transitions; only officer/host screens watch
 * game_stats, which changes on every join and elimination.
 */
function useLiveQuery(
  key: string | null,
  load: () => Promise<void>,
  filter: { table: string; filter?: string } | null,
  pollMs?: number,
  nudge?: string | null,
  // officer and host screens (a handful): keep polling while hidden, e.g. a
  // window covered by Teams. Phones (up to 100) only poll while visible.
  pollWhenHidden = false,
) {
  const channelName = useId()
  const timer = useRef<number | undefined>(undefined)

  // An outside signal (e.g. games.updated_at) that this data may have changed.
  useEffect(() => {
    if (key && nudge) void load()
  }, [key, nudge, load])

  useEffect(() => {
    if (!key) return
    const refetch = () => {
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void load(), 150) // batch bursts (80 joins)
    }
    void load()
    const channel = filter
      ? supabase
          .channel(`${channelName}-${key}`)
          .on('postgres_changes', { event: '*', schema: 'public', ...filter }, refetch)
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') refetch()
          })
      : null
    const onVisible = () => {
      if (document.visibilityState === 'visible') refetch()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', refetch)
    const poll = pollMs
      ? window.setInterval(() => {
          if (pollWhenHidden || document.visibilityState === 'visible') void load()
        }, pollMs)
      : undefined
    return () => {
      window.clearInterval(poll)
      window.clearTimeout(timer.current)
      if (channel) void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refetch)
    }
  }, [key, load, filter?.table, filter?.filter, channelName, pollMs, pollWhenHidden]) // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * The newest game (running or just ended), live. `pollMs` is the safety-net
 * poll: 8 s for the ~80 phones, 3 s for the few officer and host screens.
 */
export function useLatestGame(pollMs = 8000) {
  const [state, setState] = useState<{ loading: boolean; game: Game | null; failed: boolean }>({
    loading: true,
    game: null,
    failed: false,
  })
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('games')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<Game>()
    setState((prev) => (error ? { ...prev, loading: false, failed: true } : { loading: false, game: data, failed: false }))
  }, [])
  useLiveQuery('games', load, GAMES_FILTER, pollMs, null, pollMs < 8000) // poll: safety net if realtime silently dropped
  return { ...state, reload: load }
}
const GAMES_FILTER = { table: 'games' }

/**
 * Player and alive counts. Players pass live = false and poll, so 80 joins do
 * not become 80 x 80 realtime messages. Officer and host screens count from
 * useRoster instead, so each holds one game_stats channel, not two.
 */
// nudge: phones pass games.updated_at, so the count refreshes the moment a
// reveal, undo or revive lands (they do not watch game_stats themselves)
export function useGameStats(gameId: string | null, live: boolean, nudge: string | null = null) {
  const [stats, setStats] = useState<GameStats | null>(null)
  const load = useCallback(async () => {
    if (!gameId) return
    const { data, error } = await supabase
      .from('game_stats')
      .select('*')
      .eq('game_id', gameId)
      .maybeSingle<GameStats>()
    if (!error) setStats(data)
  }, [gameId])
  const filter = gameId && live ? { table: 'game_stats', filter: `game_id=eq.${gameId}` } : null
  useLiveQuery(gameId ? `stats:${gameId}:${live}` : null, load, filter, live ? undefined : 15000, nudge)
  return gameId && stats?.game_id === gameId ? stats : null
}

/**
 * All players of a game (officers only; RLS returns just your own row otherwise).
 * players is not in the realtime publication; every change to it also bumps
 * game_stats (counts, or the device-reset touch), so that is the nudge.
 */
export function useRoster(gameId: string | null) {
  const [players, setPlayers] = useState<Player[]>([])
  const load = useCallback(async () => {
    if (!gameId) return
    const { data, error } = await supabase
      .from('players')
      .select('*')
      .eq('game_id', gameId)
      .order('joined_at', { ascending: true })
    if (!error && data) setPlayers(data as Player[])
  }, [gameId])
  const filter = gameId ? { table: 'game_stats', filter: `game_id=eq.${gameId}` } : null
  useLiveQuery(gameId, load, filter, 5000, null, true) // poll: a nudge dropped mid-burst cannot leave it stale
  return { players: gameId ? players : [], reload: load }
}

/**
 * The signed-in player's own row in a game. Not subscribed (see the realtime
 * budget above): re-read whenever the game row changes (`nudge` = games.updated_at:
 * round close/reveal, revive, lobby changes) and every 10 s, which is how a cam
 * elimination reaches the phone.
 */
export function useOwnPlayer(gameId: string | null, uid: string | null, nudge: string | null, pollMs = 10000) {
  const [player, setPlayer] = useState<Player | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const key = gameId && uid ? `${gameId}:${uid}` : null
  const load = useCallback(async () => {
    if (!gameId || !uid) return
    const { data, error } = await supabase
      .from('players')
      .select('*')
      .eq('game_id', gameId)
      .eq('auth_uid', uid)
      .maybeSingle<Player>()
    if (!error) {
      setPlayer(data)
      setLoaded(`${gameId}:${uid}`)
    }
  }, [gameId, uid])
  // Officer eliminations (cam rounds) do not touch games, so the poll is how a phone learns it is out.
  useLiveQuery(key, load, null, pollMs, nudge)
  return {
    player: key && loaded === key ? player : null,
    loading: key !== null && loaded !== key,
    setPlayer,
  }
}

/** The game's current round (players: non-draft only by RLS). Re-read on every games change. */
export function useCurrentRound(game: Game | null) {
  const roundId = game?.current_round_id ?? null
  const [round, setRound] = useState<Round | null>(null)
  const load = useCallback(async () => {
    if (!roundId) return
    const { data, error } = await supabase.from('rounds').select('*').eq('id', roundId).maybeSingle<Round>()
    if (!error) setRound(data)
  }, [roundId])
  useLiveQuery(roundId, load, null, undefined, game?.updated_at ?? null)
  return roundId && round?.id === roundId ? round : null
}

/** The signed-in player's own answer for a round (RLS: own rows only). */
export function useOwnAnswer(roundId: string | null, playerId: string | null, nudge: string | null) {
  const key = roundId && playerId ? `${roundId}:${playerId}` : null
  const [state, setState] = useState<{ key: string; answer: Answer | null } | null>(null)
  const load = useCallback(async () => {
    if (!roundId || !playerId) return
    const { data, error } = await supabase
      .from('answers')
      .select('*')
      .eq('round_id', roundId)
      .eq('player_id', playerId)
      .maybeSingle<Answer>()
    if (!error) setState({ key: `${roundId}:${playerId}`, answer: data })
  }, [roundId, playerId])
  useLiveQuery(key, load, null, undefined, nudge)
  return {
    answer: key && state?.key === key ? state.answer : null,
    loaded: key !== null && state?.key === key,
    reload: load,
  }
}

/** Officer: every round of a game with its poison. Polls; rounds are not published. */
export function useRounds(gameId: string | null, nudge: string | null) {
  const [rounds, setRounds] = useState<RoundWithSecret[]>([])
  const load = useCallback(async () => {
    if (!gameId) return
    const { data, error } = await supabase
      .from('rounds')
      .select('*, round_secrets(poison, poison_keys)')
      .eq('game_id', gameId)
      .order('number', { ascending: true })
    if (!error && data) {
      setRounds(
        (data as (Round & { round_secrets: RoundWithSecret['round_secrets'] | RoundWithSecret['round_secrets'][] })[]).map(
          (r) => ({ ...r, round_secrets: Array.isArray(r.round_secrets) ? (r.round_secrets[0] ?? null) : r.round_secrets }),
        ),
      )
    }
  }, [gameId])
  useLiveQuery(gameId ? `rounds:${gameId}` : null, load, null, 5000, nudge, true)
  return { rounds: gameId ? rounds : [], reload: load }
}

/** Officer: all answers of a round, polled every 2 s while `active`. */
export function useAnswers(roundId: string | null, active: boolean) {
  const [state, setState] = useState<{ roundId: string; answers: Answer[] } | null>(null)
  const load = useCallback(async () => {
    if (!roundId) return
    const { data, error } = await supabase.from('answers').select('*').eq('round_id', roundId)
    if (!error && data) setState({ roundId, answers: data as Answer[] })
  }, [roundId])
  useLiveQuery(roundId ? `answers:${roundId}:${active}` : null, load, null, active ? 2000 : undefined, null, true)
  return { answers: roundId && state?.roundId === roundId ? state.answers : [], reload: load }
}

/** Host: round_results(), polled every 2.5 s while the round runs, re-read on games changes. */
export function useRoundResults(round: Round | null, nudge: string | null) {
  const roundId = round?.id ?? null
  const active = round?.status === 'open' || round?.status === 'closed'
  const [state, setState] = useState<{ roundId: string; results: RoundResults } | null>(null)
  const load = useCallback(async () => {
    if (!roundId) return
    const { data, error } = await supabase.rpc('round_results', { p_round_id: roundId })
    if (!error && data) setState({ roundId, results: data as RoundResults })
  }, [roundId])
  useLiveQuery(roundId ? `results:${roundId}:${active}` : null, load, null, active ? 2500 : undefined, nudge, true)
  return roundId && state?.roundId === roundId ? state.results : null
}

/** Cam rounds: whether the signed-in player already sent a photo (RLS: own rows only). */
export function useOwnCamPhoto(roundId: string | null, playerId: string | null) {
  const key = roundId && playerId ? `${roundId}:${playerId}` : null
  const [state, setState] = useState<{ key: string; sent: boolean } | null>(null)
  const load = useCallback(async () => {
    if (!roundId || !playerId) return
    const { data, error } = await supabase
      .from('cam_photos')
      .select('submitted_at')
      .eq('round_id', roundId)
      .eq('player_id', playerId)
      .maybeSingle()
    // on an error, offer the camera anyway: the server refuses a second photo (already_submitted)
    setState({ key: `${roundId}:${playerId}`, sent: !error && data !== null })
  }, [roundId, playerId])
  useLiveQuery(key, load, null)
  return {
    sent: key !== null && state?.key === key && state.sent,
    loaded: key !== null && state?.key === key,
    reload: load,
  }
}

/** Officers: who sent a photo in a cam round (no image data; polled while the round runs). */
export function useCamPhotoList(roundId: string | null, active: boolean) {
  const [state, setState] = useState<{ roundId: string; rows: { player_id: string; submitted_at: string }[] } | null>(null)
  const load = useCallback(async () => {
    if (!roundId) return
    const { data, error } = await supabase
      .from('cam_photos')
      .select('player_id, submitted_at')
      .eq('round_id', roundId)
      .order('submitted_at')
    if (!error && data) setState({ roundId, rows: data })
  }, [roundId])
  useLiveQuery(roundId ? `photos:${roundId}:${active}` : null, load, null, active ? 2500 : 10000, null, true)
  return roundId && state?.roundId === roundId ? state.rows : []
}
