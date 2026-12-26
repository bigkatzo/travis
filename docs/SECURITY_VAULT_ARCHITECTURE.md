# Travis Security & Vault Architecture

Enterprise-grade cybersecurity and payments vault blueprint for **Travis** (`travis.run`, repo `bigkatzo/travis`). This document is the source of truth for how sensitive payment credentials, travel identity documents, and agent-facing aliases are isolated, authorized, audited, and never leaked into Travis Postgres, application logs, analytics, or LLM prompts.

Hardened against Payment Expert review for PCI DSS v4.0.1 SAQ-A cleanliness, Mode B travel pitfalls, licensing / AML multi-rail rules, and synchronous issuer Kill Switch semantics.

- Companion Product Guide: `docs/PRODUCT_BIBLE.md`
- Companion Technical Plan: `docs/TECHNICAL_MASTERPLAN.md`

---

## 1. Threat Model & Cardinal Rule

### Cardinal Rule (Non-Negotiable)

**Zero raw PAN, CVV, passport numbers, or national IDs are ever stored in Travis Postgres, logs, analytics warehouses, crash reports, or LLM prompts.**

Travis may store only:

- Opaque vault token IDs and display metadata (last4, brand, expiry month/year, document type, country of issue, redacted name hints).
- Cryptographic references and policy bindings (`vault_ref`, `alias`, `spend_mandate_id`, `trip_id`, `user_id`).
- Non-sensitive trip and ledger data (cent-exact amounts, merchant labels, booking status).
- Passkey / WebAuthn-signed consumer intent proofs (itinerary hash, max amount, merchant, timestamp) for dispute defense.

### Explicitly Forbidden

- Replaying a user's personal card PAN into third-party airline or hotel forms.
- Letting browser agents or LLM tools type raw PAN / CVV anywhere.
- Embedding payment card fields or iframes in Travis parent DOM for Mode A (use Stripe Checkout Redirect instead).
- PAN-replay PCI proxy patterns (Basis Theory / Evervault / VGS **card PAN replay** are **out of architecture**).

### Assets to Protect

| Asset class | Examples | Sensitivity |
| --- | --- | --- |
| **Payment credentials** | Full PAN, CVV/CVC, network tokens, wallet payloads | PCI-DSS Critical |
| **Travel identity PII** | Passport numbers, government IDs, DOB, Known Traveler Numbers, loyalty numbers | High / regulated |
| **Contact & billing PII** | Billing/home addresses, phone, email used for booking submission | High |
| **Agent session context** | Chat history, tool traces, booking intents | Medium (must stay blindfolded to secrets) |
| **Policy & mandates** | Spend ceilings, MCC locks, Kill Switch state, signed consumer intent | Integrity-critical |

### Primary Adversaries & Failure Modes

1. **Application compromise:** Attacker reads Travis Postgres or app logs and expects to find PANs or passport numbers (must find none).
2. **Prompt / tool leakage:** An LLM or agent tool dump accidentally includes raw PII or card data (must be structurally impossible via alias-only agent context).
3. **Over-scoped autonomous checkout:** A runaway or coerced agent attempts unbounded spend (blocked by single-instance scoped credentials + velocity caps + synchronous issuer Kill Switch).
4. **Insider or support abuse:** Operator attempts to view vault PII without Passkey / WebAuthn step-up (blocked + audited).
5. **Replay / link theft:** Stolen `/pay/<token>` link reused after expiry or amount mutation (blocked by signed expiry, cent-exact lock, and single-use settlement semantics).
6. **PAN-replay / SAQ-D creep:** Any design that injects consumer PAN into supplier forms or agent keystrokes (forbidden; keeps Travis out of SAQ-D Service Provider and card-network consumer PAN replay scrutiny).
7. **Licensing / AML bleed:** Travis holding customer funds, routing multi-merchant x402, or refunding across rails (forbidden; see Section 6).

### Trust Boundaries

