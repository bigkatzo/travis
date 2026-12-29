# Travis Core Architecture: Auth, Schema, Payments, AI Visuals, and Agent Memory

Skull-only blueprint. Domain contracts live in `src/lib/travis-schema.ts`; the blueprint SQL described here is kept in `supabase/blueprint/0001_travis_core.sql` and `supabase/blueprint/0002_pm_audit.sql`. The live Step 1 schema is `src/db/schema.ts`, applied by `supabase/migrations/0001_travis_core.sql`, and uses Better Auth in place of Supabase Auth.

This document is the product source of truth for hybrid identity, universal trips across chat and app, agentic payments, AI-generated trip covers / traveler PFPs, and Trip Intelligence memory. Existing demo-mode tables in `supabase/schema.sql` remain for localStorage prototyping; the migration below is the path once Postgres is live.

---

## 0. Locked Production Stack (day-1)

These choices are locked for launch. Contracts assume this topology; adapters may swap internals but not product APIs.

| Layer | Locked choice | Role |
| --- | --- | --- |
| App / edge | **Next.js on Vercel** (`travis.run`) | App Router UI + API routes |
| Data / auth | **Supabase** (Postgres, Auth + guest cookie, Realtime `trip:<id>` channels, Storage) | Canonical trip truth, RLS, live member sync, media |
| LLM | **Vercel AI SDK + AI Gateway** (cost-first interchangeable router) | Agent tools, intake, guide import, structured extraction; never locked to one provider |
| Memory | **HydraDB** behind `MemoryProvider` | S3-native multi-tenant namespaces `trip_<id>` and `user_<id>` for temporal group-chat + cross-trip memory; Postgres `agent_memories` is fallback/mirror |
| Async work | **Vercel Workflows / Queues** | Durable `agent_jobs` execution (covers, avatars, memory ingest, payment sync) |
| Payments | **Stripe Checkout + Connect** | Headless Checkout, Connect for merchants/hosts; webhook-first ledger |
| Email | **Resend** | Magic links, payment receipts, trip digests |
| Visuals | **Fal / AI Gateway** | Async trip covers + traveler PFPs via `visual_generation_jobs` / `agent_jobs` |

Day-1 scale-proofing in SQL: `trip_id`-first composite indexes on every trip-scoped table, unique `idempotency_key` on payment/checkout mutations, `stripe_webhook_events` dedupe, and durable `agent_jobs` for queue workers. Target: O(1) per-trip isolation at 100k+ concurrent trips.

### Cost-First Interchangeable Model Router

Models are fully interchangeable via **Vercel AI SDK + AI Gateway**. Product code depends on `ModelTier` and `ModelRouteConfig` (`travis-schema.ts`), never on a hard-coded provider model id. Swap Anthropic / OpenAI / Google / etc. by editing gateway routes without changing agent tools.

Route by **task complexity**, defaulting to inexpensive intelligence:

| Tier | Share of calls | Use for |
| --- | --- | --- |
| `cheap_fast` | ~85 to 90% | Chat triage, memory extraction, guide parsing, cover prompt drafting, quick Q&A |
| `balanced` | minority | Multi-turn trip edits, split / payment intent parsing |
| `reasoning` | rare | Complex multi-day itinerary optimization, multi-step booking flows |

Rules:

1. Prefer `cheap_fast` unless the task clearly needs more.
2. Escalate to `balanced` or `reasoning` only when the cheaper tier fails validation or the tool declares a higher tier.
3. Every gateway model id is a config string (`ModelRouteConfig.tiers[tier].gateway_model`), so providers stay interchangeable.
4. Visual generation (Fal) is separate from this text router; cover *prompts* still use `cheap_fast`.

Helper: `resolveModelTier(task)` maps known agent tasks to a tier so chat, workflows, and API routes stay consistent.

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

Travis never stores PAN/CVV. KYC gates unlock Wallet features after claim + provider onboarding status is mirrored into `profiles`.

---

## 4. AI Visuals Generation (trip covers and traveler PFPs)

