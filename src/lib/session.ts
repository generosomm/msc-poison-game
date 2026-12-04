import type { Session } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

/** Current Supabase session (anonymous player or officer), live. */
export function useSession() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  return { session, ready }
}

/** Is the signed-in (non-anonymous) user on the officer list? */
export function useOfficer(session: Session | null) {
  const userId = session && !session.user.is_anonymous ? session.user.id : null
  const [check, setCheck] = useState<{ userId: string; isOfficer: boolean } | null>(null)
  useEffect(() => {
    if (!userId) return
    // RLS only returns the caller's own row, so a row means "is an officer".
    supabase
      .from('admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => setCheck({ userId, isOfficer: !error && !!data }))
  }, [userId])
  if (!userId) return 'signed-out' as const
  if (!check || check.userId !== userId) return 'checking' as const
  return check.isOfficer ? ('yes' as const) : ('no' as const)
}

/**
 * The signed-in user's email as the server has it now. The saved session can
 * hold an older copy (e.g. after an officer email was renamed) until its next
 * refresh, so ask the server once.
 */
export function useCurrentEmail(session: Session | null) {
  const userId = session?.user.id ?? null
  const [fresh, setFresh] = useState<{ userId: string; email: string } | null>(null)
  useEffect(() => {
    if (!userId) return
    supabase.auth.getUser().then(({ data }) => {
      if (data.user?.email) setFresh({ userId, email: data.user.email })
    })
  }, [userId])
  return fresh && fresh.userId === userId ? fresh.email : (session?.user.email ?? '')
}
