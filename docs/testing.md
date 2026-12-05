# Testing

Commands are pending until the app is scaffolded; record real ones here once they run.

| Layer | Tool | What it proves |
| --- | --- | --- |
| Unit | Vitest | answer normalizer, countdown math with server clock offset |
| Database rules | Node script using the public anon key, run as anonymous player / non-admin / admin | RLS and RPC refusals (A2, A4, A5), reveal counts (A6), concurrent eliminate (A7), revive/undo (A8) |
| Load | `scripts/stress-test`: 80 simulated players join, subscribe, submit, receive reveal | A9: no errors, every client sees its result, timing noted |
| Real devices | manual | iPhone Safari, Android Chrome, one phone on PLDT mobile/fiber (A10) |
| Rehearsal | committee test run in a Teams call | full flow with real people, host screen readable in screen share |

## Environments

- **Dev**: the Supabase project used while building. Tests and stress runs reset its data freely.
- **Event**: same project is acceptable for a one-day event, but the stress-test players are deleted and the game row reset before the lobby opens. Never run destructive scripts during the event.

## Rules

- A rendered button or success toast is not proof; check the database state or the other client's screen.
- Viewport emulation is labelled as emulation, not device testing.
- Stress test needs the Supabase anonymous sign-in rate limit raised first, or it fails at the limit and proves nothing.

## Commands (verified Dec 4)

| Command | What it does |
| --- | --- |
| `npm run test:db` | SQL rule tests on the linked project, rolled back afterwards |
| `npm run test:db -- --with-migrations` | same, replaying all migrations first (empty project only) |
| `npm run test:db -- --migration <file>` | same, applying one new migration first (test before `supabase db push --remote`) |
| `npm run test:api` | public-API check as an anonymous player (creates one anonymous user) |
| `npm run build` / `npm run lint` | type-check + build / oxlint |
| `node --env-file=.env.local scripts/stress.mjs --bots 80 --poison-word mango` | 80 bot players join the open game, answer each text round (10% type the poison word, 5% skip), and report delivery times when the game ends. The officer runs the game in `/admin` meanwhile. Bot sessions are reused from `.stress-bots.json` (gitignored). |

**Never run `npm run test:db` during the event**: it locks the live game row while it runs.

## Stress test result (Dec 4, live project)

Game "Stress test (Claude)": 80 bots joined in a 5 s rush, 3 rounds (text, cam, text), reveal, cam eliminations, undo, end. 0 errors. Officer page showed 80 players within 8 s of the start. Spread between the first and last bot seeing each transition: round start p95 0.23 s (max 0.29 s), reveal max 0.12 s, game end max 0.17 s. 640 realtime messages for 8 transitions (80 per transition), under the 100/s Free limit as long as two transitions are not clicked within the same second.

100 players (Dec 4, game "Stress 100 (Claude)", target 15 winners): 100 bots plus one real browser on the live site, 5 text rounds, undo, end. 0 errors. Every transition reached all 100 bots within 0.78 s (round start p95 at most 0.69 s, reveal max 0.26 s, game end max 0.04 s). 1200 realtime messages for 12 transitions (100 each), still at the 100/s limit, so leave a second between clicks. Found and fixed: phones showed the old player count for up to 15 s after a reveal (now refreshed on the reveal itself, checked on the live site). Host reveal checked at 1280x800 with 70 different answers: fits above the taskbar (compact layout above 12 answer groups).

Crowd poison (Dec 4 evening, game "Crowd test (Claude)"): 100 bots + one real browser, crowd round (mango auto-ticked, mangga merged by hand, 34 out), no-poison round (only the 4 non-answerers out), cam round, end. 0 errors, every transition reached all 100 bots within 0.96 s, 700 realtime messages for 7 transitions.

Cam rounds (Dec 4, about 8:30 PM, live site): officer on localhost, one phone-size browser on the live site, 20 bots; cam Fruit/Banana, text Color, cam Animal/Dog, revive, end. 0 bot errors. Found and fixed: (1) a browser holding a login deleted by the cleanup could not join ("Something went wrong", 409); it now starts a fresh login and retries (checked with that same stale login). (2) At a cam reveal every phone said "You survived!" before officers checked cameras; now "Keep it on camera, officers are checking" (checked). (3) A phone marked out took up to 10 s to notice; now 3 s polling during the camera check (measured: out screen within about 1 s of the click). Also seen working: lock-in stamp, text survive screen, host count going down live as officers mark players out. Test data deleted afterwards; a fresh empty "MSC Poison Game" was left in the lobby (closed).

## Ready-made list editor (Dec 5, localhost against the live database)

DB tests (`npm run test:db -- --migration supabase/migrations/20261205070000_edit_round_presets.sql`): add with trimmed spaces, same category in a level refused (any case), bad level, empty category, cam without a poison, rename, move to another level (goes to the end), same name in another level allowed, delete, deleting or saving a missing one, players refused. All passed; the suite fails without the migration.

