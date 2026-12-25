# Travis Core Architecture: Auth, Schema, and Headless Agentic Payments

Skull-only blueprint. No Supabase or Stripe runtime wiring yet. Domain contracts live in `src/lib/travis-schema.ts`; the production migration is `supabase/migrations/0001_travis_core.sql`. Wire env vars and SDKs only when external infra turns on.

This document is the product source of truth for hybrid identity, universal trips across chat and app, and agentic payments. Existing demo-mode tables in `supabase/schema.sql` remain for localStorage prototyping; the migration below is the path once Postgres is live.

---

## 1. Hybrid Identity and Seamless Guest-to-Auth Claim

### Product rule

Trip creators must authenticate. Travelers join with zero friction. Signing in later must never lose votes, notes, expenses, or payments.

| Actor | Gate | Identity |
| --- | --- | --- |
| Creator / Captain | Required `auth.users` session before `POST /api/trips` | `trips.owner_id = auth.uid()`, member `role = captain` |
| Traveler join | Open link only; no account required | `guest_sessions` + `httpOnly` signed cookie |
| Claim later | WhatsApp OTP, Apple, or email | Atomic `trip_members.user_id = auth.uid()` |

### Share codes

Canonical join URLs:

```text
https://travis.run/t/<share_code>
```

Format: `<prefix>-<8-char-crypto-hash>` (example: `mad-9k4x7p2q`).

- Prefix: 2 to 4 lowercase destination letters when known, else omitted for a pure hash.
- Hash alphabet: Crockford-safe `23456789abcdefghjkmnpqrstuvwxyz` (no `0/O/1/I/L`).
- Storage: lowercase `trips.share_code`. Lookup is case-insensitive (`lower(share_code)` unique index).
- UI pills may show uppercase; matching strips hyphens, spaces, and case.

### Guest join flow

1. Traveler opens `/t/mad-9k4x7p2q`.
2. Server resolves trip by share code.
3. Traveler claims an open slot (`trip_members.user_id IS NULL` and unused) or inserts a new member row with `display_name` and optional `party_size` (default 1).
4. Server creates `guest_sessions` (hashed token, expiry) and sets an `httpOnly` signed cookie (`travis_guest`, SameSite=Lax, Secure in prod).
5. Guest mutations (vote, note, expense draft) are authorized by cookie + server validation, not by RLS alone. RLS policies document that guest writes go through Next.js route handlers using the service role after cookie verification.

### Claim (guest to auth)

1. Guest signs in (WhatsApp OTP, Apple, email magic link).
2. Client calls `POST /api/auth/claim-guest` with the authenticated session.
3. In one transaction:
   - Verify guest cookie token against `guest_sessions.token_hash`.
   - Set `trip_members.user_id = auth.uid()` for that member.
   - Mark `guest_sessions.claimed_at` and `claimed_user_id`.
   - Invalidate the guest cookie.
4. All past votes, notes, expenses, and payment_requests remain on the same `member_id`, so history carries over.
5. Claim unlocks Travis Wallet and cross-trip history (member rows now joinable by `user_id`).

Idempotency: claiming twice with the same user is a no-op. Claiming a slot already owned by another `user_id` returns `409`.

---

## 2. Universal Trip / Project across Chat, Web, and App

One canonical `trips` row is the project. Chat, web (`/app`, `/plan`), and native app all read and write the same Postgres truth.

### Channel bindings

`channel_bindings` maps an external chat thread onto a trip:

| Column | Purpose |
| --- | --- |
| `platform` | `whatsapp` \| `telegram` \| `imessage` |
| `external_chat_id` | Provider thread / chat id |
| `trip_id` | Canonical trip |
| `bound_by_member_id` | Who linked the channel |

Unique on `(platform, external_chat_id)` so one chat cannot bind two trips.

### Agent command examples

Incoming channel webhooks hit `POST /api/channels/webhook`, resolve the binding, then mutate the same tables the web UI uses:

| Utterance | Effect |
| --- | --- |
| `"Travis, let's book"` | Create or advance a `trip_items` / `payment_requests` booking flow |
| `"Rafa will pay for everyone"` | Create `payment_requests` with `flow_mode = single_payer`, sponsor = Rafa's member |
| `"Split the villa 4 ways"` | `flow_mode = per_person_split`, weights from `party_size` |

No parallel chat state. Channel messages are adapters; Postgres is the ledger of record.

---

## 3. Headless Agentic Payments and Spending Pools

### Design principles

1. **Webhook-first truth.** Checkout Session create is optimistic UX. Balance and settlement only move after verified Stripe events.
2. **Idempotency keys.** Every Stripe create and every ledger write carries a stable key (`payment_requests.idempotency_key`, `ledger_entries.idempotency_key`).
3. **Immutable double-entry.** `ledger_entries` are append-only. Corrections are reversing entries, never updates.
4. **Minor units.** All money is `bigint amount_minor` with ISO 4217 `currency` (e.g. EUR cents).
5. **Headless.** Travis initiates Checkout Sessions; payers complete Card / Apple Pay / Google Pay / QR on Stripe-hosted surfaces. No card data touches Travis.

### Payment flow modes

`PaymentFlowMode`:

| Mode | When | Who pays |
| --- | --- | --- |
| `per_person_split` | Default group booking | Each member owes `total * party_size_i / sum(party_size)` |
| `single_payer` | `"Rafa will pay for everyone"` | One sponsor Checkout; optional `iou` (group owes sponsor) or `gift` (no IOU) |
| `pool_topup` | Fund a trip spending pool | Credits `spending_pools.balance_minor`; later auto-settlements debit the pool |