```
[ Chat / App / MCP Agent ]
          |  opaque aliases + signed mandates only
          v
[ Attested Proxy / Enclave Edge ]  <-- Identity PII aliases resolve here for booking APIs
          |                          <-- NEVER resolves consumer PAN into supplier forms
          +--> Identity & Booking PII Vault (Skyflow / AWS KMS envelope)
          +--> Stripe Checkout Redirect (Mode A hosted page; zero Travis payment DOM)
          +--> Stripe SPT / ACP + Stripe Issuing Travel VCs (Mode B prepaid APIs only)
          +--> Bridge (licensed fiat <-> USDC) / Privy-Phantom (non-custodial USDC)
```

Travis application servers, Postgres, analytics, and LLM providers sit **outside** the vault trust boundary and never receive raw secrets. The Identity/Passport PII Vault is **strictly decoupled** from all card DOMs and payment iframes.

---

## 2. Split-Vault Architecture

Travis uses two isolated vaults plus an LLM blindfold layer. No vault plaintext crosses into the Travis primary database. Card collection never shares a DOM or script surface with passport / ID reveal flows.

### 2.1 Payments Vault (Cleanest PCI DSS v4.0.1 SAQ-A)

**Purpose:** Stay on the cleanest SAQ-A path: Travis has **zero parent payment DOM**, does not monitor payment iframes under PCI v4.0.1 script requirements, and never touches raw CHD.

**Mode A collection (locked):**

- **Stripe Checkout Redirect (Hosted Page)** for all Mode A `/pay/<token>` payment links.
- Enable **Apple Pay**, **Stripe Link**, **PayPal**, and **Klarna** on that hosted Checkout page (not on Travis-owned pages).
- Travis redirects; Stripe hosts the entire payment UI; Travis receives only opaque PaymentIntent / Checkout Session IDs plus display metadata via signed webhooks.

**Mode B credentials (no consumer PAN replay):**

- **Stripe Shared Payment Tokens (SPT)** / **Agentic Commerce Protocol (ACP)** where partners support it (Visa Intelligent Commerce / Mastercard Agent Pay).
- **Stripe Issuing "Travel" Virtual Cards** (commercial, virtual-only) as the universal workhorse for prepaid travel APIs.
- **Never** use Basis Theory, Evervault, VGS, or any proxy to replay a consumer's personal PAN into airline/hotel forms or agent browsers.

**What Travis stores locally:**

| Field | Allowed in Travis Postgres? | Notes |
| --- | --- | --- |
| Raw PAN / CVV | **Never** | Cardinal rule |
| Checkout Session / PaymentIntent ID | Opaque ID only | Mode A webhook reconciliation |
| SPT / Issuing card ID | Opaque ID only | Mode B references into Stripe |
| Display brand / last4 / exp | Yes | UI metadata only |
| Wallet / method type | Yes | Non-sensitive (`link`, `apple_pay`, `paypal`, …) |
| Spend mandate + signed intent proof | Yes | Policy Engine bindings |

**Invariant:** Travis holds opaque token IDs and display metadata only. There is **no** Travis-side PAN detokenization path into third-party booking forms.

### 2.2 Identity & Booking PII Vault

**Purpose:** Hold travel-document and booking identity data required for airline/hotel passenger forms without writing those values into Travis Postgres, and **without coupling to card DOMs**.

**Vaulted fields (examples):**

- Passports and government IDs (number, issuing country, expiry).
- Date of birth.
- Known Traveler Numbers / redress numbers.
- Loyalty program numbers.
- Billing and home addresses used for checkout / passenger forms.

**Cryptographic posture:**

- Separate HSM/KMS envelope-encrypted vault (Skyflow, or per-user DEKs wrapped by AWS KMS / Cloud HSM).
- Per-user or per-document DEKs; Travis stores only `vault_object_id` + ciphertext handle references if any local index is required.
- Field-level access policies: agents and support never get bulk export rights; reveal requires cryptographic step-up (see Section 3.3).
- **Decoupling rule:** Identity vault reveal endpoints and UI must never load Stripe Checkout, card iframes, or any payment script on the same page or shared parent DOM.

**What Travis stores locally:**