In the browser (officer page, Chad's lobby game left untouched): **Edit list** opened the whole list; added "  Claude   test preset  " to Narrow (saved trimmed, Narrow 17); an existing Narrow category typed in lower case refused with the error under the Add box; renamed it and moved it to Broad (Narrow 16, Broad 17, the Broad add button updated); deleted it (counts back to where they started, 0 test rows in the database). Phone width 375 px: rows wrap, no sideways scroll (emulation, not a real phone).

Later Dec 5 (select all, add many, camera presets): `npm run test:db -- --migration supabase/migrations/20261205080000_delete_many_presets.sql` passed (delete many counts only rows that existed, empty or null list = 0, cam poison trimmed, players refused); the suite fails without it. In the browser: Add many in Broad with 3 lines (one a different-case repeat) added 2 and skipped 1; ticked those 2 and **Delete selected** removed them. Camera tab: added one with its poison item; Add many with a line missing its poison item added nothing and named the line; the fixed paste added 2; the add buttons showed a separate Camera row; the quick form filled in the poison item for a ready-made camera category; **Select all camera** + **Delete selected** removed all 3. Database afterwards: same text list as before, 0 camera presets, 0 test rows. Phone width 375 px (emulation): no sideways scroll.

Typed camera rounds (Dec 5, about 3 PM): `npm run test:db -- --migration supabase/migrations/20261205090000_camera_typed_rounds.sql` passed (a text round with `on_cam` is stored as typed camera, a `cam` round never gets `on_cam`, `on_cam` defaults to false, a camera preset with no poison saves, "  Phone,   Laptop " is tidied to "Phone, Laptop", an 81-character poison is refused, players cannot create rounds). In the browser (officer page on localhost, the empty lobby game): Quick add > Camera round with the poison empty added a "Cam (typed) Medium" draft whose Next round box says the poison is the most common answer; the database row was mode `text`, on_cam true; deleted right after (0 rounds again). Edit list > Camera rounds > Add many narrow with one line with no poison and one with "Hat,  Cap" saved both (poison shown as "Hat, Cap"), the Camera row showed Narrow (2) and All camera (2), then Select all camera + Delete selected (2) removed both (51 text, 0 camera presets again). The phone screen was checked in the dev gallery only (`/dev?s=camtyped`, 375 px wide): "Show on camera and type it", the hold-it-up hint and the answer box. Not tested: a real typed camera round with players, and real phones.

Committee test on the live site (Dec 5, about 3:05 PM, game "MSC Poison Game Cam Mode", 10 phones, typed camera rounds): answers arrived from every phone that sent one. Round 14 was closed with **Close answers early** 8 s before the timer while one iPhone player had not sent an answer (out: no answer), and was revealed with nothing ticked although "salt" was typed twice (the database did what it was sent). Fix: both buttons now need a second click and say what happens (checked in `/dev?s=running`).

Play-order round numbers (Dec 5, about 3:20 PM): `npm run test:db -- --migration supabase/migrations/20261205100000_play_order_numbers.sql` passed (a round queued 5th started as the 3rd round gets number 3, the queued ones move to 4 and 5, numbers stay 1..n) and the plain run fails on that check. Officer panel in `/dev?s=next`: picking queued round 7 shows "Round 3" and "Start round 3". Not tested yet with a real game.

Camera check window (Dec 5, about 3:35 PM): officer panel in `/dev?s=running&cam=1`: after the timer, Camera check 0:29 counting down and Reveal locked as "Reveal (after the camera check, 0:29)"; after 30 s, Reveal unlocked (still asks twice with nothing ticked). Text rounds have no check. The host screen and phone wording were checked by type-check only, not on screen.

Spelling groups (Dec 5, about 4 PM): grouping logic (`src/lib/answerGroups.ts`) checked with a Node script: counts add, the most common pick uses the total, the reveal keys include every spelling, a late answer joins its group, ungroup restores the rows. Officer panel in `/dev?s=running` with fake answers served in the browser (apple 4, mango 3, mangga 2, apple mango 1): before grouping apple was ticked; after grouping mango/mangga/apple mango (6) it was ticked and Reveal sent all three keys (request caught in the browser, never sent); the group survived a reload, a late mangga joined it, Ungroup split it. Not checked: the host screen bar merge on screen, and a real game.

Answer lists (Dec 5, about 4:20 PM): `npm run test:db -- --migration supabase/migrations/20261205110000_preset_answers.sql` passed (comma list tidied, duplicates dropped, keys normalized like player answers, empty clears, 61 characters refused, unknown preset refused, rename keeps the list, players forbidden). Officer page on localhost: added "TEST answers zz", saved "Jeepney, jeepney ,E-Jeepney,,  Modern   Jeepney, Tricycle" (saved as 4 answers, database keys checked), deleted it (30 text categories again). Answer review in `/dev?s=running` with fake data: kangkong and "Pizza lol" under "check these", the listed answers below; the category name matched ignoring case and spaces. Not checked in a real round.

## Click-testing officer + player in one browser

Officer and player share browser storage on the same address, so use two origins: officer at `http://localhost:5173/admin`, player at `http://[::1]:5173/`. A private window works too. Test officer login: `TEST_OFFICER_EMAIL` / `TEST_OFFICER_PASSWORD` in `.env.local` (delete the account before the event).