Travis generates trip cover previews and traveler profile photos without blocking create/join. Generation is async via `visual_generation_jobs`; the UI always has a curated fallback.

### Trip covers

| Column | Values / role |
| --- | --- |
| `cover_image_url` | Current display URL (default asset, AI result, or upload) |
| `cover_source` | `default` \| `ai_generated` \| `upload` |
| `cover_status` | `idle` \| `generating` \| `ready` \| `failed` |
| `cover_prompt` | Built from destination, occasion, dates, crew count, and vibe after gathering |

Lifecycle:

1. **Create trip** starts with a curated destination cover (`cover_source = default`, `cover_status = idle`).
2. Once destination, occasion, dates, and crew/vibe are collected, Travis builds `cover_prompt` (see `buildCoverPrompt()`) and enqueues a `visual_generation_jobs` row with `kind = trip_cover`, setting `cover_status = generating`.
3. Worker succeeds: write `result_url` onto `cover_image_url`, set `cover_source = ai_generated`, `cover_status = ready`.
4. Worker fails: `cover_status = failed`; keep the curated default visible.
5. Captain (or members with edit rights) may **regenerate** anytime (new job + new prompt) or **upload** a custom cover (`cover_source = upload`, `cover_status = ready`).

### Traveler PFPs

Auth users store avatars on `profiles` so the same face carries across every trip:

| Column | Values / role |
| --- | --- |
| `avatar_url` | Current PFP URL |
| `avatar_source` | `oauth` \| `upload` \| `ai_generated` |
| `avatar_prompt` | Prompt used for Travis AI generation |

Guests (pre-claim) keep the same fields on `trip_members` (`photo_url` + `avatar_source` + `avatar_prompt`). On claim, prefer copying guest AI/upload PFP into `profiles` when the profile still has only oauth/default.

PFP upload or Travis AI generation lives in **Profile Settings**, not per-trip chrome. Jobs use `kind = profile_avatar` with `user_id` (auth) or `member_id` (guest).

### Jobs table

`visual_generation_jobs`: `id`, `kind` (`trip_cover` \| `profile_avatar`), `trip_id`, `user_id`, `member_id`, `prompt`, `status` (`queued` \| `running` \| `succeeded` \| `failed` \| `canceled`), `result_url`, timestamps.

No image-model SDK or env wiring in this PR; contracts are ready for fal / AI Gateway / etc. when infra turns on.

---

## 5. Trip Intelligence and Agent Memory

Travis remembers preferences, decisions, constraints, and context across chat and app so the agent does not re-ask what the crew already settled. All callers use `MemoryProvider` (`ingest`, `recall`, `supersede`) in `travis-schema.ts`.

### Day-1: HydraDB primary, Postgres mirror

| Store | Role |
| --- | --- |
| **HydraDB** | Primary. S3-native multi-tenant namespaces `trip_<id>` and `user_<id>` for temporal group-chat memory and cross-trip user memory (`HydraDbMemoryConfig`) |
| **Postgres `agent_memories`** | Fallback + audit mirror. Dual-write on ingest/supersede; recall prefers HydraDB and falls back to Postgres if HydraDB is unavailable |

Optional later adapters (Zep/Graphiti, Mem0) stay behind the same `MemoryProvider` surface without product API churn.

### `agent_memories` (mirror / fallback)

| Column | Purpose |
| --- | --- |
| `scope` | `user` (cross-trip) or `trip` (this project only) |
| `user_id` / `trip_id` | Subject keys (required by scope) |
| `kind` | `preference` \| `decision` \| `constraint` \| `context` |
| `content` | Natural-language or structured summary text |
| `source_channel` | `app` \| `whatsapp` \| `telegram` \| `web` |
| `confidence` | 0..1 extraction confidence |
| `superseded_by` | Self-FK for temporal updates (old row points at replacement) |
| `created_at` | Insert time |

Active memories are rows with `superseded_by IS NULL`. Supersede never deletes history: insert the new row, then set the old row's `superseded_by`.

