# S01 tests (plan, nothing written yet)

| Acceptance | Test | How to run | State |
| --- | --- | --- | --- |
| Normalizer | `normalize.test.ts` (Vitest) | pending, set after scaffold | not written |
| Admin-only RPCs refuse non-admin | `scripts/rls-check` against the dev Supabase project | pending | not written |
| A5 secrecy | same script, as an anonymous player: select `round_secrets`, select others' `answers`, call `reveal_round` | pending | not written |
| Anonymous player is not an officer | same script: anonymous session selects `admins`, `round_secrets`, all `players`; calls each admin RPC; all must return nothing or error | pending | not written |
| Deploy loads on phone | manual: open Vercel URL on a real phone | manual | not run |

Coverage gaps: none known yet; the RLS script must run against a disposable dev project, never the event-day data.
