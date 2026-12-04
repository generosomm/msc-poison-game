# S01 tests

| Acceptance | Test | How to run | State |
| --- | --- | --- | --- |
| Normalizer | `tests/db/rls_rpc.test.sql` (first block) | `npm run test:db` | passing |
| Admin-only RPCs refuse non-admins; players see only their own rows; secrets hidden (A5) | `tests/db/rls_rpc.test.sql` | `npm run test:db` | passing |
| Join, lock, name rules, submit rules, reveal counts, undo, idempotent eliminate, device reset (early coverage for A2, A4, A6, A7, A8, A12) | `tests/db/rls_rpc.test.sql` | `npm run test:db` | passing |
| Every public table has RLS; no public function executable by anon; no write grants (guard for future migrations) | `tests/db/rls_rpc.test.sql` (guard block) | `npm run test:db` | passing |
| Anonymous player is not an officer over the real API | `scripts/api-smoke.mjs` | `npm run test:api` | passing |
| Officer sign-in on `/admin` | manual, live site | sign in at /admin | passed (Merwin, desktop, Dec 4) |
| Deploy loads on a real phone | manual | open https://msc-poison-game.vercel.app/admin | not run (emulation only) |

`npm run test:db` wraps the SQL in BEGIN ... ROLLBACK against the linked Supabase project, so it leaves no data. `-- --with-migrations` replays every migration (empty project only); `-- --migration <file>` tests one new migration against the live schema before `supabase db push`. Never run it during the live event.

Gaps: concurrency is tested only sequentially. Simultaneous eliminations and submit-vs-reveal are protected by row locks (migration 002) and still need a two-client check in S05. Realtime delivery is covered in S05's stress test.
