import { and, eq } from "drizzle-orm";
import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { sendBookingConfirmationForBooking } from "@/lib/email/booking-confirmation";
import {
  parseNuiteeWebhookPayload,
  type NuiteeWebhookPayload,
} from "@/lib/webhooks/nuitee-payload";
import {
  claimWebhookEvent,
  markWebhookProcessed,
  verifyNuiteeWebhookAuth,
} from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };

function getNuiteeWebhookSecret(): string | null {
  return process.env.NUITEE_WEBHOOK_SECRET?.trim() || null;
}

async function handleNuiteeEvent(
  db: ReturnType<typeof requireDb>,
  payload: NuiteeWebhookPayload,
): Promise<"processed" | "ignored"> {
  const parsed = parseNuiteeWebhookPayload(payload);
  if (!parsed.bookingId) return "ignored";
  if (parsed.action === "ignore") return "ignored";

  if (parsed.action === "cancel") {
    await db
      .update(schema.bookings)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(schema.bookings.provider, "nuitee"),
          eq(schema.bookings.providerOrderId, parsed.bookingId),
        ),
      );
    return "processed";
  }

  // confirm
  const [updated] = await db
    .update(schema.bookings)
    .set({ status: "confirmed", updatedAt: new Date() })
    .where(
      and(
        eq(schema.bookings.provider, "nuitee"),
        eq(schema.bookings.providerOrderId, parsed.bookingId),
      ),
    )
    .returning();

  if (updated) {
    try {
      await sendBookingConfirmationForBooking(db, updated);
    } catch (error) {
      console.error("[travis/webhooks/nuitee] confirmation email failed", error);
    }
  }

  return "processed";
}

/**
 * POST /api/webhooks/nuitee
 * Accepts LiteAPI Authorization token and/or X-Nuitee-Signature, then syncs
 * booking confirmation / cancellation. Parses JSON-stringified request/response
 * and matches exact event names (booking.book, booking.cancel, …).
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured()) {
    return Response.json(
      { ok: false, error: "DATABASE_URL is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const secret = getNuiteeWebhookSecret();
  if (!secret) {
    return Response.json(
      { ok: false, error: "NUITEE_WEBHOOK_SECRET is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const rawBody = await request.text();
  const authorization =
    request.headers.get("authorization") ||
    request.headers.get("Authorization");
  const signature =
    request.headers.get("x-nuitee-signature") ||
    request.headers.get("X-Nuitee-Signature");

  if (
    !verifyNuiteeWebhookAuth({
      secret,
      rawBody,
      authorizationHeader: authorization,
      signatureHeader: signature,
    })
  ) {
    return Response.json(
      { ok: false, error: "Invalid Nuitee webhook auth" },
      { status: 400, headers: HEADERS },
    );
  }

  let payload: NuiteeWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as NuiteeWebhookPayload;
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const parsed = parseNuiteeWebhookPayload(payload);
  const eventName = parsed.eventName;
  const eventId =
    (typeof payload.event_id === "string" && payload.event_id) ||
    (typeof payload.id === "string" && payload.id) ||
    `nuitee:${eventName || "unknown"}:${rawBody.length}`;
  const eventType = eventName || "unknown";

  const db = requireDb();
  const claim = await claimWebhookEvent(db, {
    provider: "nuitee",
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
    const status = await handleNuiteeEvent(db, payload);
    await markWebhookProcessed(db, eventId, status);
    return Response.json({ ok: true, eventId, status }, { headers: HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Handler failed";
    await markWebhookProcessed(db, eventId, "failed", message);
    console.error("[travis/webhooks/nuitee]", error);
    return Response.json(
      { ok: false, error: message },
      { status: 500, headers: HEADERS },
    );
  }
}