- Opaque `vault_ref` / alias (`{{vault.passport.user_id}}`).
- Non-sensitive display hints (document type, issuing country code, expiry month/year if needed for UX warnings).
- Consent timestamps and purpose bindings (`booking_passenger`, `billing_address`).

### 2.3 LLM Blindfold (Token Aliasing)

**Purpose:** Make it structurally impossible for model providers, prompt logs, or agent traces to see raw secrets.

**Rules:**

1. Agents and tools may reference **only** opaque aliases, for example:
   - `{{vault.passport.user_id}}`
   - `{{vault.payment.default}}` (resolves to SPT / Issuing VC metadata, never a consumer PAN)
   - `{{vault.ktn.user_id}}`
   - `{{vault.address.billing}}`
2. Alias resolution for **Identity PII** happens strictly at an attested proxy or confidential-computing enclave edge at **booking submission time**.
3. Alias resolution for **payments** never means "type PAN into a form." Mode B pays via SPT/ACP or presents a **commercial Stripe Issuing Travel virtual card** to a **prepaid B2B API** only.
4. Langfuse / Sentry / analytics redaction treat any accidental plaintext pattern (PAN Luhn, passport-like strings) as a **hard fail** in CI and production alerting.
5. Tool schemas accept alias strings only; Zod validators reject payloads that look like raw PANs or passport numbers before they leave the app boundary.

```
Agent plan: "Book MAD overnight for {{vault.passport.user_id}} paying {{vault.payment.default}}"
        |
        v
Policy Engine: prepaid API? mandate + signed intent OK?
        |
        +-- Mode A --> Stripe Checkout Redirect (hosted; Apple Pay / Link / PayPal / Klarna)
        +-- Mode B --> SPT/ACP or Stripe Issuing Travel VC -> prepaid supplier API
        |
        v
Webhook returns booking_id + redacted receipt -> Tab + chat updated
```

---

## 3. Policy Engine & Spend Rails (Autonomous Checkouts)

Autonomous or semi-autonomous checkout is allowed only behind **mandate-verified**, **single-instance** spend rails. The agent never holds a reusable unbounded card and never receives a consumer PAN.

### 3.1 Hybrid Mode B Rail

| Path | When to use | Credential |
| --- | --- | --- |
| **SPT / ACP** | Partner supports Stripe Shared Payment Tokens / Agentic Commerce Protocol (Visa Intelligent Commerce / Mastercard Agent Pay) | Scoped SPT with amount + merchant constraints |
| **Stripe Issuing Travel VC** | Universal workhorse for prepaid travel APIs (Duffel, prepaid LiteAPI / Expedia Rapid, and similar) | Commercial, virtual-only Issuing card; exact-amount lock + Travel MCC lock + **10-minute TTL** |

Commercial virtual cards also help bypass EU PSD2 SCA declines that commonly hit consumer-card agentic replays. **No consumer PAN replay proxy** is in scope.

### 3.2 Prepaid-Only Rule for Mode B (Travel Pitfall #1)

**Restrict Mode B virtual cards strictly to prepaid B2B API bookings.**

| Booking type | Allowed mode | Why |
| --- | --- | --- |
| Prepaid flights / stays / activities via API (amount captured at booking) | Mode B (if opted in) or Mode A | Fits exact-amount + short TTL credentials |
| Pay-at-property hotels | **Mode A only** | Needs physical card at check-in + $100 to $500+ incidental pre-auth holds |
| Car rentals | **Mode A only** | Same incidental / physical-card requirement |

If the supplier flow requires incidental holds or a physical card at pickup/check-in, the Policy Engine **must** refuse Mode B and emit a Mode A Stripe Checkout Redirect link instead.

### 3.3 Single-Instance Scoped Credentials

Every Mode B payment credential is minted for one checkout attempt with:

| Constraint | Requirement |
| --- | --- |
| **Amount lock** | Exact cent total + small FX buffer only |
| **Merchant / MCC lock** | Bound to specific merchant or Travel MCC set |
| **TTL** | **10-minute** TTL |
| **Cardinality** | Single-use / single-instance |
| **Card class** | Commercial virtual-only Issuing (never consumer PAN replay) |

