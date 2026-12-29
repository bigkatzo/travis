/**
 * WhatsApp Groups API product limits Travis must respect.
 * Business creates the group; members join via invite link; max 8 participants;
 * no interactive buttons / list messages inside groups (plain text + links only).
 *
 * Docs: https://developers.facebook.com/docs/whatsapp/cloud-api/groups
 * Zero long em dashes.
 */

/** Meta Groups API hard cap on participants (business + members). */
export const WHATSAPP_GROUP_MAX_PARTICIPANTS = 8;

/**
 * Interactive message types that must NOT be sent in group context.
 * Use plain text (and URLs) instead.
 */
export const WHATSAPP_GROUP_BLOCKED_MESSAGE_TYPES = [
  "interactive",
  "button",
  "list",
  "cta_url",
  "flow",
] as const;

export type WhatsAppOutboundKind = "text" | "interactive" | "template" | "image";

/**
 * Whether an outbound payload kind is allowed for the given chat context.
 * Groups: plain text only (links inside the body). 1:1 may use interactive later.
 */
export function isOutboundAllowedInContext(input: {
  isGroup: boolean;
  kind: WhatsAppOutboundKind;
}): boolean {
  if (!input.isGroup) return true;
  return input.kind === "text" || input.kind === "template" || input.kind === "image";
}

/** Soft warn when a roster would exceed the Groups API participant cap. */
export function groupParticipantCapWarning(count: number): string | null {
  if (count <= WHATSAPP_GROUP_MAX_PARTICIPANTS) return null;
  return `WhatsApp groups max out at ${WHATSAPP_GROUP_MAX_PARTICIPANTS} people. Share the /t link so the rest can join on travis.run.`;
}
