/**
 * WhatsApp Cloud API Graph send helper.
 * Dry-run by default (WHATSAPP_SEND_ENABLED unset/false) so tests and CI
 * never message real numbers. Groups get plain text only (no buttons).
 * Zero long em dashes.
 */

import {
  getWhatsAppConfig,
  isWhatsAppSendConfigured,
  type WhatsAppConfig,
} from "@/lib/whatsapp/config";
import {
  isOutboundAllowedInContext,
  type WhatsAppOutboundKind,
} from "@/lib/whatsapp/groups";

export type WhatsAppSendResult =
  | {
      ok: true;
      dryRun: boolean;
      messageId: string | null;
      to: string;
    }
  | {
      ok: false;
      dryRun: boolean;
      error: string;
      status?: number;
    };

export type SendWhatsAppTextInput = {
  /** Recipient wa_id or group id. */
  to: string;
  body: string;
  isGroup?: boolean;
  /** Optional config override (tests). */
  config?: WhatsAppConfig | null;
  /** Injected fetch for tests. */
  fetchImpl?: typeof fetch;
};

/**
 * Send a plain-text WhatsApp message via Graph API.
 * Returns dryRun:true without calling Graph when send is disabled.
 */
export async function sendWhatsAppText(
  input: SendWhatsAppTextInput,
): Promise<WhatsAppSendResult> {
  const config = input.config === undefined ? getWhatsAppConfig() : input.config;
  if (!config || !config.accessToken || !config.phoneNumberId) {
    return { ok: false, dryRun: true, error: "whatsapp-send-not-configured" };
  }

  const kind: WhatsAppOutboundKind = "text";
  if (
    !isOutboundAllowedInContext({
      isGroup: Boolean(input.isGroup),
      kind,
    })
  ) {
    return {
      ok: false,
      dryRun: !config.sendEnabled,
      error: "interactive-not-allowed-in-group",
    };
  }

  const body = String(input.body || "").trim().slice(0, 4096);
  if (!body) {
    return { ok: false, dryRun: !config.sendEnabled, error: "empty-body" };
  }

  if (!config.sendEnabled) {
    console.info("[travis/whatsapp] dry-run send", {
      to: input.to,
      isGroup: Boolean(input.isGroup),
      preview: body.slice(0, 120),
    });
    return {
      ok: true,
      dryRun: true,
      messageId: `dryrun_${Date.now()}`,
      to: input.to,
    };
  }

  if (!isWhatsAppSendConfigured()) {
    return { ok: false, dryRun: false, error: "whatsapp-send-not-configured" };
  }

  const url = `https://graph.facebook.com/${config.graphVersion}/${config.phoneNumberId}/messages`;
  const fetchImpl = input.fetchImpl || fetch;

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: input.isGroup ? "group" : "individual",
        to: input.to,
        type: "text",
        text: { preview_url: true, body },
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return {
        ok: false,
        dryRun: false,
        error: detail.slice(0, 400) || `graph-http-${res.status}`,
        status: res.status,
      };
    }

    const json = (await res.json().catch(() => null)) as {
      messages?: Array<{ id?: string }>;
    } | null;
    return {
      ok: true,
      dryRun: false,
      messageId: json?.messages?.[0]?.id ?? null,
      to: input.to,
    };
  } catch (err) {
    return {
      ok: false,
      dryRun: false,
      error: err instanceof Error ? err.message : "send-failed",
    };
  }
}