`computeSplitPlan()` in `travis-schema.ts` is the pure helper both API and agent use so chat and web never disagree on cents.

### Stripe events (server handlers)

| Event | Action |
| --- | --- |
| `checkout.session.completed` | Mark `payment_requests.status = paid`, write ledger credit/debit pair |
| `payment_intent.succeeded` | Confirm amount; no-op if already recorded via checkout (idempotent) |
| `charge.refunded` | Append reversing ledger entries; set request `refunded` / partial status |

Webhook route: `POST /api/webhooks/stripe` (raw body + Stripe signature). Never trust client "I paid" callbacks for money movement.

### Spending pools

- One active pool per trip currency by default (`spending_pools`).
- Top-ups create `payment_requests` with `flow_mode = pool_topup`.
- Vendor payouts and auto-settlements debit the pool via ledger entries referencing `pool_id`.
- Pool balance is derived from ledger sum for safety, with `balance_minor` as a cached column updated in the same transaction.

### Custody and compliance (architecture only)

When infra turns on, prefer this layering (no env wired in this PR):

| Layer | Role |
| --- | --- |
| Stripe Checkout / PaymentIntents | Payer UX, card networks, Apple/Google Pay |
| Stripe Connect | Platform vs connected accounts for merchants / hosts |
| Stripe Treasury (or Bridge) | Optional Travis Wallet custody, payouts, KYC gates |
| Travis `ledger_entries` | Product-level double-entry across members, pools, and external refs |

Travis never stores PAN/CVV. KYC gates unlock Wallet features after claim + provider onboarding status is mirrored into profile metadata (future table; out of scope for `0001`).

---

## 4. Data Model (migration `0001_travis_core.sql`)

| Table | Responsibility |
| --- | --- |
| `trips` | Canonical project; `share_code`, auth owner, currency, status |
| `trip_members` | Slots; Captain / member / guest roles; nullable `user_id` until claim; `party_size` for splits |
| `guest_sessions` | Cookie-backed anonymous membership |
| `channel_bindings` | WhatsApp / Telegram / iMessage thread map |
| `trip_items` | Flights, stays, restaurants, activities, places to vote on |
| `votes` | Per-member yes / maybe / no on items |
| `item_notes` | Per-member notes on items |
| `expenses` | Trip tab line items (`amount_minor`) |
| `expense_splits` | Who owes what on an expense |
| `spending_pools` | Shared float for the trip |
| `payment_requests` | Checkout intents (split / sponsor / pool) |
| `ledger_entries` | Immutable double-entry money truth |

RLS: authenticated Captains and members read/write trip-scoped rows (auth ownership still keyed by `trips.owner_id`). Guest mutations are explicitly server-validated (cookie + service role); policies deny direct anon writes.

---

## 5. API Route Map

Next.js App Router handlers (contracts only; implement when infra is on).

### `POST /api/trips`

- Auth required (`auth.uid()`).
- Body: name, destination, currency, party hints, optional start/end.
- Mints `share_code`, inserts Captain `trip_members` row (`role = captain`, `is_captain`, `user_id` set).
- Returns `{ trip, shareCode, joinUrl }`.

### `POST /api/trips/[code]/join`

- Public. `[code]` is share code (normalized lowercase).
- Body: `{ displayName, partySize?, slotMemberId? }` (claim existing open slot or create).
- Creates `guest_sessions`, sets `httpOnly` cookie.
- Returns `{ tripId, memberId, guestSessionId }`.

### `POST /api/auth/claim-guest`

- Auth required.
- Reads guest cookie, merges `user_id`, invalidates session.
- Returns `{ memberId, tripIds[] }` for wallet bootstrap.

### `POST /api/payments/requests`

- Auth or valid guest cookie for the trip.
- Body: `{ tripId, flowMode, amountMinor, currency, memberIds?, sponsorMemberId?, settlementKind?, itemId?, poolId?, idempotencyKey }`.
- Server runs `computeSplitPlan()`, inserts `payment_requests` (+ child rows as needed), creates Stripe Checkout Session when Stripe is configured; otherwise returns a dry-run plan for demo.
- Returns `{ paymentRequestId, checkoutUrl?, splitPlan }`.

### `POST /api/webhooks/stripe`

- Verifies signature.
- Handles `checkout.session.completed`, `payment_intent.succeeded`, `charge.refunded`.
- Writes idempotent `ledger_entries` and updates `payment_requests` / pool balance.

### `POST /api/channels/webhook`

- Verifies provider signature (WhatsApp / Telegram / iMessage bridge).
- Resolves `channel_bindings`, parses agent intent, mutates trips / payments via the same domain helpers as HTTP clients.
- Replies in-channel with join links or Checkout URLs when needed.

---

## 6. Wiring Checklist (later; not this PR)

- [ ] Apply `supabase/migrations/0001_travis_core.sql`
- [ ] Set `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / service role
- [ ] Set Stripe secret, webhook secret, Connect / Treasury flags
- [ ] Implement the six route handlers above against `travis-schema` types
- [ ] Sign guest cookies with a server secret (`TRAVIS_GUEST_COOKIE_SECRET`)
- [ ] Bind first WhatsApp / Telegram test chats via `channel_bindings`

Until then: demo mode and localStorage continue to power `/app` and `/plan`. These files are the skull they plug into.
