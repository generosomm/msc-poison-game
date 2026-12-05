# Project: stack, architecture, data contract

## Stack (chosen for a one-day solo build)

| Part | Choice | Why |
| --- | --- | --- |
| Frontend | Vite + React + TypeScript, static SPA | fast to build, deploys as plain files, no server to babysit |
| Hosting | Vercel (Hobby) on `*.vercel.app` | free, HTTPS by default; custom domain via Cloudflare only if PLDT testing shows a problem |
| Data + realtime | Supabase (Free): Postgres, Realtime, Auth | one service for storage, live updates and login |
| Player identity | Supabase **anonymous sign-in** | gives each device a session id without accounts, so the database can enforce "one device per player" |
| Admin identity | Supabase email + password, accounts created by Merwin | only listed officers get admin powers |
| Routing | `/` player, `/admin` control panel, `/host` big screen for screen share | |

No Vercel serverless functions. Every rule (timer, secrecy, elimination) lives in Postgres: Row Level Security plus `security definer` functions (RPCs). The browser only calls those RPCs and listens for changes.

**To verify before building** (do not assume): Supabase Free realtime connection and message limits, the anonymous sign-in rate limit (default is low per IP and must be raised for the 80-player stress test), and that a Free project pauses after inactivity (keep it active before the event).

## Data model (Postgres, `public` schema)

| Table | Key columns | Who can read |
| --- | --- | --- |
| `games` | id, phase (`lobby`/`playing`/`ended`), lobby_open, join_deadline, current_round_id, updated_at | everyone |
| `game_stats` | game_id, player_count, alive_count, updated_at (migration 004) | everyone |
| `rounds` | id, game_id, number, mode (`text`/`cam`), on_cam (Dec 5: a typed camera round, stored as a text round), category, status (`draft`/`open`/`closed`/`revealed`), ends_at, revealed_answer | players: non-draft only; admins: all |
| `round_secrets` | round_id, poison, aliases[] | admins only |
| `players` | id (own uuid), auth_uid (unique, nullable), rejoin_allowed, game_id, full_name, name_key (unique per game), status (`alive`/`eliminated`), eliminated_round_id, eliminated_reason, consent_at | own row (`auth_uid = auth.uid()`); admins all |
| `answers` | round_id, player_id, raw, normalized, submitted_at; unique (round_id, player_id) | own rows; admins all |
| `round_presets` | id, level (`narrow`/`medium`/`broad`), mode, category, poison, position (Dec 5) | admins only; changed only through `save_round_preset` / `delete_round_preset` |
| `admins` | user_id | admins |

Direct inserts/updates are denied to players. Everything goes through RPCs.

The player id is separate from the device session on purpose: if a phone dies or the player switches from the Teams in-app browser to Safari after the lobby locks, an admin runs `reset_player_device`, which clears `auth_uid` and sets `rejoin_allowed`. `join_game` with the same name then rebinds the new device to the existing row, keeping status and answers.

## Security rules (hard)

- **Anonymous players get Supabase's `authenticated` role too.** So no policy or RPC may treat "authenticated" as "officer". Every admin-only policy and RPC checks `is_admin()` (lookup in `admins`).
- Admin RPCs: `revoke execute ... from anon, public`; grant only to `authenticated`, then check `is_admin()` inside.
- Supabase's "allow new sign-ups" must stay **on**: turning it off also blocks anonymous sign-ins (tested Dec 4). Email sign-ups are neutralised instead: email confirmation is required, the built-in mailer only reaches team members, and a confirmed stranger is still just a non-admin. Officer accounts are created by hand in the dashboard. Auth settings live in `supabase/config.jsonc` and are applied with `supabase config push`.
- Players join from **anonymous sessions only** (`join_game` raises `officer_session` otherwise, migration 003); the player page tells a signed-in officer to use a private window.
- `/host` is screen-shared, and the host is an admin, so the database would let it read secrets. `/host` code reads only `rounds.revealed_answer` and never queries `round_secrets`. This is a UI guard, not a database rule, so it is checked in review. On event day share the `/host` window, never the whole screen.

## RPCs

