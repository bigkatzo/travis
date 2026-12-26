# Travis

**Travel, made multiplayer.**

Group travel planning: plain-language trip intake, travelers with lore, private invite links (owner-only, optional PIN), Yes/Maybe/No votes, a personal Travis assistant per traveler, and a Splitwise-style finance tab.

## Quick start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the marketing landing page.  
**Start trip** opens `/app/create` (trip-first, auth later). **Try Now** opens `/app` (trips hub; sign-in is optional).  
Short share links live at `/t/[code]` (e.g. `/t/mad-9k4x7p2q`). Codes are destination-prefixed crypto hashes (`mad-9k4x7p2q`), not city+year. `/join/[code]` redirects there. Legacy invite tokens remain at `/invite/[token]`.

## Demo mode vs Supabase

With no `NEXT_PUBLIC_SUPABASE_*` env vars, the app runs fully in **demo mode** (localStorage). Sign-in is local; no email or WhatsApp is sent.

When you connect Supabase:

1. Copy `.env.example` → `.env.local` and add real URL + anon key.
2. Apply `supabase/schema.sql` then `supabase/rls.sql`.
3. Enable Auth providers (Apple, Google, email, phone) in the Supabase dashboard.

`src/lib/supabase/client.ts` returns `null` until credentials exist.

## Brand assets

High-quality SVG kit under [`public/brand/`](public/brand/) — logos, Voyager mascot (8 expressions + 3 poses), product/UI icons, favicons, OG image, motion CSS. Preview: [`public/brand/preview/index.html`](public/brand/preview/index.html) or `/brand` once the app is running.

Regenerate: `node scripts/build-brand-assets.mjs`

## Stack

- Next.js (App Router) + React + Tailwind
- [Liquid Glass](https://liquidglass.onemorethink.dev/) (`bilalgursen/liquid-glass`)
- Framer Motion (Voyager UFO motion; respects reduced motion)
- Supabase-ready schema + RLS (optional)

## Scripts

| Command        | Purpose              |
|----------------|----------------------|
| `npm run dev`  | Local development    |
| `npm run build`| Production build     |
| `npm run start`| Serve production     |
| `npm run lint` | ESLint               |

## Not in this build

- Payment processing / booking checkout (later phase)
- Live AI model calls (demo heuristics; plug in AI Gateway keys later)
- Real Supabase Auth providers (UI stubs present)
