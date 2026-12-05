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
| Cam photos (Dec 5) | In cam rounds each player still in can send ONE photo taken in the game page (capture only, no gallery upload; back camera first, Switch for the front; Retake before Send). Officers check the photos and click Out as before; nobody goes out automatically for having no photo (a camera may be busy with Teams or blocked). Officers only, never on the host screen; deleted with the other game data within 30 days. Stored as small JPEGs in the cam_photos table. A player can still photograph another screen: the photo is a check, not proof | Merwin |
