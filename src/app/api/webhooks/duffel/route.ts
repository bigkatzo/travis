import { and, eq } from "drizzle-orm";
import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { notifyBookingConfirmed } from "@/lib/email/booking-confirmation";
import {
  claimWebhookEvent,
  markWebhookProcessed,
  verifyDuffelSignature,
} from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };

function getDuffelWebhookSecret(): string | null {
  return process.env.DUFFEL_WEBHOOK_SECRET?.trim() || null;
}

type DuffelPayload = {
  id?: string;
  type?: string;
  data?: {
    object?: {
      id?: string;
      order_id?: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

async function handleDuffelEvent(
  db: ReturnType<typeof requireDb>,
  payload: DuffelPayload,
): Promise<"processed" | "ignored"> {
  const type = payload.type ?? "";
  const object = payload.data?.object ?? {};
  const orderId =
    (typeof object.id === "string" && type.startsWith("order.") ? object.id : null) ||
    (typeof object.order_id === "string" ? object.order_id : null);

  if (type === "order.airline_initiated_change_detected") {
    if (orderId) {
      const [booking] = await db
        .select()
        .from(schema.bookings)
        .where(eq(schema.bookings.providerOrderId, orderId))
        .limit(1);
      if (booking) {
        await db.insert(schema.supportCases).values({
          tripId: booking.tripId,
          bookingRef: booking.id,
          provider: "duffel",
          category: "airline_initiated_change",
          status: "detected",
          currency: booking.currency,
          requestedMinor: booking.amountCents,
          metadata: {
            providerOrderId: orderId,
            duffelEventId: payload.id ?? null,
            duffelEventType: type,
          },
        });
      }
    }
    return "processed";
  }

  if (type === "order.created") {
    if (!orderId) return "ignored";
    const [booking] = await db
      .select()
      .from(schema.bookings)
      .where(and(eq(schema.bookings.provider, "duffel"), eq(schema.bookings.providerOrderId, orderId)))
      .limit(1);
    if (!booking || booking.status === "cancelled" || booking.status === "refunded") return "ignored";
    const [updated] = await db
      .update(schema.bookings)
      .set({ status: "confirmed", updatedAt: new Date() })
      .where(eq(schema.bookings.id, booking.id))
      .returning();
    if (updated) await notifyBookingConfirmed(db, updated);
    return "processed";
  }

  if (type === "order.creation_failed") {
    if (orderId) {
      await db
        .update(schema.bookings)
        .set({ status: "failed", updatedAt: new Date() })
        .where(eq(schema.bookings.providerOrderId, orderId));
    }
    return "processed";
  }

  if (type === "order_cancellation.confirmed") {
    if (orderId) {
      await db
        .update(schema.bookings)
        .set({ status: "cancelled", updatedAt: new Date() })
        .where(eq(schema.bookings.providerOrderId, orderId));
    }
    return "processed";
  }

  return "ignored";
}

/**
 * POST /api/webhooks/duffel
 * Verifies X-Duffel-Signature (`t=<ts>,v1=<hex>` over `${ts}.${rawBody}`) and
 * reconciles booking / support state.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured()) {
    return Response.json(
      { ok: false, error: "DATABASE_URL is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const secret = getDuffelWebhookSecret();
  if (!secret) {
    return Response.json(
      { ok: false, error: "DUFFEL_WEBHOOK_SECRET is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const rawBody = await request.text();
  const signature =
    request.headers.get("x-duffel-signature") ||
    request.headers.get("X-Duffel-Signature");

  if (!verifyDuffelSignature({ secret, rawBody, signatureHeader: signature })) {
    return Response.json(
      { ok: false, error: "Invalid Duffel signature" },
      { status: 400, headers: HEADERS },
    );
  }

  let payload: DuffelPayload;
  try {
    payload = JSON.parse(rawBody) as DuffelPayload;
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const eventId =
    (typeof payload.id === "string" && payload.id) ||
    `duffel:${payload.type ?? "unknown"}:${rawBody.length}:${hmacHint(rawBody)}`;
  const eventType = typeof payload.type === "string" ? payload.type : "unknown";

  const db = requireDb();
  const claim = await claimWebhookEvent(db, {
    provider: "duffel",
    eventId,
    eventType,
    payload: payload as Record<string, unknown>,
  });

  if (claim.duplicate) {
    return Response.json(
      { ok: true, duplicate: true, eventId },
      { headers: HEADERS },
    );
  }

  try {
    const status = await handleDuffelEvent(db, payload);
    await markWebhookProcessed(db, eventId, status);
    return Response.json({ ok: true, eventId, status }, { headers: HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Handler failed";
    await markWebhookProcessed(db, eventId, "failed", message);
    console.error("[travis/webhooks/duffel]", error);
    return Response.json(
      { ok: false, error: message },
      { status: 500, headers: HEADERS },
    );
  }
}

function hmacHint(rawBody: string): string {
  // Stable short fingerprint when provider omits an id (not a secret).
  let hash = 0;
  for (let i = 0; i < rawBody.length; i++) {
    hash = (hash * 31 + rawBody.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(16);
}
