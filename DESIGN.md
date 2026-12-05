# Design: Windows XP-inspired (proposed)

Requested by Lashawn for this event: "Windows XP themed." Goal: feels like a game, makes people curious about MSC, stays readable on a phone in a Teams call.

## Direction

The whole app is a desktop from 2002. Every screen is an XP-style window: blue rounded title bar, beige-gray body, chunky 3D buttons. Big moments use XP dialog jokes:

- Joined: "New hardware found: *Your Name*"
- Eliminated: red "Critical Error" dialog, "*Name*.exe has encountered a problem and needs to close"
- Survived: green check balloon from the taskbar, "You survived round 3"
- Host reveal: a full-screen "Searching for poison..." progress bar, then the answer

## Tokens (draft)

| Token | Value | Use |
| --- | --- | --- |
| title-bar | gradient XP blue #0A52C8 into the Teams Party logo's indigo #5458C4 | window headers |
| window-body | #F4F1E5 | panels |
| start-green | #3C8D2F family | primary action (Join, Submit) |
| error-red | #C42B1C family | eliminated states |
| desktop | CSS sky-blue gradient with soft green hill shape | page background |
| font | Tahoma, Verdana, "Segoe UI", sans-serif | everything; min 16 px on inputs (stops iOS zoom) |

Contrast must be measured once built; the XP palette is not assumed to pass.

## Screens

- **Player (phone first)**: one window filling the screen. Lobby, answer input with countdown, waiting, result. One primary button per screen. Large text so it reads at a glance while watching Teams.
- **Host (1920x1080 screen share)**: category huge, countdown huge, alive count, reveal animation, survivors list at the end. Readable when Teams shrinks it.
- **Admin (laptop)**: dense but clear: roster with search, grouped answers with counts and Eliminate buttons, round controls, Revive/Undo with confirm.

## Sound (added Dec 4)

All sound is synthesized with Web Audio in `src/lib/sound.ts`: no audio files. Effects are short and quiet (join chime, lock-in click, round start, last-5-second tick, survive lift, falling "error" when out, win fanfare, host reveal chord). Players opt in on the join form ("Play game sounds", ticked by default) and can mute any time with the speaker button in every window's title bar. Lobby music is an original four-chord loop, opt-in on phones and on the host taskbar, lobby only, paused while a phone page is hidden. Icons are drawn SVG (`src/components/Icon.tsx`), never text symbols.

## Party Pop redesign (Dec 5, after the event)

Keeps the XP windows, the green-hills photo and the MS Teams Party 26 logo, made rounder and livelier:
16 px window corners, pill buttons, rounded fields with an indigo focus ring, a bigger logo (WebP, 14 to 29 KB).
Motion: windows pop up with a slight 3D tilt, the logo flips down then floats, green and indigo bubbles rise
behind the windows, and a glint crosses the main button. Rules for any new motion: transform and opacity only, no
blur or backdrop-filter (cheap Android phones), no lasting transform/filter/perspective on `.desktop`,
`.window-stack` or `.window` (it would pin the winner confetti), and everything off for reduced motion.

## Rules

- Inspired by XP, not copied: no Microsoft logos, no Bliss wallpaper photo, no XP sound files. CSS-drawn chrome and our own illustrations. Consider the MIT-licensed `XP.css` for window chrome after checking its license file.
- Keyboard focus visible, reduced-motion turns the reveal into a simple fade, no flashing.
- Works on iOS Safari and Android Chrome at 360 px width; safe-area padding for bottom elements.
- MSC logo only if the committee supplies the file.