Player: `server_now()`, `join_game(full_name, consent)` (also rebinds a reset player), `submit_answer(round_id, text)`.
Admin (each checks `is_admin()`): `set_lobby(open, deadline)`, `create_round(mode, category, poison, aliases)`, `start_round(round_id, seconds)`, `close_round`, `eliminate_answer_group(round_id, normalized)`, `reveal_round` (poison matches + non-submitters, one transaction), `eliminate_player`, `revive_player`, `undo_round`, `reset_player_device`, `end_game`, and since migration 006 `delete_round` (drafts, renumbers), `remove_player` (fake or rude names), `round_results` (what `/host` may show: answered count; answer groups only after the reveal; since migration 008 every group plus `no_answer` and `ruled_out` counts so the screen adds up, troll groups only counted, never shown, no names), and since migration 007 `set_target_winners(game_id, target)` (1 to 100 or null; a display goal only, the game never ends by itself). Dec 5: `set_round_level` (narrow/medium/broad), `start_sudden_death(round_id, seconds)` + `reveal_sudden_death(round_id)` (fastest answer from a player still in wins), and `save_round_preset(id, level, category, mode, poison)` / `delete_round_preset(id)` / `delete_round_presets(ids[])` (returns how many were deleted) and `set_preset_answers(id, answers text)` (Dec 5: comma-separated accepted answers, stored with normalized keys; the officer answer review shows unlisted answers first) for the ready-made list (a camera preset's poison is optional since migration 20261205090000; empty = typed camera round). Since migration 20261205100000, `start_round` and `start_sudden_death` give the started round the next play number (one after the highest non-draft round) and move the queued rounds in between down one, so rounds read 1, 2, 3 in play order whichever draft was picked. Also since migration 20261205090000 `create_round(..., p_on_cam)`: with mode `text`, `on_cam = true` makes a typed camera round (players hold the item up and type it; the most common typed item is the poison, so all text logic applies); a `cam` round still needs its poison, which may list several items with commas (null id adds; trims the category, 1 to 80 characters, refuses the same category twice in a level with `preset_exists`; a moved category goes to the end of its new level).

Rules inside the RPCs:
- Timer is the server's `ends_at`; `submit_answer` refuses after `ends_at` + 2 s grace. Clients show a countdown corrected by `server_now()`.
- Answer normalization: lowercase, trim, strip accents and punctuation, collapse spaces, max 60 characters (answers up to 60 typed characters). Lives only in SQL (`private.normalize_answer`); the server is the only judge.
- Eliminations are idempotent (`where status = 'alive'`), so two admins clicking the same player is safe. `game_stats` counts are recomputed in the same transaction.

## Realtime

**Budget.** Supabase Free allows 100 realtime messages per second, and one change delivered to N subscribers counts as N messages. With ~85 clients, anything every player watches must change rarely. So since migration 004 only two tables are published (a DB test enforces this):

- `games`: watched by everyone. It changes only on transitions: lobby open/lock/deadline, round start (`start_round`), round close and reveal (trigger), revivals (one statement-level trigger per RPC, not per row), end. About one message per client per transition.
- `game_stats`: counts, plus a touch on device reset. Watched only by officer and host screens, one channel each (the roster refetch; counts are derived from the roster), with a 5 s roster poll as backup. Changes on every join and elimination.

`games.updated_at` moves on every write to `games` (trigger, migration 005), so it is a reliable "re-read" signal. DB tests count writes to `games` per call (`pg_stat_xact_user_tables`): exactly one for set_lobby, start_round, close, reveal, undo, revive, end_game; zero for joins and eliminations. Keep it that way: two writes in one call doubles the burst.

`players`, `rounds` and `answers` are not published. Players re-read their own row whenever `games.updated_at` changes and every 10 s (that poll is how a cam elimination reaches a phone), read counts every 15 s, and re-read `games` every 8 s as a safety net. S03 must follow the same rule: player screens read the current round when `games` changes; the officer answer review refreshes on a short poll while a round is open, not through a published table. Stress test confirms delivery at 80 players (A9).

**Reconnect = refetch.** Phones drop the websocket when the browser goes to the background (very likely here, since players switch between the Teams app and the browser), and missed changes are not replayed. On every reconnect and every `visibilitychange` back to visible, the client re-reads the game row, the current round and its own player row. The player screen shows the category and countdown itself, so nobody depends on seeing the screen share.

In the admin review, answer groups that contain the poison or an alias as a word (e.g. "the sdao") are flagged, because alias matching is exact only.

## Folders (after scaffolding)

```
src/            React app (player, admin, host routes)
supabase/       migrations/ (schema, RLS, RPCs), seed.sql
scripts/        stress-test (80 simulated players)
docs/           plan, sprints, testing, event day
```

## Environment

`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (public by design; safe only because of RLS). Set in `.env.local` and in Vercel for Production, Preview and Development. The secret / service-role key never goes in the frontend, Git or Vercel env for the app. `.env.local` stays gitignored; `.env.example` lists the names.

Supabase project: `msc-poison-game`, ref `nbbwmdjcbzgiggkhdbwc`, region ap-southeast-1 (Singapore), Free plan, linked in `supabase/`. Anonymous sign-in rate limit raised to 300/hour/IP for the stress test.
