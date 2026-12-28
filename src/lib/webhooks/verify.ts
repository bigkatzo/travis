/**
 * Shared webhook signature helpers (HMAC) and idempotent event claiming.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";

export type WebhookProvider = "stripe" | "duffel" | "nuitee";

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
 * Verify a provider signature header.
 * Accepts raw hex, or `sha256=<hex>` / `v1=<hex>` prefixes.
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

export function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } } | null;
  return err?.code === "23505" || err?.cause?.code === "23505";
}

export type ClaimWebhookResult =
  | { duplicate: true; event: typeof schema.webhookEvents.$inferSelect }
  | { duplicate: false; event: typeof schema.webhookEvents.$inferSelect };

/**
 * Insert a webhook_events row. Unique event_id makes retries a no-op.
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
    return { duplicate: true, event: existing };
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
