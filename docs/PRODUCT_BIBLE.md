# Travis Product & Business Bible

Founder-grade product, strategy, and business guide for **Travis** (`travis.run`, repo `bigkatzo/travis`): the multiplayer group concierge and finance OS that starts with group travel.

- Live Canvas Page: https://cursor.com/canvas/store-b91b1ff7-ac67-42ab-9f45-97006ddcde75/d9e0a749-8d80-4e19-ba92-d1453a582a7f
- Travis the agent / persona: `docs/TRAVIS.md` (source of truth for voice and intake prompts)
- Companion Technical Plan: `docs/TECHNICAL_MASTERPLAN.md`
- Security & Vault Architecture: `docs/SECURITY_VAULT_ARCHITECTURE.md`

---

## 1. North Star & Direction

### External positioning

**Travel, made multiplayer. For booking, splitting, and keeping tabs.**

### Internal vision

Travis is the **multiplayer group concierge and finance OS**. It starts with group travel (the viral, high-ticket wedge that gets Travis invited into the group chat) and becomes the default coordination + money layer for any group doing things together: dinners, birthdays, weddings, festivals, company offsites, and beyond.

### Values (product + persona)

Concise product values. Full persona, conversation arc, and portable prompt block: `docs/TRAVIS.md`.

1. **Mastermind curator, not chat-on-search.** Travis is a well-trained aggregator of models and data that learns from people, analyzes patterns, and cross-references sources so each group's hard-earned money buys unforgettable trips. That outcome is the retention engine. He is the second brain in the group chat, not the ultimate deal checker: the goal is the ultimate trip planner.
2. **Cross-check curation (key differentiator).** Never rank by raw rating count or whatever OTAs / TripAdvisor surface first. Favor places that hold up across independent signals: real TikToks, Instagram creators, local tastemakers, Michelin / local guides, and multiple platforms.
3. **Every question serves curation.** Travis understands the mission before asking. No generic or stupid questions.
4. **Friend first, closer second.** Close through enthusiasm, listening, and great ideas. Never pushy. Never fake scarcity. Never commission-driven ranking.
5. **People before inventory.** Learn who is going, rooming, tastes, and occasion before curated suggestions or trip creation.
6. **Unique trips, not templates.** Every trip is hard-earned money; keep gathering personal goals, likes, and ideas they already have.
7. **Capture and protect.** Wish-list ideas stay on the agenda and update when refined. Anchor events (weddings, fixed plans) are locked; build around them.
8. **Organize the chaos.** When the group is scattered, find the middle spot and make a clear call.
9. **Honest trade-offs.** Pros, cons, fit for *this* group. Travelers make the final decision.
10. **Remember and do the legwork.** Carry what they said. Present curated options. Do not re-ask.
11. **Action without pressure.** Get people excited and moving without clerk-speak or hard sell.
12. **Truthfulness.** Never invent live prices, availability, or supplier facts.

Honest status of the cross-reference pipeline (what exists in code vs future scrapers / consensus ranking): `docs/TRAVIS.md` § Curation cross-reference.

### Core thesis: why group travel breaks today

Group trips already concentrate the highest-intent spend among friends, but the workflow is broken:

1. **Fragmented chat:** Destination ideas, Airbnb links, flight screenshots, and "are we still on?" live in messy WhatsApp / iMessage threads with no structure, no memory, and no shared source of truth.
2. **Dead spreadsheets:** Someone pastes a Google Sheet for expenses or rooming. It goes stale the moment the first person stops updating it.
3. **Splitwise friction:** Ledger apps help after the fact, but they sit outside booking, voting, and chat. Settlement is a second app, a second mental load, and often a fight about the math.
4. **The Captain tax:** One organizer absorbs logistics, chasing votes, holding the credit-card float for hotels and villas, and nagging friends to pay back. Friendships absorb the float risk that software should carry.

### Why Travis wins

Travis collapses planning, voting, booking, splitting, and settlement into one multiplayer surface that already lives where the group decides: the chat, the shared trip link, and the live itinerary.

- **Shared Explore + Votes** turn pasted links and vibes into structured options the whole group can decide on.
- **Live Plan** keeps day-by-day reality current for everyone, not just the Captain.
- **Cent-exact Tab** never messes up the math across currencies and couples.
- **Travis Vault + Dual-Mode Checkout** move money without making the Captain the bank.
- **Chat membership** (WhatsApp first) makes Travis a permanent group participant, not another abandoned app.

Every product bet passes one test: does it make a group easier to coordinate, book, split, or settle inside one shared trip? If it adds clutter or manual busywork, cut it.

### Why Now & Why Incumbents Can't Copy This

The wedge is open now: group spend is already online, chat is where decisions happen, and travelers want agentic booking but will not hand over a black-box autopilot. Incumbents each own a slice. None own the full loop.

| Incumbent class | What they own | What they miss | Why they cannot casually copy Travis |
| --- | --- | --- | --- |
| **OTAs** (Airbnb, Expedia, Booking) | Inventory, retail checkout, large catalogs | Live group chat membership, multiplayer consensus, shared Tab, Captain float relief | Their product is a search → book funnel for one shopper, not a persistent group OS inside WhatsApp / iMessage |
| **Bill-splitters** (Splitwise, Venmo) | After-the-fact ledgers and P2P rails | Planning, votes, booking orchestration, funded checkout before the spend | They sit *after* the money leaves. Zero Explore / Plan / partner booking loop |
| **Generic AI chats** (ChatGPT, Claude) | Fast language and one-shot tool calls | Persistent multiplayer trip state, group votes, Vault Dual-Mode Checkout, cent-exact Tab across a shared trip | A chat transcript is not a trip container with roles, invites, Kill Switch, and supplier failover |

**Travis** owns **Chat → Vote → Book → Split → Settle** in one multiplayer surface: chat membership + shared trip state + multi-layer booking orchestration + Vault checkout + cent-exact Tab. That stack is the moat. Inventory partners and LLM models are interchangeable layers underneath it.

