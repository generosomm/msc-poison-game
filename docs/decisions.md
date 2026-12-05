# Decisions (agreed in the Gaming Committee GC)

| Decision | Why | Who |
| --- | --- | --- |
| ~~Poison answer, not rarest answer~~ (replaced Dec 4) | Was: only an officer-picked hidden answer eliminates | Merwin's first reading of the idea |
| Crowd poison (Dec 4, replaces the row above) | Text rounds: officers set only the category; the most common answer is the poison; officers take out trolls and merge spellings by hand before the reveal. Cam rounds keep an officer-picked poison. See [S06](sprints/S06.md) | Merwin in the committee GC, Dec 4 |
| Individual (free-for-all), not teams | Teams run out of options too fast; more tension | Ethan, Christian |
| Type answers in the web app, no open mic / speech-to-text | 80 voices overlap and people copy what they hear | Merwin, accepted in GC |
| Cam round eliminated manually by officers, no AI detection | AI misreads blurry cams; several admins clicking is faster and fairer | Merwin, accepted in GC |
| No Chrome extension | Nobody installs anything; one link or QR | GC |
| Vercel + Supabase, free tiers | Realtime for 80 players, no server to run | Merwin |
| Join with full name only, lobby lock + join deadline, cross-check with Teams attendance CSV | Simple for players; stops dummy and late accounts | Ethan, Nichole, Merwin |
| No-submit = eliminated | Stops players hiding by not answering; admins can revive real lag cases | Merwin, Dec 4 |
| Admin review of grouped answers instead of a full list of valid answers per category | Writing every valid answer ahead of time is not realistic; grouped review catches trolls fast | proposed in this plan |
| Windows XP-inspired theme, this event only | Lashawn's pick | Lashawn |
| Data privacy notice before joining | Christian's request; SDAO handled by Merwin | Christian, Merwin |
| Core features first, extras after testing | Merwin to GC | Merwin |
| Keep winners' names and each game's final results as a record; delete all other game data within 30 days (Dec 4) | Officers want past games and winners for reference (game history in /admin). Privacy notice updated before the event; SDAO to be told | Merwin |
| Two separate games on Dec 5: one text-only game, then one cam-only game (Dec 5) | One prize per game, so more winners; each game gets its own report and awards | Merwin and Matthew |
| 1 winner per game (Dec 5) | Set **Number of winners** to 1 in each game. If the last few all type the same answer, the whole group goes out; use **Undo round** and play another | Merwin and Matthew |
| Sudden death for the last few players (Dec 5, replaces the bato-bato-pick idea) | A text round cannot split 2 players. With 2 to 5 left, an officer starts a text round as **sudden death**: phones and the host count 3-2-1 (the round opens 5 s after Start, so every phone has it), then the fastest answer from a player still in wins and everyone else still in goes out. The host shows only "X of N answered" until the reveal, then the winner and every answer with its time. Officers can rule out a troll answer first; Undo works as usual | Merwin (committee asked for it) |
| Prize (Dec 5) | Certificates only | Committee |
| Officers edit the ready-made list on the officer page (Dec 5) | **Edit list** beside Ready-made rounds: rename, change level, delete, add; later the same day select all / delete selected, add many by pasting lines, and ready-made **camera** rounds (category + poison item) kept apart from text rounds, since the two games are separate. Saved in the officer-only `round_presets` table for every game; rounds already in a game do not change. The list still never ships in the site code | Merwin |
| Camera rounds: players hold the item up and type it (Dec 5) | Default for Game 2: leave the poison empty and the round is a **typed camera round** (stored as a text round with `on_cam`): players show the item on camera and type what it is, the most common typed item is the poison (Host ticks and reveals as in text rounds), no answer = out, and camera officers mark out anyone whose camera shows nothing or does not match, **before** the reveal so no phone shows "survived" then "out". Sudden death stays typed. Officers can still set poison item(s) themselves, several with commas | Merwin; Christian and the GC agreed the poison should come from what players submit |
| Round numbers follow play order (Dec 5) | Officers pick any queued round with **Play next**, so players saw "Round 1" then "Round 17". Now the started round takes the next number and the queued rounds move down; phones, host and reports read 1, 2, 3 | Merwin (committee test) |
| 30-second camera check before the reveal (Dec 5) | Typed camera rounds: when answers close, every screen shows a 30 s **Camera check** countdown (officers check cameras, the Host picks the poison) and Reveal unlocks at 0. Fixed length, counted from the round end time, so no database change | Christian asked; Merwin approved |
| Officers group spellings of one answer (Dec 5) | Text rounds: tick **Group** on spellings (mango, mangga, apple mango) and press **Group as one answer**: counts add up, the automatic Poison tick uses the total, and the reveal puts out every spelling in a picked group. On the Host's screen only (browser storage per round), no database change; the host screen shows the poison spellings as one bar | Merwin (committee test) |
