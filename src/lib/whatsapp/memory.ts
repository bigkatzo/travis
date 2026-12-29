/**
 * Short WhatsApp trip memory: last N chat messages per chat/trip.
 * Redis / in-memory ring; optional mirror into agent_memories when DB is up.
 * Zero long em dashes.
 */

import { eq } from "drizzle-orm";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { cacheGet, cacheSet } from "@/lib/cache/redis";

export type WhatsAppMemoryMessage = {
  messageId: string;
  from: string;
  text: string;
  at: string;
  role: "user" | "travis";
};

const MAX_MESSAGES = 24;
const TTL_SECONDS = 60 * 60 * 24 * 14;
const PREFIX = "wa:mem:";

function key(chatId: string): string {
  return `${PREFIX}${chatId}`;
}

/** Recall recent WhatsApp messages for a chat thread. */
export async function recallWhatsAppMemory(
  chatId: string,
): Promise<WhatsAppMemoryMessage[]> {
  const rows = await cacheGet<WhatsAppMemoryMessage[]>(key(chatId));
  return Array.isArray(rows) ? rows : [];
}

/** Append a message to the short memory ring. */
export async function appendWhatsAppMemory(
  chatId: string,
  message: WhatsAppMemoryMessage,
  opts?: { tripId?: string | null },
): Promise<WhatsAppMemoryMessage[]> {
  const prior = await recallWhatsAppMemory(chatId);
  const next = [...prior.filter((m) => m.messageId !== message.messageId), message].slice(
    -MAX_MESSAGES,
  );
  await cacheSet(key(chatId), next, TTL_SECONDS);

  if (opts?.tripId && isDatabaseConfigured()) {
    try {
      const db = requireDb();
      const memKey = `whatsapp:chat:${chatId}`;
      const [existing] = await db
        .select()
        .from(schema.agentMemories)
        .where(eq(schema.agentMemories.key, memKey))
        .limit(1);

      const valueJson = {
        channel: "whatsapp",
        chatId,
        messages: next,
      };

      if (existing) {
        await db
          .update(schema.agentMemories)
          .set({
            valueJson,
            contentText: next
              .slice(-8)
              .map((m) => `${m.role}:${m.text}`)
              .join(" | ")
              .slice(0, 2000),
            updatedAt: new Date(),
          })
          .where(eq(schema.agentMemories.id, existing.id));
      } else {
        await db.insert(schema.agentMemories).values({
          tripId: opts.tripId,
          scope: "trip",
          key: memKey,
          valueJson,
          contentText: next
            .slice(-8)
            .map((m) => `${m.role}:${m.text}`)
            .join(" | ")
            .slice(0, 2000),
        });
      }
    } catch (err) {
      console.warn("[travis/whatsapp] memory db mirror failed", err);
    }
  }

  return next;
}

/** Format memory for a short voice prompt. */
export function formatMemoryForPrompt(
  messages: WhatsAppMemoryMessage[],
  limit = 8,
): string {
  return messages
    .slice(-limit)
    .map((m) => `${m.role === "travis" ? "Travis" : m.from}: ${m.text}`)
    .join("\n");
}