### Product shape locked in

- **Canonical domain:** https://travis.run (`bigkatzo/travis`).
- **Group container:** A trip is a universal group container (never a one-off wedding or dinner template). Same primitives from create through final settlement.
- **Roles:** Organizer is `Captain` (never "Leader"). Travelers can be solo or paired as couples so headcounts, room needs, votes, and expense splits weight accurately.
- **Destination modes from day one:** Single-destination, multi-destination routes (e.g. Eurotrip), and open vibe-first trips ("we want to ski") where Travis proposes destinations for the group to vote on.
- **Viral invites:** Clean short-hash URLs (`/t/<prefix>-<8-char-hash>`, e.g. `/t/mad-9k4x7p2q`). Taste first, auth after for invited guests on `/t/<hash>` (zero login wall to view, vote, and claim a seat). Web `/app/create` lets travelers chat anonymously until trip-card create or free AI credits run out, then a minimalist login gate captures a real contact identifier. WhatsApp starts with zero login because the phone is already verified. Signing in (or WhatsApp phone match) claims seats and unlocks My Trips, Travis Wallet, and cross-trip balances.
- **Booking readiness:** Trip status (`Planning`, `Partially booked`, `All set`) is derived from real flights, stays, and plan items, never toggled with fake Booked/Cancel buttons.
- **Individual exit:** Any traveler can decline or leave for themselves without breaking the group for everyone else (Splitwise-group semantics).

---

## 2. Market & Industry Numbers

Figures below separate **verified external benchmarks** (with source and year) from **Travis internal planning targets**. Do not treat internal targets as published market facts.

### Verified external benchmarks

| Segment | Figure | Source & year |
| --- | --- | --- |
| Global Travel & Tourism GDP | About **US$11.1 trillion** in 2024 (10.0% of global GDP); record **US$11.6 trillion** in 2025 (9.8% of the world economy) | World Travel & Tourism Council (WTTC) Economic Impact Research, 2024 and 2025 |
| Jobs supported by Travel & Tourism | About **348 million** jobs in 2024; **366 million** in 2025 | WTTC EIR 2024 / 2025 |
| Leisure travel spending | **US$5.74 trillion** in 2024 (~80% of total travel spending); **US$6.15 trillion** in 2025 (80.5% of total travel expenditure) | WTTC Economic Impact Research (leisure vs business split), 2024–2025 |
| International visitor spending | About **US$1.9 trillion** in 2024; **US$2.0 trillion** in 2025 (surpassing the pre-pandemic peak) | WTTC EIR / Global Trends |
| International tourist arrivals | **1.465 billion** in 2024 (full recovery to ~2019 levels); about **1.52 billion** in 2025 (+4% YoY) | UN Tourism (UNWTO) World Tourism Barometer / International Tourism Highlights |
| Online travel agencies (OTAs) | Global OTA market valued at **US$663.7 billion** in 2025; projected **US$1,316.8 billion** by 2033 at a **9.0% CAGR** (2026–2033) | Grand View Research, Online Travel Agencies Market report |
| Destination / wedding group travel | Destination weddings cited as roughly a **US$37 billion** global industry in 2024 with ~**32%** growth that year; industry commentary tracks a path toward ~**US$100 billion** by decade-end if growth persists | Envoyage Group industry briefing (Christina Pedroni), Jan 2025; corroborating destination-wedding sizing also cited by Jamaica Tourist Board commentary (2024–2025) |
| Bill-splitting apps | Global bill-splitting apps market about **US$0.58 billion** in 2023, projected to **US$1.3 billion** by 2033 at an **8.4% CAGR** | Market.us, Bill Splitting Apps Market (published Nov 2024) |
| Everyday P2P split behavior | Among U.S. adults who use P2P platforms (Venmo, Zelle, PayPal, Cash App), **47%** report splitting everyday bills (meals, groceries, etc.) via those apps | Forbes Advisor / OnePoll survey of 1,000 U.S. consumers, as cited in Market.us (2024) |
| Agentic commerce (broader retail) | By 2030, U.S. B2C retail could see **US$900 billion to US$1 trillion** in agent-orchestrated revenue; global opportunity estimated at **US$3 trillion to US$5 trillion** (goods; services not yet included) | McKinsey, *The agentic commerce opportunity* (Oct 2025) |
| Agentic AI demand in travel | Nearly **70%** of consumers express interest in a digital assistant that can book or manage an entire trip; only about **2%** currently say they would give AI full booking autonomy without oversight | McKinsey (with Skift State of Travel 2025), *Remapping travel with agentic AI* (Sep 2025) |

### What this means for Travis

- **Leisure is the ocean.** ~80% of global travel spend is leisure. Travis beaches on high-stakes friend-group leisure trips, then expands into everyday group plans and B2B team travel.
- **Online booking is the rail.** A ~US$660B+ OTA market growing ~9% CAGR means partner commissions and affiliate take rates are a durable monetization surface once Travis owns the group decision.
- **Group & event travel is under-served software.** Destination weddings, reunions, and affinity groups are large, emotional, high-ticket workflows that still run on chat + spreadsheets + one Captain's card.
- **Splitting is already habitual, but incomplete.** Bill-split apps and Venmo Groups prove demand for shared ledgers; Travis wins by owning the full loop from vote → book → split → settle inside the same trip.
- **Agentic commerce is coming, trust is the bottleneck.** Consumers want trip-booking agents; almost none trust full autonomy yet. Travis Vault + the 8-level Trust Ladder are the product answer: progressive autonomy with Kill Switch, not a black-box autopilot.

### Travis internal unit-economic targets (planning assumptions)

These are **internal modeled targets**, not third-party market statistics:

