# Sprint plan (single status ledger)

Deadline: event on **Dec 5, 2026**. Order = build order. Each slice ends with something that works end to end. If time runs out, S05 polish shrinks first; S01 to S04 do not.

| ID | Outcome | Acceptance | Depends | Status | Record |
| --- | --- | --- | --- | --- | --- |
| S01 | Foundation: app scaffold, Supabase schema + RLS + RPCs, admin login, base XP styles, first Vercel deploy | A5 (secrecy denied paths) | accounts ready | Done | [S01](sprints/S01.md) |
| S02 | Lobby: join + privacy consent, lock/deadline, QR on host, roster + CSV export, device reset + rejoin | A1, A2, A3, A11, A12 | S01 | Implemented | [S02](sprints/S02.md) |
| S03 | Text round end to end: start, timer, submit, review groups (poison-word flag), reveal, auto-eliminate, live player result, reconnect refetch, host screen | A4, A6, A7, A13 | S02 | Implemented | [S03](sprints/S03.md) |
| S04 | Cam round + safety tools: cam mode, name search eliminate, revive, undo round, end game + winners | A7, A8 | S03 | Implemented (built with S03) | [S03](sprints/S03.md) |
| S05 | Event readiness: XP polish, 80-player stress test, real iPhone + PLDT check, committee test run | A9, A10 | S04 | In progress: 80- and 100-bot runs passed, polish done; real iPhone + PLDT check and committee run-through left | [testing](testing.md) |
| S06 | Crowd poison: text rounds have no preset poison; officers tick the most common answer group(s) (spellings merged by hand) and reveal | A6 | S05 | Implemented (Dec 4 evening) | [S06](sprints/S06.md) |

## Cut list if we fall behind (cut in this order)

1. CSV export (cross-check from the roster screen instead)
2. QR code (paste the link in Teams chat)
3. XP polish beyond the basic window chrome
4. Undo round (revive players one by one)

Never cut: join + lock, grouped review, reveal, revive, reconnect refetch, secrecy rules.

## Current handoff

**Dec 5 (event day, before 6 PM):** live on main: sudden death for the last 2 to 5 players (fastest answer wins), and officers edit the ready-made list with **Edit list** beside Ready-made rounds (select all / delete selected, add many by pasting, and ready-made camera rounds). Typed camera rounds (Merwin's pick, the GC agreed): a camera round with no poison item has players hold the item up and type it; the most common typed item is the poison; camera officers mark mismatches before the reveal. Officer-picked poison items still work, several with commas. Not checked on a real phone yet. After the 3 PM committee test: Close answers early and a no-poison Reveal need a second click, and rounds are numbered in play order (1, 2, 3) whichever queued round is picked; text-round officers can group spellings (Group as one answer) so counts add up; about 3:50 PM the committee dropped camera rounds: Game 2 is a second text game. Committee guide for the whole game: [how-to-play.md](how-to-play.md). Cam photos (capture on the phone, officers check) are built on branch `cam-photos` but **not used tonight**; camera rounds stay Teams camera + officers marking Out by hand. No pushes to main from 6 PM until the event ends.

Earlier notes (Dec 4):

**[S06 crowd poison](sprints/S06.md) is built and live (Dec 4, about 8 PM)**; committee test run proposed for 9 PM. Merwin realized the app makes officers pick the poison, but the game he meant is: officers set only the category, the most common answer is the poison, officers take out trolls and merge spellings ("mango", "mangga", "manggo") by hand before the reveal. Text rounds only; cam rounds keep an officer-picked poison. AI spelling grouping only later, if time allows.

Where things stand (Dec 4, about 5 PM):
- Live: https://msc-poison-game.vercel.app (private repo `generosomm/msc-poison-game`, Vercel auto-deploys main). Supabase project `msc-poison-game`, migrations 001 to 009 applied, DB suite passes (`node scripts/test-db.mjs`).
- Built and tested: join + privacy notice, lobby, text and cam rounds, answer review (troll/check), reveal, undo (keeps troll rulings), revive, remove, end + winners, host screen (sounds, confetti, every answer shown after the reveal with no names, compact layout), adjustable number of winners (target), officer "Every player's answer" list.
- Tests: 80-bot and 100-bot runs, 0 errors, every transition under 1 s ([testing](testing.md)). Phone player count fix verified on the live site.
- Officers: all 8 GC members have logins (`<firstname>@msc-poison-game.app`, passwords in `private/officer-logins.txt`); Merwin posted them in the GC (his call: all members are officers). Christian (yanvil19) has repo access.
- Cleaned Dec 4 about 8:30 PM (Merwin's go-ahead): all 12 ended test games, 223 anonymous test accounts and the test officer deleted; 0 games, 0 players. Officers: Merwin's Gmail + the 8 GC logins, renamed to `<firstname>@msc-poison-game.app` (same passwords; the GC pin still shows the old `.test` emails and needs reposting).

Launch polish (Dec 4, about 9 PM, live): link preview image and tags for Teams/Messenger, flask icon, robots.txt + sitemap (`/admin` and `/host` noindex), real 404 for unknown paths, security headers with a CSP limited to this site + the Supabase project (realtime checked on live), officer/host code loaded only on their pages, phone touches (bubbling flask while waiting, lock-in stamp + buzz, survive bounce + delayed buzz, shake when out).

Still open:
1. Committee test run (proposed 9 PM, Dec 4) with 3 to 5 real phones. Also check there on real phones: survive and out screens, and that a poisoned phone never flashes "You survived!" before the out screen. Cam rounds were tested in a browser on Dec 4 ([testing](testing.md)); try one with real cameras in the Teams call.
   Sound (added Dec 4, checked only in Chrome by counting notes, not by ear): on a real iPhone, join with sounds on, switch to Teams and back, tap once, and check the next lock-in clicks. The iPhone silent switch mutes web audio. Host: share with "Include computer sound" and check the music and ticks reach the call. Also look at the screens on a real iPad (portrait and landscape).
2. GC answers: tie rule (default all tied out) and what happens when every answer is different (default: only non-answerers out).
3. Merwin: change the "mscadmin" password that was posted in the GC; approve the round list (`private/rounds-draft.txt`, needs rewriting to categories only for text rounds).
4. Real phone check (iPhone + PLDT, switching apps mid-round, A13) and host sound through Teams.
5. Not measured: host reveal with many long answers (up to 60 characters). After an Undo the host still shows that round's bars with "0 out this round".
6. After the event: restore the paused `ojt-hunter` Supabase project; within 30 days keep only winners and final results, delete the rest (privacy notice; steps in event-day.md > After the event).

## Pending decisions (do not block S01)

Round content, admin emails, privacy contact + retention, MSC logo, winner count. Tracked in [PRODUCT.md](../PRODUCT.md#inputs-still-needed-from-the-committee).
