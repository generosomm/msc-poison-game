# Event day run sheet (draft)

The whole game in plain words (rules to announce, the 1-hour plan, roles): [how-to-play.md](how-to-play.md). This page is the button-by-button version for officers.

## Roles

| Role | Person | Screen |
| --- | --- | --- |
| Host | [name] | `/host` screen-shared in Teams + `/admin` on a second window |
| Answer reviewers | 1 to 2 officers | `/admin` grouped answers tab |
| Cam eliminators | Not needed tonight (camera rounds dropped Dec 5); only for camera rounds | `/admin` roster search |
| Attendance checker | [name] | Teams attendance CSV vs roster export |

## Officer logins

Created Dec 4 (Merwin's go-ahead): logins for all 8 GC members: Amir, Christian, Ethan, Juliane, Lashawn, Matthew, Merwin and Nichole (`<firstname>@msc-poison-game.app`), already confirmed and on the officer list. Passwords live in `private/officer-logins.txt` (gitignored). Merwin decided to post the list in the committee GC, since every member is an officer; `private/gc-officer-logins.txt` has the ready message. Never post it anywhere players can see. Add more with `scripts/create-officers.mjs` (usage at the top of the file).

## Adding an officer by hand

1. Supabase dashboard > Authentication > Users > Add user > Create new user, with their email and a password they choose, and **Auto Confirm User** ticked.
2. Make them an officer (Merwin runs this):
   `insert into public.admins (user_id) select id from auth.users where lower(email) = lower('<email>') and not is_anonymous;`
3. They sign in at https://msc-poison-game.vercel.app/admin.

Remove one with `delete from public.admins where user_id = (select id from auth.users where lower(email) = lower('<email>'));`

## Before the lobby opens

1. **Clean out all test data** (before the lobby opens; dry-run Dec 4 in a rolled-back transaction: leaves 0 games, 0 players, 0 anonymous accounts; the officer accounts stay, only the test officer goes). End any running test game first in `/admin`, then paste this whole block into Supabase > SQL Editor and run it once:

   ```sql
   -- 1. stress-bot accounts
   delete from auth.users where id in (select auth_uid from public.players where full_name like 'Stress Bot %');
   -- 2. every ended test game (cascades rounds, secrets, players, answers).
   --    This also empties "Past games and reports". Run it ONLY before the real game is created,
   --    never after the event: it would delete the real game's history and winners.
   delete from public.games where phase = 'ended';
   -- 3. leftover anonymous test accounts (ONLY before the lobby opens: real players are anonymous too)
   delete from auth.users where is_anonymous;
   ```

   Then create the real game and have **one** officer paste the approved rounds (two people pasting = every round twice). A second officer checks the list. Never run `npm run test:db` during the event.
2. All admins signed in. Host screen readable in a test screen share. **Share the `/host` window only, never the whole screen**: the admin panel shows every poison. In Teams, turn on **Include computer sound** when sharing, then click **Sound on** (and **Music on** for the lobby) in the host taskbar. Music plays only while players join and stops when the first round starts.
3. Supabase project awake (open the dashboard that morning).
4. **No pushes to main from 6 PM until the event ends.** Every push redeploys, and officer/host screens load in pieces: a tab opened before a deploy can fail to open them until it is reloaded.

## Running the game (officer page `/admin`)

1. **Host setup**: click **Open host screen (new window)** on the officer page; it opens `/host` in its own window (if the browser blocks popups it opens a tab: drag that tab out into its own window). Share **only that window** in Teams, never a window that also has the officer page in a tab, with **Include computer sound** on. Click **Sound off** in the taskbar once so it says **Sound on**. Keep the host window **uncovered** (a second monitor is best): Windows treats a fully covered window as hidden and the browser then slows its timer. The officer page catches up the moment you look at it.
2. **Number of winners** (optional): type it under the lobby controls and press **Set**. Phones and the host screen show "the last N win". The game never ends by itself: when the officer page says the target is reached, press **End game**. If a round drops below the target, either end with fewer winners or **Undo round** and play another.
3. **Lobby**: pick a join time limit (10 min is plenty) and **Open lobby**. The host screen shows the QR code and names as people join. A rude or fake name: **Remove** in the player list.
4. **Rounds**: in **Add rounds**, **Ready-made rounds** adds the committee list by level (**Narrow**, **Medium**, **Broad** or **All**; two clicks each, and it skips categories the game already has). Add your own with the quick form (pick a **Level**; the category box suggests unused ready-made ones) or **Bulk add** (put `narrow |`, `medium |` or `broad |` before a line, or set a level for every line). Change a queued round's level in **All rounds**. Narrow = few likely answers, so more players go out; Broad = many answers, so fewer go out. The **Next round** box shows the first queued round; **Play next** has one short dropdown per level, so pick a Broad one if too many are going out and a Narrow one if nobody is (the blue note after each reveal says how many went out and how many more must go to reach the number of winners). The ready-made list lives in the officer-only `round_presets` table. To change it, press **Edit list** beside **Ready-made rounds** and pick **Text rounds** or **Camera rounds**: rename a category or move it to another level (then **Save**), **Delete** it (click twice), or type a new one in the **Add a … category** box at the end of a level (camera rounds: the **Poison item** is optional; leave it empty and players type what they show). To delete many, tick rows or **Select all** (whole list or one level), then **Delete selected** (click twice, no undo). To add many, press **Add many …** under a level and paste one per line (camera: just the category, or `category | poison item(s)`); lines already there are skipped. The add buttons have one row per type: **Text** for the text game, **Camera** for the camera game; a ready-made camera category picked in the quick form fills in its poison item. Changes are saved for every game at once; rounds already added to a game are copies and do not change (fix those in **All rounds**). The same category twice in one level is refused. Do not re-run `private/round-presets.sql` (gitignored) in normal use: it deletes the whole list first and puts the original back, wiping edits made with **Edit list**. If the list is deleted by mistake (Select all + Delete selected has no undo), Merwin re-runs it: that brings back the original text list but loses later edits and every camera preset. Rounds already queued in a game are copies and are not affected. Text rounds and typed camera rounds (**Cam (typed)**) say the poison is the most common answer; officer-picked cam rounds (**Cam**) show the poison item(s). The timer starts at 2 minutes; pick another, or **Custom…** to type any time from 5 seconds to 10 minutes (600). Each new round starts back at 2 minutes. Press **Start**. Rounds are numbered in the order they are played: whichever queued round you pick becomes the next number (1, 2, 3…), and the rounds still queued move down. Starting the first round locks the lobby. When everyone still in has answered, a green note appears and the host says **Everyone answered!**: press **Close answers now** to skip the rest of the timer.
5. **Text round (crowd poison)**: **only the Host ticks Poison and presses Reveal** (ticks are saved on that screen only, not shared between officers). Other officers use **Out: troll** and call out spelling variants in the chat. When the timer ends, in **Answers**: (1) **Out: troll** every rude, joke or off-category answer (if the category has an **Answer list** in Edit list, only the answers under "Not on the answer list: check these" need checking); (2) group spellings of the same answer: tick **Group** on mango, mangga and apple mango, then **Group as one answer**: they become one row with the counts added, and **Ungroup** splits them again. Groups are on the Host's screen only (kept if the page reloads); reviewers call out spellings in the chat. The most common answer, counting groups, already has **Poison** ticked (a tie ticks all of them); untick or tick to change the pick; (3) press **Reveal the poison** (2 s after zero). Nothing ticked = **Reveal (no poison this round)**, which asks for a second click: only players who did not answer go out. **Close answers early** (before everyone answered) also asks for a second click and says how many have not answered: they go out. Only the Host presses these (Dec 5 test: an early close put out a player still typing, and a reveal went out with the most common answer unticked). The host then shows **every** answer (no names), so a rude answer left in before the reveal is on the Teams screen: clear trolls first. Undo round never brings back a troll ruling. **Every player's answer** (under the answers, and after the reveal) lists each name with their answer and status, for questions like "bakit ako out?".
6. **Camera rounds (not used tonight; dropped Dec 5).** **Typed camera round** (**Cam (typed)**: the poison item was left empty): players hold the item up on camera **and** type what it is. **Before the reveal**, cam officers compare each camera with **Every player's answer** (under the answers) and mark **Out** anyone whose camera shows nothing or does not match what they typed. Meanwhile the Host does step 5 (the most common typed item has **Poison** ticked; also tick its other spellings, like "cap" and "caps"), and presses **Reveal** only when the cam officers say they are done. A **Camera check** countdown of 30 seconds starts when answers close (timer end or Close answers early) and shows on the officer page, the host screen and phones; Reveal stays locked until it reaches 0. 0:00 is the earliest Reveal can happen, not a deadline: with many cameras, keep waiting for the cam officers. Players who typed nothing go out at the reveal, as in text rounds. Sudden death is the same typed sudden death as Game 1. **Undo round** on a typed camera round also brings back the players marked out for a camera mismatch in that round (only troll rulings stay).

   **Officer-picked cam round** (**Cam**: officers typed the poison item(s), several allowed with commas, like "Hat, Cap"): **Reveal** after the timer. Players keep their answer on camera; their phones say "officers are checking the cameras" (no "You survived!" yet). Cam officers click **Find players to mark out** (jumps to the player search), type each name showing the poison and click **Out** (one click, no confirm). A marked phone switches to the out screen within about 3 s while the game page is on screen (a phone on the Teams app catches up when the player switches back). Clicked the wrong person? **Revive** is in the same spot. Start the next round only when the cam officers say they are done: survivors learn they survived when the next round starts, and a player marked after that counts as out by hand in the new round (Undo of the cam round will not bring them back).
7. **Mistakes and lag**: **Revive** one player, or **Undo round** to bring back everyone out in that round. If everyone is out, the page says so: Undo and play another round.
8. **Player changed phones or browsers**: **Reset device**, then they enter the same name on the new device (works even with the lobby locked).
9. **End**: **End game** (click twice). Phones show win or game over, the host screen shows the winners with confetti, and the officer page lists the winners with an **Export final roster CSV** button.
10. Give each click a moment: don't press Reveal and the next Start in the same second (the realtime budget allows about one transition per second).

## Two games, 1 winner each (decided Dec 5)

1. **Game 1: text.** Create it (title like "MSC Poison Game: Text"), set **Number of winners** to 1, add text rounds (Ready-made rounds), open the lobby. Play until 1 is left.
2. **Sudden death** (2 to 5 left; a text round cannot split 2 players): First, **MSC officers cannot win**: when 5 or fewer are left, press **Put MSC officers out (n)** in the Players list (it lists their names; click again to confirm) and say so in Teams. The Next round panel shows a red note while officers are still in near the end, and the Players list shows "Still in: N (n MSC officers)" and an **Officer** tag. If you **Undo** the round before that, check the count again: officers put out during a round can come back with the undo. Then in **Next round**, pick a text round, tick **Play this as sudden death** (the timer switches to 15 seconds) and tell the finalists in Teams to keep the game page open on screen. Press **Start sudden death**. Phones and the host count down 3-2-1 (5 s), then the category appears; answers sent before that are refused. The officer page lists the answers fastest first with their times; **Out: troll** on a joke answer makes the next fastest win (the host shows only how many answered). When everyone has answered press **Close answers now**, then **Reveal: <name> wins**. The host says "And the winner is…", then shows the winner with confetti and every answer with its time. Then **End game**. **Undo round** brings everyone back if something went wrong; play another sudden death. Nobody answered = everyone still in goes out: Undo and play again.
3. **Everyone went out in one round** (the last few typed the same answer): press **Undo round** and play another round.
4. **Game 2: text too** (camera rounds were dropped on Dec 5 after the committee test). After ending game 1, create game 2 ("MSC Poison Game: Game 2"), set winners to 1, add text rounds not played in Game 1 (Ready-made rounds, or quick add), open the lobby. Players open the same link and type their name again; the same phone can join the new game, even players who went out in Game 1. Same steps as Game 1, ending with sudden death.
5. Each game has its own report and **Awards** under **Past games and reports**.

## After the event (deadline: Jan 4, 2027, the 30-day promise in the privacy notice)

1. Pick the certificate awards in the game report (**Awards**) and export the full report CSV, both before step 2 removes the answers.
2. Delete everything except winners and final results: run the **Retention** SQL under "After the event: history and reports" below for each game. Never `delete from public.games` after the event: that deletes the winners and the reports too.
3. Delete anonymous player accounts: `delete from auth.users where is_anonymous;` (the players table keeps winners' names; their link to the account just becomes empty).
4. (Done Dec 4: the test officer account is deleted.)
5. Restore the paused Supabase project **ojt-hunter** (dashboard > project > Restore).

## Round content format

One line per round, pasted into **Add rounds**. Text rounds need only the category (the most common answer becomes the poison). Cam rounds: `cam | category` is a typed camera round (players hold the item up and type it; the most common is the poison). `cam | category | Hat, Cap` sets the poison item(s) yourself.

```
text | NU-L Office
text | Fruit
cam | Something for rainy days
cam | Musical instrument | Guitar
```

About 15 rounds fit the one-hour game (2 to 3 minutes each with the reveal). Keep the cam poisons private: anyone who sees them knows the answer. (Optional: `text | category | poison | spellings` still works and pre-ticks that poison instead of the most common answer.)

## Live rules to announce

One answer per round, typed in the site. No answer before the timer = eliminated. Troll answers get eliminated by officers. Lag issues: message the host in Teams chat; officers can revive.

## After the event: history and reports

- In `/admin`, open **Past games and reports** (bottom of the panel) and click the game. The report shows the winners, players left after each round, every round (poison, top answers, who went out) and every player's result.
- Click **Export full report (CSV)** and keep the file: one row per player with their result and every answer.
- Sudden-death rounds show as "Sudden death" in the report and are left out of the awards.
- **Awards** (in the report, for certificates; the prize is certificates only): **Most unique answers** (rounds where nobody else gave the same answer) and **Crowd reader** (rounds where their answer was in the biggest group that was not the poison) are counted from revealed text rounds, trolls left out; tick **Winners only** to limit them to winners. For **Wittiest answer**, open the one-of-a-kind answers list and pick. The CSV has the counts as columns. Pick the awards before the 30-day cleanup deletes the answers.
- Never run the cleanup SQL above after the event; it deletes ended games and their reports.
- Retention (privacy notice, changed Dec 4): **keep winners' names and each game's final results; delete all other game data within 30 days** (by Jan 4, 2027). Before then:
  1. Export the full report CSV if you want it, then cut it down to the winners and the round results (delete the other players' rows and the answer columns), or delete the file.
  2. In Supabase > SQL Editor, for each finished game (its id is in the report's address, `#report-<id>`):

     ```sql
     delete from public.answers where round_id in (select id from public.rounds where game_id = '<game id>');
     delete from public.players where game_id = '<game id>' and status <> 'alive';
     ```

     The report then keeps the winners, each round's category and poison, and the game's date. Per-round answer counts and the eliminated players' names are gone, as the notice promises.