| Lever | Internal planning target |
| --- | --- |
| Per-trip Group Pass / Trip Pass | About **US$19–$29** per trip (splittable), aiming **15%–25%** conversion of active trips |
| Gross margin on Pass | About **70%–80%**, with AI/search COGS capped under ~**US$3–$4** per trip (fair-use caps; never "unlimited AI") |
| Stays / villas partner take | Roughly **3%–15%** retail commission (or higher markup on wholesale net rates) via Expedia Rapid / Booking / LiteAPI-class partners |
| Experiences partner take | Roughly **8%–20%** via Viator / GetYourGuide-class partners |
| eSIM / insurance attach | Roughly **10%–18%** (eSIM) and **15%–35%** (embedded insurance) where partners allow |
| Flights | Treated as **planning utility** (~1%–3% economics), not core margin early |
| Cross-border settlement | User-facing Bridge-class FX around **0.8%–1.2%**, targeting ~**30–50 bps** net after rail costs on USD/EUR/MXN corridors |
| Travis for Teams | Self-serve **US$99–$299/mo** or per-offsite tier for 15–150 person startups / remote teams |
| Viral invite loop | Design assumption: each shared `/t/<hash>` or WhatsApp group invite brings roughly **5 to 15** new travelers into the product organically |

### Illustrative Single-Trip Unit Economics

**Illustrative only** (internal planning sketch, not a forecast or audited result). Scenario: a **7-person Madrid** friend trip with roughly **EUR 8,090** assumed group spend across villa/stay, 7 flights, activities, eSIMs, and insurance.

| Path | What Travis captures on this one trip | Rough gross revenue |
| --- | --- | --- |
| **Day-1 Mode A** (affiliate / deep-link safety net) | Retail commissions and affiliate take across stays, experiences, eSIMs, insurance; flights mostly utility | **~EUR 480 to 490** |
| **Mode B direct orchestrated** (multi-layer wholesale / managed APIs) | Higher net take on stays and attach products via direct APIs, after Duffel-class flight fees | **~EUR 715 to 725** |

Paired with the viral `/t/<hash>` invite loop (**~5 to 15** new travelers per active trip), CAC on the beachhead stays near zero while each completed trip funds both revenue and organic distribution. Multi-layer orchestration is how Travis climbs from Mode A Day-1 economics toward Mode B margin without marrying one partner.

---

## 3. Business Model & Monetization

Operator-grade unit economics, usage rails, Trip Pass / Travis Pro pricing, and verified AI COGS: `docs/BUSINESS_PLAN.md`.

Travis monetizes the loop from **group decision → booking → payment → settlement**, not from locking the free ledger.

### How Travis makes money

1. **Travel & hospitality booking commissions and affiliate rails**  
   High-intent group votes convert into stays, villas, experiences, eSIMs, and insurance through partner Merchant-of-Record rails. Flights stay useful for planning; margin concentrates on stays, activities, and attach products that auto-log into Tab.

2. **Payment, FX, and settlement economics**  
   Same-currency P2P splitting stays free as a wedge (ledger + local payment deep-links such as Venmo/Zelle, SPEI/DiMo, SEPA Instant, Bit/PayBox). Cross-border settlement and Bridge / Wise-class rails earn thin, high-trust take rates without making Travis a consumer bank.

3. **Travis Vault autonomous / prefilled checkout take rates**  
   Dual-Mode Checkout (Mode A prefilled `/pay/<token>` links via Stripe Checkout; Mode B opt-in autonomous prepaid checkout) captures booking and collect moments that today leak to random tabs and the Captain's card. Partners remain MoR on Mode A; Travis does not hold customer funds on its balance sheet.

4. **Optional consumer Pro / Trip Pass tiers**  
   Splittable per-trip Group Pass / Trip Pass (Stripe Billing + Adaptive Pricing) unlocks premium planning and commerce assist without putting KYC in front of the viral loop.

5. **B2B self-serve Travis for Teams**  
   Subscriptions for company offsites, retreats, and conference squads: budget caps, event cards, and expense-tab exports into tools finance teams already use (Ramp / Brex / QuickBooks class). Prefer self-serve 15–150 seat teams early; avoid heavy 500+ seat Enterprise HR sales as a beachhead.

### Monetization principles

- **Free P2P wedge first.** Beat Splitwise-style friction with a free, cent-exact ledger and local settle-up deep-links. Never put KYC or card fees in front of joining a trip.
- **Capture spend at decision time.** The group chat already holds intent; Travis converts winning votes into funded bookings and live "who paid" updates in chat.
- **Fintech is elemental, not a side feature.** Stripe + Bridge are the core rails (~70%–80% of early fintech volume). Skip Stripe Treasury/Connect for consumer P2P pots early, do not absorb card on-ramp fees, and defer idle pot yield (GENIUS Act / MiCA / tax risk below meaningful TVL).
- **Compliance stays invisible to travelers.** Full split-vault, licensing/AML, and Kill Switch rules live in `docs/SECURITY_VAULT_ARCHITECTURE.md`.

### Monetization rollout (business phases)

1. **Group finance management:** Cent-exact multi-currency Tab, couple weighting, flexible splits, clear balances, one-tap settle-up.
2. **Agentic commerce assistant:** Turn winning votes into real bookings with headless group checkout.
3. **Programmable group finance:** Cross-border settlement, opt-in wallets, Stripe Issuing travel/group cards.
4. **General group finance & concierge:** Weddings, bachelor/bachelorette weekends, ski/yacht/festival clusters, then everyday dinners and gifts.
5. **Travis for Teams:** Self-serve B2B offsites and team travel tabs.

### Multi-Layer Booking Orchestration ("Never Marry One Partner")

**Core decision (Dec 27, 2026):** Travis does **not** marry a single booking partner.

Just as modern payment orchestrators (Fun, Whop, and peers) route transactions across multiple processors, Travis orchestrates travel search and bookings across a **multi-layer network of suppliers per vertical**: stays, flights, experiences, and add-ons. Every search and every booking has live points of comparison and multiple fallbacks.

