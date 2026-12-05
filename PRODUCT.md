# Product: MSC Poison Answer Game

Status: built and live. Plain-language guide for the committee: [docs/how-to-play.md](docs/how-to-play.md). Event: **Dec 5, 2026**, online over MS Teams, ~80 players.
Client: Microsoft Student Community (MSC) NU Laguna, Gaming Committee. Builder: Merwin (solo, with Claude).

## The game in one paragraph

The host shows a category (e.g. "NU-L Office"). Every alive player secretly submits an answer before the timer ends. The **most common answer is the poison** (decided Dec 4, [S06](docs/sprints/S06.md)): before the reveal, officers take out troll or off-category answers and group spellings of the same answer ("mango", "mangga", "manggo"), then tick the poison group(s). On reveal, everyone who gave the poison is eliminated, plus anyone who did not answer. Rounds repeat until the number of winners is reached (1 per game on Dec 5; with 2 to 5 left, a **sudden death** round makes the fastest answer win). A second mode, the **cam round**, keeps an officer-picked poison: players hold up a real item on their Teams camera and officers eliminate whoever shows the poison item.

So the trick is to think of an answer nobody else will. Every round has a level (Narrow: many go out; Broad: few go out). Dec 5 plan: two games, both text (camera rounds were dropped after the 3 PM committee test), 1 winner each, certificates as prizes. See [decisions](docs/decisions.md).

## Users and roles

| Role | Device | Can do |
| --- | --- | --- |
| Player | own phone or laptop browser | join with full name + privacy consent, submit answers, see own status and remaining count |
| Admin (officer) | laptop, signed in | everything below; several admins can work at the same time |
| Host | admin on the shared screen | runs rounds, shows category / timer / reveal on the Teams screen share |

Players never see the poison before reveal, never see other players' answers, and cannot change anyone's status. All of that is enforced in the database, not by hiding buttons.

## Critical flow

1. **Lobby**: host opens the lobby and shows the link + QR on screen share. Players enter their full name, tick the privacy notice, and wait. The lobby closes at a set join deadline or when the host clicks Lock. No joins after that.
2. **Text round**: host starts a round (category + timer). Alive players type one answer. Timer ends, answers lock on the server.
3. **Review**: admins see answers grouped by spelling with counts, and eliminate troll or invalid groups in one click.
4. **Reveal**: host reveals the poison. Players whose answer matches the poison (or one of its listed aliases) are eliminated, and so is everyone who did not submit. Players see their result live.
5. **Cam round**: host shows the category, players hold up an item on cam, host reveals the poison item, admins search names and eliminate matching players.
6. **End**: host ends the game; survivors are shown as winners.

## MVP (must work on Dec 5)

- Join + privacy consent, one player per name, one device per player, lobby lock and join deadline
- Roster with CSV export to cross-check against the Teams attendance list
- Text round with server-side timer, grouped answer review, reveal and auto-elimination
- Cam round with name search and one-click eliminate
- Revive a player and undo a whole round (for lag, mistakes, or everyone dying)
- Host screen for screen share; player screen that works on iOS Safari and Android Chrome
- Windows XP-inspired look ([DESIGN.md](DESIGN.md)), kept light if time runs short

## Not in MVP

Team mode, open mic / speech-to-text, AI camera detection, Chrome extension, scoring/leaderboards, accounts for players. (Sound effects and lobby music were added Dec 4: synthesized in the browser, opt-in, mutable.) Revisit after the event.

## Acceptance (observable)

| ID | Result |
| --- | --- |
| A1 | A player joins with a name + consent and appears in the admin roster within 2 s |
| A2 | A second join with the same name, or after lock/deadline, is refused with a clear message |
| A3 | Refreshing the page keeps the player in the game (same device) |
| A4 | A player can submit once per round; submitting after the timer is refused by the server |
| A5 | A player's browser cannot read the poison, other players' answers, or change any status (tested with direct API calls) |
| A6 | Reveal eliminates exactly the poison matches + non-submitters + admin-flagged groups; counts match on host and admin screens |
| A7 | Two admins eliminating at the same moment never double-count or conflict |
| A8 | Revive player / undo round restores status and remaining count |
| A9 | 80 simulated players join and submit in one round without errors or missed updates |
| A10 | Player screen tested on a real iPhone (Safari) and a phone on PLDT |
| A11 | Privacy notice shown and consent required before joining |
| A12 | After an admin resets a player's device, that player rejoins on a new device after lock with the same status |
| A13 | A player who backgrounds the browser mid-round and returns sees the correct round, countdown and own status without reloading |

## Inputs still needed from the committee

Answered in the GC (Christian, Dec 4): the event runs **Dec 5, 7:00 to 9:00 PM**; the whole committee thinks of the round categories together; **every GC member becomes an officer**; the site loads on Android over Converge.

- Round content: done. The committee list is the **Ready-made rounds** list on the officer page (Narrow, Medium, Broad); officers can change it there with **Edit list** (Dec 5). Cam rounds still need their poison item typed when added.
- Officer logins: done Dec 4 as placeholder accounts, see [event-day](docs/event-day.md#officer-logins)
- Number of winners: 1 per game, two games (Dec 5); prize: certificates
- Privacy contact person and how long data is kept ([draft](docs/privacy-notice-draft.md))
- MSC logo file if we show branding
- ~~How many winners end the game~~: decided Dec 5, 1 per game
