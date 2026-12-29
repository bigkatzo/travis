/**
 * WhatsApp chat/group → trip channel bindings.
 * Prefers Postgres `channel_bindings` when DATABASE_URL is set; falls back to
 * Redis / in-memory cache so local + CI work without migrations applied.
 * Zero long em dashes.
 */

import { and, eq } from "drizzle-orm";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { cacheGet, cacheSet } from "@/lib/cache/redis";
import { isUniqueViolation } from "@/lib/webhooks/verify";

export type ChannelBinding = {
  platform: "whatsapp";
  externalChatId: string;
  tripId: string;
  tripSlug: string;
  boundByMemberId: string | null;
  isGroup: boolean;
};

const CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;
const CACHE_PREFIX = "wa:bind:";

function cacheKey(externalChatId: string): string {
  return `${CACHE_PREFIX}${externalChatId}`;
}

function toBinding(row: typeof schema.channelBindings.$inferSelect): ChannelBinding {
  return {
    platform: "whatsapp",
    externalChatId: row.externalChatId,
    tripId: row.tripId,
    tripSlug: row.tripSlug,
    boundByMemberId: row.boundByMemberId,
    isGroup: row.isGroup,
  };
}

/** Look up a WhatsApp chat binding. */
export async function getWhatsAppBinding(
  externalChatId: string,
): Promise<ChannelBinding | null> {
  const id = externalChatId.trim();
  if (!id) return null;

  if (isDatabaseConfigured()) {
    try {
      const db = requireDb();
      const [row] = await db
        .select()
        .from(schema.channelBindings)
        .where(
          and(
            eq(schema.channelBindings.platform, "whatsapp"),
            eq(schema.channelBindings.externalChatId, id),
          ),
        )
        .limit(1);
      if (row) {
        const binding = toBinding(row);
        await cacheSet(cacheKey(id), binding, CACHE_TTL_SECONDS);
        return binding;
      }
    } catch (err) {
      console.warn("[travis/whatsapp] binding db read failed", err);
    }
  }

  return cacheGet<ChannelBinding>(cacheKey(id));
}

/** Upsert WhatsApp chat → trip mapping. */
export async function upsertWhatsAppBinding(input: {
  externalChatId: string;
  tripId: string;
  tripSlug: string;
  boundByMemberId?: string | null;
  isGroup?: boolean;
}): Promise<ChannelBinding> {
  const binding: ChannelBinding = {
    platform: "whatsapp",
    externalChatId: input.externalChatId.trim(),
    tripId: input.tripId,
    tripSlug: input.tripSlug,
    boundByMemberId: input.boundByMemberId ?? null,
    isGroup: Boolean(input.isGroup),
  };

  if (isDatabaseConfigured()) {
    try {
      const db = requireDb();
      const [existing] = await db
        .select()
        .from(schema.channelBindings)
        .where(
          and(
            eq(schema.channelBindings.platform, "whatsapp"),
            eq(schema.channelBindings.externalChatId, binding.externalChatId),
          ),
        )
        .limit(1);

      if (existing) {
        await db
          .update(schema.channelBindings)
          .set({
            tripId: binding.tripId,
            tripSlug: binding.tripSlug,
            boundByMemberId: binding.boundByMemberId,
            isGroup: binding.isGroup,
            updatedAt: new Date(),
          })
          .where(eq(schema.channelBindings.id, existing.id));
      } else {
        try {
          await db.insert(schema.channelBindings).values({
            platform: "whatsapp",
            externalChatId: binding.externalChatId,
            tripId: binding.tripId,
            tripSlug: binding.tripSlug,
            boundByMemberId: binding.boundByMemberId,
            isGroup: binding.isGroup,
            metadata: {},
          });
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
          await db
            .update(schema.channelBindings)
            .set({
              tripId: binding.tripId,
              tripSlug: binding.tripSlug,
              boundByMemberId: binding.boundByMemberId,
              isGroup: binding.isGroup,
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(schema.channelBindings.platform, "whatsapp"),
                eq(
                  schema.channelBindings.externalChatId,
                  binding.externalChatId,
                ),
              ),
            );
        }
      }
    } catch (err) {
      // Missing table / DB blip: still keep cache so the chat works in preview.
      console.warn("[travis/whatsapp] binding db write failed", err);
    }
  }

  await cacheSet(cacheKey(binding.externalChatId), binding, CACHE_TTL_SECONDS);
  return binding;
}