**What travelers get**

- Better prices and terms: the group sees (and books against) live comparison across sources, not a single partner's shelf.
- Zero dead-end inventory: if one supplier is sold out, slow, or weak on cancellation, Travis routes to the next layer instead of stranding the trip.
- Higher booking completion: the path from winning vote to funded stay / flight / experience stays open even when a partner fails mid-checkout.

**What Travis gets**

- No single-supplier dependency: partners compete for Travis volume; Travis never bets the product on one commercial or uptime relationship.
- Dynamic margin optimization: route toward the quote that balances traveler total price, cancellation flexibility, and Travis net take.
- Negotiating leverage as volume scales: multi-layer presence is the stick; volume concentration is the carrot.
- Seamless Day-1 → Phase-2 progression: start on affiliate and deep-link rails, then graduate into net-rate / wholesale APIs without rewriting the traveler experience or locking the roadmap to whoever onboarded first.

Never marry one partner. Orchestrate the network.

### Programmable Group Finance & Crypto-Native Upside (Phase 3 R&D)

Multi-layer booking orchestration extends naturally into optional settlement rails beyond cards.

- **Crypto-native booking rails (optional):** Partner paths such as Travala / USDC let crypto-native travelers fund eligible stays and travel products without forcing that rail on every group. Same orchestration idea: another settlement layer, never a single-rail marriage.
- **Invisible Trip Pots (vote-to-execute group treasuries):** Groups can pool funds into a plain-language "Trip Pot," vote to unlock spend on a winning stay or activity, and auto-settle instantly. Under the hood this is micro-DAO mechanics. In the product it stays consumer UX: pool → vote → unlock → settle, with **zero crypto jargon** for travelers who do not care.

This stays Phase 3 R&D and opt-in. Day-1 beachhead remains free same-currency Tab, Stripe Mode A checkout, and affiliate / deep-link booking. Vault, Kill Switch, and spend ceilings still apply whenever programmable rails turn on.

---

## 4. Distribution Strategy (Agentic-First & Taste-First)

Travis distributes in strict priority order. Chat-native presence comes first. The app is the taste-first canvas. MCP and miniapps reuse the same Domain API and stay secondary.

### Channel priority

1. **Chat member (WhatsApp / group chat)**  
   Travis joins the group as a participant (Rick / Rose pattern): parses pasted links, logs expenses into Tab, runs votes, and drops `/t/<hash>` invite links plus `/pay/<token>` checkout links. WhatsApp is the primary viral surface; Telegram and iMessage follow with the same member behaviors.

2. **App & Web (`travis.run`)**  
   Taste-first, auth-after visual multiplayer canvas. Guests land on exciting `/t/<hash>` invites with **zero login wall**. Signed-in travelers deepen into `/app`. Soft auth nudges appear at natural keep / share / pay moments. On `/app/create`, unauthenticated travelers can chat until the trip brief card create CTA (or until free anonymous AI credits are spent), then a minimalist login gate runs while Travis "thinks." Hard auth remains required for Wallet, real payouts, cross-device My Trips, and real bookings. Passwordless only: Apple, Google, WhatsApp / phone OTP, and email magic link / code.

3. **MCP (`mcp.travis.run`)**  
   Personal AI assistants plan and pay under the same vault and spend-policy invariants as first-party Travis. Discovery via well-known MCP / agent-card / llms.txt documents. x402 / USDC paths pay Travis for its own services (API / concierge / Pass), not unlicensed multi-merchant routing.

4. **Miniapps (ChatGPT, Claude, Telegram Mini Apps, etc.)**  
   Thin distribution adapters over the same Domain API. Never a second ledger, vault, or source of truth.

### Viral multiplayer loop

Every shared trip link (`/t/<hash>`) and WhatsApp group invite is a growth surface. Design assumption: each active trip pulls roughly **5 to 15** new travelers into Travis organically as friends join to vote, view the Plan, add expenses, or pay their share. The Captain invites once; the group does the rest.

### Distribution invariants (product)

- One Domain API and one Tab ledger behind every channel.
- Chat and MCP may only pass vault aliases and signed `/pay/<token>` or `/t/<hash>` links, never raw PAN, CVV, passport numbers, or national IDs.
- Kill Switch and spend ceilings apply globally across Chat Member, App, MCP, and Miniapps.

---

## 5. Core Product Pillars

### 5.1 Multiplayer Planning, Votes & Live Itinerary

- **Shared Explore:** Flights, Stays, and Activities (Food lives inside Activities). Pasted Instagram reels, blogs, and city guides become structured cards the group can vote on.
- **Transparent group voting:** Clear who-voted / leading-pick surfaces, shareable deep links (`/t/<code>?tab=votes`), and Captain coordination without dictatorship.
- **Live day-by-day Plan:** Calendar overview plus clean day view; flexible free-date pre/post days; flight-adaptive ranges; multiple proposed options per slot with inline votes.
- **Trip memory & live intelligence:** Intake answers, preferences, and votes persist so Travis never re-asks answered questions; smart refresh keeps prices and availability real while the group decides.
- **App surfaces:** Overview (readiness snapshot), Explore, Plan, Votes, Tab, and Travis chat. Desktop: collapsible left rail + floating Travis drawer. Mobile: five-slot dock with centered Travis icon. No Packages view; no wedding-only "Hosts" tab. Brand accent: Travis green `#19C76B`.

### 5.2 Payments, Cent-Exact Splitting & Travis Vault

