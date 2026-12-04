# Sprint plan (single status ledger)

Deadline: event on **Dec 5, 2026**. Order = build order. Each slice ends with something that works end to end. If time runs out, S05 polish shrinks first; S01 to S04 do not.

| ID | Outcome | Acceptance | Depends | Status | Record |
| --- | --- | --- | --- | --- | --- |
| S01 | Foundation: app scaffold, Supabase schema + RLS + RPCs, admin login, base XP styles, first Vercel deploy | A5 (secrecy denied paths) | accounts ready | Done | [S01](sprints/S01.md) |
| S02 | Lobby: join + privacy consent, lock/deadline, QR on host, roster + CSV export, device reset + rejoin | A1, A2, A3, A11, A12 | S01 | Implemented | [S02](sprints/S02.md) |
| S03 | Text round end to end: start, timer, submit, review groups (poison-word flag), reveal, auto-eliminate, live player result, reconnect refetch, host screen | A4, A6, A7, A13 | S02 | Planned | create on start |
| S04 | Cam round + safety tools: cam mode, name search eliminate, revive, undo round, end game + winners | A7, A8 | S03 | Planned | create on start |
| S05 | Event readiness: XP polish, 80-player stress test, real iPhone + PLDT check, committee test run | A9, A10 | S04 | Planned | create on start |

## Cut list if we fall behind (cut in this order)

1. CSV export (cross-check from the roster screen instead)
2. QR code (paste the link in Teams chat)
3. XP polish beyond the basic window chrome
4. Undo round (revive players one by one)

Never cut: join + lock, grouped review, reveal, revive, reconnect refetch, secrecy rules.

## Current handoff

Planning docs written (Dec 4). Workflow: Universal Web Dev for the whole project in this conversation. Event: **Dec 5, 7:00 to 9:00 PM** (GC, Dec 4); the committee test run must finish well before 7 PM. Setup (Dec 4): Vite + React + TS starter deployed at https://msc-poison-game.vercel.app from private repo `generosomm/msc-poison-game` (Vercel Git-connected). Supabase CLI logged in. Merwin paused `ojt-hunter` to free a Supabase slot; restore it from the dashboard after the event. Supabase project `msc-poison-game` created (Singapore) and linked; anonymous sign-ins on and tested; sign-ups must stay on (see PROJECT.md security rules); public URL + publishable key set in `.env.local` and Vercel. Test anonymous users (from API smoke runs) get wiped with the pre-event reset. S01 done: schema, RLS, RPCs live and tested; Merwin is the first officer and signed in on the live site. S02 implemented (lobby, roster, host QR; officer sessions cannot join). Test officer `claude-test@msc-poison-game.test` (login in `.env.local`) and game "Test run (Claude)" exist for testing: delete both in the pre-event reset. Officer sessions cannot join (migration 003). Realtime fan-out fixed before S03 (migration 004): only `games` and `game_stats` are published, players poll their own row; S03 must keep player screens off published per-row tables (PROJECT.md > Realtime). S03 design note: reveal should follow the timer directly, without a separate close, so two transitions do not land in the same second. Next: S03 text round. Every GC member will be an officer (emails still to collect); the committee is still writing the rounds. Android + Converge loads the site; iPhone + PLDT still unchecked.

## Pending decisions (do not block S01)

Round content, admin emails, privacy contact + retention, MSC logo, winner count. Tracked in [PRODUCT.md](../PRODUCT.md#inputs-still-needed-from-the-committee).
