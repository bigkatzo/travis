import { createHash } from "node:crypto";
import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { handleNuiteeEvent } from "@/lib/webhooks/nuitee-handler";
import {
  resolveNuiteeEventName,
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

  if (!payload || typeof payload !== "object") {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400, headers: HEADERS });
  }
  const eventName = resolveNuiteeEventName(payload);
  const eventId =
    (typeof payload.event_id === "string" && payload.event_id) ||
    (typeof payload.id === "string" && payload.id) ||
    `nuitee:${eventName || "unknown"}:${createHash("sha256").update(rawBody).digest("hex")}`;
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