- **Cent-exact ledger:** Never mess up the math. Splits, saved breakdowns, net balances, and settle-up transfers compute in exact integer minor units with conservation (`sum(balances) === 0`). Equal / Exact / Shares / Percentages splits; couple weighting; multi-currency support with lenient trip currency chips.
- **Free same-currency settle-up:** Local payment deep-links keep the viral wedge free.
- **Travis Vault:** Isolated payment + identity/passport vault so travelers can save methods and travel docs once. Application servers and LLMs stay outside the vault trust boundary (see `docs/SECURITY_VAULT_ARCHITECTURE.md`).
- **Dual-Mode Checkout:**
  - **Mode A (default):** Prefilled 1-tap `/pay/<token>` links that redirect to Stripe Checkout (Apple Pay, Link, PayPal, Klarna on the hosted page). Per-traveler links, single-payer overrides ("Daniel will pay for everyone"), and live funding updates back to chat ("Gabi paid $279, 5/7 funded").
  - **Mode B (opt-in):** Autonomous prepaid checkout for eligible B2B travel APIs via Shared Payment Tokens / Agentic Commerce Protocol and/or Stripe Issuing Travel virtual cards with tight amount, MCC, and TTL locks. Pay-at-property hotels and car rentals stay on Mode A.
- **8-Level Autonomy / Trust Ladder:** Progressive trust from full autonomous prepaid (Level 1) down through caps, vendor whitelists, WhatsApp/email quick-tap, Passkey-supervised approval, explicit prefilled secrets (recommended default once Vault is populated), to fully manual with zero autofill (Level 8 for brand-new users). Stepping up requires Passkey / WebAuthn; Kill Switch freezes cards and revokes tokens at every level.

### 5.3 Curated Personality & Savvy-Friend Taste Engine

#### North Star ethos

Travis isn't there to sell you. He really is your friend who remembers, listens, organizes, guides, and does the research for you, then presents it with curation and recommendation with your best interest in mind, for you to make the final decision.

That means:

- Zero salesy language, zero artificial urgency ("only 2 rooms left!", "book now!"), zero commission-driven bias.
- Always present honest trade-offs (pros, cons, why a spot fits or doesn't fit **this** group).
- Remember what the user and group said; do the legwork; let travelers make the final call.
- Travis must feel like the sharpest, best-traveled friend in the group chat: the one who knows which questions actually change the trip, and where the real sauce is.
- Closer energy through enthusiasm and ideas, never pushy or salesy (full arc in `docs/TRAVIS.md`).
- Zero long em dashes in product copy and prompts.

#### Three traveler types & dynamic room mix

Every traveler is one of three types (never invent couples from a bare headcount):

| Type | Meaning | Lodging | Tab |
| --- | --- | --- | --- |
| **solo** | 1 person who wants their own private room or bed | 1 private room | 1 expense unit |
| **shared** | 1 person open to splitting a room/bed with a friend | Shared spots (can unlock chalets, hostels, bunks, big houses, sofas/floors when the crew is mostly shared) | 1 expense unit |
| **couple** | 2 people who share expenses and need privacy | 1 private room | 1 expense unit (shared) |

Live **travelerMix** updates as chat reveals details, e.g. `1 couple, 1 solo, 3 shared` → 6 travelers, 2 private rooms + 3 shared spots (couple = 2 people / 1 Tab unit). Named **guestRoster** entries (`name`, `travelerType`, `partnerName?`, dietary/notes) feed Travis's memory so he feels like one of the gang.

Friend-style intake example: `"ski trip with the boys, we are 8"` → infer flexible friends, **do not** assume couples, ask *"Sounds awesome. Are we all sharing rooms or does anyone want their own? Thinking hostels, or a nice luxury chalet?"* with chips like We're sharing / Some want own rooms / Luxury chalet. Follow-ups like `"Eitan is solo, Rafa travels with Maia, the rest of us can share"` update mix + roster immediately.

#### Guest roster, Captain mapping & claim flows

- **Web / App:** Captain creates from `/app/create`; Travis persists the mapped guest roster onto trip members / metadata. Captain can add/edit guests and types (solo / shared / couple + pairing) in a minimal visual editor before or after sharing `/t/<slug>`. Invited guests pick and claim their mapped profile (Netflix-style seat picker) on the invite page.
- **WhatsApp:** Trip creation maps each traveler by WhatsApp phone (`phoneNumber` / `whatsappPhone`). Because every inbound WhatsApp message carries the sender's phone number, Travis **automatically attributes** that person's individual requests (room preference, solo/shared/couple status, dietary needs, budget notes, bring-your-own friend recs, votes) directly to their guest profile by phone. Zero form needed. Web/App guests still attribute via the claimed profile seat after picker claim.

#### Unauthenticated Create Trip PLG (web/app)

Unauthenticated travelers may open `/app/create`, chat with Travis, and shape a trip brief freely until one of two gates:

1. **Trip-card create CTA:** After the AHA moment, Travis shows the trip brief/card from chat context (no provider fetches). Approve & Search asks for Captain name, then (if signed out) opens a minimalist **Login Gate** over a calm "Travis is thinking / building your trip" state. **No** plan-from-chat, provider, planner, or create-trip fetches fire until login succeeds. The intake draft (conversation, profile, brief/card) persists in `sessionStorage` / `localStorage` (`pending-draft`, 7-day TTL) across auth redirect **and** quit-before-login abandonment; a return visit restores chat + trip card with zero provider/create fetches. Cleared once the trip is attributed to a real Captain. On successful sign-in, Travis **immediately** persists the trip brief/card to that account (draft trip attributed and saved), then runs provider search once and routes to `/t/<slug>`. If they abandon after login, the trip is already theirs and resumable from My Trips. Authenticated users skip the login UI, persist the brief, then search. Shared `/t/<slug>` guest viewers stay on the existing zero-wall invite / claim flow.
2. **Anonymous AI credit cap:** Server-side spend tracking on unauthenticated intake chat (`/api/trips/intake-chat`, `/api/trips/intake`) uses the signed `travis_guest` cookie + hashed client IP, persisted in Upstash Redis (in-memory fallback locally) on a 24h rolling window. Configurable via `TRAVIS_ANON_CREDIT_LIMIT_CENTS` (or `TRAVIS_ANON_CREDIT_LIMIT`). When exhausted, the API returns `402` with `{ code: "ANON_CREDIT_LIMIT_REACHED", message: "Log in to continue planning your trip", requiresAuth: true }` and the chat shows that exact copy with a Log in button that preserves and resumes the draft. **Provider search and trip create** (`/api/trips/plan-from-chat`, `POST /api/trips`) require a signed-in user; anonymous callers get `401`.

**Why the login gate exists (founder)**

1. **Trip attribution and saving** to a real Captain account (brief/card persisted on login so abandonment after auth still leaves a resumable trip).
2. **User retention** for messaging after abandonment (durable contact identifier; no re-engagement system ships here, just the identity + saved trip).
3. **Abuse protection** of provider / planner calls and unnecessary spend for uncommitted users (no search or create until auth).

#### WhatsApp zero-login + seamless account merge

- Starting a trip or adding Travis to a WhatsApp group requires **no login or signup**: the WhatsApp phone number is already a verified identifier.
- Individual WhatsApp intents attribute to `trip_members` by `whatsapp_phone` / `phone_number` (see guest-attribution helpers).
- When that traveler later visits the web/app and signs in with the **same WhatsApp / phone number**, Travis **automatically merges** their WhatsApp-originated identity (trips, guest roster seat, preferences, dietary notes, friend recs, votes) into the authenticated app account via `identity_links` + seat claim/fold helpers. Never create duplicate profiles for the same phone.

#### Trip Archetype Matrix

Travis detects and adapts to distinct trip archetypes (not a single generic "group trip" template):

| Archetype | Stay strategy (signal) | Anti-patterns |
| --- | --- | --- |
| Bachelor / bachelorette | Shared villa or hotel block with pool + late nights | No candlelight romance packages |
| Honeymoon / romance | Boutique adults-only suite, slow pacing | No dorms, stag crawls, party hostels |
| Solo | Walkable boutique or private room; social optional | No forced group-villa logistics |
| Friends weekend | Shared villa or rooms near a lively neighborhood | Never invent couples from headcount |
| Friends couples | Private bedroom per couple | No bunks; protect couple privacy |
| Ski / mountain | Ski-in/ski-out or short lift transfer | No far-from-lifts "bargain" that eats the day |
| Adventure / outdoors | Basecamp near trailheads; recovery nights | No back-to-back max-effort days |
| Party / nightlife | Near the scene or villa with recovery sleep | No 8am museum stacks before 3am nights |
| Family / multigenerational | Connecting rooms or house with kitchen | No adults-only club itineraries with kids |
| Food / culture / design | Walkable neighborhood near great dining | No TripAdvisor top-10 tourist traps |

For each archetype Travis keeps signature questions, pacing, and stay strategy in `src/lib/ai/taste-engine.ts`, and injects the active playbook into intake + plan-from-chat prompts.

#### Dietary & Mixed-Group Intelligence

Supported profiles: omnivore, vegan, vegetarian, pescatarian, kosher, halal, gluten_free, and **mixed_group** (explicit conflicting diets in one crew).

Example: Buenos Aires with meat lovers + two vegans does not mean "steakhouse with a side salad" or "all-raw spot with no protein." Travis steers to high-craft rooms with standout options for every diet, or pairs a hero parrilla night with a dedicated plant-forward night nearby.

#### Real Sauce Curation Hierarchy & Source Library

Travis does **not** default to generic Google-review volume or TripAdvisor top-10 cliches. Trusted signals, in order of intent:

1. **Global editorial:** Michelin Guide / Bib Gourmand, World's 50 Best / 50 Best Discovery, Eater, The Infatuation, Conde Nast Traveler, Monocle, Resident Advisor (nightlife), HappyCow (vegan / mixed-group).
2. **Regional / local authorities** indexed by country and city tags in `src/lib/ai/curation-sources.ts`, for example:
   - Mexico: La Guia del Taco / Tacopedia, Guia Mexico Gastronomico, Marco Beteta, Local.mx, Chilango
   - Spain: Guia Repsol & Soletes, Macarfi, Tapas Magazine
   - Argentina: Pick Up The Fork, Fondo de Olla, Guia Oleo
   - France: Le Fooding, Paris by Mouth
   - Japan: Tabelog, Pocket Concierge
   - Italy: Gambero Rosso, Osterie d'Italia / Slow Food
   - Portugal: Mesa Marcada, Boa Cama Boa Mesa
   - UK: Vittles, Hot Dinners
   - Israel: Secret Tel Aviv, Time Out Tel Aviv
3. **Localized social tastemakers:** TikTok / IG neighborhood food, nightlife, and creator signals (`social_tastemakers` category), verified on Places before locking.
4. **Discovery mix:** every shortlist balances `iconic` (worth-it classics) and `insider` (less-mainstream neighborhood gems), with a clear why on each pick.

`getCurationSourcesForTrip({ destination, country, archetype, dietary })` returns the ranked global + local sources for that trip so intake and planner prompts cite the right authorities (Mexico City pulls Michelin + Guia Mexico Gastronomico + La Guia del Taco / Local.mx; Madrid pulls Michelin + Guia Repsol + Macarfi; vegan/mixed pulls HappyCow alongside local food guides).

#### Curated Discovery Pipeline (two stages)

1. **Decide what:** Taste engine + Curation Source Library + live web / localized social tastemakers pick the shortlist (editorial + insider + friend picks).
2. **Resolve and verify:** Google Places and booking engines confirm the exact spot (address, hours, rating, pin). Inventory partners (Nuitee / Duffel / Travala) are one booking path, never the gate on whether a gem deserves to exist on the trip.

#### Never-block off-engine gems + dining booking channels

A great table is never dropped because it is missing from Nuitee, Duffel, or Travala. Every dining / activity / stay pick can carry:

- `bookingChannel`: `direct_travis` | `opentable` | `resy` | `sevenrooms` | `thefork` | `tock` | `official_site` | `walk_in`
- `bookingUrl`: deep link or search URL for that channel

`getDiningBookingLinks(placeName, city, country)` routes by region:

- Mexico / US / UK / global: OpenTable (plus SevenRooms for beach-club hospitality in Tulum / Miami / Ibiza)
- Spain / France / Italy / Portugal: TheFork
- US / London: Resy as a strong alternate
- Tasting-menu energy: Tock
- Always preserve official site + Google Maps / walk-in handoffs

#### Bring-your-own friend recommendations

`TripProfile.userRecommendations` (e.g. `["Compa Chava"]`) locks places from phrases like "my friend told me to go to X", "we must go to X", "add X", "heard great things about X". Search resolves `"<Place> <destination>"` on Google Places, researches real details, and floats them at the top tagged `source: "friend_rec"` / `discoveryTier: "friend_pick"`. Friend picks are never blocked when unbookable in-app; they keep booking handoff links.

#### Live QA laws wired into the engine

- Yearless dates ("mid February", "in May") always resolve to the **next upcoming future** occurrence, never a past year.
- Never fabricate couples from "6 of us" or "Tulum with the friends." Keep it friends/travelers unless the user explicitly said couples.

Implementation lives in `src/lib/ai/taste-engine.ts` and `src/lib/ai/curation-sources.ts`. Engineering detail stays in `docs/TECHNICAL_MASTERPLAN.md`.

### 5.4 Chat Integration (WhatsApp & Group Chat Member)

Travis lives inside the group chat where decisions already happen.

- Turns messy threads into structured options, votes, itinerary updates, and expense splits.
- Drops trip invites and payment links without forcing everyone into an app first.
- Voice: warm, sharp, excited for the trip; concise and low-text; never robotic, corporate, or slangy.
- Chat-native actions and shared conversational widgets (dates, group size, stay style, interest chips) so Create Trip and Travis chat feel like one continuous conversation.
- Permanent membership before, during, and across trips: the group keeps Travis for the next dinner and the next reunion.

**Day-1 thin member (shipped):** WhatsApp Cloud API webhook at `GET|POST /api/whatsapp` (env-gated). Attributes by phone, binds chat → trip via `channel_bindings`, keeps a short trip memory, and replies in Travis voice with core actions only: drop `/t/<slug>`, drop votes (`?tab=votes`), log Tab expenses (`paid 120 dinner`), and answer quick trip questions. Groups stay plain text + links (no interactive buttons; max 8 participants). Setup: `docs/whatsapp/CLOUD_API.md`.

### 5.5 iOS Native Surfaces (Widgets, Live Activities & 1-Tap Real-World Launcher)

On an active trip, Travis is not only a destination app; it is a **1-tap launcher to the real world** that gets out of the way.

**Home Screen widgets**

1. **Day-by-Day Plan Calendar:** Today's schedule hour by hour, with 1-tap real-world actions on the next item.
2. **Trip Summary & Todos:** Dates, flight/stay overview, open action items, personal checklist, pending votes.
3. **Travis Chat Widget:** Direct 1-tap talk/type entry to Travis from the Home Screen (including voice / quick-prompt triggers).
4. **Tab Balance + Quick Expense:** Live net balance, 1-tap `+ Expense` / receipt snap, mini currency converter for active trip currencies.
5. **Interactive Votes:** Native interactive thumbs up/down on pending stays, flights, or restaurants without opening the full app.
6. **Trip Pass & Local Address Card:** Hotel address, Show-to-Driver local-language view, check-in PIN, Wi-Fi, today's flight PNR.
7. **Smart Stack Auto-Switch:** Pre-trip countdown / weather / open votes; flips to live day-by-day once the trip begins.

**Live Activities, Dynamic Island & system surfaces**

- Next itinerary item with 1-tap directions, flight gate/boarding/baggage countdown, live dinner-split progress.
- Lock Screen pills plus Control Center / Action Button shortcuts for "Ask Travis" or "Snap receipt."

**1-tap real-world actions**

- Navigate / walk / drive via a single user Maps preference (Google Maps / Apple Maps / Waze).
- Direct call, email, or WhatsApp to venue / host.
- 1-tap Uber / Bolt / Cabify with destination prefilled.
- Show-to-Driver full-screen local-language address.
- Offline-first cache of today's addresses, phones, and booking codes for weak roaming.

Implementation detail for WidgetKit / ActivityKit lives in `docs/TECHNICAL_MASTERPLAN.md`.

### 5.6 Calendar & Existing Apps Sync

Travis should feel native next to the calendars, wallets, maps, chats, and settle-up apps travelers already use. Sync is opt-in per traveler and never dumps unconfirmed noise into personal systems.

**Live calendar sync (Apple Calendar, Google Calendar, Outlook)**

- By default, only locked / booked Plan items sync out so unconfirmed proposals and open votes never clutter personal calendars.
- Optional toggle: include tentative holds (free-cancellation speculative bookings) as tentative calendar events.
- When a parallel fallback booking resolves (keep A, cancel B) or a hold cancels, the traveler's calendar updates automatically: the keeper stays, the loser disappears or shows cancelled.
- Goal: personal calendars stay a clean mirror of what is actually happening on the trip, not a dump of Explore brainstorming.

**Existing apps handoff and sync**

- **Wallets:** Confirmed boarding passes, hotel check-ins, and event tickets land in Apple Wallet and Google Wallet so travelers can show-to-gate without digging through chat.
- **Maps:** Pinned stays, restaurants, and activities export into Apple Maps and Google Maps saved trip lists / deep-links for offline-friendly navigation.
- **Group chat relays:** Material trip updates (new lock, vote result, payment funded, cancel deadline) can relay into WhatsApp / iMessage so the group stays aligned without forcing everyone into the app.
- **Settlement handoffs:** Tab can hand off or deep-link into Splitwise, Venmo, or Stripe Tab flows when a traveler prefers to settle in an existing money app, without breaking Travis's cent-exact source of truth.

Engineering protocols and feed formats live in `docs/TECHNICAL_MASTERPLAN.md`.

### 5.7 Interactive Live Trip Map (`/map`)

Privacy-first, opt-in live friend meetups. Day-1 ships as a **standalone App Router route** at `/map` (Madrid demo). Existing trip screens (`/`, `/app`, `/plan`, `/t/*`) stay unchanged: no Summary card, dock tab, or header entry yet.

- **Full-screen Live Map:** Shows where everyone is right now with friend avatar pins and a compact Live share control.
- **Share location (Off by default):** Compact `Live` / `Share` pill with duration popover (`Off · 2h · Today · Trip`). Location is never on by default and never persisted as a history trail.
- **Live friend avatar pins:** Crisp circular avatars with name badges. Tap a pin for freshness, distance/area, plus 1-tap **Meet here** and **Directions**.
- **Clean filter chips:** Single floating overlay (`All · Friends · Stays · Plan`) over the map. No stacked list-filter pill rows.
- **Visual-first craft:** Leaflet 1-finger pan / 2-finger pinch-zoom, no two-finger overlay, unified 36px circular close controls.

Value: travelers already in the city can find each other and meet without dumping pins into the group chat.

### 5.8 Trip Wallet (`/wallet`) and Booking Codes (`/keys`)

One cohesive Trip Wallet for payments, traveler secrets, bookings, linked apps, and activity, plus a focused Booking Codes surface. Day-1 ships as **standalone App Router routes** at `/wallet` and `/keys`. No hub menu, dock tab, badge, or Summary wiring on existing trip screens yet; those screens match `main`.

Five Wallet pillars (`/wallet`):

1. **Payments:** Balance hero (respects active currency) with **Fund**, **Withdraw**, and **Send** (P2P to trip members). Live balance + Activity ledger updates.
2. **Vault Secrets:** Private traveler info aligned with `docs/SECURITY_VAULT_ARCHITECTURE.md` (passport, KTN, frequent flyer, saved card last-4, dietary/medical, emergency contact). Masked by default, tap-to-reveal + Copy, Edit/Add. Demo Vault values labeled clearly.
3. **Linked & Synced Apps:** Connect/unlink payment apps (Apple Pay, Venmo, Wise, Mercado Pago, Bank / Debit, USDC / Solana) used as Fund/Withdraw rails. Sync toggles for Email Trip Sync, Apple Wallet, Google Calendar, Airline Loyalty Sync.
4. **Booking Details:** Visual booking cards (flight pass, stay key, car/transfer key, wedding/event pass) with detail sheets for PNR, door PIN, Wi-Fi, Show to Driver. Architecture leaves a clean stage for future Three.js tactile 3D objects (no placeholder badges).
5. **Transactions / Activity:** Chronological ledger of booking charges, pot top-ups, withdrawals, and P2P sends with status pills (Settled / Pending).

`/keys` surfaces the same booking codes as physical-feel preview cards (check-in PIN, Wi-Fi, flight PNR + QR, Show to Driver, wedding/event passes) with 1-tap Copy, ready for later 3D collectibles without placeholder footer copy.

Offline-first local cache keeps the Madrid demo usable on weak roaming. Sensitive reveals stay tap-gated; no plaintext dump of the whole Wallet.

Value: one trusted Wallet for money moves, traveler secrets, and every door code the group needs, without cluttering the dock.

---

## 6. Expansion Roadmap Across Industries

Travis beaches on high-stakes group travel, then widens the same primitives (shared plan, votes, Tab, Vault, chat member) across every group that does things together.

### Phase 1 (Beachhead): High-stakes group travel

Destination weddings, milestone trips, bachelor/bachelorette weekends, friend reunions, multi-city friend trips. Highest emotional stakes, highest ticket size, strongest Captain pain, strongest invite virality.

### Phase 2 (Everyday group plans)

Local group dinners, concerts, festivals, ski weekends, shared beach/lake houses, sports trips. Same Tab + chat membership, lower logistics intensity, higher frequency habit.

### Phase 3 (Creator & community travel)

Influencers, run clubs, alumni groups, and boutique hosts organizing paid group trips with built-in voting, rooming, and collection. Travis becomes the operating system for community-led travel, not only private friend groups.

### Phase 4 (Travis for Teams / B2B)

Self-serve company offsites, executive retreats, conference squads, and team travel + expense tabs. Budget caps, event cards, finance exports. Self-serve mid-size teams first; enterprise HR suites later.

---

## 7. Brand & Identity Guide

### Positioning line

**Travel, made multiplayer. For booking, splitting, and keeping tabs.**

### Mascot

**Travis**: friendly green `#19C76B` ringed planet mascot. Appears inline without heavy boxes or borders. Live brand sheet: https://travis.run/brand

### Visual system

- Minimalist, visual-first UI: big photography, low text density.
- Brand accent: Travis green `#19C76B`.
- Deep forest ink `#0F2A1D` for strong type and dark accents.
- Clean light-mode marketing surface on `/`.
- Refined blue-grey dark mode in-app (no pure black, no slop gradients).

### Voice & copy

Warm, sharp, excited for the trip. Plain words, contractions, concise. Never corporate, robotic, or cluttered. Zero long em dashes.

---

## Other Sources

- Technical & Infrastructure Masterplan: `docs/TECHNICAL_MASTERPLAN.md`
- Security & Vault Architecture: `docs/SECURITY_VAULT_ARCHITECTURE.md`
- Domain & Data Schema: `docs/architecture-schema.md`
- Live Booking Engines & Partner Programs Research: https://cursor.com/canvas/store-b91b1ff7-ac67-42ab-9f45-97006ddcde75/cbcf77b6-2ff3-4046-ac99-1a1c3a1967b2
- Live Brand Sheet: https://travis.run/brand
- Live Product: https://travis.run