Optional **pgvector** slot is reserved in the migration comments (`embedding vector(1536)`).

Channel webhooks and app actions both call the same provider so WhatsApp `"no red-eye flights"` and a web preference toggle land in one memory graph.

---

## 6. Data Model (blueprint `0001_travis_core.sql` + `0002_pm_audit.sql`)

| Table | Responsibility |
| --- | --- |
| `profiles` | Auth user display + cross-trip PFP (`avatar_source` / `avatar_prompt`) |
| `trips` | Canonical project; `share_code`, covers (`cover_source` / `cover_status` / `cover_prompt`) |
| `trip_members` | Slots; Captain / member / guest; guest PFP fields; `party_size` (couple weighting) |
| `guest_sessions` | Cookie-backed anonymous membership |
| `channel_bindings` | WhatsApp / Telegram / iMessage thread map |
| `trip_items` | Flights, stays, restaurants, activities, places to vote on |
| `votes` | Per-member yes / maybe / no on items; optional `proposed_time` |
| `itinerary_items` | Ordered plan slots (`day_date`, `slot_label`, `sort_order`, `locked`) |
| `item_notes` | Per-member notes on items |
| `expenses` | Trip tab line items (`amount_minor`); `split_method` + PM `split_mode` |
| `expense_splits` | Who owes what on an expense; `weight` + PM `share_weight` |
| `spending_pools` | Shared float for the trip |
| `payment_requests` | Checkout intents (split / sponsor / pool) |
| `ledger_entries` | Immutable double-entry money truth |
| `visual_generation_jobs` | Async trip cover + profile avatar generation |
| `agent_memories` | Trip Intelligence mirror/fallback (HydraDB is primary) |
| `stripe_webhook_events` | Stripe event_id dedupe (never double-charge / double-credit) |
| `agent_jobs` | Durable Vercel Workflows/Queues work units |

Naming note: product "trip options" = `trip_items`; product "payment links" = `payment_requests`.

### Votes: unvote, couple weighting, proposed time

- One ballot per `(item_id, member_id)` (`unique (item_id, member_id)`).
- **Unvote:** `DELETE` the `votes` row. Do not keep a tombstone or empty `value`. Clearing a yes/maybe/no in the planner removes that member's ballot (and `proposed_time`) so tallies drop immediately.
- Re-casting a different value is an `UPDATE` of the same row (`value`, `comment`, `proposed_time`, `updated_at`).
- **`proposed_time`:** optional text on the vote (clock label such as `20:00`, or an ISO datetime). Used when a member votes yes on an activity and proposes a slot. Cleared when the vote is no longer yes, and removed with the row on unvote.
- **Couple weighting:** tallies use `trip_members.party_size` (default 1; a couple is typically 2). Score for ranking is `yes_people * 2 + maybe_people - no_people`, where each count is the sum of `party_size` for members with that value. Round-2 majority uses the same people count: `floor(sum(party_size) / 2) + 1`.

### Ties and locks

- **Lead ranking (round 1):** sort by score, then yes-people, then fewer no-people, then price. A unique leader is a **lead**. If two or more options share the same score, yes-people, and no-people, the status is a **tie** and the UI must not auto-pick a winner.
- **Round-2 lock:** a shortlisted flight or stay **locks** when its people-count (sum of `party_size`) is at least majority (`floor(group_people / 2) + 1`). Couples count as 2. Locked items drive calendar anchors.
- **Itinerary lock:** `itinerary_items.locked = true` keeps a slot in place (wedding / booked anchors, or a round-2 lock written onto the plan). Members may reorder or remove unlocked slots only.
- Captain override may unlock; clients must not silently break a lock because a later vote changed.

### Expense splits: `split_mode` and `share_weight`

`0001` stores `expenses.split_method` (`equal` \| `exact` \| `percent` \| `shares` \| `party_size`) and `expense_splits.weight`.

PM names (added in `0002`):

