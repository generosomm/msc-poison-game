import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { Game, Player } from './types'

/**
 * Re-runs `load` on start, on any realtime change matched by `subscribe`,
 * when the channel (re)connects, and when the tab becomes visible again.
 * Phones drop websockets in the background and missed changes are not
 * replayed, so refetching is the source of truth; realtime is only a nudge.
 */
function useLiveQuery(
  key: string | null,
  load: () => Promise<void>,
  filter: { table: string; filter?: string } | null,
) {
  const channelName = useId()
  const timer = useRef<number | undefined>(undefined)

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
    return () => {
      window.clearTimeout(timer.current)
      if (channel) void supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refetch)
    }
  }, [key, load, filter?.table, filter?.filter, channelName]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** The newest game (running or just ended), live. */
export function useLatestGame() {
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
  useLiveQuery('games', load, GAMES_FILTER)
  return { ...state, reload: load }
}
const GAMES_FILTER = { table: 'games' }

/** All players of a game (officers only; RLS returns just your own row otherwise). */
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
  const filter = gameId ? { table: 'players', filter: `game_id=eq.${gameId}` } : null
  useLiveQuery(gameId, load, filter)
  return { players: gameId ? players : [], reload: load }
}

/** The signed-in player's own row in a game, live. */
export function useOwnPlayer(gameId: string | null, uid: string | null) {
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
  const filter = uid ? { table: 'players', filter: `auth_uid=eq.${uid}` } : null
  useLiveQuery(key, load, filter)
  return {
    player: key && loaded === key ? player : null,
    loading: key !== null && loaded !== key,
    setPlayer,
  }
}
