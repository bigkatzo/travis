import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import {
  constructStripeEvent,
  getStripeWebhookSecret,
  isStripeConfigured,
} from "@/lib/payments/stripe";
import { handleStripeEvent } from "@/lib/webhooks/stripe-handlers";
import {
  claimWebhookEvent,
  markWebhookProcessed,
} from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };

/**
 * POST /api/webhooks/stripe
 * Verifies stripe-signature on the raw body, dedupes via webhook_events,
 * then reconciles booking status / support cases.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured()) {
    return Response.json(
      { ok: false, error: "DATABASE_URL is not configured" },
      { status: 503, headers: HEADERS },
    );
  }
  if (!isStripeConfigured() || !getStripeWebhookSecret()) {
    return Response.json(
      { ok: false, error: "Stripe webhook is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("stripe-signature");

  let event;
  try {
    event = constructStripeEvent(rawBody, signature);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid signature";
    return Response.json({ ok: false, error: message }, { status: 400, headers: HEADERS });
  }

  const db = requireDb();
  const claim = await claimWebhookEvent(db, {
    provider: "stripe",
    eventId: event.id,
    eventType: event.type,
    payload: event as unknown as Record<string, unknown>,
  });

  if (claim.duplicate) {
    return Response.json(
      { ok: true, duplicate: true, eventId: event.id },
      { headers: HEADERS },
    );
  }

  try {
    const status = await handleStripeEvent(db, event);
    await markWebhookProcessed(db, event.id, status);
    return Response.json(
      { ok: true, eventId: event.id, status },
      { headers: HEADERS },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Handler failed";
    await markWebhookProcessed(db, event.id, "failed", message);
    console.error("[travis/webhooks/stripe]", error);
    return Response.json(
      { ok: false, error: message },
      { status: 500, headers: HEADERS },
    );
  }
}
