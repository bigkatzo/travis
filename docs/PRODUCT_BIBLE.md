# Travis Product Direction Bible

Living product guide for **Travis** (`travis.run`, repo `bigkatzo/travis`): Splitwise-style group mechanics with built-in travel intelligence, an in-chat agent, and an agentic commerce and fintech backbone.

- Live Canvas Page: https://cursor.com/canvas/store-b91b1ff7-ac67-42ab-9f45-97006ddcde75/d9e0a749-8d80-4e19-ba92-d1453a582a7f
- Companion Technical Plan: `docs/TECHNICAL_MASTERPLAN.md`
- Security & Vault Architecture: `docs/SECURITY_VAULT_ARCHITECTURE.md`

---

## 1. North Star and Core Thesis

**The thesis:** Publicly, Travis launches as **"Travel, made multiplayer. For booking, splitting, and keeping tabs."** Internally, Travis is the **group concierge and finance OS** for friend groups. Travel is the viral, high-ticket wedge that gets Travis invited into the group chat like Rick or Rose; Splitwise-style group splits keep it sticky; agentic commerce and stablecoin rails monetize the spend; and everyday dinners, birthdays, and group gifts turn it into a permanent habit.

- **External launch hook:** Travel, made multiplayer. For booking, splitting, and keeping tabs.
- **Internal thesis:** Multiplayer group concierge and finance OS, starting with retail friend groups.
- **Core product shape:** Splitwise group mechanics + travel intelligence + permanent in-chat agent.
- **Canonical repo and domain:** `bigkatzo/travis` at https://travis.run.
- **Monetization core:** Free P2P wedge, splittable Group Pass, high-margin booking partners, and Stripe + Bridge cross-border rails.

Every feature passes one test: does it make a group easier to coordinate, book, split, or settle inside one shared chat? If it adds clutter, text walls, or manual busywork, cut it.

---

## 2. Group Lifecycle and Roles

A trip in Travis is a universal group container, never a one-off template for a single event type. Any group trip uses the same primitives from creation through final settlement.

- **Creation (Three destination modes from day one):** Supports single-destination trips, multi-destination routes (such as a Eurotrip), and open vibe-first trips (such as "we want to ski") where Travis proposes destinations for the group to vote on.
- **Invites (Mass-ready hashed share links):** Every trip uses a clean short hash URL (`/t/<prefix>-<8-char-hash>`, e.g. `/t/mad-9k4x7p2q`). Signed-out guests land on an exciting visual invite and pick their profile; signed-in users auto-join into `/app`.
- **Identity (Taste first, auth after):** Anyone can create or join a trip with zero login wall via a signed guest session. Signing in later atomically claims their `trip_member` row, preserving every past vote, expense, and payment while unlocking My Trips, Travis Wallet, and cross-trip balances. Full entry flows and auth boundaries live in **§3 Auth Flows**.
- **Roles (Captain, travelers, and weighted couples):** The organizer role is `Captain` (never "Leader"). Travelers can be solo or paired as couples so headcounts, room needs, votes, and expense splits weight accurately.
- **Status (System-derived booking readiness):** Trip status (`Planning`, `Partially booked`, `All set`) is computed automatically from confirmed flights, stays, and plan items, never toggled manually with Booked/Cancel buttons.
- **Autonomy (Individual decline and leave flow):** Just like a Splitwise group, any traveler can decline or cancel the trip for themselves without deleting or breaking the group for everyone else, and can rejoin cleanly if plans change.

---

## 3. Auth Flows ("Taste First, Auth After")

**Core rule:** Nobody ever hits a login wall while testing Travis or joining a trip. Auth appears only at natural "keep / share / pay" moments.

### The 3 entry flows

**Flow A ("Start trip" → `/app/create`)**  
Landing hero **Start trip** drops straight into trip creation with zero login wall. Travis mints a signed httpOnly guest cookie, creates the trip with the visitor as Captain, and lands them directly in `/t/<hash>`. A soft, non-blocking "Save this trip" auth nudge appears only on high-intent actions (copying the invite link, creating a 2nd trip, or returning later).

**Flow B ("Try Now" → `/app`)**  
Landing **Try Now** (and any other Try Now CTAs on `/`) opens `/app`. Signed-in users see My Trips. Guests open `/app` directly with zero login wall: device guest trips, an interactive Madrid demo, a Start trip CTA into `/app/create`, and a quiet top-right Sign in button. Never hard-redirect guests to `/app/auth`.

**Flow C (Invite link `/t/<hash>`)**  
The invite opens the live trip immediately with zero login wall. The first interactive action shows a lightweight "Who are you?" picker (tap a pre-listed name or type a name) backed by a guest session tied to `trip_members`.

