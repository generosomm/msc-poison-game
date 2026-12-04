import type { Session } from '@supabase/supabase-js'
import { type FormEvent, useEffect, useState } from 'react'
import { XpWindow } from '../components/XpWindow'
import { supabase } from '../lib/supabase'

export function Admin() {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  // Officer check result, tagged with the user it belongs to.
  const [check, setCheck] = useState<{ userId: string; isOfficer: boolean } | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  const userId = session?.user.is_anonymous ? null : session?.user.id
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
  const officer = !check || check.userId !== userId ? 'checking' : check.isOfficer ? 'yes' : 'no'

  if (!ready) {
    return (
      <XpWindow title="Officer Control Panel">
        <p role="status">Loading…</p>
      </XpWindow>
    )
  }

  if (!session || !userId) return <SignIn />

  return (
    <XpWindow title="Officer Control Panel">
      {officer === 'checking' && <p role="status">Checking officer access…</p>}
      {officer === 'yes' && (
        <p>
          Signed in as <strong>{session.user.email}</strong>. Game controls arrive in the next build.
        </p>
      )}
      {officer === 'no' && (
        <p className="error" role="alert">
          {session.user.email} is not on the officer list. Ask Merwin to add you, then sign in again.
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </div>
    </XpWindow>
  )
}

function SignIn() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) {
      setError(
        error.status === 400
          ? 'Wrong email or password. Check both and try again.'
          : 'Could not reach the server. Check your connection and try again.',
      )
    }
  }

  return (
    <XpWindow title="Officer Sign In">
      <form className="form" onSubmit={onSubmit}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </div>
      </form>
    </XpWindow>
  )
}
