/**
 * WhatsApp Cloud API webhook payload shapes (messages field).
 * Keep loose: Meta adds fields; we only need text + ids.
 * Zero long em dashes.
 */

export type WhatsAppInboundText = {
  /** Sender wa_id / phone digits. */
  from: string;
  /** Message id (wamid.…). */
  messageId: string;
  /** Unix seconds as string. */
  timestamp: string;
  text: string;
  /** Present for group messages when Meta includes it. */
  groupId: string | null;
  /** Profile display name when contacts[] is present. */
  profileName: string | null;
  phoneNumberId: string | null;
  /** Chat thread id used for channel_bindings: group or 1:1 sender. */
  chatId: string;
  /** True when this arrived in a WhatsApp group context. */
  isGroup: boolean;
};

export type WhatsAppWebhookValue = {
  messaging_product?: string;
  metadata?: {
    display_phone_number?: string;
    phone_number_id?: string;
  };
  contacts?: Array<{
    profile?: { name?: string };
    wa_id?: string;
  }>;
  messages?: Array<{
    from?: string;
    id?: string;
    timestamp?: string;
    type?: string;
    text?: { body?: string };
    /** Group id when message is from a WhatsApp group. */
    group_id?: string;
    context?: { group_id?: string; id?: string };
  }>;
  statuses?: unknown[];
};

export type WhatsAppWebhookPayload = {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: WhatsAppWebhookValue;
    }>;
  }>;
};

/** Extract inbound text messages from a Cloud API webhook body. */
export function extractInboundMessages(
  payload: WhatsAppWebhookPayload,
): WhatsAppInboundText[] {
  const out: WhatsAppInboundText[] = [];
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field && change.field !== "messages") continue;
      const value = change.value;
      if (!value?.messages?.length) continue;
      const phoneNumberId = value.metadata?.phone_number_id ?? null;
      const contactName = value.contacts?.[0]?.profile?.name ?? null;

      for (const msg of value.messages) {
        if (!msg?.from || !msg.id) continue;
        if (msg.type && msg.type !== "text") continue;
        const text = msg.text?.body?.trim();
        if (!text) continue;
        const groupId =
          msg.group_id?.trim() ||
          msg.context?.group_id?.trim() ||
          null;
        const isGroup = Boolean(groupId);
        out.push({
          from: msg.from,
          messageId: msg.id,
          timestamp: msg.timestamp || "",
          text,
          groupId,
          profileName: contactName,
          phoneNumberId,
          chatId: groupId || msg.from,
          isGroup,
        });
      }
    }
  }
  return out;
}
