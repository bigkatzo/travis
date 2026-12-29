/**
 * WhatsApp Cloud API webhook.
 * GET  /api/whatsapp  - Meta hub.verify_token challenge
 * POST /api/whatsapp  - inbound messages (X-Hub-Signature-256)
 *
 * Feature off cleanly when WHATSAPP_VERIFY_TOKEN / WHATSAPP_APP_SECRET unset.
 * Outbound Graph sends stay dry-run unless WHATSAPP_SEND_ENABLED=true.
 * Zero long em dashes.
 */

import { connection, type NextRequest } from "next/server";
import {
  getWhatsAppConfig,
  isWhatsAppWebhookConfigured,
} from "@/lib/whatsapp/config";
import { handleWhatsAppInbound } from "@/lib/whatsapp/handler";
import {
  verifyWhatsAppHubToken,
  verifyWhatsAppSignature,
} from "@/lib/whatsapp/signature";
import {
  extractInboundMessages,
  type WhatsAppWebhookPayload,
} from "@/lib/whatsapp/types";

const HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/whatsapp
 * Meta webhook verification: hub.mode=subscribe + hub.verify_token + hub.challenge.
 */
export async function GET(request: NextRequest) {
  await connection();

  if (!isWhatsAppWebhookConfigured()) {
    return new Response("WhatsApp webhook is not configured", {
      status: 503,
      headers: HEADERS,
    });
  }

  const config = getWhatsAppConfig();
  if (!config) {
    return new Response("WhatsApp webhook is not configured", {
      status: 503,
      headers: HEADERS,
    });
  }

  const url = request.nextUrl;
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    challenge &&
    verifyWhatsAppHubToken({
      expectedToken: config.verifyToken,
      providedToken: token,
    })
  ) {
    return new Response(challenge, {
      status: 200,
      headers: { ...HEADERS, "Content-Type": "text/plain" },
    });
  }

  return new Response("Forbidden", { status: 403, headers: HEADERS });
}

/**
 * POST /api/whatsapp
 * Verify X-Hub-Signature-256, extract text messages, run thin member handler.
 * Always 200 on valid signature so Meta does not retry storms; errors are logged.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isWhatsAppWebhookConfigured()) {
    return Response.json(
      { ok: false, error: "WhatsApp webhook is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const config = getWhatsAppConfig();
  if (!config) {
    return Response.json(
      { ok: false, error: "WhatsApp webhook is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  if (
    !verifyWhatsAppSignature({
      appSecret: config.appSecret,
      rawBody,
      signatureHeader: signature,
    })
  ) {
    return Response.json(
      { ok: false, error: "Invalid signature" },
      { status: 401, headers: HEADERS },
    );
  }

  let payload: WhatsAppWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as WhatsAppWebhookPayload;
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON" },
      { status: 400, headers: HEADERS },
    );
  }

  // Status-only webhooks (delivery receipts): ack and skip.
  const inbound = extractInboundMessages(payload);
  if (inbound.length === 0) {
    return Response.json(
      { ok: true, handled: 0 },
      { status: 200, headers: HEADERS },
    );
  }

  const results = [];
  for (const message of inbound) {
    try {
      const result = await handleWhatsAppInbound(message, { config });
      results.push({
        messageId: message.messageId,
        intent: result.intent,
        duplicate: result.duplicate ?? false,
        dryRun: result.dryRun ?? true,
        costMicrocents: result.costMicrocents ?? 0,
      });
    } catch (err) {
      console.error("[travis/whatsapp] handler failed", err);
      results.push({
        messageId: message.messageId,
        error: err instanceof Error ? err.message : "handler-failed",
      });
    }
  }

  return Response.json(
    { ok: true, handled: results.length, results },
    { status: 200, headers: HEADERS },
  );
}
