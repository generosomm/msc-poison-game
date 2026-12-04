// Runs tests/db/*.test.sql against the linked Supabase project inside
// BEGIN ... ROLLBACK, so nothing is saved.
// --with-migrations applies every file in supabase/migrations first (empty project only).
// --migration <file> applies just that file first (repeatable): use it to test a new
// migration against the live schema before `supabase db push`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const withMigrations = args.includes('--with-migrations')
const onlyMigrations = args.flatMap((a, i) => (a === '--migration' ? [args[i + 1]] : []))
const read = (dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => readFileSync(join(dir, f), 'utf8'))

const parts = [
  'begin;',
  ...(withMigrations ? read('supabase/migrations') : []),
  ...onlyMigrations.map((f) => readFileSync(f, 'utf8')),
  ...read('tests/db'),
  'rollback;',
]
const file = join(mkdtempSync(join(tmpdir(), 'msc-dbtest-')), 'run.sql')
writeFileSync(file, parts.join('\n\n'))

try {
  const out = execFileSync('npx', ['-y', 'supabase@latest', 'db', 'query', '--remote', '--yes', '-f', file], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (!out.includes('ALL DB TESTS PASSED')) {
    console.error(out)
    process.exit(1)
  }
  console.log('ALL DB TESTS PASSED')
} catch (err) {
  console.error(err.stdout || '', err.stderr || err.message)
  process.exit(1)
}
