// Creates officer logins (email + generated password, already confirmed) and
// adds them to public.admins. Run it like this, so the service key goes
// straight from the Supabase CLI into this script and is never printed:
//
//   npx supabase projects api-keys --project-ref <ref> -o json | \
//     node --env-file=.env.local scripts/create-officers.mjs "Full Name=email" ...
//
// Passwords are written only to private/officer-logins.txt (gitignored).
// Send each officer their own line privately, never in the group chat.
// Running it again skips emails that already exist (it never resets a password).

import { randomInt } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'

const url = process.env.VITE_SUPABASE_URL
if (!url) throw new Error('Run with --env-file=.env.local')

let input = ''
for await (const chunk of process.stdin) input += chunk
const serviceKey = JSON.parse(input).find((k) => k.name === 'service_role')?.api_key
if (!serviceKey) throw new Error('service_role key missing from stdin')

const officers = process.argv.slice(2).map((a) => {
  const [name, email] = a.split('=')
  if (!name || !email?.includes('@')) throw new Error(`Bad argument "${a}", use "Full Name=email"`)
  return { name: name.trim(), email: email.trim().toLowerCase() }
})

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789' // no 0/o, 1/l/i
const password = () =>
  Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')

const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }

mkdirSync('private', { recursive: true })
const out = 'private/officer-logins.txt'
if (!existsSync(out)) {
  appendFileSync(
    out,
    '# MSC Poison Game officer logins. PRIVATE: send each person only their own line, by direct message.\n# Sign in at https://msc-poison-game.vercel.app/admin\n\n',
  )
}

for (const o of officers) {
  const pw = password()
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email: o.email, password: pw, email_confirm: true, user_metadata: { full_name: o.name } }),
  })
  const body = await res.json()
  if (!res.ok) {
    console.log(`${o.name}: skipped (${body.msg ?? body.message ?? res.status})`)
    continue
  }
  const add = await fetch(`${url}/rest/v1/admins`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=ignore-duplicates' },
    body: JSON.stringify({ user_id: body.id }),
  })
  if (!add.ok) {
    console.log(`${o.name}: account created but NOT made officer (${add.status} ${await add.text()})`)
    continue
  }
  appendFileSync(out, `${o.name}\n  email: ${o.email}\n  password: ${pw}\n\n`)
  console.log(`${o.name}: created and made officer (${o.email})`)
}
console.log(`Passwords saved to ${out} (not printed here).`)