On success, expiry, or Kill Switch, the credential is immediately frozen/canceled at the issuer (see Section 3.6).

### 3.4 Granular User Controls

Users (and Captains, where trip-scoped) configure:

- **Trust Level** (Section 4): global default plus optional per-trip and per-payment-method overrides on the 8-level autonomy ladder.
- **Per-transaction auto-approve threshold** / Trust Level `$X` caps (below this, agent may proceed without extra tap when the effective level allows).
- **Per-trip budget ceiling** (hard stop when cumulative autonomous + link spend would exceed).
- **Daily / monthly velocity caps**.
- **Category toggles:** Flights, Stays, Dining, Tab splits (and future categories off by default until enabled).
- **1-tap instant Kill Switch:** synchronously freezes/cancels Issuing cards, revokes SPTs, invalidates pending `/pay/<token>` links, and pauses autonomous mandates across channels; surfaces a clear "Travis payments paused" state in app and chat.

Policy evaluation runs in Travis (non-secret) against mandate metadata **before** minting a scoped credential.

### 3.5 Dispute / Intent Proof (Travel Pitfall #2)

Visa and Mastercard forbid requiring chargeback waivers on agentic purchases. Travis instead stores **Passkey / WebAuthn-signed consumer intent** in the Policy Engine audit log **per booking**:

- Exact itinerary reference / hash
- Max amount (integer minor units)
- Merchant / supplier identifier
- Timestamp
- Signing authenticator / credential ID (not raw biometrics)

This is the dispute-defense artifact. Never ask users to waive chargeback rights as a condition of Mode B.

### 3.6 Synchronous Issuer Kill Switch (Travel Pitfall #3)

The Kill Switch is **not** a DB flag alone.

**Required synchronous side effects (in one user-visible action):**

1. Call **Stripe Issuing** card freeze and/or cancel for every active Travis-minted Travel VC.
2. **Revoke** outstanding Shared Payment Tokens / ACP credentials.
3. Invalidate unsigned or unused Mode A Checkout Sessions / `/pay/<token>` links where possible.
4. Flip Travis policy state to paused and append an immutable audit row.

Fail-closed: if an issuer API call fails, retry with urgency alerting; do not report "paused" as fully effective until issuer acknowledgements are recorded or a compensating freeze path succeeds.

### 3.7 Cryptographic Step-Up & Immutable Audit

| Action | Required gate |
| --- | --- |
| View or edit vault PII | Passkey / Face ID / WebAuthn step-up |
| Raise spend limits or disable category locks | Passkey / Face ID / WebAuthn step-up |
| Enable Mode B autonomous checkouts | Explicit opt-in + step-up |
| Step up Trust Level (more autonomy) | Passkey / WebAuthn re-authentication + signed mandate in audit log |
| Sign Mode B consumer intent | Passkey / WebAuthn (per booking or mandate) |
| Support/admin break-glass | Dual control + step-up + ticket binding |

**Immutable, user-visible audit log** records at minimum:

`who` / `which agent` / `trip` / `merchant` / `fields accessed` / `intent proof id` / `trust_level` / `timestamp`

Logs are append-only from the user's perspective, exportable, and never contain raw PAN, CVV, passport numbers, or national IDs (aliases and redacted metadata only).

---

## 4. Trust Levels (8-Level Autonomy Ladder)

User-configurable autonomy is expressed as an **8-level Trust Ladder**. The Policy Engine evaluates the effective trust level **before** minting any Mode B credential or applying vault autofill, and refuses any action above the resolved level.

### 4.1 Scope of Configuration