| Column | Values / role |
| --- | --- |
| `expenses.split_mode` | `equal` \| `exact` \| `shares` \| `percent`. Mirrors `split_method`. `party_size` is stored as `shares` (weights = `trip_members.party_size`). |
| `expense_splits.share_weight` | Numeric weight for shares / percent / party-size. Mirrors `expense_splits.weight`. |

Writers should set both columns until `split_method` / `weight` are retired.

RLS: authenticated Captains and members read/write trip-scoped rows (auth ownership still keyed by `trips.owner_id`). Profiles and user-scoped memories are self-scoped. Guest mutations are explicitly server-validated (cookie + service role); policies deny direct anon writes.

Scale note: every trip-scoped table carries `trip_id`-first composite indexes so a single trip query never scans another trip's rows at 100k+ concurrency.

---

## 7. API Route Map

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
- Inserts `stripe_webhook_events.event_id` first; duplicate `event_id` is a no-op (dedupe).
- Handles `checkout.session.completed`, `payment_intent.succeeded`, `charge.refunded`.
- Writes idempotent `ledger_entries` / `payment_requests` updates keyed by `idempotency_key`.

### `POST /api/channels/webhook`

- Verifies provider signature (WhatsApp / Telegram / iMessage bridge).
- Resolves `channel_bindings`, parses agent intent, mutates trips / payments via the same domain helpers as HTTP clients.
- Replies in-channel with join links or Checkout URLs when needed.

### `POST /api/visuals/generate`

- Auth or valid guest cookie (avatar) / trip member (cover).
- Body: `{ kind: "trip_cover" | "profile_avatar", tripId?, prompt?, regenerate? }`.
- For covers: builds or accepts `cover_prompt`, sets `cover_status = generating`, inserts `visual_generation_jobs`.
- For PFPs: Profile Settings path; updates `profiles` or guest `trip_members` avatar fields.
- Returns `{ jobId, status }`. Completion is polled or pushed later by a worker (not wired yet).

### `POST /api/visuals/upload`

- Auth or guest cookie.
- Body: multipart image + `{ kind, tripId? }`.
- Sets `cover_source` / `avatar_source = upload` and skips the AI job queue.

### `POST /api/memories/ingest`

- Auth or trip member / guest cookie for trip-scoped memories.
- Body: `{ scope, userId?, tripId?, kind, content, sourceChannel, confidence? }`.
- Calls `MemoryProvider.ingest`; returns the memory row.

### `POST /api/memories/recall`

- Auth required for user scope; trip membership for trip scope.
- Body: `{ scope, userId?, tripId?, kinds?, limit?, query? }`.
- Calls `MemoryProvider.recall` (active rows only).

### `POST /api/memories/supersede`

- Auth / membership as above.
- Body: `{ memoryId, ...ingest fields }`.
- Calls `MemoryProvider.supersede` for temporal updates.

---

## 8. Wiring Checklist (later; not this PR)

- [ ] Apply `supabase/migrations/0001_travis_core.sql`
- [ ] Port remaining blueprint tables from `supabase/blueprint/` into later migrations
- [ ] Set Supabase URL / anon / service role; enable Realtime `trip:<id>` + Storage
- [ ] Set Stripe secret, webhook secret, Connect flags
- [ ] Set Resend API key
- [ ] Set AI Gateway + Fal credentials for agent + visuals
- [ ] Configure HydraDB (`HydraDbMemoryConfig`) with Postgres `agent_memories` mirror
- [ ] Wire Vercel Workflows/Queues consumers for `agent_jobs`
- [ ] Implement the route handlers above against `travis-schema` types
- [ ] Sign guest cookies with `src/lib/guest-session.ts` (keyed from `BETTER_AUTH_SECRET`)
- [x] Bind first WhatsApp test chats via `channel_bindings` (`GET|POST /api/whatsapp`, migration `0006_channel_bindings_whatsapp.sql`; see `docs/whatsapp/CLOUD_API.md`)

Until then: demo mode and localStorage continue to power `/app` and `/plan`. These files are the skull they plug into.
