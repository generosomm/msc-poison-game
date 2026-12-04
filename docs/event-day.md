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

## Running the game (officer page `/admin`)

1. **Host setup**: open `/host` in its own browser window and share **only that window** in Teams, with **Include computer sound** on. Click **Sound off** in the taskbar once so it says **Sound on**.
2. **Lobby**: pick a join time limit (10 min is plenty) and **Open lobby**. The host screen shows the QR code and names as people join. A rude or fake name: **Remove** in the player list.
3. **Rounds**: paste the approved list into **Add rounds** (one line per round). The **Next round** box always shows the next one with its poison: pick the timer (text 20 s, cam 30 s) and **Start**. Starting the first round locks the lobby.
4. **Text round**: watch **Answers**. "Poison" groups go out on the reveal by themselves. "Check" = contains the poison word or a plural: click **Out: counts as poison** if it should count. Rude or joke answers: **Out: troll**. When the timer ends, the button turns into **Reveal the poison** (2 s after zero).
5. **Cam round**: **Reveal** after the timer, then cam officers search each name showing the poison and click **Out**. Clicked the wrong person? **Revive** is in the same spot.
6. **Mistakes and lag**: **Revive** one player, or **Undo round** to bring back everyone out in that round. If everyone is out, the page says so: Undo and play another round.
7. **Player changed phones or browsers**: **Reset device**, then they enter the same name on the new device (works even with the lobby locked).
8. **End**: **End game** (click twice). Phones show win or game over, the host screen shows the winners with confetti, and the officer page lists the winners with an **Export final roster CSV** button.
9. Give each click a moment: don't press Reveal and the next Start in the same second (the realtime budget allows about one transition per second).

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
