# Travis Technical & Infrastructure Masterplan

Enterprise-grade architecture blueprint for **Path A** (backend, travel supply engines, interchangeable LLM harness, comms, and headless fintech rails) and **Path B** (native iOS and Android), built to scale cleanly to 100k+ concurrent group trips.

- Live Interactive Canvas Page: https://cursor.com/canvas/store-b91b1ff7-ac67-42ab-9f45-97006ddcde75/529aa346-ee5b-4cac-a359-828c741bae9f
- Companion Product Guide: `docs/PRODUCT_BIBLE.md`
- Security & Vault Architecture: `docs/SECURITY_VAULT_ARCHITECTURE.md`

---

## 1. Executive Architecture & Locked Principles

- **Scale target:** 100k+ concurrent trips (`trip_id`-partitioned Postgres from day 1).
- **AI COGS target:** <$3.50/trip ($2.10 modeled per 5-day group trip with 3-tier routing + prompt caching).
- **PCI posture:** 0 raw PANs touched (cleanest PCI DSS v4.0.1 SAQ-A via Stripe Checkout Redirect; no Travis payment DOM; no consumer PAN-replay proxy). Full hardenings: `docs/SECURITY_VAULT_ARCHITECTURE.md`.
- **Financial math invariant:** 100% cent-exact integer minor units across every ledger path (`sum(balances) === 0`).
- **Identity model:** Creator authenticates before Postgres trip create (`owner_user_id`). Invited friends join `/t/<hash>` with zero login wall via signed guest session, then atomically claim their `trip_member` row on sign-in. WhatsApp-origin trips skip login (verified phone) and merge into the app account when the same phone signs in later (`identity_links`).
- **Locked fintech guardrails:** 70%-80% Stripe + Bridge. No Stripe Treasury or Connect for consumer P2P pots, never absorb 3% card on-ramp fees, keep KYC out of the viral loop, and skip idle pot yield early (GENIUS Act / MiCA / tax risk).
- **Messaging rollout order:** 1) Telegram Bot API 10.5 + Mini Apps ($0, instant Rick/Rose feel). 2) iMessage/RCS via Linq or Sendblue (US viral wedge). 3) WhatsApp Official Cloud Groups API (<=8 friends, LatAm/Israel/Europe). 4) Discord later.

### Locked-In UI/UX & Anti-Slop Build Rules

Product positioning and business strategy live only in `docs/PRODUCT_BIBLE.md`. All UI design decisions, anti-slop rules, and build specs live here so engineers ship against one locked craft path.

#### Splash & Profile Picker Separation

| Surface | When it shows | Job |
| --- | --- | --- |
| **App splash** | Login, general app loading, technical loads | Brand presence while the shell boots; never trip-immersive |
| **Trip splash** | Opening a trip (`/t/<hash>` or trip workspace entry) | Excitement and immersion into upcoming plans (destination/cover energy) |
| **Netflix-style profile picker** | Dark-only; hidden by default | Shown ONLY when the user must actually pick a profile. Never flash it as a loading state |

#### Navigation Order (locked)

- **Mobile bottom dock:** `Explore · Plan · [Travis] · Tab · Votes`. Center Travis is the icon-only Travis mark (no label text, no circle chrome).
- **Desktop rail:** `Overview · Explore · Plan · Tab · Votes`, plus a floating Travis drawer (not a fifth rail item).
- No Packages view; no wedding-only Hosts tab.

#### Anti-Slop & Minimalist Craft

1. Big visuals, simple UI, minimal text. No cluttered SaaS-dashboard energy.
2. No pure-black dark mode: use slate / blue-grey dark surfaces. No slop gradients. Marketing landing (`/`) stays light-mode only. Brand accent: Travis green (`#19C76B`).
3. Zero long em dashes (Unicode U+2014) in UI, marketing, SEO, or this masterplan. Prefer commas, colons, parentheses, or short hyphens.
4. Plain borderless text controls for inline disclosures (example: `Cheapest ⌄`, Add Expense `More ⌄` expanding pills inline). Do not use native `<select>` popups for these.
5. Explore date toggle sits inline beside `Flights · Stays · Activities`, with Travis-curated date chips underneath and a pencil icon that opens the custom calendar (scout preview per §3; full curation only on confirm).
6. No colored left borders on cards or callouts. Badges are for exceptions only.
7. Delete extra text when a visual, number, or label already says it.
8. Never nest modals; never use native `window.prompt` / `window.confirm`.
9. Zero layout shift when loading, filtering, or switching tabs. One clean skeleton style.
10. Make the full row clickable wherever a row represents an item or action.
11. Study real consumer apps (Airbnb, Splitwise, Apple Calendar, iOS grouped inputs) instead of inventing awkward patterns.

#### Mobile Chat UX (iOS Safari native feel)

- Auto-focus the composer keyboard when Travis chat opens.
- Keep the keyboard active after send (do not blur / collapse on submit).
- Lock the chat container to `window.visualViewport` so the sheet tracks the keyboard without jump or clipped input.
- Smooth progressive auto-scroll as streamed / arriving messages grow the thread.
- **In-trip placeholder:** `Ask Travis anything`.
- **Start Trip:** rotate 9 fun destination prompts, starting with Madrid.

---

## 2. Travel Supply Engines: Day 1 vs. Best-in-Class Enterprise

Apply for enterprise contracts (Expedia Rapid, Booking.com, Amadeus, Cover Genius) immediately while launching Day 1 on fast-onboarding APIs behind a unified supplier adapter interface.

