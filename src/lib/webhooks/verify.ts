/**
 * Shared webhook signature helpers (HMAC) and idempotent event claiming.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";

export type WebhookProvider = "stripe" | "duffel" | "nuitee" | "whatsapp";

/** Default replay window for timestamped signatures (Duffel-style). */
export const DEFAULT_WEBHOOK_TOLERANCE_SECONDS = 300;

export function timingSafeEqualString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Hex-encoded HMAC-SHA256 of the raw body. */
export function hmacSha256Hex(secret: string, rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/**
 * Verify a provider signature header against HMAC-SHA256(rawBody).
 * Accepts raw hex, or `sha256=<hex>` / `v1=<hex>` prefixes.
 * Prefer verifyDuffelSignature for Duffel's timestamped `t=,v1=` scheme.
 */
export function verifyHmacSha256Signature(input: {
  secret: string;
  rawBody: string;
  signatureHeader: string | null | undefined;
}): boolean {
  if (!input.signatureHeader) return false;
  const expected = hmacSha256Hex(input.secret, input.rawBody);
  const raw = input.signatureHeader.trim();
  const candidates = raw
    .split(",")
    .map((part) => part.trim())
    .flatMap((part) => {
      const eqIdx = part.indexOf("=");
      if (eqIdx === -1) return [part];
      const value = part.slice(eqIdx + 1).trim();
      return value ? [value, part] : [part];
    });

  return candidates.some((candidate) => timingSafeEqualString(candidate, expected));
}

/**
 * Parse Duffel `X-Duffel-Signature`: `t=<unix>,v1=<hex>` (v1 may appear more than once).
 */
export function parseDuffelSignatureHeader(
  signatureHeader: string | null | undefined,
): { timestamp: string; signatures: string[] } | null {
  if (!signatureHeader) return null;
  let timestamp = "";
  const signatures: string[] = [];
  for (const part of signatureHeader.split(",")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!value) continue;
    if (key === "t") timestamp = value;
    else if (key === "v1") signatures.push(value.toLowerCase());
  }
  if (!timestamp || signatures.length === 0) return null;
  return { timestamp, signatures };
}

/**
 * Duffel v2 webhook verification: HMAC-SHA256 over `${timestamp}.${rawBody}`,
 * constant-time compare against v1, reject outside the replay window.
 */
export function verifyDuffelSignature(input: {
  secret: string;
  rawBody: string;
  signatureHeader: string | null | undefined;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): boolean {
  const parsed = parseDuffelSignatureHeader(input.signatureHeader);
  if (!parsed) return false;

  const ts = Number(parsed.timestamp);
  if (!Number.isFinite(ts) || !Number.isInteger(ts)) return false;

  const tolerance =
    input.toleranceSeconds ?? DEFAULT_WEBHOOK_TOLERANCE_SECONDS;
  if (tolerance > 0) {
    const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (Math.abs(now - ts) > tolerance) return false;
  }

  const expected = createHmac("sha256", input.secret)
    .update(`${parsed.timestamp}.`, "utf8")
    .update(input.rawBody, "utf8")
    .digest("hex");

  return parsed.signatures.some((sig) => timingSafeEqualString(sig, expected));
}

/**
 * Nuitee / LiteAPI webhook auth:
 * - Authorization: Bearer <token> or raw shared secret token
 * - and/or X-Nuitee-Signature (HMAC-SHA256 of raw body)
 */
export function verifyNuiteeWebhookAuth(input: {
  secret: string;
  rawBody: string;
  authorizationHeader?: string | null;
  signatureHeader?: string | null;
}): boolean {
  const secret = input.secret;
  if (!secret) return false;

  const auth = input.authorizationHeader?.trim() ?? "";
  if (auth) {
    const bearer = /^Bearer\s+(.+)$/i.exec(auth);
    const token = (bearer ? bearer[1] : auth).trim();
    if (token && timingSafeEqualString(token, secret)) return true;
  }

  return verifyHmacSha256Signature({
    secret,
    rawBody: input.rawBody,
    signatureHeader: input.signatureHeader,
  });
}

export function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

export type ClaimWebhookResult =
  | { duplicate: true; event: typeof schema.webhookEvents.$inferSelect }
  | { duplicate: false; event: typeof schema.webhookEvents.$inferSelect };

const TERMINAL_WEBHOOK_STATUSES = new Set(["processed", "ignored"]);

/**
 * Insert a webhook_events row. Unique event_id makes successful deliveries a no-op.
 * Failed (or still-received) rows are reclaimed so provider retries can succeed.
 */
export async function claimWebhookEvent(
  db: TravisDb,
  input: {
    provider: WebhookProvider;
    eventId: string;
    eventType: string;
    payload: Record<string, unknown>;
  },
): Promise<ClaimWebhookResult> {
  try {
    const [inserted] = await db
      .insert(schema.webhookEvents)
      .values({
        provider: input.provider,
        eventId: input.eventId,
        eventType: input.eventType,
        payloadJson: input.payload,
        status: "received",
      })
      .returning();
    return { duplicate: false, event: inserted };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const [existing] = await db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.eventId, input.eventId))
      .limit(1);
    if (!existing) throw error;

    if (TERMINAL_WEBHOOK_STATUSES.has(existing.status)) {
      return { duplicate: true, event: existing };
    }

    // Prior attempt failed (or never finished): allow retry to re-run.
    const [reclaimed] = await db
      .update(schema.webhookEvents)
      .set({
        eventType: input.eventType,
        payloadJson: input.payload,
        status: "received",
        errorMessage: null,
        processedAt: null,
      })
      .where(eq(schema.webhookEvents.eventId, input.eventId))
      .returning();

    return { duplicate: false, event: reclaimed ?? existing };
  }
}

export async function markWebhookProcessed(
  db: TravisDb,
  eventId: string,
  status: "processed" | "ignored" | "failed",
  errorMessage?: string | null,
): Promise<void> {
  await db
    .update(schema.webhookEvents)
    .set({
      status,
      errorMessage: errorMessage ?? null,
      processedAt: new Date(),
    })
    .where(eq(schema.webhookEvents.eventId, eventId));
}
