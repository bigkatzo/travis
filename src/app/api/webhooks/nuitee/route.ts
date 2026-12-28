import { and, eq } from "drizzle-orm";
import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import {
  claimWebhookEvent,
  markWebhookProcessed,
  verifyHmacSha256Signature,
} from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };

function getNuiteeWebhookSecret(): string | null {
  return process.env.NUITEE_WEBHOOK_SECRET?.trim() || null;
}

type NuiteePayload = {
  id?: string;
  event_id?: string;
  type?: string;
  event_type?: string;
  status?: string;
  bookingId?: string;
  booking_id?: string;
  data?: {
    bookingId?: string;
    booking_id?: string;
    status?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

async function handleNuiteeEvent(
  db: ReturnType<typeof requireDb>,
  payload: NuiteePayload,
): Promise<"processed" | "ignored"> {
  const type = (payload.type || payload.event_type || "").toLowerCase();
  const status = (
    payload.status ||
    payload.data?.status ||
    ""
  ).toLowerCase();
  const orderId =
    payload.bookingId ||
    payload.booking_id ||
    payload.data?.bookingId ||
    payload.data?.booking_id ||
    null;

  if (!orderId || typeof orderId !== "string") return "ignored";

  const confirmed =
    type.includes("confirm") ||
    status === "confirmed" ||
    status === "booked" ||
    status === "completed";
  const cancelled =
    type.includes("cancel") ||
    status === "cancelled" ||
    status === "canceled";

  if (confirmed) {
    await db
      .update(schema.bookings)
      .set({ status: "confirmed", updatedAt: new Date() })
      .where(
        and(
          eq(schema.bookings.provider, "nuitee"),
          eq(schema.bookings.providerOrderId, orderId),
        ),
      );
    return "processed";
  }

  if (cancelled) {
    await db
      .update(schema.bookings)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(
        and(
          eq(schema.bookings.provider, "nuitee"),
          eq(schema.bookings.providerOrderId, orderId),
        ),
      );
    return "processed";
  }

  return "ignored";
}

/**
 * POST /api/webhooks/nuitee
 * Verifies X-Nuitee-Signature and syncs booking confirmation / cancellation.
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
  const signature =
    request.headers.get("x-nuitee-signature") ||
    request.headers.get("X-Nuitee-Signature");

  if (!verifyHmacSha256Signature({ secret, rawBody, signatureHeader: signature })) {
    return Response.json(
      { ok: false, error: "Invalid Nuitee signature" },
      { status: 400, headers: HEADERS },
    );
  }

  let payload: NuiteePayload;
  try {
    payload = JSON.parse(rawBody) as NuiteePayload;
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }

  const eventId =
    (typeof payload.event_id === "string" && payload.event_id) ||
    (typeof payload.id === "string" && payload.id) ||
    `nuitee:${payload.type ?? payload.event_type ?? "unknown"}:${rawBody.length}`;
  const eventType =
    (typeof payload.type === "string" && payload.type) ||
    (typeof payload.event_type === "string" && payload.event_type) ||
    "unknown";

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
