import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Phones' clocks drift; every countdown uses the server's time instead.
let offsetMs = 0
let syncing: Promise<void> | null = null

export function syncClock() {
  syncing ??= (async () => {
    const sentAt = Date.now()
    const { data } = await supabase.rpc('server_now')
    const receivedAt = Date.now()
    if (typeof data === 'string') offsetMs = Date.parse(data) - (sentAt + receivedAt) / 2
  })()
  return syncing
}

export const serverNow = () => Date.now() + offsetMs

/** Server time, refreshed every `intervalMs`. */
export function useServerNow(intervalMs = 1000) {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    syncClock().then(() => setNow(serverNow()))
    const id = window.setInterval(() => setNow(serverNow()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}

export function formatCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}
