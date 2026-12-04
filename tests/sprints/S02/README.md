# S02 tests

| Acceptance | Test | How to run | State |
| --- | --- | --- | --- |
| Officer session cannot join (`officer_session`) | `tests/db/rls_rpc.test.sql` | `npm run test:db` | passing |
| Expired join time limit closes the lobby (`lobby_closed`), existing names still get `name_taken` | `tests/db/rls_rpc.test.sql` | `npm run test:db` | passing |
| A2 name taken / lobby closed, A11 consent, A12 rejoin after reset | `tests/db/rls_rpc.test.sql` (from S01) | `npm run test:db` | passing |
| A1 live roster, A3 refresh, A12 UI flow, lock updates player page, host screen, officer notice | manual click-through, two origins | see `docs/testing.md` | passed Dec 4 (emulated phone) |
| Realtime fan-out: publication is exactly `games` + `game_stats`; joins and cam/answer-group eliminations write `games` zero times; set_lobby, start, close, reveal, undo, revive, end exactly once; set_lobby moves `updated_at` | `tests/db/rls_rpc.test.sql` (write counts) | `npm run test:db` | passing |
| CSV escaping | browser check of `downloadRosterCsv` output | manual | passed Dec 4 |
| Real phone + PLDT | manual | S05 | not run |

Gaps: no automated UI tests; realtime delivery at 80 players is S05's stress test.