- Users set a **global default trust level**.
- Users may **override** that default **per trip** and/or **per payment method**.
- Effective level for a checkout = most restrictive applicable override (payment-method override beats trip override beats global default), unless a higher-priority mandate explicitly documents otherwise in the signed audit record.
- **Stepping up** to a more autonomous level (for example moving from Level 7 toward Levels 1 to 4) requires **Passkey / WebAuthn re-authentication** and records a **signed mandate** in the immutable audit log.
- Stepping down (more restrictive) does not require step-up auth.
- Brand-new users start at **Level 8 (Manual only)**. Once a user populates their Vault, the **recommended default** is **Level 7 (Manual only with explicit prefilled secrets)**.
- Levels 1 to 4 still obey prepaid-only Mode B rules, single-instance scoped credentials, synchronous issuer Kill Switch, and the immutable audit log. Trust Level never widens PCI or licensing boundaries in Sections 2, 3, and 7.

### 4.2 Ladder (Exact Order)

| Level | Name | Policy Engine enforcement |
| --- | --- | --- |
| **1** | **Full autonomous (all vendors)** | Allow full autonomous payment using vaulted secrets across **all eligible prepaid vendors**. Still protected by synchronous issuer Kill Switch, single-instance credentials (amount + Travel MCC + 10-minute TTL), signed consumer intent, and immutable audit log. Ineligible flows (pay-at-property, car rental incidentals) remain Mode A. |
| **2** | **Capped autonomous (all vendors)** | Allow autonomous payment up to **`$X`** across all eligible prepaid vendors. Anything **above `$X`** steps down to explicit approval (Level 5 or 6 path, whichever the user configured as the step-down target; default Level 5 quick-tap). `$X` is user-configured in integer minor units. |
| **3** | **Whitelisted vendors only** | Allow autonomous payment **only** at user-whitelisted vendors/merchants. Non-whitelisted merchants are refused for Mode B and routed to Mode A or an approval step. |
| **4** | **Capped + whitelisted vendors** | Allow autonomous payment up to **`$X` only** at user-whitelisted vendors. Fail closed if either the amount exceeds `$X` or the merchant is not on the whitelist. |
| **5** | **Quick-tap confirmation (WhatsApp / Email)** | Bot prepares checkout (aliases + draft mandate) but **must not** mint SPT/Issuing credentials until the user completes a **signed quick-tap confirmation** via WhatsApp or Email. Unsigned or expired taps are rejected. |
| **6** | **Supervised explicit approval (Login / Passkey auth)** | Require an **explicit approval form** with login / Passkey auth where the user **supervises and manually approves** the bot's checkout actions before execution. No credential mint without that approval. |
| **7** | **Manual only with explicit prefilled secrets** | **Manual checkout only.** The user explicitly selects which prefilled vault secrets (passport, address, payment method) to apply via the Travis site or app. No autonomous Mode B mint. **Recommended default** once a user populates their Vault. |
| **8** | **Manual only** | Completely manual checkout with **zero vault autofill** and **zero autonomous access**. Safe baseline for brand-new users. |

### 4.3 Enforcement Algorithm (Policy Engine)

For every checkout attempt:

1. Resolve effective trust level (payment method → trip → global).
2. Confirm prepaid-API eligibility; otherwise force Mode A regardless of level.
3. Apply level-specific gates (whitelist, `$X` cap, quick-tap, Passkey approval, explicit secret selection, or hard manual).
4. Levels 1 to 4 only: mint single-instance SPT/Issuing Travel VC after signed consumer intent; append audit row with `trust_level`.
5. Levels 5 to 6: wait for confirmation/approval artifact; then proceed as Mode B prepaid or Mode A Checkout Redirect per the approved plan.
6. Levels 7 to 8: never mint autonomous credentials; Level 7 may inject only user-selected vault aliases at submit time; Level 8 injects nothing from the vault.

Kill Switch remains available at every level and synchronously freezes Issuing cards / revokes SPTs when triggered.

---

## 5. Dual-Mode Checkout UX

Travis supports two complementary checkout modes. Mode A is the default for almost all travelers; Mode B is explicit opt-in for autonomous **prepaid** execution.

### 5.1 Mode A (Default: Ultra-Friendly One-Time Prefilled Links)

**Shape:** Signed, expiring `/pay/<token>` links that **redirect to Stripe Checkout (Hosted Page)**.

