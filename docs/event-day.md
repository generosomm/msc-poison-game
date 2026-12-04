# Event day run sheet (draft)

## Roles

| Role | Person | Screen |
| --- | --- | --- |
| Host | [name] | `/host` screen-shared in Teams + `/admin` on a second window |
| Answer reviewers | 1 to 2 officers | `/admin` grouped answers tab |
| Cam eliminators | 2 to 3 officers, each watching part of the Teams grid | `/admin` roster search |
| Attendance checker | [name] | Teams attendance CSV vs roster export |

## Adding an officer

1. Supabase dashboard > Authentication > Users > Add user > Create new user, with their email and a password they choose, and **Auto Confirm User** ticked.
2. Make them an officer (Merwin or Claude runs this):
   `insert into public.admins (user_id) select id from auth.users where lower(email) = lower('<email>') and not is_anonymous;`
3. They sign in at https://msc-poison-game.vercel.app/admin.

Remove one with `delete from public.admins where user_id = (select id from auth.users where lower(email) = lower('<email>'));`

## Before the lobby opens

1. Test data deleted (run in the Supabase SQL editor, in this order): `delete from auth.users where id in (select auth_uid from public.players where full_name like 'Stress Bot %');` then `delete from public.games where phase = 'ended';` (removes the test, rehearsal and stress games with their players and answers). Never run `npm run test:db` during the event. Test game "Test run (Claude)" ended/deleted, test officer `claude-test@msc-poison-game.test` deleted (Supabase > Authentication > Users), real game created, rounds loaded and checked by a second officer.
2. All admins signed in. Host screen readable in a test screen share. **Share the `/host` window only, never the whole screen**: the admin panel shows every poison.
3. Supabase project awake (open the dashboard that morning).

## After the event (deadline: Jan 4, 2027, the 30-day promise in the privacy notice)

1. Export the final roster CSV if winners need it for prizes.
2. Delete game data: `delete from public.games;` (cascades to rounds, secrets, players, answers).
3. Delete anonymous player accounts: `delete from auth.users where is_anonymous;` (deleting players does not remove these).
4. Delete the test officer `claude-test@msc-poison-game.test` if still there.
5. Restore the paused Supabase project **ojt-hunter** (dashboard > project > Restore).

## Round content format

Send to Merwin as a sheet, one row per round. Aliases are other spellings of the poison that should also eliminate.

| # | Mode | Category | Poison | Aliases |
| --- | --- | --- | --- | --- |
| 1 | text | NU-L Office | SDAO | student development and activities office; sdao office |
| 2 | cam | Musical Instrument | Guitar | |

Keep this sheet private: anyone who sees it knows every poison.

## Live rules to announce

One answer per round, typed in the site. No answer before the timer = eliminated. Troll answers get eliminated by officers. Lag issues: message the host in Teams chat; officers can revive.