### Auth boundary

| Boundary | What is allowed |
| --- | --- |
| **Guest OK** | Viewing `/`, `/app`, and `/t/<hash>`; creating a first trip; voting, commenting, adding stays/flights; chatting with Travis (rate-limited for guests); logging draft expenses on Tab. |
| **Soft nudge (dismissible)** | Sharing `/t/<hash>`; creating a 2nd trip; enabling notifications; returning after 24h. |
| **Hard auth required** | Saving payment methods / Travis Wallet; paying or receiving funds/payouts; syncing My Trips across devices; booking real flights/hotels; deleting a trip or changing Captain. |

### Key edge cases

- **Seamless claim:** On sign-in, `claim_guest_session()` upgrades the guest into an authenticated member with zero reload and zero data loss (votes, expenses, chat, and seat stay intact).
- **Verified-seat lock:** Pre-listed names on the invite picker can be locked so only the intended traveler claims that seat.
- **Invisible anti-abuse taste limits:** Guests get about 10 to 15 Travis chat messages before an earned, free sign-in prompt. Limits stay invisible until earned; never block the first taste.
- **Passwordless-only auth methods:** Continue with Apple, Continue with Google, and Email magic link / 6-digit code via Resend. No passwords.

---

## 4. App Architecture and Navigation

| Surface | Role in the group | Key behavior |
| --- | --- | --- |
| **Overview** | Trip home and readiness snapshot | First item in desktop rail; shows cover, dates, travelers, derived booking status, and quick links. |
| **Explore** | Discover flights, stays, and activities | 3 top-level sub-tabs (`Flights`, `Stays`, `Activities`, with `Food` inside `Activities`). Default active tab. |
| **Plan** | Shared calendar and day-by-day schedule | Calendar overview plus clean day view. Supports flexible free-date pre/post days, flight-adaptive ranges, and multiple proposed options per slot with inline group voting. |
| **Votes** | Group consensus at a glance | Shows who voted, leading picks, and clean tap-to-toggle votes. Shareable via deep link (`/t/<code>?tab=votes`). |
| **Tab** | Splitwise-grade group ledger | Cent-exact multi-currency expenses, couple weighting, Equal / Exact / Shares / Percentages splits, and live who-owes-whom simplification. |
| **Travis** | In-chat agent and command center | Center Voyager icon in mobile dock (icon only, no label or circle) and floating right-side drawer on desktop. |

- Desktop navigation uses a collapsible left rail (`Overview · Explore · Plan · Votes · Tab`) paired with the floating right-side Travis drawer.
- Mobile bottom dock keeps 5 slots (`Explore · Plan · [Travis] · Votes · Tab`) with the Voyager icon centered and bare.
- Header stays minimal: green (`#19C76B`) Voyager mark, compact trip switcher (`Madrid ⌄`), lenient currency selector (1 to 3 currencies, long-hold chip picker), and notification bell at the far right.
- No legacy or niche views: never add a Packages view or wedding-only "Hosts" recommendations tab.

---

## 5. In-Chat Travis Agent and Intelligence

Travis is meant to become a permanent member of the group chat, the same way Rick lives inside crypto Telegram groups and Rose handles group safety. It accompanies the group before, during, and across trips, structuring messy chat into bookable cards and keeping plans fresh.

- **Voice:** Warm, sharp, and excited for the trip. Reads like a dialed-in friend helping plan an adventure. Always concise and low-text, never robotic, corporate, fratboy, or slangy.
- **Shared UI kit:** Create Trip and the main Travis chat share the same conversational widgets (dates and flexibility, group size, stay style, contextual interest chips) so interactions feel instant and visual.
- **Chat-native actions:** Pasting an Instagram reel, blog, or city guide turns into structured Explore or Plan cards directly in chat. Multi-step booking flows live natively in Travis chat.
- **Trip memory:** Every intake answer, preference, and vote is persisted into structured trip memory so Travis never re-asks answered questions and catches schedule or budget conflicts automatically.
- **Live intelligence:** Smart refresh engine automatically re-checks shifting prices and availability across flights, stays, restaurants, and activities so the group votes on real numbers.

---

## 6. Monetization, Agentic Commerce, and Fintech

The financial layer is elemental to Travis. Group chats already hold the highest-intent travel spend on the internet, but today that spend leaks across spreadsheets, WhatsApp threads, Venmo, and fragmented booking tabs. Travis captures the loop from decision to payment.

