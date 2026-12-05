# Privacy notice (DRAFT for SDAO review)

**The text players actually see is `src/content/PrivacyNotice.tsx`; review that file, not the draft below.** Live since S02. Retention changed Dec 4 (Merwin): **winners' names and each game's final results are kept as a record of MSC events; all other game data is deleted within 30 days** (was: all data within 30 days). Tell SDAO about this change in the review and contact **MSC Gaming Committee officers via the event Teams chat** (Merwin, Dec 4). Deletion steps: `docs/event-day.md` > After the event.

**Changed Dec 5 (cam photos):** camera rounds now collect one photo per player per round, taken in the game page (capture only, no gallery upload), seen only by officers and deleted with the other game data within 30 days. The live notice says so. Tell SDAO about this change too.

For SDAO: Supabase Auth also logs IP addresses and request metadata for sign-ins (including anonymous ones). The live notice does not mention this yet; decide whether it should.

Draft only. Not legal advice and not a compliance claim. Fill the bracketed items, then have SDAO / the NU data privacy office check it against the Data Privacy Act of 2012 (RA 10173) and NU's own policy before the event.

---

**Data Privacy Notice: MSC Poison Answer Game**

Microsoft Student Community NU Laguna ("MSC") runs this game for the [event name] on December 5, 2026.

**What we collect:** the full name you type, the answers you submit, when you joined and answered, and whether you were eliminated. Your browser keeps a sign-in token so you stay in the game if you refresh. We do not ask for your email, student number, photos or location, and we use no ads or tracking tools.

**Why:** to run the game, to check that players are attendees of the Teams meeting, and to announce winners.

**Who sees it:** MSC officers running the game. Winners' names may be announced in the call and on MSC pages [confirm]. Our service providers Supabase (database) and Vercel (hosting) store and process the data for us.

**How long:** we delete all game data within [7 / 30] days after the event, except winners' names kept for prize release [confirm].

**Your choices:** joining is voluntary. You can ask us to remove your data by contacting [officer name, email].

By ticking the box you confirm you read this notice and agree to the processing above.

---

Notes for the build: the join button stays disabled until the box is ticked; the time of consent is stored on the player row; the full text opens in a dialog from the join screen.
