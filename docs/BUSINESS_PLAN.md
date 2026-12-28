# Travis Business Plan & Unit Economics

Investor- and operator-grade unit economics for **Travis** (`travis.run`, repo `bigkatzo/travis`): booking monetization, AI usage rails, Trip Pass, and Travis Pro.

Companion product strategy: `docs/PRODUCT_BIBLE.md`  
Companion technical plan: `docs/TECHNICAL_MASTERPLAN.md`

All AI cost figures below are **measured live** on Vercel AI Gateway against the 4-tier stack in `src/lib/ai/model-router.ts`. Booking take rates and 2026 conversion benchmarks are verified external references (Nuitee, Duffel, Stripe, Viator/GetYourGuide class, Adobe). Do not invent numbers beyond these sources.

---

## 1. Executive Summary & Business Model Philosophy

Travis is a **multiplayer AI travel planner** that monetizes through a hybrid engine:

1. **Booking-led commerce margin** (primary cash engine): Nuitee Connect stays, Duffel flights, Travala card+crypto stays, and tours/activities.
2. **High-margin software tiers** (Trip Pass and Travis Pro): capture revenue from groups who plan in Travis even when they book stays elsewhere (Airbnb, villa direct, hotel.com, etc.).

### Core PLG insight: booking completion funds AI

Tie free-mode AI caps to **booking completion**. Once a group completes any stay or flight booking through Travis, the trip's AI cap lifts completely, because booking margin funds AI usage **100x over**.

Typical real group trip AI cost is **$0.08 to $0.30**. A mid-ticket group booking that clears ~$394 net profit pays for hundreds of those trips. Free AI is not charity; it is a funded acquisition and conversion surface.

---

## 2. Verified Cost Structure (Real Live AI Gateway Telemetry)

Measured across the 4-tier `src/lib/ai/model-router.ts` stack on Vercel AI Gateway (`thinkingBudget: 0` on Gemini 2.5):

| Role | Primary model | Avg latency | Cost / call |
| --- | --- | --- | --- |
| `extract` | `google/gemini-2.5-flash-lite` | ~1.1s | **0.023¢/call** |
| `voice` | `google/gemini-2.5-flash` | ~0.9s | **0.063¢/call** |
| `shaping` / Area Guide | `google/gemini-2.5-flash` | ~2.7s | **0.147¢/call** |
| `planner` | `google/gemini-2.5-flash` -> `claude-haiku-4.5` -> `claude-sonnet-4.6` | multi-day synthesis | (chain; included in blended session) |

**Blended live QA cost:** **1.36¢ for a full 9-turn multi-stage session** (**~0.15¢/turn average**, ~0.09¢ normal turn, ~0.23¢ rich Area Guide turn).

| Trip intensity | Turns | Real AI Gateway cost |
| --- | --- | --- |
| Typical real group trip | 50 to 200 | **$0.08 to $0.30** |
| Unusually heavy group trip | ~600 | **~$0.90** |

AI COGS are negligible relative to booking margin. The binding constraint is conversion and leakage, not token spend.

---

## 3. Booking Revenue & Take Rates by Provider

### Hotels via Nuitee Connect (`margin` parameter on net rates)

Seller sets markup on net rates. Nuitee Dynamic Markup benchmark: **11% floor**, **~15% typical**, up to **30% ceiling**; no hidden platform fee on commission. After ~**2.9% + $0.30** Stripe fees, **net take rate is 8% to 12%** (**10% modeling midpoint**).

### Flights via Duffel

Published pay-as-you-go fees:

- **$3.00** / confirmed order
- **1%** Managed Content
- **$2.00** / paid ancillary
- **$0.005** / excess search above **1,500:1** search-to-book ratio
- **2%** FX if converting currency
- Plus Stripe processing

Flights are a **trust and conversion hook**, not the primary profit engine (~**$5 to $15 net per ticket**).

### Travala (card + crypto MCP booking layer)

Equal booking provider alongside Nuitee/Duffel for stays. Expands checkout coverage for crypto-native and global groups without replacing Nuitee as the primary stays rail.

### Tours & Activities (Viator / GetYourGuide benchmarks)

**20% to 30%** gross commission (~**15% net**).

---

## 4. Unit Economics Across Low, Mid, and High-Ticket Group Trips

Assumptions used in the table: hotel net take **10%** midpoint; flights ~**$5 to $15** net per ticket (modeled into the net profit figures below); activities ~**15%** net. EV = expected value = net profit × trip-level booking conversion.

| Cohort | Basket | Net profit if booked | EV @ 4% CVR | EV @ 10% CVR |
| --- | --- | --- | --- | --- |
| **Low-ticket** (2 people, 2 nights) | $280 hotel + $400 flights | **~$38** | **$1.52** | **$3.80** |
| **Mid-ticket group** (6 people, 4 nights) | $2,640 hotels + $3,000 flights + $600 activities | **~$394** | **$15.76** | **$39.40** |
| **High-ticket group** (8 people, 6 nights; e.g. Rio, Aspen, destination wedding) | $10,800 stays + $8,000 flights + $2,000 activities | **~$1,460** | **$58.40** | **$146.00** |

