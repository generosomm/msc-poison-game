import { useState } from 'react'
import { friendlyError } from './errors'
import { supabase } from './supabase'

/** Runs an officer RPC and keeps a friendly error. Resolves to the data, or undefined on error. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run<T = unknown>(fn: string, args: Record<string, unknown> = {}) {
    setBusy(true)
    setError(null)
    const { data, error: rpcError } = await supabase.rpc(fn, args)
    setBusy(false)
    if (rpcError) {
      setError(friendlyError(rpcError))
      return undefined
    }
    return (data ?? true) as T
  }
  return { busy, error, setError, run }
}
