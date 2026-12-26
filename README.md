# FloraIQ

Point your phone at a plant, bird, bug or mushroom and it tells you what it is.
Runs in the browser and on Android.

## Setup

```
pnpm install
pnpm dev
```

Make a `.env` from `.env.example`:

```
OPENROUTER_API_KEY=
GEMINI_API_KEY=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

Don't put the secret keys in anything that starts with `VITE_`. Vite ships those
to the browser.

## Database

Run these in the Supabase SQL editor, in order:

1. `supabase/migrations/001_floraiq_schema.sql`
2. `supabase/migrations/002_observations_privacy.sql`

The second one matters. Before it, anyone could read every scan with its exact
GPS spot. Now people only see their own scans, and the map uses a view with
rounded coordinates and no user ids.

## Android

```
pnpm build
npx cap sync android
npx cap open android
```

## What it does

- species ID from a photo (plants, birds, insects, fungi, marine life, reptiles)
- plant disease check (HuggingFace MobileNet)
- foraging map from GBIF data
- farm tools: irrigation, soil, pests, market prices
- water tracker, plant journal, wilderness guides
- chat that remembers the conversation (stored in Supabase)

## Stack

React 19, Vite 7, Tailwind v4, Express, Gemini, OpenRouter, Leaflet, Supabase,
Capacitor.

## Notes

- `docs/SECURITY_AUDIT.md`: what was broken and what got fixed (Dec 2026)
- `docs/ARCHITECTURE_SCALE.md`: how this would work at millions of scans a day
- `docs/MICROSERVICES_MIGRATION.md`: splitting the server up without downtime
- `docs/DEPLOYMENT_BLUEPRINT.md`: cloud setup, CI/CD, backups
- `design/fieldbook-redesign/`: the new warm "field book" look. Open the HTML
  file in a browser to see the screens.

Dependencies are checked weekly by Dependabot.

## License

MIT