**Why hosted redirect (PCI DSS v4.0.1):**

- Zero Travis parent payment DOM.
- Avoids PCI v4.0.1 iframe script-monitoring overhead on Travis origins.
- Cleanest SAQ-A posture.

**Prefill / session contract (cent-exact):**

- Trip item (flight/stay/activity/Tab settlement line) encoded into the Checkout Session metadata.
- Cent-exact total (integer minor units; no float FX round-trips).
- Passenger / passport fields are **not** collected inside the payment page from Travis card DOM; Identity Vault injection stays on the booking path, decoupled from Checkout.
- Billing address handled per Stripe Checkout + vault rules without Travis CHD.

**User friction target:** Minimal on the hosted page.

- 1-tap **Apple Pay**, **Stripe Link**, **PayPal**, **Klarna**, or card field **on Stripe Checkout**.
- Optional **"Save to Travis Vault for next time"** after redirect return (stores Stripe customer / payment-method tokens and Identity Vault consent only; never raw PAN).

**PayPal & Klarna scope (hard rule):** Restricted strictly to **Mode A direct merchant checkout of a specific travel booking**. Never Tab splits, stored-value pots, or crypto / USDC rails.

**Security properties:**

- Link payload is signed and time-bounded.
- Amount and merchant binding cannot be mutated by the client.
- Settlement updates Tab only via signed idempotent webhooks.
- Travel partners remain **Merchant of Record** on Mode A bookings.

### 5.2 Mode B (Opt-In Autonomous Checkouts)

**Shape:** Mandate-verified agent execution against SPT/ACP or Stripe Issuing Travel VCs for **prepaid B2B APIs only**, gated by the effective **Trust Level** (Section 4).

**Requirements before any autonomous charge:**

1. User has explicitly enabled Mode B for the relevant prepaid categories and effective Trust Level is **1 to 4** (or **5 to 6** after confirmation/approval succeeds).
2. Policy Engine confirms the booking is prepaid-API eligible (not pay-at-property / car rental incidental).
3. Passkey / WebAuthn-signed consumer intent is stored (exact itinerary, max amount, merchant, timestamp).
4. Policy engine accepts amount, merchant/MCC, velocity, trip ceiling, and Trust Level gates (cap `$X`, whitelist, quick-tap, or supervised approval as applicable).
5. Edge mints a scoped SPT or 10-minute Travel VC.
6. On completion: **instant receipt** into chat/app + append to the **immutable audit trail** (including `trust_level`).

If any check fails, Travis falls back to Mode A (Stripe Checkout Redirect `/pay/<token>`) rather than widening credential scope or replaying a consumer PAN.

---

## 6. Phased Compliance Roadmap

| Phase | Scope | Compliance outcome |
| --- | --- | --- |
| **Phase 1** | SAQ-A via Stripe Checkout Redirect `/pay/<token>` links + encrypted basic profile (non-document PII minimized); PayPal/Klarna Mode A booking-only | Cleanest SAQ-A; zero Travis payment DOM; no PAN-replay proxy |
| **Phase 2** | Identity & Passport PII Vault (Skyflow / AWS KMS) + Passkey / WebAuthn step-up; vault DOM decoupled from Checkout | Document PII isolated; user-visible audit log live |
| **Phase 3** | Mode B hybrid SPT/ACP + Stripe Issuing Travel VCs (prepaid-only) + synchronous issuer Kill Switch + signed intent proofs + SOC 2 Type I & external pen test | Autonomous prepaid rail production-ready under mandate |

### Phase Exit Criteria (Summary)

- **Phase 1 exit:** No PAN/CVV in Travis systems; Checkout Redirect links + webhooks green; no payment iframes on Travis origins; basic profile encryption verified.
- **Phase 2 exit:** Passport/ID flows use vault aliases end-to-end; step-up gates enforced; Identity vault never shares DOM with card collection; audit log reviewable by the user.
- **Phase 3 exit:** Mode B limited to prepaid APIs; Issuing freeze/SPT revoke proven synchronous on Kill Switch; signed intent proofs retained per booking; SOC 2 Type I evidence pack; external pen test findings remediated or accepted with compensating controls.

