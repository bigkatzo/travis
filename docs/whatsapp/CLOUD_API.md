# WhatsApp Cloud API thin member

Travis as a **group chat member** (Product Bible §4 channel #1 / review C4 / PM-2). Not a full intake clone: attribute by phone, bind chat → trip, drop `/t` + votes links, log Tab expenses, answer quick trip questions.

Webhook: `GET|POST /api/whatsapp` on `https://travis.run` (or your Vercel preview).

## Env vars

| Var | Required for | Purpose |
| --- | --- | --- |
| `WHATSAPP_VERIFY_TOKEN` | Webhook GET | Arbitrary string you invent; must match Meta Verify token |
| `WHATSAPP_APP_SECRET` | Webhook POST | Meta App Secret for `X-Hub-Signature-256` |
| `WHATSAPP_ACCESS_TOKEN` | Outbound send | System User / permanent token with WhatsApp messaging |
| `WHATSAPP_PHONE_NUMBER_ID` | Outbound send | Phone number ID from WhatsApp → API Setup |
| `WHATSAPP_GRAPH_VERSION` | Optional | Default `v21.0` |
| `WHATSAPP_SEND_ENABLED` | Outbound send | `true` to deliver. **Unset / false = dry-run** (never messages real numbers) |

Feature is off cleanly when verify token + app secret are unset (HTTP 503). Builds and CI stay green without these secrets.

Also uses existing `DATABASE_URL` (channel_bindings + ledger), AI Gateway (`AI_GATEWAY_API_KEY` / Vercel OIDC) for Travis voice, and optional Upstash Redis for short chat memory + message dedupe.

## Meta dashboard setup

Official docs:

- [Create a webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint)
- [WhatsApp webhooks overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview)
- [Webhooks for WhatsApp Business Accounts](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-whatsapp/)
- [Getting started (signature)](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/)
- [Groups API limits](https://developers.facebook.com/docs/whatsapp/cloud-api/groups)

### Steps

1. Create or open a Meta app with **WhatsApp** product: [Meta for Developers](https://developers.facebook.com/apps/).
2. Copy **App secret** from App settings → Basic → set `WHATSAPP_APP_SECRET`.
3. WhatsApp → API Setup: copy **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`, and a token → `WHATSAPP_ACCESS_TOKEN`.
4. Choose a verify string (e.g. `travis_wa_verify_…`) → set `WHATSAPP_VERIFY_TOKEN` in Vercel / `.env` to the same value.
5. WhatsApp → **Configuration** (or Use cases → Customize → Configuration):
   - **Callback URL:** `https://travis.run/api/whatsapp` (or `https://<preview>.vercel.app/api/whatsapp`)
   - **Verify token:** same as `WHATSAPP_VERIFY_TOKEN`
   - Click Verify and save (Meta sends `GET` with `hub.mode=subscribe`, `hub.verify_token`, `hub.challenge`).
6. **Subscribed fields:** subscribe to `messages` only for the thin member (inbound text + status). Optional later: `account_update`, `message_template_status_update`.
7. Keep `WHATSAPP_SEND_ENABLED` unset until you intentionally test with a sandbox / allowlisted number. CI and agents must never set it.

### Signature

POST bodies are signed with HMAC-SHA256 of the raw body using the App Secret. Header: `X-Hub-Signature-256: sha256=<hex>`. Travis rejects mismatches with 401.

## Behavior

1. **Attribute** inbound `from` phone via `guest-attribution` + `whatsapp-merge` helpers (zero login). Creates a guest seat when new.
2. **Bind** chat/group when someone pastes `/t/<slug>` or a trip code → `channel_bindings`.
3. **Memory:** last ~24 messages per chat (Redis / memory; optional `agent_memories` mirror).
4. **Core replies** (plain text + links; **no interactive buttons in groups**):
   - Trip link `/t/<slug>`
   - Votes link `/t/<slug>?tab=votes`
   - Expense: `paid 120 dinner` → Tab `group_expense` (equal split)
   - Quick trip Q&A via voice-role models (real Gateway metering)
5. **Groups API limits:** max 8 participants; business creates group; invite-link join; plain text only in group context.

## Local / CI testing

- Leave WhatsApp env unset → 503 from the route; unit tests cover signature, attribution, expense parse, intent routing.
- With secrets set but `WHATSAPP_SEND_ENABLED` unset → handler dry-runs outbound (logs preview, no Graph call).
- Never point a production webhook at a branch that has `WHATSAPP_SEND_ENABLED=true` without allowlisting test numbers.
