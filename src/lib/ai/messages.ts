/**
 * Normalize inbound chat payloads so /api/ai/chat accepts both:
 * - AI SDK UIMessage: { role, parts: [{ type: "text", text }] }
 * - Plain content:    { role, content: "..." }
 *
 * convertToModelMessages assumes `parts` exists and calls `.some` on it.
 */

import { generateId, type UIMessage } from "ai";

export type LooseChatMessage = {
  id?: string;
  role?: string;
  content?: unknown;
  parts?: unknown;
};

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (
          part &&
          typeof part === "object" &&
          "text" in part &&
          typeof (part as { text: unknown }).text === "string"
        ) {
          return (part as { text: string }).text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (
    content &&
    typeof content === "object" &&
    "text" in content &&
    typeof (content as { text: unknown }).text === "string"
  ) {
    return (content as { text: string }).text;
  }
  return "";
}

function hasUsableParts(parts: unknown): parts is UIMessage["parts"] {
  return Array.isArray(parts) && parts.length > 0;
}

/**
 * Convert mixed client message shapes into AI SDK UIMessage records.
 * Never returns a message with undefined `parts`.
 */
export function normalizeChatMessages(
  messages: LooseChatMessage[] | undefined | null,
): UIMessage[] {
  if (!Array.isArray(messages)) return [];

  const out: UIMessage[] = [];
  for (const raw of messages) {
    if (!raw || typeof raw !== "object") continue;
    const role = raw.role === "assistant" || raw.role === "system" ? raw.role : "user";

    if (hasUsableParts(raw.parts)) {
      out.push({
        id: typeof raw.id === "string" && raw.id ? raw.id : generateId(),
        role,
        parts: raw.parts,
      });
      continue;
    }

    const text = textFromContent(raw.content);
    out.push({
      id: typeof raw.id === "string" && raw.id ? raw.id : generateId(),
      role,
      parts: [{ type: "text", text }],
    });
  }
  return out;
}