---

## 7. Licensing, AML & Multi-Rail Hard Rules

### 7.1 Zero Flow of Funds on Travis's Balance Sheet

- Travel partners stay **Merchant of Record** on Mode A.
- Any fiat-to-USDC conversion routes strictly through **Bridge** (the licensed partner owns KYC / OFAC / Travel Rule).
- **x402 / USDC on Solana** settles **non-custodially** from user wallets (Privy / Phantom). Travis never custodians customer balances for those rails.

### 7.2 PayPal & Klarna Scope

- **Allowed:** Mode A direct merchant checkout of a **specific travel booking** via Stripe Checkout Redirect.
- **Forbidden:** Tab splits, stored-value pots, crypto / USDC on-ramps or off-ramps, Mode B autonomous credentials.

### 7.3 `mcp.travis.run` x402 Scope

- Scope x402 discovery on `mcp.travis.run` to paying **Travis directly for its own services** (API access, concierge, Group Pass).
- Do **not** operate as an unlicensed multi-merchant payment router for third-party travel MoRs via x402.

### 7.4 Same-Rail Refunds (AML)

- Enforce strict **same-rail refund** routing back to each contributor's **original funding source**.
- **Never** card-in / USDC-out (or any cross-rail refund that would create money-transmission or AML red flags).

---

## 8. Engineering Invariants (Checklist)

- [ ] Mode A uses Stripe Checkout Redirect only; zero Travis parent payment DOM; no Travis-owned payment iframes to monitor under PCI DSS v4.0.1.
- [ ] No Basis Theory / Evervault / VGS (or other) consumer PAN-replay proxy in architecture or dependencies.
- [ ] Identity / Passport vault (Skyflow / AWS KMS) is DOM- and script-decoupled from all card collection surfaces.
- [ ] CI secret scanners and runtime detectors fail closed on PAN / passport-like payloads in logs and prompts.
- [ ] Agent tool Zod schemas accept aliases only; reject raw secret shapes; agents never type PAN/CVV.
- [ ] `/pay/<token>` links are signed, expiring, cent-exact, Checkout Redirect-backed, and webhook-reconciled.
- [ ] Mode B uses SPT/ACP and/or Stripe Issuing Travel VCs only; prepaid B2B APIs only; pay-at-property hotels and car rentals forced to Mode A.
- [ ] Mode B credentials are single-instance, amount-locked, Travel-MCC-locked, and 10-minute TTL.
- [ ] Each Mode B booking stores Passkey / WebAuthn-signed consumer intent (itinerary, max amount, merchant, timestamp); no chargeback-waiver requirement.
- [ ] Trust Levels 1 to 8 are enforced by the Policy Engine in exact order; global default plus per-trip and per-payment-method overrides; new users default to Level 8; Vault-populated recommended default is Level 7.
- [ ] Stepping up Trust Level requires Passkey / WebAuthn re-authentication and a signed mandate in the audit log.
- [ ] Kill Switch synchronously freezes/cancels Stripe Issuing cards and revokes SPTs (not DB-flag-only).
- [ ] PayPal / Klarna limited to Mode A specific travel booking checkout.
- [ ] Zero customer funds on Travis balance sheet; Bridge for fiat<->USDC; non-custodial Privy/Phantom for USDC; x402 only for Travis's own services on `mcp.travis.run`.
- [ ] Refunds are same-rail only (never card-in / USDC-out).
- [ ] Vault PII reveal paths require Passkey / WebAuthn and write an immutable audit row.
- [ ] Travis Postgres never contains raw PAN, CVV, passport numbers, or national IDs.

---

## 9. Related Documents

- Product direction and agentic distribution priority: `docs/PRODUCT_BIBLE.md`
- Backend, messaging, and fintech implementation plan: `docs/TECHNICAL_MASTERPLAN.md`
- Hybrid identity and payments schema notes: `docs/architecture-schema.md`