| Vertical | Fast-Start (Day 1) | Best-in-Class Enterprise | Economics | MoR & Accreditation | Lead Time |
| --- | --- | --- | --- | --- | --- |
| **Airfares (NDC + GDS + LCC)** | Duffel Managed Content (300+ airlines, bags, seats, zero upfront fee) | Amadeus Enterprise APIs (NDC + GDS) + Mystifly / PKFARE for net fares; SerpApi / DataForSEO for discovery | Duffel: flat order fee + % managed; Enterprise: $0 GDS surcharge via NDC, $12-$28 saved vs legacy EDIFACT | Day 1: Duffel IATA/ARC MoR. Scale: Own IATA/ARC or host TMC | Duffel: instant. Amadeus Enterprise: 4-8 wks |
| **Hotels (Global)** | LiteAPI / Nuitee (fast sandbox, instant developer onboarding, no supplier contracts) | Expedia Rapid API (EPS) + Booking.com Demand API + Hotelbeds / HBX Group (wholesale net rates) | 8%-15% retail commission (EPS/Booking) or 12%-22% markup on HBX net rates | Partner MoR on LiteAPI / EPS; custom merchant setup on HBX net rates | LiteAPI: 1-3 days. EPS / Booking: 4-8 wks. HBX: 6-12 wks |
| **Group Villas & Vacation Rentals** | Airbnb / VRBO pasted-link parser (Apify + Firecrawl) with deep-link attribution into Votes and Tab | Expedia Rapid (Vrbo inventory, flat 12% fee model), Holidu, Plum Guide, AvantStay, Guesty / Hostaway PMS partners | 6%-12% commission on Vrbo / villa partners; 0% direct on Airbnb (drives Group Pass + Tab) | Vrbo MoR via Expedia Rapid; direct partner agreements for luxury villas | Parser: 1 wk. EPS Vrbo certification: 4-8 wks |
| **Tours, Activities & Tickets** | Viator Partner API + GetYourGuide Partner API (8% baseline affiliate, instant web/API flow) | Direct Viator / GetYourGuide B2B tiers, Klook (APAC), Tiqets (museums), Ticketmaster Partner + Fever (live events) | 8% standard affiliate; 12%-20% negotiated B2B volume tiers | Supplier MoR (zero tour-operator liability for Travis) | Affiliate: 1 wk. Full booking API: 2-4 wks |
| **Group Dining & Maps** | Google Places API (New) + Mapbox GL for discovery and interactive Plan/Stay maps; deep-links to Resy / OpenTable | TheFork B2B API (Europe / Madrid coverage), OpenTable Partner API, SevenRooms (VIP hospitality) | $1-$3 per seated cover (affiliate/partner) or zero-fee retention utility | Partner API approval; no financial MoR needed | Places/Mapbox: instant. TheFork/OpenTable: 4-8 wks |
| **Embedded Travel Insurance** | Battleface or Faye referral/API widget (cancel-for-any-reason + medical) | Cover Genius (XCover API: 60+ countries, all 50 US states) + Allianz Partners | 15%-35% take rate (Allianz ~12% or $10-$35 CPA; XCover highest margin) | Insurer acts as licensed producer/MoR via embedded API | 3-6 wks compliance & underwriting review |
| **Travel eSIMs** | Airalo Partners API (B2B net pricing + SDK) or Impact affiliate (10%) | Airalo Partners wholesale + Holafly / Saily / Roamless multi-region fallback | 10%-18% net margin on instant 1-tap group data packs | Reseller API account; supplier handles telecom support | 1-2 wks |
| **Airport Transfers, Cars & Lounges** | Mozio API (180+ countries, 3,500+ airports) + Welcome Pickups | CarTrawler (global car rental), Blacklane (1-hr free cancel VIP vans), DragonPass (airport lounges) | 8%-15% commission on group vans, rentals, and lounge passes | Supplier MoR; simple B2B partner contract | 2-6 wks |