Group size multiplies room nights and basket size. Mid and high cohorts are where booking-led PLG prints; low-ticket cohorts need tight free AI rails so COGS never outrun EV.

---

## 5. 2026 Conversion Rate Benchmarks & Funnel Reality

### External 2026 benchmarks

- Standard hotel/travel website all-traffic CVR: **2.0% to 3.9%**
- Booking.com: ~**3.2%** average; **12% to 15%** for high-intent action-phase users
- Adobe July 2026: AI-referred travel traffic now converts within **1%** of traditional search, with **21%** higher engagement

### Travis planning targets

| Stage | Trip-level booking conversion |
| --- | --- |
| Conservative early stage (dream-planning + Airbnb/direct leakage) | **4%** |
| Mature frictionless group checkout | **8% to 12%** |

### Why the free pre-booking cap must stay tight

A **$9.99** free pre-booking AI budget is dangerous for low-ticket cohorts: EV at 4% CVR is only **$1.52**. Burning ~$10 of AI before a booking is negative EV even before cancel risk.

A **$2.00** lifetime pre-booking cap (~**1,300 turns** at ~0.15¢/turn) feels unlimited to real friend groups and keeps downside safely bounded under both low-ticket EV ($1.52) and mid-ticket EV ($15.76). Soft weekly/hourly burst rails stop spam without making normal planning feel capped.

---

## 6. Usage Rails & 3-Tier Monetization Architecture

Env knobs are Vercel-configurable. Pre-booking AI rails lift to **Unlimited** upon the first confirmed stay or flight booking on Travis. Trip board, votes, stays, flights, and split tab remain **100% free and usable** even if AI pauses.

| Tier | Price | AI / product access | Notes |
| --- | --- | --- | --- |
| **Free Tier (PLG + Booking-Funded)** | $0 | Anonymous: **$0.40/session** (~260 turns, `TRAVIS_ANON_CREDIT_LIMIT_CENTS=40`). Signed-in Free: up to **2 active simultaneous trips**. Pre-booking per-trip rails (lifted on first Travis booking): **$2.00 lifetime** (~1,300 turns), **$0.75/week** rolling (~500 turns/week), **$0.25/hour** burst (~160 turns/hour anti-spam). | Board/votes/stays/flights/Tab stay free if AI pauses. |
| **Trip Pass** | **$9.99** one-time per trip | Unlimited AI for one trip, deep planner rebuilds, WhatsApp group bot | For Airbnb/villa/direct bookers who will not clear Travis booking margin. ~**90%+** gross margin; **$1.66/person** split 6 ways. |
| **Travis Pro** | **$7.99/mo** or **$49.99/yr** | Unlimited simultaneous active trips; unlimited AI across all trips (fair-use soft ceiling e.g. **$15/mo**); WhatsApp group + voice note processing; priority deep-planner (`claude-sonnet-4.6`); price/flight alerts; **0% Travis markup on flights** (or a **$20** annual hotel booking credit so Pro pays for itself on one booking) | Benchmarked vs Wanderlog Pro ($39.99/yr), TripIt Pro ($49/yr), Flighty Pro ($59.99/yr or $9.99/mo). |

### Env-configurable Vercel rail knobs

| Knob | Default | Meaning |
| --- | --- | --- |
| `TRAVIS_ANON_CREDIT_LIMIT_CENTS` | `40` | Anonymous session AI budget ($0.40) |
| `TRAVIS_TRIP_FREE_LIFETIME_CENTS` | `200` | Pre-booking lifetime AI cap per trip ($2.00) |
| `TRAVIS_TRIP_FREE_WEEKLY_CENTS` | `75` | Rolling weekly AI cap ($0.75) |
| `TRAVIS_TRIP_FREE_HOURLY_CENTS` | `25` | Hourly burst anti-spam cap ($0.25) |

---

## 7. Key Levers, Risks & Next Implementation Steps

### Key levers

- **Group size:** multiplies hotel room nights and basket size **3x to 10x** vs solo.
- **Closed-user-group net rates on Nuitee:** improves stay take without raising sticker price.
- **Smooth split-payment checkout:** converts winning votes into funded bookings without Captain float pain.
- **Trip Pass on Airbnb-bound trips:** recovers software margin when stay booking leaks off-platform.

### Risks

- **Duffel excess search fee** (1,500:1 search-to-book ratio): mitigate with search caching and intent gating.
- **OTA cancellation rates** (~**12% to 22%** industry range): net revenue must be modeled after cancel clawbacks.
- **Airbnb / direct leakage:** Trip Pass and Pro are the intentional counter; do not force Nuitee-only stays at the cost of group trust.

### Next engineering milestone

Wire env-configurable per-trip pre-booking rails in **Upstash Redis** + **Stripe Checkout** for Trip Pass and Travis Pro:

- `TRAVIS_TRIP_FREE_LIFETIME_CENTS=200`
- `TRAVIS_TRIP_FREE_WEEKLY_CENTS=75`
- `TRAVIS_TRIP_FREE_HOURLY_CENTS=25`

Lift all three rails to unlimited on first confirmed Travis booking for that trip. Keep non-AI surfaces (board, votes, inventory browse, Tab) free regardless of AI pause state.