- **Free P2P wedge:** Same-currency bill splitting stays free as a ledger + local payment deep-links (Venmo/Zelle, SPEI/DiMo, SEPA Instant, Bit/PayBox), beating Splitwise's free cap with zero KYC or processing burn.
- **Day-1 cash (Group Pass):** Splittable Per-trip Group Pass ($19 to $29/trip via Stripe Billing + Adaptive Pricing) targeting 15% to 25% conversion and 70% to 80% gross margin (cap AI/search COGS under $3 to $4 per trip; use fair-use caps, never "unlimited AI").
- **Partner commerce (MoR):** Lead with high-margin partners as Merchant of Record: Stays (Expedia Rapid/Booking/LiteAPI, 3% to 15%), Experiences (Viator/GetYourGuide, 8% to 20%), eSIMs (10% to 18%), and Insurance (15% to 35%), auto-logged into Tab. Treat Flights (Duffel/Amadeus, 1% to 3%) as planning utility, not core margin.
- **Headless payment links (Mode A):** Travis does not own a custom checkout DOM. Generate payments anywhere via QR code or one-time `/pay/<token>` links (WhatsApp/Telegram/SMS) that **redirect to Stripe Checkout (Hosted Page)** with Apple Pay, Link, PayPal, and Klarna enabled there (cleanest PCI DSS v4.0.1 SAQ-A; zero Travis payment iframe monitoring). When the group says "Travis, let's book", Travis issues per-traveler links tied to the exact trip expense and split, supports single-payer overrides ("Daniel will pay for everyone, create a link for him" auto-credits Daniel in Tab) and spending pool top-ups, and relies solely on signed idempotent webhooks to update Tab and post live funding updates ("Gabi paid $279, 5/7 funded") back to chat. PayPal and Klarna stay Mode A specific-booking checkout only (never Tab splits, pots, or crypto).
- **Autonomous checkout (Mode B, opt-in):** Prepaid B2B travel APIs only, via Stripe Shared Payment Tokens / Agentic Commerce Protocol where supported, or Stripe Issuing Travel virtual cards (commercial, virtual-only) with exact-amount + Travel MCC lock + 10-minute TTL. Pay-at-property hotels and car rentals always fall back to Mode A. Each booking stores Passkey / WebAuthn-signed consumer intent; Kill Switch synchronously freezes Issuing cards and revokes SPTs. No consumer PAN-replay proxies.
- **Licensing / AML rails:** Travel partners remain Merchant of Record on Mode A; zero customer funds on Travis's balance sheet; fiat<->USDC only through Bridge; USDC non-custodial via Privy/Phantom; same-rail refunds only; `mcp.travis.run` x402 pays Travis for its own services only. Full split-vault, LLM blindfold, and compliance roadmap: `docs/SECURITY_VAULT_ARCHITECTURE.md`.
- **Core fintech stack (Stripe + Bridge):** ~70% to 80% on Stripe + Bridge: Bridge bank-to-bank rails (USD/EUR/MXN) priced at 0.8% to 1.2% user-facing to net 30 to 50 bps after rail costs (plus Wise Platform/Airwallex for ILS), paired with Bridge or Privy wallets and Stripe Issuing (Travel single-use virtual cards + stablecoin-backed group cards earning ~1% to 2%+ interchange).
- **What NOT to touch early:** Do not use Stripe Treasury or Connect for consumer P2P/pots (B2B/commercial only), do not absorb credit-card on-ramp fees, keep KYC out of the viral loop, and cut idle trip-pot yield early (GENIUS Act/MiCA/tax risk and negligible return below $10M+ TVL).

### Rollout Phases
1. **Phase 1 (In progress):** Splitwise-grade group finance management (cent-exact multi-currency ledger, couple weighting, flexible splits, clear balances, one-tap settle-up).
2. **Phase 2 (Next):** Agentic commerce assistant (turn winning votes into real bookings directly through Travis with headless group checkout).
3. **Phase 3 (Planned deep-dive):** Programmable group finance and stablecoin rails (Bridge/Wise cross-border settlement, opt-in Privy wallets, Stripe Issuing group cards).
4. **Phase 4 (Expansion vision):** General group finance and groupchat concierge (wedding clusters, bachelor/bachelorette weekends, yacht/ski/golf trips, VIP tables/festivals/suites, plus everyday birthdays, dinners, bill splits, and group gifts).
5. **Phase 5 (Later expansion):** Self-serve Travis for Teams for 15 to 150 person startups and remote teams ($99 to $299/mo or per-offsite tier with budget caps, Stripe Issuing event cards, and Ramp/Brex/QuickBooks exports; avoid heavy 500+ seat Enterprise HR sales early).