### Closing the Group Villa & Airbnb Gap
1. **Lane 1 (Universal Link Ingestion):** Airbnb has no public consumer booking API. When any friend pastes an Airbnb/VRBO/Booking link in chat or shares via iOS Share Sheet, Apify (`tri_angle/airbnb-scraper`) + Firecrawl extract photos, nightly rate, cleaning fees, beds, and neighborhood into a votable Stay card. Booking clicks deep-link out; forwarded confirmation emails auto-populate Plan and Tab.
2. **Lane 2 (Native Bookable Group Villas):** Expedia Rapid API unlocks Vrbo vacation homes under one commercial contract (flat 12% rental fee model, Vrbo MoR). Layer Plum Guide, Holidu, AvantStay, and Guesty / Hostaway PMS partners for curated large-group villas capturing 8%-12% commission.
3. **Group Flight Reality (NDC vs. GDS):** Airlines restrict single PNR bookings to 9 passengers max. Start on Duffel Managed Content (uses Duffel's 5 global IATA numbers, zero upfront fees) and split >9-person groups into linked PNRs. Pitch Amadeus Enterprise early for deeper global NDC and net-fare consolidators (Mystifly / PKFARE).

### Multi-Layer Booking Orchestration Engine

Travis never binds UI or core booking logic to a single supplier. Product strategy ("Never Marry One Partner") lives in `docs/PRODUCT_BIBLE.md`. This section locks the architecture that makes multi-layer search, quote comparison, failover, and booking work per vertical (`stays`, `flights`, `experiences`, `addons`).

#### Unified Provider Adapter Layer (`BookingProvider` interface)

Every partner implements one normalized contract. Adding or swapping a partner requires **zero** UI or core business-logic changes.

| Method | Contract |
| --- | --- |
| `search()` | Fan-in inventory / offers for a trip constraint set |
| `quote()` | Live reprice + cancellation terms for a selected offer |
| `hold()` | Speculative free-cancellation or short-TTL hold where supported |
| `book()` | Confirm reservation (Mode B prepaid API or Mode A handoff payload) |
| `cancel()` | Cancel hold / confirm per supplier rules |
| `status()` | Poll or webhook-reconcile booking state |
| `health()` | Latency, error rate, and circuit status for routing |

Adapters map partner-specific payloads into Travis canonical offer / reservation shapes used by Explore, Votes, Plan, Tab, and Dual-Mode Checkout.

#### Multi-Layer Routing & Comparison Engine

| Layer | Role | Examples |
| --- | --- | --- |
| **Layer 1: Primary Direct APIs (Mode B path)** | First-class live search / hold / book when wholesale or managed APIs are active | Stays: LiteAPI (Nuitée Connect). Flights: Duffel Managed Content. Direct booking APIs as unlocked (Expedia Rapid, Hotelbeds / RateHawk, Viator / GetYourGuide APIs) |
| **Layer 2: Secondary Direct / Wholesale Fallbacks** | Parallel live rate comparison + automatic failover when Layer 1 lacks inventory, has worse net rates or cancellation terms, or hits downtime / card declines | Alternate EPS / HBX / consolidator / B2B tier adapters per vertical |
| **Layer 3: Affiliate & Deep-Link Network (Mode A safety net)** | Always-on fulfillment before wholesale contracts land, and after direct APIs fail | Travelpayouts, Stay22, direct Viator / GetYourGuide / Civitatis / Tiqets / Saily / Airalo / DiscoverCars / Welcome Pickups links |

Layer 3 must always be able to fulfill a trip. Layers 1-2 raise margin and Mode B autonomy; they never become a single point of failure for traveler completion.

#### Scoring & Selection Policy

1. **Parallel quote fan-out** across eligible providers for the vertical, with per-provider timeouts (slow providers do not block the response).
2. **Deduplicate** by property / flight / activity key so the same inventory does not appear as competing cards from multiple adapters.
3. **Deterministic routing score** balances, in locked priority order for the trip policy:
   - traveler total price (all-in minor units),
   - cancellation flexibility,
   - Travis net margin,
   - provider conversion rate + uptime health from `health()`.
4. Selected provider + rejected alternatives are written to the booking-intent audit trail before `hold()` / `book()`.

#### Resilience & Safety

- **Per-provider circuit breakers:** open on sustained errors / latency; route around until half-open probe succeeds.
- **Idempotency keys per booking intent:** one intent id across failover hops so a Layer 1 decline → Layer 2 retry cannot double-book.
- **Full audit trail:** quotes compared, score inputs, supplier selected, Mode A vs Mode B path, and final confirmation refs.
- **Vault + Dual-Mode compatibility:** Mode B prepaid paths use Travis Vault credentials (SPT / Issuing Travel VC) only on eligible Layer 1-2 prepaid APIs; Mode A emits partner handoff / deep-link payloads (including Layer 3) with signed `/pay/<token>` where Travis collects traveler share. Pay-at-property and incidental-hold flows stay Mode A per `docs/SECURITY_VAULT_ARCHITECTURE.md`.

#### Crypto-Native Settlement Rail

Optional settlement adapters under the same `BookingProvider` / Dual-Mode contracts. Never a default path; never a single-rail dependency.

| Path | Role | Economics / notes |
| --- | --- | --- |
| **Travala affiliate (Mode A)** | Deep-link / handoff fulfillment for crypto-native travelers | About **4% to 5.5%** affiliate take |
| **Travala Travel MCP v2.0** | Remote MCP server for AI-driven hotel bookings settled in **USDC on Base via x402** | **10% cbBTC rebate** on completed stays; agent tools still receive vault aliases only |

**Refund guardrails:** crypto-paid Travala refunds return as **Travala Travel Credits** (not an automatic USDC clawback). Booking-intent audit must record settlement rail, rebate eligibility, and refund credit path.

**Trip Pot funding bridge:** when a Solana Trip Pot funds a Travala / USDC booking, convert through **Bridge** (licensed fiat/stablecoin partner) and **Privy** embedded wallet controls. Travis never holds customer funds on its balance sheet; same-rail / partner-credit refund rules still apply. Product framing for travelers lives in `docs/PRODUCT_BIBLE.md` (Phase 3 R&D).

#### Phase 3 R&D: Programmable Group Treasury / Vote-to-Execute Escrow

High-level blueprint for optional invisible Trip Pots. Consumer UX stays pool → vote → unlock → settle; crypto mechanics stay under the hood.

| Layer | Spec |
| --- | --- |
| **Wallets** | Privy embedded wallets per traveler / pot (no seed-phrase UX) |
| **Rails** | Bridge stablecoin rails for deposit, FX, and off-ramp; USDC (and corridor-approved stables) as pot units |
| **Authorization** | Quorum-triggered spend authorization mapped to existing Travis Vault spend policies, Trust Ladder levels, and synchronous issuer **Kill Switch** |
| **Execution** | On quorum + policy pass, mint Mode B prepaid credential or Mode A `/pay/<token>` / partner handoff for the selected booking intent; bind the same booking-intent idempotency key |
| **Ledger** | Pot deposits, unlocks, and settlements post into the cent-exact Tab in integer minor units; `sum(balances) === 0` still holds across fiat and stablecoin representations |
| **Compliance** | Opt-in only; KYC/AML owned by Bridge / licensed partners; Travis does not become a consumer bank or unlicensed multi-merchant crypto router |

Ship only after Mode A/B orchestration, Vault, and Kill Switch are production-hardened. Treat as R&D until Wave 1 enterprise + Stripe/Bridge paths are stable.

---

## 3. Two-Stage Curated Date Refetch & Prefetching Pipeline

Travis is a curated group travel agent, not a raw Skyscanner / OTA search engine. Explore date chips are pre-selected and pre-processed around the group's constraints (headcount, anchors such as wedding dates, nonstop prefs, budget). Flights, stays, and activities for those windows are pre-fetched, scored, and cached before travelers browse.

### Why naive custom-date refetch fails

Re-running the full curated fetch on every ad-hoc calendar tap:
1. Collapses curation quality into undifferentiated search results.
2. Wipes group context (shortlists, scores, vote-aware ranking).
3. Burns supplier API quota and Tier-2/Tier-3 LLM spend that the <$3.50/trip AI COGS budget cannot absorb.

### Stage 1: Lightweight Custom-Date Scout (Preview)

When a traveler picks custom dates via the pencil icon on the date strip, Travis runs a cheap, fast scoped check only:
- Flight fare delta vs the currently selected curated window (same origin / destination / cabin constraints).
- Availability probe against the group's already-shortlisted stays (not a full destination search).

Present a preview summary (fare delta, how many saved stays are open, rough nights total) without mutating the curated trip feed, votes, or Plan. Scout results are ephemeral (`status = scout_preview`) and never become group date chips until confirmed.

### Stage 2: Confirm / Add Date Option (Full Curation Refresh)

Only an explicit confirm ("Add as date option" or "Lock trip dates") triggers the full curation pipeline for that window: scored flights, stays, and activities, persisted as a pre-processed date chip shared by the whole group (`status = curated`). Locking dates may demote other windows to `archived` without deleting their cached payloads until TTL.

### Vote & curation preservation

Changing or adding date windows never discards existing group votes or shortlisted `trip_items`. Live availability, pricing, and open/closed day rules layer on top of the canonical items (overlay fields / join rows), so a stay that was shortlisted for Window A stays shortlisted when Window B is added; only its per-window availability and price delta update.

### Data / cache schema shape

| Entity / field | Role |
| --- | --- |
| `trip_date_windows` | One row per candidate window: `trip_id`, `start_date`, `end_date`, `source` (`travis_seed` / `group_confirm` / `captain_lock`), `status` (`scout_preview` \| `curated` \| `archived`), `locked_at` nullable |
| `window_supply_cache` | Prefetched flights / stays / activities keyed by `(trip_id, window_id, vertical)`, with scores and supplier quote ids |
| `item_window_overlays` | Per-`(trip_item_id, window_id)` availability, price_minor, open/closed flags; votes stay on `trip_items` |
| Scout TTL | `scout_preview` rows + cache: 15-30 min (fare volatility); drop on trip constraint change (headcount, origin, cabin) |
| Curated TTL | Soft revalidate 6-12 h for fares; hard invalidate on supplier webhook, headcount change, or Captain lock |
| Invalidation | Constraint edits bump `trip.constraints_version`; workers skip stale cache keys that do not match |

Durable jobs (Trigger.dev / Inngest) own Stage 2 curation and soft revalidation. Explore UI only reads `curated` windows into the date strip; `scout_preview` is modal-local until confirm.

---

## 4. Activity Lifecycle, Calendar Sync & Parallel Fallback Bookings

Group will and real-world booking reality are two orthogonal state machines. Never conflate them into a single "booked / not booked" flag.

### State machine A: Group Will (`consensus_state`)

`proposed` -> `voting` -> `picked` / `voted_down` / `dropped`

Proposals live in Explore / Votes. They do not appear on Plan until someone adds them to a calendar slot. Consensus changes never invent or erase supplier reservations by themselves.

### State machine B: Real-World Reality (`availability_state` + `booking_state`)

- **Availability:** `unchecked` -> `available` / `waitlist` / `sold_out`
- **Reservation:** `unbooked` -> `held` (free-cancellation speculative hold with `cancel_by_at`) -> `confirmed` (locked / non-refundable) -> `cancel_needed` -> `cancelled`

### Friend-group dynamics these machines must support

1. **Propose != Bookable != On Calendar.** A proposal can sit in Explore / Votes without cluttering Plan. Adding to Plan creates a `plan_slots` row in `planned_unbooked` with a 1-tap availability / book check; it does not auto-book.
2. **Hold First, Vote Later.** For scarce tables / tours with large groups, the Captain or Travis may place a free-cancellation `held` reservation before voting finishes. Travelers can still vote it down. If consensus flips against a held item, `booking_state` moves to `cancel_needed` with a proactive cutoff reminder (or auto-cancel before `cancel_by_at` per trip trust policy).
3. **Parallel Fallback Bookings (Competing Holds).** A single Plan calendar slot supports one `primary` item plus one or more `backup` holds (example: two Friday 21:00 dinners while the group decides). Each hold surfaces its own `cancel_by_at`. Before cutoff, Plan offers 1-tap "Keep A, cancel B" resolution that confirms the keeper and transitions losers to `cancel_needed` / `cancelled`.

### Canonical model & bidirectional sync

Single source of truth across Explore, Votes, Plan, and Travis chat:

| Table | Responsibility |
| --- | --- |
| `trip_items` | Canonical place / flight / stay / activity; owns `consensus_state` and shortlist identity |
| `plan_slots` | Calendar placement: `day_date`, time range, `role` (`primary` \| `backup`), FK to `trip_item_id` |
| `reservations` | Supplier-facing hold / confirm / cancel: `booking_state`, `availability_state`, `cancel_by_at`, supplier refs |

Sync invariants:
- Booking from Explore attaches or updates the matching `plan_slots` + `reservations` rows (creates a slot if the item was plan-less).
- Voting down a booked / held item never silently drops the reservation; it flips consensus and queues `cancel_needed` when a live hold or confirm exists.
- Travis chat tools mutate the same `trip_items` / `plan_slots` / `reservations` records (no parallel shadow itinerary).
- Reminder workers watch `cancel_by_at` on competing holds and notify Captain + group before auto-cancel policy fires.

---

## 5. Calendar & Existing Apps Sync Architecture

Product behavior for what travelers experience lives in `docs/PRODUCT_BIBLE.md` §5.5. This section locks the sync protocols, feeds, and adapters.

### Plan day-grid: 24h adaptive window

The interactive Plan day view (`public/plan/calendar.js` + day timeline in `public/plan/app.js`) must support full travel days without forcing empty overnight rows on every day. The Next.js workspace build should match this behavior exactly.

| Rule | Spec |
| --- | --- |
| Clock range | Start and end times accept the full `00:00`-`23:59` range (Travis popover selects, never native `<select>`). Slot polls, Add, and Propose sheets use the same options. |
| Default window | Compact visible grid is `08:00`-`23:00` inclusive when the day has no early or overnight items. |
| Auto-expand early | If any item starts before `08:00`, expand upward to `max(00:00, earliestHour - 1h buffer)`. |
| Auto-expand late | If any item is late-night or crosses midnight, expand downward past `23:00` through extended hours (`24` = `00:00 +1d`, `25` = `01:00 +1d`, …) until the overnight end. |
| Manual strips | When early hours are collapsed, show a tap strip `Early · 00:00-08:00` at the top. When late hours are collapsed, show `Late · 23:00+` at the bottom. Toggles open/close on demand in light and dark, mobile and desktop. Auto-expanded bands required by items cannot be hidden. |
| Midnight crossing | End clock earlier than start on the same trip day (example `22:30` to `02:30`) is overnight: duration wraps past midnight, the card spans into extended rows, and a subtle `+1d` badge marks the card and next-day hour labels. Never clip or break layout at `23:00`. |
| Storage | Prefer `start` + `end` + derived `durationMin` on `plan_slots` / calendar entries. Overnight is `end < start` (or duration that exceeds midnight), not a second calendar day row unless the traveler explicitly places a continuation. |

Keep the UI minimalist: one composition for the day grid, no cluttered overnight chrome when unused, no long em dashes in copy.

### Tokenized live `.ics` subscription (Day 1)

Issue a per-`(trip_id, traveler_id)` HTTPS `.ics` feed behind a rotating opaque token (no login wall for Apple Calendar / Google Calendar / Outlook subscribe-by-URL).

| RFC 5545 field | Travis rule |
| --- | --- |
| `UID` | Stable per `plan_slots` / `reservations` id so updates replace, never duplicate |
| `SEQUENCE` | Monotonic bump on every material change (time, venue, primary swap, cancel) |
| `STATUS` | `CONFIRMED` for locked/booked; `TENTATIVE` only when traveler opted into holds; `CANCELLED` when a fallback loser or cancel resolves |
| Default filter | Emit only `booking_state IN (confirmed)` (plus locked Plan slots). Holds omitted unless `sync_tentative_holds = true` |
| Fallback swaps | Keeper keeps same `UID` with bumped `SEQUENCE`; loser emits `STATUS:CANCELLED` then drops on next prune |

Feed regeneration is cacheable with short ETag / `Last-Modified`; durable workers invalidate on reservation or `plan_slots.role` changes. Zero-auth subscribe URL rotates via token revoke without rewriting calendar apps' stored URL until the traveler re-copies.

### Optional OAuth two-way calendar sync

For travelers who connect an account (Google Calendar API, Microsoft Graph, CalDAV for Apple/iCloud where available):

1. **Read free/busy** during date picking and Stage 1 scout so Travis can prefer windows that clear the crew without shipping raw event titles to the LLM by default (busy blocks only unless the traveler grants fuller scope).
2. **Write confirmed events** directly into the traveler's primary or trip-named calendar as a complement (not a replacement) to the `.ics` feed.
3. Store refresh tokens in the vault boundary; application servers hold only opaque calendar-connection ids. Kill Switch / disconnect revokes tokens and stops writers immediately.

### Wallet pass generation

| Platform | Format | When minted |
| --- | --- | --- |
| Apple Wallet | Signed `.pkpass` bundles | Confirmed flights, hotel check-ins, event tickets |
| Google Wallet | Signed JWT save objects | Same confirmed inventory |

Passes regenerate when PNR, gate, room, or ticket QR changes; cancelled bookings revoke / expire the pass object. Never mint passes for `proposed` / `voting` items.

### Maps export & outbound handoff hooks

- **Maps:** Deep-link and saved-list export helpers for Apple Maps and Google Maps (pinned stays, restaurants, activities with lat/lng + local address). Prefer the traveler's Maps preference from Settings / widgets.
- **Chat relays:** Outbound hooks post material Plan / Tab / vote updates into WhatsApp / iMessage channels already linked via `identity_links` (same Domain API as Section 8 messaging).
- **Settlement handoffs:** Deep-link adapters for Splitwise, Venmo, and Stripe Tab that carry Travis Tab totals as display hints; Travis ledger remains canonical (`sum(balances) === 0`). Handoffs never invent a second source of truth.

### Live Location Presence (Interactive Live Trip Map)

Opt-in ephemeral location for in-city friend meetups. Product intent: `docs/PRODUCT_BIBLE.md` §5.6. **UI home (day-1):** standalone Next.js route `/map`. No Summary card, dock tab, or header wiring on `/plan` or `/t/*` yet.

| Concern | Spec |
| --- | --- |
| **Transport** | Supabase Realtime **Presence** (who is sharing) + **Broadcast** (lat/lng/area/freshness) on channel `trip:{trip_id}:live`. Day-1 Madrid demo may simulate peers client-side; production never invents peers. |
| **Opt-in windows** | Per-traveler sharing TTL: `2h`, `today` (local midnight), `trip` (through trip end date). Toggle Off by default. |
| **Expiry** | Server and client drop presence after the chosen window and **always** after trip `end_date`. Kill Switch / leave-trip revoke immediately. |
| **History** | **Zero persistent location history by default.** No append-only breadcrumb table unless a traveler explicitly enables a future "trip track" export. Ephemeral Presence state only. |
| **Battery** | Adaptive polling / watch: coarse `watchPosition` while Live, pause in background, back off to ~45s label refresh when the map is hidden. Prefer Presence heartbeats over continuous high-accuracy GPS. |
| **Demo fallback** | If Geolocation API is unavailable or denied, UI may place a clearly labeled demo city pin (Salamanca / Retiro) so craft can be tested on any device without faking production peers. |
| **RLS** | Only confirmed `trip_members` for that `trip_id` may subscribe or broadcast on the live channel. |

Map UI layers stay client-filterable (`All · Friends · Stays · Plan`) over Leaflet with existing 1-finger pan / 2-finger pinch-zoom (no two-finger overlay). Meet pins are local quick-meet markers, not durable Plan items unless the traveler adds them.

### Trip Wallet (Payments, Vault, Apps, Bookings, Activity)

Cohesive per-trip Wallet surface. Product intent: `docs/PRODUCT_BIBLE.md` §5.7. **UI home (day-1):** standalone Next.js routes `/wallet` (full Wallet) and `/keys` (booking codes and confirmations). Existing trip chrome (Summary, header, dock) stays free of Wallet/Map entry points until a later wiring pass.

| Concern | Spec |
| --- | --- |
| **Payments ledger** | Client demo balance + `trip_wallet_tx` style rows for Fund / Withdraw / P2P Send. Production posts to Tab-compatible ledger with currency FX via existing trip currency selector. |
| **Vault Secrets** | Identity fields (passport, KTN, FF numbers, dietary/medical, emergency) behind the Identity & Booking PII Vault (`docs/SECURITY_VAULT_ARCHITECTURE.md`). Demo seeds localStorage only; production uses aliases + Passkey step-up on reveal. |
| **Linked & Synced Apps** | Payment method connections (Apple Pay, Venmo, Wise, Mercado Pago, bank/debit, USDC/Solana via Privy) plus sync connectors (email parse, Apple/Google Wallet, Google Calendar, loyalty). Connection state is per traveler; Fund/Withdraw sheets only list connected payment apps. |
| **Bookings / Keys** | `trip_wallet_bookings` (kinds: `flight` / `stay` / `transfer` / `event`). Sensitive fields ciphertext only. `/keys` renders physical-feel preview cards with a clean Three.js stage hook for later holographic tickets / 3D keys / event passes (no Three.js and no placeholder footer in day-1). |
| **Trust boundary** | Sensitive access codes and traveler PII stay Vault-isolated. Application servers and LLMs receive aliases / reveal tokens, never raw codes in prompts or logs. |
| **RLS** | Confirmed trip members only. Captains may mint/rotate bookings; leavers lose read immediately. |
| **Offline-first** | Sealed cache to IndexedDB (and Service Worker). Day-1 Madrid demo seeds `localStorage` keys under `travis_trip_{id}_wallet_*_v1`. |
| **UI contract** | Balance hero + Fund/Withdraw/Send; segmented tabs Bookings / Vault / Apps / Activity; tap-to-reveal + Copy; Show-to-Driver full-screen address. Unified 36px circular SVG close on every sheet. |

---

## 6. Path A: Core Backend, Auth, Identity & Multi-Channel Linking

Every API route under `/api/*` must accept both HTTP-only session cookies (web) and short-lived Bearer JWTs (Expo mobile + Telegram Mini App) from day one.

### Core Data, Realtime, Queues & Observability
| Layer | Recommended Stack | Enterprise Alternative | Why This Wins |
| --- | --- | --- | --- |
| **Primary DB** | Supabase Postgres (Pro/Team + Read Replicas) | Neon Serverless Postgres | `trip_id`-first composite indexes, Postgres RLS, `pgvector` for memory, and native Realtime channels for live Votes and Tab updates. |
| **Cache & Locks** | Upstash Redis (Global) | AWS ElastiCache | Sub-10ms FX rate caching, API rate limiting, and distributed idempotency locks on payment webhooks. |
| **Durable Jobs** | Trigger.dev or Inngest | Temporal Cloud | Crash-safe retries for booking confirmations, inbound email parsing, scraping jobs, and scheduled trip reminders. |
| **Observability** | Sentry + PostHog + Langfuse | Datadog + Helicone | Full error traces, conversion funnels, and per-trip LLM token/dollar spend caps. |

### Auth, Guest-Claim & Embedded Wallets
| Provider | Passkeys & OTP | Pricing (Dec 2026) | Verdict for Travis |
| --- | --- | --- | --- |
| **Better Auth (Recommended Core)** | Native Passkeys, Phone/WhatsApp OTP, Apple/Google OAuth | $0 open-source (MIT), runs on your Postgres | Zero MAU tax at 100k+ trips, total control over atomic guest-to-member claiming and multi-channel linking. |
| **Clerk** | Passkeys (Pro+), polished UI, M2M tokens | Free to 10k MAU; $25/mo + $0.02/MAU | Fastest managed UI if you want zero auth boilerplate, but MAU fees compound across casual viral guests. |
| **Supabase Auth** | No native Passkeys (requires 3rd-party) | Included in Supabase tiers | Convenient for prototypes, weaker for Passkeys and complex multi-channel identity graphs. |
| **Stytch** | Strong Passkeys, B2C fraud & OAuth 2.1 | Usage-based enterprise pricing | Strong fintech security option if you want managed device fingerprinting. |
| **Privy (Wallet Layer Only)** | Passkeys + embedded Solana/EVM wallets | Free <500 MAU; $299/mo (to 2.5k), $499/mo (to 10k) | Do NOT use as core login wall. Attach Privy strictly when a user activates Travis Wallet / Bridge rails. |

### Multi-Channel Identity Resolution
Store a single canonical `user_id` mapped to an `identity_links` table (`channel`, `external_id`, `verified_at`). Schema: migration `0005_identity_links.sql` + Drizzle `identityLinks` / `identityChannel`. Helpers: `src/lib/identity/whatsapp-merge.ts`.

1. **Zero-Friction Guest Entry (`/t/<hash>`):** Signed HttpOnly guest token creates a `trip_member` row (`user_id = null` until claim).
2. **Atomic Claim on Sign-In:** One Postgres transaction binds `user_id` to all matching `trip_member` rows across trips and migrates ledger / votes history (`claimGuestTrips`).
3. **Chat Handle Binding:** WhatsApp and iMessage match on verified E.164 phone number; Telegram binds via 1-tap signed deep-link (`t.me/travisbot?start=<nonce>`) or Mini App `initData`.
4. **WhatsApp zero-login → app merge:** WhatsApp Cloud API messages already carry a verified phone, so chat-origin trip start / group add needs no signup. Upsert `identity_links` (`channel = whatsapp`, `external_id` = digits-only E.164). On later web/app sign-in with that same phone, `mergeWhatsAppIdentityIntoUser` claims phone-matched seats or folds them into the user's existing seat on that trip (preferences, dietary notes, friend recs, votes). Never leave duplicate profiles for one phone.

### Unauthenticated Create Trip PLG (web/app)

| Concern | Implementation |
| --- | --- |
| Login gate on trip-card create | `/app/create`: unauth Approve & Search → thinking state + `CreateLoginGate` (Better Auth email OTP). Draft (chat + profile/brief) in `sessionStorage` / `localStorage` (`src/lib/create-trip/pending-draft.ts`, 7-day TTL). Quit-before-login return peeks draft into chat/card with zero provider fetches; post-login consume attributes brief then searches once → `/t/<slug>`. Auth users skip the gate. Shared `/t/<slug>` guests unchanged. |
| Why the gate exists | Attribute the trip to a real Captain and capture a durable contact id (email or WhatsApp) so Travis can follow up and keep planning. |
| Anonymous AI credit cap | `src/lib/security/anon-credits.ts` on `/api/trips/intake-chat`, `/api/trips/intake`, `/api/trips/plan-from-chat`. Identity = signed `travis_guest` + hashed IP. Upstash Redis via `src/lib/cache/redis` (memory fallback; also reads `KV_REST_API_*`). 24h rolling window. Real spend in microcents from Gateway `providerMetadata.gateway.cost` or token rates (`src/lib/ai/metering.ts`); local-heuristic = 0. Env: `TRAVIS_ANON_CREDIT_LIMIT_CENTS` (default 75¢) or `TRAVIS_ANON_CREDIT_LIMIT`. |
| Limit response | HTTP `402` with `{ code: "ANON_CREDIT_LIMIT_REACHED", message: "Log in to continue planning your trip", requiresAuth: true }`. Chat shows that exact copy via `AnonCreditGateCard`. |
| Why the cap exists | Protect Travis AI intelligence / gateway spend from anonymous abuse once free credits are spent. |

### Traveler types, roster seats & request attribution

Three traveler types drive room occupancy + Tab units (`solo` | `shared` | `couple`). Live mix + named roster live in:

| Layer | Storage | Notes |
| --- | --- | --- |
| Intake profile | `TripProfile.travelerMix` + `guestRoster` | Updated turn-by-turn in `/api/trips/intake-chat` |
| Trip metadata | `trips.metadata.travelerMix` / `guestRoster` | Always written on create; works even before SQL migration |
| Members table | Additive columns on `trip_members`: `traveler_type`, `partner_member_id`, `phone_number`, `whatsapp_phone` | Migration `0004_traveler_types_roster.sql`; NULL-safe for old rows |

**Web / App attribution:** Captain maps roster → open `trip_members` seats (role `guest`, `claimed_at` null). Invitee claims via Netflix-style picker (`POST /api/trips/[slug]/join` with `memberId`). After claim, individual web/app requests attribute to that `member_id`.

**WhatsApp attribution (phone-number-to-request):** Every inbound WhatsApp Cloud API message includes the sender's phone. Travis resolves `trip_members` by `whatsapp_phone` / `phone_number` (E.164 normalized) and attributes that message's intents directly to the guest profile with **zero form**:

- room preference / traveler type (`solo` | `shared` | `couple`)
- dietary needs
- budget notes
- bring-your-own friend recommendations
- votes

Helper: `src/lib/trips/guest-attribution.ts` (`resolveMemberAttribution`). Prefer phone match on WhatsApp; prefer claimed `memberId` on web/app. Room math: `buildRoomOccupancies` / `roomOccupanciesFromMix` in `src/lib/ai/traveler-mix.ts` + `trip-planner.ts`.

**WhatsApp ↔ app account merge readiness:** `identity_links` + `mergeWhatsAppIdentityIntoUser` / `planWhatsAppSeatMerge` / `normalizeWhatsAppExternalId` in `src/lib/identity/whatsapp-merge.ts`. Call from phone OTP / WhatsApp sign-in claim paths once verified phone is present on the Better Auth session.

---

## 7. Path A: LLM Routing Stack, Agent Harness & Ingestion

Route every call by task complexity through **Vercel AI SDK + Vercel AI Gateway** (0% token markup vs OpenRouter's 5.5%-8%) with prompt caching and strict JSON schemas, holding AI COGS around **$2.10 per 5-day group trip** (<$3.50 hard cap).

| Tier & Share | 2026 Production Models | Input / Output (per 1M) | Cached Input | Travis Workloads |
| --- | --- | --- | --- | --- |
| **Tier 1: Fast & Cheap (75%)** | Claude Haiku 4.5-5.5 / Gemini Flash / DeepSeek V4 | $0.15-$1.00 / $0.60-$5.00 | $0.04-$0.10 | Chat intent triage, receipt OCR, email confirmation parsing, social link card extraction, quick Tab splits. |
| **Tier 2: Balanced Tool-Calling (20%)** | Claude Sonnet 4.5-5.6 / GPT-5-mini / Grok fast | $2.00-$3.00 / $10.00-$15.00 | $0.10-$0.15 | Strict tool calls (`search_flights`, `search_stays`, `create_payment_link`), hotel/villa ranking, nuanced group chat replies. |
| **Tier 3: Frontier Reasoning (5%)** | Claude Opus 4.5 / Gemini Pro / GPT-5 reasoning | $3.00-$5.00 / $15.00-$25.00 | $0.15-$0.50 | Multi-city route optimization, conflicting group budget/date negotiation, complex itinerary synthesis. |

- **Structured Agent Memory:** Postgres JSONB + `pgvector` (`agent_memories` scoped by `trip_id` and `user_id`) instead of black-box memory SaaS.
- **Social & Listing Ingestion:** Firecrawl ($2/1k pages) for blogs/restaurants/hotels; Apify Actors (`tri_angle/airbnb-scraper`, Instagram/TikTok scrapers) for listings and reels; Supadata for fast video transcript extraction.
- **Generative Media:** Fal.ai (Flux / Ideogram) on a strict generate-once-and-cache-by-destination-slug policy in Cloudflare R2 / Vercel Blob.

---

## 8. Path A: Messaging, WhatsApp, Email & Global SMS/OTP

- **WhatsApp:** Use **Direct Meta WhatsApp Cloud API** ($0 BSP markup; full Official Groups API up to 8 friends once OBA verified; 360dialog as managed backup). Stay strictly positioned as a vertical travel/booking/splitting utility to comply with Meta Section 4.7. Bind each group participant to `trip_members.whatsapp_phone` on first message; thereafter every inbound webhook attributes rooming, dietary, budget, friend-recs, and votes to that phone-keyed profile automatically (see Traveler types section above).
- **Global SMS / OTP (US, MX, IL, EU):** Lead with **WhatsApp OTP** and fall back to **Prelude** (EUR 0.032/verify + multi-carrier smart routing + built-in SMS pumping defense), cutting global OTP costs 60%-80% vs Twilio Verify ($0.05/verify + carrier fees).
- **Email (Outbound + Inbound Parsing):** Use **Resend** (already live on `travis.run`) for magic links, invites, receipts, AND **Resend Inbound** (`trips@travis.run` and `<trip-hash>@inbound.travis.run`) so forwarded airline, Airbnb, and hotel confirmations trigger a Trigger.dev + Tier-1 LLM job that auto-populates Plan, Explore, Tab, and derived booking status. Upgrade mission-critical auth mail to Postmark if needed, and offload bulk digests to AWS SES at 1M+/mo scale.

---

## 9. Path A: Headless Payments, Vaulted Cards & Fintech Rails

Zero custom checkout ownership. Generate payments anywhere (QR code, one-time link, in-app Apple Pay / saved card, or chat button), reconcile every cent via signed idempotent webhooks, and never touch raw card numbers.

- **Day-1 Free P2P & Splits:** Cent-exact Postgres ledger + local payment deep-links (Venmo/Zelle, SPEI/DiMo, SEPA Instant, Bit/PayBox).
- **Headless Payment Links:** Stripe Checkout one-time links (QR, Apple Pay, card) tied to exact expense & split, supporting single-payer overrides ("Daniel will pay for everyone") and live webhook funding updates back into chat.
- **Group Pass Monetization:** Stripe Billing + Adaptive Pricing ($19-$29 splittable Per-trip Group Pass).
- **Cross-Border FX & Wallets:** Bridge (USD/EUR/MXN bank-to-bank rails) + Wise Platform / Airwallex (ILS) + opt-in Privy Wallet.
- **Group Spend Cards:** Stripe Issuing (single-use virtual travel cards + capped group spend cards with MCC locks and auto-freeze).
- **Saved-Card Vault & Agentic Payment Authorization (PCI DSS v4.0.1 SAQ-A):** Never store raw PANs or CVVs in app databases or secrets stores. **Mode A:** Stripe Checkout Redirect (Hosted Page) for `/pay/<token>` with Apple Pay, Link, PayPal, and Klarna on Checkout only (zero Travis parent payment DOM; avoids PCI v4.0.1 iframe script-monitoring). **Mode B:** hybrid **Stripe Shared Payment Tokens / Agentic Commerce Protocol** (Visa Intelligent Commerce / Mastercard Agent Pay) where supported, plus **Stripe Issuing "Travel" Virtual Cards** (commercial, virtual-only) for prepaid travel APIs (Duffel, prepaid LiteAPI/Expedia Rapid) with exact-amount + Travel MCC lock + 10-minute TTL. **Do not** use Basis Theory / Evervault / VGS consumer PAN-replay into airline/hotel forms or agent keystrokes (avoids SAQ-D SP scope). Identity/Passport vault (Skyflow / AWS KMS) stays DOM-decoupled from card surfaces. Kill Switch must synchronously freeze/cancel Issuing cards and revoke SPTs. Canonical hardenings (prepaid-only Mode B, signed consumer intent, licensing/AML multi-rail rules): `docs/SECURITY_VAULT_ARCHITECTURE.md`.

---

## 10. Agentic-First Distribution Strategy (Implementation Priority)

Product distribution priority is strict and agentic-first. Implementation workstreams should follow this order even when parallelized; do not invert the stack (for example shipping miniapps before Chat Member + Domain API).

1. **Chat Member (WhatsApp first, then Telegram / iMessage)**  
   Permanent group participant (Rick/Rose pattern): parse links, log expenses, run votes, emit `/t/<hash>` and `/pay/<token>`. WhatsApp Cloud API is the primary channel; Telegram Bot API + Mini Apps and iMessage/RCS (Linq / Sendblue) reuse the same Domain API and identity_links graph. (Section 8 remains the messaging stack detail; this section locks product priority with WhatsApp first.)

2. **App / Web (`travis.run`)**  
   Taste-first, auth-after multiplayer canvas and deep-link target for all chat/MCP actions. Guest `/t/<hash>` entry and atomic claim stay as specified in Section 6.

3. **MCP Server (`mcp.travis.run`) + Discoverable Agentic Payments**  
   - Transport: Streamable HTTP.  
   - Auth: OAuth 2.1 with PKCE for agent clients.  
   - Discovery: `/.well-known/mcp.json`, `/.well-known/agent-card.json`, `/.well-known/llms.txt`.  
   - Payments: Stripe / Apple Pay for travel checkout paths; **x402 / USDC on Solana scoped to paying Travis directly for its own services** (API / concierge / Group Pass), not as an unlicensed multi-merchant router. Fiat<->USDC only via **Bridge**; USDC settles non-custodially from Privy/Phantom. Always under vault aliases and spend mandates from `docs/SECURITY_VAULT_ARCHITECTURE.md`.  
   - Agents receive opaque aliases only (`{{vault.payment.default}}`, `{{vault.passport.user_id}}`); Identity PII resolves at the attested edge at booking submission; payments never replay consumer PAN into supplier forms.

4. **Miniapps (Secondary)**  
   ChatGPT Apps SDK, Claude Connectors, and Telegram Mini Apps are thin clients over the same MCP / Domain API. No separate ledger, vault, or policy engine.

### Cross-Channel Security Hooks

- Mode A default: signed expiring `/pay/<token>` links that **redirect to Stripe Checkout (Hosted Page)**; PayPal/Klarna only for Mode A specific travel booking checkout.  
- Mode B opt-in: prepaid B2B APIs only via SPT/ACP or Stripe Issuing Travel VCs (exact amount + Travel MCC + 10-minute TTL); pay-at-property hotels and car rentals forced to Mode A.  
- Each Mode B booking stores Passkey / WebAuthn-signed consumer intent; same-rail refunds only; zero customer funds on Travis's balance sheet.  
- Global Kill Switch synchronously freezes/cancels Issuing cards and revokes SPTs across Chat, App, MCP, and Miniapps.

---

## 11. Path B: iOS & Android Architecture & App Store Strategy (No Shortcuts)

- **Skip Capacitor:** High Apple Guideline 4.2 rejection risk ("repackaged website"), webview scroll/gesture feel, fragile Share Sheet and Live Activities.
- **Recommended Enterprise Path:** Keep `travis.run/t/<hash>` web + PWA for zero-friction guest entry, and build the native iOS & Android app in **Expo / React Native inside a Turborepo monorepo** sharing 100% of TypeScript domain logic, API client, Zod schemas, and cent-exact Tab math. Delivers 60fps native navigation, haptics, **iOS/Android Share Sheet Extension** (share IG Reels/TikTok/Airbnb straight into a trip), Universal Links / App Links, APNs/FCM push (Knock or OneSignal), Sign in with Apple, Apple Pay, and iOS Live Activities.
- **App Store 30% IAP Strategy (2026):** Under Apple Guideline 3.1.3(e), real-world travel bookings and P2P splits are **100% exempt** from Apple's fee (run on Stripe/Apple Pay). For the digital Per-trip Group Pass (Guideline 3.1.1): (1) keep web purchases on Stripe Billing (0% Apple fee); (2) offer 1-tap StoreKit 2 via RevenueCat inside iOS (15% Small Business Program under $1M/yr); (3) leverage US external web checkout links where conversion beats IAP margin.

---

## 12. iOS Companion & WidgetKit Build Plan (Post-Web Core)

Ship after the web core is solid. Widgets, Live Activities, and 1-tap launchers require a native iOS companion surface that shares auth and trip data with `travis.run`. Product intent: `docs/PRODUCT_BIBLE.md` §5.4.

### Wrapper Architecture

Lightweight native iOS shell (SwiftUI WidgetKit + ActivityKit for Live Activities + App Intents for interactive voting / quick-expense / voice-Travis) wrapping or sharing auth/data with the `travis.run` web app (Capacitor or native SwiftUI shell). Prefer the Expo / React Native Path B app as the host when available; WidgetKit and ActivityKit targets still ship as native Swift extensions either way.

### Data & Offline Sync

App Groups shared container (`group.run.travis.shared`) with a compact JSON snapshot of the active trip (today's Plan items with lat/lng/local address/phone/email, open votes, Tab balance, and Trip Pass codes) refreshed via background App Refresh and silent push notifications so widgets and 1-tap actions work offline.

### URL Scheme / Universal Link Launcher Matrix

| Action | Primary scheme | Fallback |
| --- | --- | --- |
| Google Maps | `comgooglemaps://` | `https://maps.google.com/...` |
| Apple Maps | `maps://` | System Maps URL |
| Waze | `waze://` | App Store deep-link if missing |
| Phone | `tel:` | n/a |
| Email | `mailto:` | n/a |
| WhatsApp | `https://wa.me/` | WhatsApp app scheme if installed |
| Ride | `uber://`, `bolt://` (Cabify as available) | HTTPS booking deep-links |

User maps preference (`Google Maps` / `Apple Maps` / `Waze`) is a single Settings value reused by widgets, Live Activities, Plan cards, and Show-to-Driver.

### Phased Rollout

1. **Phase 1 (MVP iOS Wrapper):** Day-by-Day Plan widget, Trip Summary & Todos widget, Travis Chat widget, and 1-Tap Launcher (Maps/Waze/Call/Email) with offline snapshot cache.
2. **Phase 2 (Interactive & Live):** ActivityKit Live Activities + Dynamic Island ("Next Up" + flight status), Interactive Vote widget buttons (App Intents), Tab Balance + Quick Expense widget.
3. **Phase 3 (Power Surfaces):** Lock Screen widgets, Smart Stack relevance hints, Control Center & Action Button triggers, and Show-to-Driver local-language card.

---

## 13. Enterprise Outreach Queue & Phased Build Roadmap

### Apply / Pitch This Week (Wave 1)
1. **Apple Developer ($99/yr) & Google Play ($25)** (1-2 wks)
2. **Meta Business & WhatsApp Official Business Account (OBA)** (1-4 wks)
3. **Expedia Partner Solutions (Rapid API: Hotels + Vrbo)** (4-8 wks)
4. **Booking.com Demand API** (4-8 wks)
5. **Stripe Issuing & Bridge KYB** (2-6 wks)

### Phased Build Sequence
- **Phase 0 (Week 1):** Founder sign-off on Masterplan. Submit Wave 1 enterprise applications. Upgrade Vercel off Hobby. Extract cent-exact Tab math + Zod schemas into shared `packages/core`.
- **Phase 1 (Weeks 2-4):** Wire Supabase Postgres (`trip_id`-indexed schema + RLS), Better Auth (creator auth + atomic guest claim + Passkeys + WhatsApp/Prelude OTP), Resend outbound + inbound booking email parser (Trigger.dev), and Vercel AI SDK + AI Gateway + Langfuse.
- **Phase 2 (Weeks 5-8):** Connect Duffel flights, LiteAPI stays, Apify/Firecrawl villa & social link parser, Google Places + Mapbox, Viator/GYG experiences, Stripe Checkout headless payment links + idempotent webhooks, Stripe Billing Group Pass, and Telegram Bot + Mini App.
- **Phase 3 (Weeks 9-14):** Ship Expo / React Native iOS & Android app (Share Sheet, Universal Links, Apple Pay, Live Activities, RevenueCat/web Group Pass). Graduate hotels/villas onto Expedia Rapid (Vrbo) + Booking.com, flights onto Amadeus Enterprise, add Cover Genius insurance + Airalo eSIMs, launch WhatsApp Official Groups API + Linq iMessage, and activate Bridge + Wise + Stripe Issuing cards.

---

## Other Sources

- Product & Business Bible: `docs/PRODUCT_BIBLE.md`
- Security & Vault Architecture: `docs/SECURITY_VAULT_ARCHITECTURE.md`
- Domain & Data Schema: `docs/architecture-schema.md`
- Live Booking Engines & Partner Programs Research: https://cursor.com/canvas/store-b91b1ff7-ac67-42ab-9f45-97006ddcde75/cbcf77b6-2ff3-4046-ac99-1a1c3a1967b2
- Live Brand Sheet: https://travis.run/brand
