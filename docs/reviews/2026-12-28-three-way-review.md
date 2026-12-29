# Three-way review: Travis repo (2026-12-28)

**Analysis only.** No product code changed in this PR.

| Field | Value |
| --- | --- |
| Repo | `bigkatzo/travis` |
| Live | https://travis.run |
| Reviewed tip | `cursor/intake-pace-gate-voice-3a02` @ `427921e` (open PR #161) |
| Sources of truth | `docs/TRAVIS.md`, `docs/PRODUCT_BIBLE.md`, `docs/TECHNICAL_MASTERPLAN.md`, `docs/BUSINESS_PLAN.md` |
| Reviewers | Product Manager · Technical Lead · North Star Police |

Pulled latest on the intake-pace branch before finalizing. Findings cite that tip even though this docs PR targets `main`.

---

## Executive summary (blunt)

Travis has a real product spine: paced intake with a persona SoT, live provider search, `/t/<hash>` invite virality, a visual trip workspace (Explore / Plan / Tab / Votes), and cent-exact Tab math. The intake-pace-gate work (PR #161) meaningfully closes the biggest North Star hole around rushing to trip create.

The product still fails its own differentiator in the place that matters most after chat: **stay and activity ranking still behaves like an OTA.** `stayQualityScore` weights provider guest rating at 0.7 and star rating at 0.3, with a fake constant location score. Live Explore strips curator metadata that the Madrid demo shows. That is chat-on-search with better manners.

Second blunt gap: **the trip workspace is a 13k-line vanilla JS app in an iframe**, while intake/auth/API live in Next.js. Madrid demo quality is high; live Postgres trips hydrate into that shell with thinner inventory, empty curator rails, and dual navigation stacks. WhatsApp-as-member (distribution priority #1), Trip Pass / signed-in AI rails from the business plan, multi-layer `BookingProvider` orchestration, and real Vault / Dual-Mode Checkout are schema-or-docs ahead of product.

Consensus: ship the curation ranking + live Explore “why this pick” layer next, then harden empty/live inventory and monetization rails, then attack the dual-runtime debt without freezing feature work.

---

## 1. Product Manager pass

### What’s working

- **Viral invite surface is real.** `/t/[code]` invite splash, OG metadata, Netflix-style seat picker, soft post-vote sign-in nudge (`public/plan/app.js` ~6717; `index.html` ~7563). Captain title used correctly on invite (`live-trip.tsx` ~140).
- **Workspace IA matches the locked nav.** Mobile dock `Explore · Plan · [Travis] · Tab · Votes` (`public/plan/index.html` ~7502–7508). Desktop rail Overview + same sections (`index.html` ~7112+; `DeskRail.tsx`).
- **Create flow PLG gates exist.** Anon chat → brief → Captain name → login gate → search → `/t/<slug>` (`src/app/app/create/page.tsx`). Anon credit 402 path wired.
- **Madrid demo is the craft reference.** Big photos, votes, calendar Plan, Tab, share. Landing mocks echo the same multiplayer story (`LandingPage.tsx`, `ProductMocks.tsx`).

### Findings

| ID | Sev | Finding | Evidence | Why it matters | Proposed fix |
| --- | --- | --- | --- | --- | --- |
| PM-1 | P0 | **Live trips feel thinner than Madrid.** Live food/activity hydrate drops `curators` to `[]` and loses editorial “why.” Stays/flights can render empty if provider search fails. | `public/plan/app.js` 3612–3635 (`curators: []`); hydrate at 3524–3547 sets `FLIGHTS`/`STAYS` to live arrays or `[]` | Group opens Explore and sees OTA cards or blanks instead of curated shortlist. Trust dies in the first minute after create. | Persist discoveryTier, editorial cues, friend-pick flags into Explore cards. Empty states with Travis CTA to rebuild, never a blank list. |
| PM-2 | P0 | **WhatsApp group member (channel #1) is not a product surface.** Schema + merge helpers only. | `PRODUCT_BIBLE.md` §4 channel priority; `src/lib/identity/whatsapp-merge.ts` (helpers); no WhatsApp webhook/bot under `src/app/api/` | Beachhead distribution story is aspirational. Web-only PLG cannot match “drop Travis in the chat.” | Ship minimal WhatsApp Cloud receive → attribute by phone → trip memory → `/t/<hash>` drop. Keep scope to join + expense + vote links first. |
| PM-3 | P1 | **Wallet / Map / Keys are orphan demos.** Standalone `/wallet`, `/map`, `/keys`; bible says no dock wiring yet. | `PRODUCT_BIBLE.md` §5.7–5.8; `src/components/trip-companion/*`; no dock entries in `public/plan/index.html` bnav | Looks like unfinished product. Confuses “what ships” vs Madrid theater. | Keep demos labeled, or wire one real entry (Booking codes from Plan) before marketing them. |
| PM-4 | P1 | **Booking / settle loop incomplete for groups.** Stripe booking intent/capture routes exist; Dual-Mode `/pay/<token>`, Mode B Vault, Trip Pass UI absent in app code. | `src/app/api/payments/*`; `BUSINESS_PLAN.md` Trip Pass / free rails; no `TripPass` / `TRAVIS_TRIP_FREE_*` usage under `src/` | Cannot monetize or relieve Captain float. Votes do not convert cleanly to funded book. | Mode A checkout from winning vote + Trip Pass purchase path; signed-in trip AI caps per business plan. |
| PM-5 | P1 | **Dual chrome / iframe embed hurts polish.** Live + Madrid soft-nav embed `/plan/index.html` in full-viewport iframe. | `PlanWorkspaceEmbed.tsx` 7–42; `proxy.ts` Madrid rewrite vs Postgres App Router | Keyboard, deep links, auth cookies, checkout sheet bridging, and CLS all fight the iframe. Hard to make mobile dock feel native. | Short term: document embed contract. Medium: migrate workspace into App Router sections without iframe. |
| PM-6 | P1 | **Sharing moments after create are underplayed.** Share exists; no strong “invite the crew” interstitial after trip create, no in-chat share card for winning picks beyond plan share.js. | Create assigns `/t/...` (`create/page.tsx` 458); `public/plan/share.js` | Virality depends on Captain remembering to share. | Post-create celebrate + one-tap share sheet; vote-leading deep link `?tab=votes`. |
| PM-7 | P2 | **Gamification is absent.** No streaks, badges, or progress beyond readiness todos on Overview. | Overview todos in `app.js` ~5048–5087; no gamification modules under `src/` | Fine vs North Star (anti-gimmick). Growth lever is optional, not core. | Skip fake XP. Prefer real progress: readiness rings, vote quorum, funded shares. |
| PM-8 | P2 | **Landing is visual-first but long.** Many bands + FAQ; founder anti-text preference is mostly honored on product screens, less on marketing scroll. | `LandingPage.tsx` BENEFITS + craft sections | Not a trip-workspace bug. Watch density if more copy lands. | Keep hero budget tight; cut FAQ bloat before adding bands. |

---

## 2. Technical Lead pass

### What’s working

- **Model router is real and role-split.** `extract` / `voice` / `shaping` / `planner` chains with timeouts (`src/lib/ai/model-router.ts`).
- **Anon metering is serious.** Microcent Gateway cost, guest cookie identity, Upstash/memory fallback (`src/lib/security/anon-credits.ts`, `src/lib/ai/metering.ts`).
- **Provider adapters exist for Day-1 rails.** Duffel, Nuitee, Travala, Google Places/Mapbox helpers under `src/lib/providers/`; stay aggregator merges Nuitee+Travala (`stays.ts`).
- **Auth path is passwordless-capable.** Better Auth + Resend OTP / magic link / OTP click (`src/lib/auth.ts`, `src/lib/auth/otp-click.ts`).
- **Ledger invariants and webhook verify have tests.** ~69 Vitest files; plan layout / tab math verify scripts in `package.json`.

### Findings

| ID | Sev | Finding | Evidence | Why it matters | Proposed fix | Effort |
| --- | --- | --- | --- | --- | --- | --- |
| TL-1 | P0 | **No masterplan `BookingProvider` interface.** Orchestration is string union + ad hoc search, not `search/quote/hold/book/cancel/status/health` with circuit breakers, idempotent failover, Layer 3 affiliate safety net. | `TECHNICAL_MASTERPLAN.md` § Multi-Layer; `src/lib/payments/stripe.ts` `BookingProvider = "duffel" \| "nuitee" \| "travala" \| "direct"`; `search-orchestrator.ts` parallel units | Partner outage or empty Nuitee shelf becomes empty Explore. “Never marry one partner” is unimplemented. | Introduce thin adapter interface around existing clients; add affiliate deep-link Layer 3 fallback for stays/activities; health + timeout fan-out. | L |
| TL-2 | P0 | **Dual runtime: Next.js + 13k-line `public/plan/app.js`.** Workspace logic, votes poller, Tab, Explore, dock all vanilla. React owns create/auth/landing. | `public/plan/app.js` (~13736 lines); embed iframe; `proxy.ts` rewrite rules | Every feature ships twice or only in one stack. High regression risk. Hard to typecheck or component-test UI. | Freeze new features in `app.js` where possible; extract live hydrate + votes client to shared TS modules; plan App Router migration by section. | L |
| TL-3 | P1 | **Two-stage curated date scout/cache not in schema or code.** No `trip_date_windows`, `window_supply_cache`, `scout_preview`. | Masterplan §3; `src/db/schema.ts` (no matches); Explore date strip is client-side in `app.js` | Custom dates either no-op curation or expensive full re-search. AI/provider COGS risk. | Implement scout preview API + confirm path before full refresh; cache by window. | L |
| TL-4 | P1 | **Signed-in / per-trip AI rails from BUSINESS_PLAN missing.** Only anon session cap. No `TRAVIS_TRIP_FREE_LIFETIME_CENTS` enforcement found. | `BUSINESS_PLAN.md` §6; grep under `src/` empty for trip free rails / Trip Pass | Abuse and COGS on authenticated heavy users; cannot sell Trip Pass. | Extend metering keys to `trip_id` + user; gate planner rebuilds; Stripe Billing for Trip Pass. | M |
| TL-5 | P1 | **`intake-chat.ts` monolith (~3573 lines) + closer + roles.** Hard to reason about race between LLM voice, local closer, area guide. | `src/lib/ai/intake-chat.ts`; `intake-closer.ts`; `intake-roles.ts` | Pace/readiness bugs will keep recurring. | Split turn pipeline: extract → juice gate → voice → guide → close. Keep pure gates unit-tested (already started). | M |
| TL-6 | P1 | **Stay quality score is provider-rating math.** Hardcoded `location = 0.7`. | `trip-planner.ts` 557–563, 652–659 | Ranking contradicts curation SoT; tech implements the wrong objective function. | Replace quality term with taste/curation features; location from neighborhood fit, not constant. | M |
| TL-7 | P1 | **Vault is mostly architecture + demo localStorage.** Wallet companion loads vault from local storage, not isolated vault service. | `docs/SECURITY_VAULT_ARCHITECTURE.md`; `WalletApp.tsx` `loadVault()` | Do not claim Vault security for demo secrets. PCI story depends on Stripe Checkout redirect remaining true. | Keep Stripe Elements/Checkout as sole PAN path; label demo vault; defer real vault until Kill Switch path exists. | M |
| TL-8 | P2 | **Experiences / eSIM / insurance / villa parsers not Day-1 code.** Docs list Viator, Airalo, Apify Airbnb lane; not present as providers. | Masterplan travel table; providers dir = duffel/nuitee/travala/maps | Activities lean on Google Places queries, not bookable tours. | Affiliate deep links first (Layer 3) before full APIs. | M |
| TL-9 | P2 | **Test gap on live hydrate UX and iframe contract.** Strong AI/provider unit tests; weak E2E on create → empty Explore. | `create-inventory.test.ts` added on tip; no Playwright suite in CI scripts beyond verify-* | Empty inventory regressions return. | One Playwright path: intake fixture → create → Explore non-empty or explicit empty CTA. | S |

---

## 3. North Star Police pass

Guardian of `docs/TRAVIS.md`. Ruthless about drift.

### What’s followed well (credit where due)

- Portable persona block synced into `TRAVIS_NORTH_STAR_ETHOS` / `TRAVIS_CORE_SOUL` / `TRAVIS_VOICE_LAWS` / `TRAVIS_INTAKE_CONVERSATION` (`src/lib/ai/prompts.ts`). Doc-first comment at top.
- Pace gate: `SOFT_PROPOSE_MIN_USER_TURNS = 3`, `hasEnoughCuratedJuice`, soft-propose vs `readyToBuild` only on explicit confirm (`intake-closer.ts`, tests in `__tests__/intake-closer.test.ts`).
- Wish-list / anchor merge on `TripProfile` (`trip-profile.ts`); wedding anchor tests.
- Friend picks float via `userRecommendations` + Places resolve; off-engine dining handoffs.
- TRAVIS.md §10 **honestly admits** OTA-weighted stay ranking and missing live social ingestion. That honesty is correct. Shipping still owes the fix.

### Drift findings

| ID | Sev | Drift | Evidence / quote | Violates | Proposed fix |
| --- | --- | --- | --- | --- | --- |
| NS-1 | P0 | **Curation standard not implemented in ranking.** Quality = OTA rating + stars. | `trip-planner.ts` 557–563: `return rating * 0.7 + stars * 0.3`; overall uses `0.25 * quality` with `location = 0.7` constant (657–659). TRAVIS.md 312 calls this out. | Values §2 “Cross-check, don't OTA-rank”; guardrail “chat layer for an API” | Demote raw rating to tie-break only. Prefer editorial/tastemaker tags, archetype fit, rooming fit, friend picks. Surface “why” on cards. |
| NS-2 | P0 | **Live Explore erases curator story.** Madrid demo has `curators[]`; live food maps `curators: []`. | `public/plan/app.js` 3634 | “Present curated options”; “never generic Google/TripAdvisor cliches as taste north star” | Pass `discoveryTier`, `editorialCue`, `source`, booking handoff into card UI. |
| NS-3 | P1 | **Basics checklist is a 9–10 field form in spirit.** Asked 1–2 at a time, but `hasBasicsChecklist` requires departure, travelers, length, dates, occasion, trip type, goals, schedule, spending. | `intake-closer.ts` 247–259, 272–293 `missingCoreJuice` | Guardrail “Questionnaire behavior”; “Fitting the person to API inputs” | Keep pace, but allow soft estimates + skip; do not block soft-propose on every logistics field if people understanding is rich. Collapse schedule+goals probes. |
| NS-4 | P1 | **Area guide overview can dump brochure lines into chat.** | `intake-chat.ts` ~2641–2672 patterns: `` `${guided.areaGuide.overview} Tap a ${city} base...` `` | Voice laws: 1–2 short sentences; no brochure filler | Cap overview length in shaping; Travis voice should react, not paste guide overview. |
| NS-5 | P1 | **Places search queries still sound like generic SEO.** Attractions fix added “top attractions museums things to do.” | `search-orchestrator.ts` 627–638 | Curation hierarchy; anti TripAdvisor top-10 | Drive queries from `getCurationSourcesForTrip` + archetype playbook, not “top attractions.” |
| NS-6 | P1 | **Wish-list / anchors captured in profile, thin in Plan UI.** Seed helpers exist; live Plan does not clearly lock anchors as untouchable. | `itinerary-anchors.ts`; Madrid wedding events vs live `applyLiveCatalog` clearing seed lists | “Anchor events are untouchable” | Plan calendar: locked anchor chips; Travis refuses overwrite. |
| NS-7 | P2 | **Chip walls risk.** Always exactly 3 chips; juice chips map 1:1 to missing fields. | `intake-closer.ts` `coreJuiceSuggestionChips`; prompts “Return exactly 3 short suggestion chips” | “Chips only when they genuinely speed a choice” | Prefer chips for binary/ternary; allow chip-less turns when question is open. |
| NS-8 | P2 | **Prompt hygiene bans `Let's dive in!` with bang but product uses dive-in language.** Fine if no bang; watch robotic soft-propose templates. | `assertPromptHygiene` bans `Let's dive in!`; closer templates `Ok, I think I've got a good read…` | Tone: friend texting, not script | Vary soft-propose; keep short. |

---

## 4. Debate highlights (back and forth)

### Debate A: Is OTA-weighted stay ranking P0 or acceptable debt?

- **Police:** P0. TRAVIS.md names this as the key differentiator. Shipping OTA math is pretending.
- **Tech:** Ranking rewrite without new signals is theater. We only have provider rating + Places today. Effort M/L.
- **PM:** Users feel it as “why these three hotels?” Empty curator rails make it worse than the formula alone.
- **Consensus:** P0 for **product truthfulness**. Ship a v1 that (1) demotes raw rating, (2) boosts friend picks + preferred area + refundable fit + archetype stay strategy, (3) shows why-text. Full multi-signal consensus stays a later track (TRAVIS.md §10).

### Debate B: WhatsApp now vs polish web create→Explore?

- **PM:** WhatsApp is distribution #1. Without it, growth thesis is weak.
- **Tech:** Cloud API + webhooks + attribution is L and compliance-heavy. Live empty Explore is burning every web Captain today.
- **Police:** WhatsApp without persona discipline becomes a notification bot. Don’t ship clerk-Travis.
- **Consensus:** **P0 web: live Explore curation + empty states** first (days of work). WhatsApp remains P0 strategically but batch after Explore honesty, as a thin member (links + attribution), not full intake clone.

### Debate C: Kill `public/plan` or keep shipping in it?

- **Tech:** Rewrite is L and freezes features. Dangerous.
- **PM:** Users don’t care about stack. They care dock feel and non-empty cards.
- **Police:** Irrelevant except where dual stack causes re-ask / memory loss.
- **Consensus:** P0 is not “rewrite plan.” P1/P2 program: stop adding net-new product only in `app.js` without shared modules; migrate section-by-section. Do not block curation fix on migration.

### Debate D: Basics checklist vs paced friend?

- **Police:** Nine required basics is a questionnaire with nicer UX.
- **PM:** Founders want enough juice before spend on search APIs. Empty trips were a real bug (fixed in `427921e`).
- **Tech:** Gates are testable; keep them.
- **Consensus:** Keep readiness gates. Soften by allowing estimates and “skipped” marks so Travis doesn’t re-ask. Soft-propose can fire with people understanding + destination/dates even if spending style is still estimated.

### Debate E: Gamification?

- **PM:** User asked. No XP system in repo.
- **Police:** Fake badges violate friend ethos.
- **Consensus:** P2 as **readiness / quorum / funded progress**, not points. No badge farm.

---

## 5. Consensus backlog

Each item: severity, evidence, fix, effort (S/M/L), owner role.

| # | Sev | Item | Evidence | Proposed fix | Effort | Owner |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | P0 | Stay ranking still OTA/star-weighted; fake location score | `trip-planner.ts` 557–563, 657–659; TRAVIS.md 312 | Replace quality term; boost friend/area/archetype/flex; rating as weak tie-break | M | Tech + Police |
| C2 | P0 | Live Explore drops curator / why-this-pick | `app.js` 3634; Madrid `data.js` curators vs live | Persist and render discoveryTier, cues, friend_pick, handoff links | M | PM + Tech |
| C3 | P0 | Live inventory empty / fragile after create | `search-orchestrator.ts` Places path; hydrate 3546–3547; fix in `427921e` still needs UX | Guaranteed non-empty shortlist or Travis rebuild CTA; don’t strand blank Explore | M | Tech + PM |
| C4 | P0 | WhatsApp member channel missing | Bible §4; merge helpers only | Thin Cloud API member: attribute, drop `/t` + `/pay`, log expense | L | PM + Tech |
| C5 | P1 | Dual Next vs `public/plan` runtime | `PlanWorkspaceEmbed.tsx`; `app.js` size | Shared TS for hydrate/votes; section migration plan; freeze sprawl | L | Tech |
| C6 | P1 | Business-plan AI / Trip Pass rails not coded | `BUSINESS_PLAN.md` §6; no trip free env usage | Per-trip metering + Trip Pass Stripe product | M | Tech + PM |
| C7 | P1 | Multi-layer booking orchestration absent | Masterplan adapter table; stripe union type | Adapter interface + Layer 3 affiliate fallback + timeouts | L | Tech |
| C8 | P1 | Intake basics checklist can feel like a form | `intake-closer.ts` 247–293 | Estimates + skipped; fewer logistics blocks on soft-propose | S | Police + Tech |
| C9 | P1 | Places queries still generic “top attractions” | `search-orchestrator.ts` 635–638 | Query from curation-sources + taste playbook | S | Police + Tech |
| C10 | P1 | Anchors/wish-list thin in Plan UI | profile fields strong; live catalog clears seeds | Locked Plan anchors + agenda wish list | M | PM + Police |
| C11 | P1 | Vault / Dual-Mode Checkout / Kill Switch not productized | Security doc vs Wallet demo localStorage | Keep Stripe Checkout; label demos; Mode A `/pay` next | L | Tech + PM |
| C12 | P1 | Date scout / prefetch pipeline missing | Masterplan §3; no schema | Scout preview + confirm curated refresh | L | Tech |
| C13 | P1 | Orphan Wallet/Map/Keys demos | Bible §5.7–5.8 | Label or wire one; don’t market as core dock | S | PM |
| C14 | P2 | Gamification absent | No modules | Readiness/quorum progress only | S | PM |
| C15 | P2 | iOS widgets / MCP / enterprise suppliers | Bible §5.5; masterplan Phase later | Stay roadmap; don’t block beachhead | L | PM |
| C16 | P2 | `intake-chat.ts` monolith | ~3573 lines | Split turn pipeline | M | Tech |

---

## 6. Prioritized fix plan (shippable batches)

### Batch 0 — Honesty & ranking (ship next)

1. **C1** Stay rank objective function (Tech, M)
2. **C2** Live Explore curator / why cards (PM+Tech, M)
3. **C9** Curation-sourced Places queries (Police+Tech, S)
4. **C3** Empty Explore rebuild CTA + non-empty soft guarantee (Tech+PM, M)

Exit: a created trip’s Explore shows shortlist with visible why, not blank OTA dump.

### Batch 1 — Intake polish (parallel, small)

1. **C8** Soft estimates / skipped basics (Police+Tech, S)
2. **C10** Anchors visible+locked on Plan (PM+Police, M)
3. Prompt/area-guide overview length cap (Police, S)

Exit: soft-propose still paced; fewer logistics ping-pong turns; wedding anchors untouchable in UI.

### Batch 2 — Monetize & meter

1. **C6** Per-trip free rails + Trip Pass (Tech+PM, M)
2. Mode A checkout from leading stay vote (Tech+PM, M) toward **C11**

Exit: booking-funded AI story matches BUSINESS_PLAN; Captain can collect.

### Batch 3 — Distribution wedge

1. **C4** WhatsApp thin member (PM+Tech, L)
2. Post-create share interstitial (PM, S)

Exit: Travis appears in a real group chat with trip link + vote link.

### Batch 4 — Architecture debt (ongoing, non-blocking)

1. **C5** Extract live hydrate/votes to shared TS; stop net-new only in `app.js`
2. **C7** BookingProvider adapters + Layer 3 fallback
3. **C12** Date scout/cache when Explore date UX demands it
4. **C16** Split intake-chat pipeline

Exit: one typed path for live trip data; partner failover; maintainable intake.

### Explicitly later (do not starve Batch 0)

- Full TikTok/IG ingestion + consensus score (TRAVIS.md §10)
- Native iOS widgets / Live Activities
- MCP `mcp.travis.run`
- Expedia Rapid / Amadeus enterprise
- Programmable Trip Pots / crypto rails

---

## 7. Method note

Three reviewers ran independent passes against the intake-pace tip with file/line evidence, then argued the conflicts above until consensus. No invented product metrics. Where TRAVIS.md already documents a gap (OTA ranking, social ingestion), this review treats that as confirmed debt, not as absolution for shipping it unchanged.
