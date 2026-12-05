# MSC Poison Answer Game

A live elimination party game for Microsoft Student Community NU Laguna's Teams event on Dec 5, 2026. Players open a link, join with their name, and try to avoid the hidden "poison" answer each round.

**Status: built and live for the event (Dec 5, 7 to 9 PM).** New to the game? Start with [docs/how-to-play.md](docs/how-to-play.md): the whole game in plain words for the committee. Live: https://msc-poison-game.vercel.app · Code: private repo `generosomm/msc-poison-game` (pushes to `main` auto-deploy on Vercel project `msc-poison-game`, team mriouss' projects).

## Read in this order

1. [docs/how-to-play.md](docs/how-to-play.md): how the game works, rules to announce, the 1-hour plan, officer roles (for everyone)
2. [docs/event-day.md](docs/event-day.md): officer run sheet, button by button
3. [PRODUCT.md](PRODUCT.md): the game, roles, MVP, acceptance, inputs needed
4. [PROJECT.md](PROJECT.md): stack, data model, security rules
5. [DESIGN.md](DESIGN.md): Windows XP-inspired look
6. [docs/sprint-plan.md](docs/sprint-plan.md): build order and current status
7. [docs/privacy-notice-draft.md](docs/privacy-notice-draft.md): for SDAO review
8. [docs/decisions.md](docs/decisions.md), [docs/testing.md](docs/testing.md)

## Setup

Needs Node.js 24+.

```
npm install
npm run dev      # local dev server
npm run build    # type-check + production build
```

Copy `.env.example` to `.env.local` and fill it in (already done on Merwin's PC). `SUPABASE_DB_PASSWORD` is for the Supabase CLI only: never commit it, paste it anywhere, or prefix it with `VITE_`. Supabase project `msc-poison-game` (Singapore) is linked in `supabase/`.
