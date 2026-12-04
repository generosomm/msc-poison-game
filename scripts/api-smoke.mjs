// Checks the public API the way a player's browser sees it (A5).
// Run: npm run test:api   (creates one anonymous user per run; wiped in the pre-event reset)
import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'

const supabase = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false },
})

const { data: auth, error: signInError } = await supabase.auth.signInAnonymously()
assert.equal(signInError, null, `anonymous sign-in failed: ${signInError?.message}`)
assert.equal(auth.user.is_anonymous, true)

const { data: now, error: nowError } = await supabase.rpc('server_now')
assert.equal(nowError, null)
assert.ok(Math.abs(Date.parse(now) - Date.now()) < 60_000, 'server clock is reachable')

for (const table of ['round_secrets', 'admins', 'players', 'answers']) {
  const { data, error } = await supabase.from(table).select('*')
  assert.equal(error, null, `${table}: ${error?.message}`)
  assert.equal(data.length, 0, `${table} must be empty for a fresh player`)
}

const { error: insertError } = await supabase.from('players').insert({ full_name: 'Hacker', name_key: 'hacker' })
assert.ok(insertError, 'direct insert into players must be refused')

for (const [fn, args] of [
  ['create_game', {}],
  ['reveal_round', { p_round_id: '00000000-0000-0000-0000-000000000000' }],
  ['eliminate_player', { p_player_id: '00000000-0000-0000-0000-000000000000' }],
]) {
  const { error } = await supabase.rpc(fn, args)
  assert.match(error?.message ?? '', /forbidden/, `${fn} must be forbidden for players`)
}

await supabase.auth.signOut()
console.log('API SMOKE PASSED')