---

## 7. Design System and Unslop UI

Big visuals, simple UI, minimalist copy. Every screen should feel like a calm, high-craft consumer app, never a cluttered SaaS dashboard.

1. No colored left borders on cards or callouts.
2. Delete extra text. If a visual, number, or label says it, cut the explanation.
3. Never nest modals, and never use native browser dialogs (`window.prompt`, `window.confirm`).
4. Write plain, human copy. Zero long em dashes anywhere in UI, marketing, or SEO copy.
5. Critique every screen and delete even more before shipping.
6. Badges are for exceptions only, not default decoration.
7. Zero layout shift when loading, filtering, or switching tabs.
8. Make the full row clickable wherever a row represents an item or action.
9. Study real consumer apps (Airbnb, Splitwise, Apple Calendar, iOS grouped inputs) instead of inventing awkward patterns.
10. Use one clean skeleton style for loading states.

- **Primary brand color:** Travis green (`#19C76B`) for primary CTAs and Voyager accent.
- **Dark mode:** Greyish/blue-purplish dark surfaces (never pure black, no slop gradients); follows device preference plus `System · Light · Dark` setting.
- **Marketing landing (`/`) theme:** Locked to light mode only.
- **Generative media:** Dedicated upcoming phase with its own art direction guide and generate-once-and-cache pipeline once AI/LLM stack is wired; use clean real-photo templates as drop-in slots until then.

---

## 8. Technical Architecture and Scale

- **Scale-proof from day one:** Data model, routing, and hashed trip URLs support hundreds of thousands of trips without re-architecting.
- **Cent-exact financial math:** Non-negotiable engineering rule: never round-trip through FX before splitting; compute all splits, saved breakdowns, net balances, and settle-up transfers in exact integer minor units (cents) with Hamilton largest-remainder allocation and strict `sum(balances) === 0` conservation.
- **Cost-first, interchangeable LLMs:** Route each request to the cheapest fast model that handles it well, escalating only when needed, with zero lock-in to a single model provider.
- **Full technical blueprint:** See `docs/TECHNICAL_MASTERPLAN.md`.

---

## 9. Agentic-First Distribution Strategy

Travis distributes in strict priority order. Chat-native presence comes first; the app is the taste-first canvas and deep-link target; MCP and discoverable agentic payments unlock third-party agents; miniapps reuse the same Domain API and stay secondary.

### Priority Order

1. **Chat Member (WhatsApp first, then Telegram / iMessage)**  
   Travis joins the group as a participant like Rick or Rose: parses pasted links, logs expenses into Tab, runs votes, and drops `/t/<hash>` invite links plus `/pay/<token>` checkout links. WhatsApp is the primary viral surface; Telegram and iMessage follow with the same member behaviors.

2. **App / Web (`travis.run`)**  
   Taste-first, auth-after visual multiplayer canvas. Guests land on exciting `/t/<hash>` invites with zero login wall; signed-in travelers deepen into `/app`. The web/app surface is the canonical deep-link target for everything chat and MCP emit. Entry flows and auth boundaries: **§3 Auth Flows**.

3. **MCP Server (`mcp.travis.run`) + Discoverable Agentic Payments**  
   Streamable HTTP transport with OAuth 2.1 PKCE. Publish discovery documents at `/.well-known/mcp.json`, `/.well-known/agent-card.json`, and `/.well-known/llms.txt`. External agents plan and pay under the same vault and spend-policy invariants as first-party Travis (Stripe / Apple Pay for travel Mode A/B paths). Scope **x402 / USDC on Solana** discovery to paying **Travis directly for its own services** (API / concierge / Group Pass), not multi-merchant routing. See `docs/SECURITY_VAULT_ARCHITECTURE.md` for SAQ-A Checkout Redirect, prepaid-only Mode B, licensing/AML, and Kill Switch rules.

4. **Miniapps (Secondary)**  
   ChatGPT Apps SDK, Claude Connectors, and Telegram Mini Apps reuse the same MCP / Domain API. They are distribution adapters, not a separate product surface or second source of truth.

### Distribution Invariants

- One Domain API and one Tab ledger behind every channel.
- Chat and MCP may only pass vault aliases and signed `/pay/<token>` or `/t/<hash>` links, never raw PAN, CVV, passport numbers, or national IDs.
- Kill Switch synchronously freezes/cancels Stripe Issuing cards and revokes SPTs; spend ceilings apply globally across Chat Member, App, MCP, and Miniapps.

---

## 10. iOS Native Surfaces: Widgets, Live Activities & 1-Tap Real-World Launcher

### Core Philosophy

On an active trip, Travis is not just a destination app; it is a **1-tap launcher to the real world** that gets out of the way. Every widget, Live Activity, and Plan card should let travelers navigate, walk, hail a ride, or contact a venue immediately without detouring through menus.

### Core Home Screen Widgets (WidgetKit)

1. **Day-by-Day Plan Calendar (Medium / Large):** Active trip timeline showing today's schedule hour by hour, with 1-tap real-world actions on the next item.
2. **Trip Summary & Todos (Medium / Large):** Key trip details (dates, flight/stay overview, open group action items, personal checklist, pending votes).
3. **Travis Chat Widget (Small / Medium):** Direct 1-tap entry to talk or type to Travis straight from the Home Screen (including voice/quick-prompt triggers).
4. **Tab Balance + Quick Expense (Small / Medium):** Live net balance ("You're owed $142" or "You owe Arik €48"), 1-tap `+ Expense` / receipt snap, and mini trip currency converter for active header currencies.
5. **Interactive Group Votes (Medium):** Native iOS interactive widget buttons so travelers can tap thumbs up/down on pending stays, flights, or restaurants without opening the app.
6. **Trip Pass & Local Address Card (Small / Medium):** 1-tap hotel address (including a large local-language "Show to Driver" taxi view), check-in PIN, Wi-Fi details, and today's flight PNR.
7. **Smart Stack Auto-Switch (Pre-Trip -> Live Day):** Before departure shows countdown ("Madrid in 14d"), weather preview, and open votes; automatically flips to the live day-by-day schedule once the trip begins.

### Live Activities, Dynamic Island & System Surfaces

- **Live Activities & Dynamic Island:** Auto-surfaces the next itinerary item ("La Previa in 25 min" with 1-tap directions), live flight gate/boarding/baggage countdown, and live group dinner-split progress.
- **Lock Screen, Control Center & Action Button:** Compact Lock Screen pills ("Next: 20:30 Shabbat Dinner", live Tab balance) plus Control Center / Action Button shortcuts for instant voice "Ask Travis" or "Snap receipt."

### 1-Tap Real-World Launcher (No-Detour Actions)

- **Navigate / Walk / Drive:** Respects a single user preference in Settings (`Google Maps`, `Apple Maps`, or `Waze`) so 1 tap starts walking or driving directions immediately.
- **Direct Contact:** 1-tap `tel:` phone call, `mailto:` email, or WhatsApp message to the restaurant, hotel front desk, or Airbnb host.
- **1-Tap Ride:** Deep-link to Uber, Bolt, or Cabify with destination coordinates prefilled.
- **Show-to-Driver Card:** Full-screen large-type address in the local language for taxis abroad.
- **Offline-First Cache:** Pre-caches today's addresses, phone numbers, and booking codes on-device so calling and navigation work even with weak or zero roaming signal.

---

## 11. Guardrails and Open Decisions

### Always Do
- Keep every trip universal and Splitwise-group-first.
- Keep taste-first auth: never put a login wall in front of testing Travis or joining a trip.
- Derive booking readiness automatically from real trip state.
- Let individuals decline or leave cleanly without breaking the group.
- Lead with big visuals, clean cards, and minimal plain copy.
- Keep AI and fintech rails invisible and effortless for everyday travelers.

### Never Do
- Never ship text-heavy home screens, walls of copy, or long em dashes.
- Never restore Packages or add wedding-only "Hosts" tabs.
- Never use native `window.prompt` or `window.confirm` dialogs.
- Never replace an entire working page when asked for targeted edits.
- Never wire external infra or send test emails/messages until explicitly greenlit.
- Never hard-redirect `/app` or `/app/create` to auth before the visitor has tasted the product.

### Status Checklist
- [x] Core app shell, Explore, Plan calendar (flexible & flight-adaptive), Votes, Tab cent-exact Splitwise splits, and unified Join modal (Shipped to `main`)
- [x] Derived booking status and per-traveler decline/leave flow (Shipped to `main`, PR #67)
- [x] Taste-first landing CTAs: Start trip → `/app/create`, Try Now → `/app` (no create/app login wall)
- [ ] Replace Votes "Copy summary for WhatsApp" with a clean Share deep-link button (Awaiting go-ahead)
- [ ] Finalize landing page section 05 payments visual: Proposal 1 vs Proposal 3 (PR #35 held)
- [ ] Generative media and art direction guide (Dedicated phase)
- [ ] Path A & Path B execution per `docs/TECHNICAL_MASTERPLAN.md` (Ready for next session)
