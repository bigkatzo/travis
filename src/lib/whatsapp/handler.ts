/**
 * WhatsApp thin-member message handler.
 * Attribute by phone → bind trip → short memory → core actions → Travis voice.
 * Never sends when WHATSAPP_SEND_ENABLED is unset (dry-run).
 * Zero long em dashes. Mascot Travis, role tag Captain.
 */

import { eq } from "drizzle-orm";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { cacheGet, cacheSet } from "@/lib/cache/redis";
import { isUniqueViolation } from "@/lib/webhooks/verify";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import { attributeWhatsAppSender } from "@/lib/whatsapp/attribute";
import { getWhatsAppBinding, upsertWhatsAppBinding } from "@/lib/whatsapp/bindings";
import { sendWhatsAppText } from "@/lib/whatsapp/client";
import { getWhatsAppConfig, type WhatsAppConfig } from "@/lib/whatsapp/config";
import { groupParticipantCapWarning } from "@/lib/whatsapp/groups";
import { classifyWhatsAppIntent } from "@/lib/whatsapp/intent";
import { appendWhatsAppMemory, recallWhatsAppMemory } from "@/lib/whatsapp/memory";
import { equalSplitCents } from "@/lib/whatsapp/parse-expense";
import { tripUrl, votesUrl } from "@/lib/whatsapp/trip-link";
import type { WhatsAppInboundText } from "@/lib/whatsapp/types";
import {
  generateWhatsAppVoiceReply,
  localWhatsAppReply,
  type WhatsAppVoiceContext,
} from "@/lib/whatsapp/voice";
import { humanizeTravisReply } from "@/lib/ai/humanize-reply";

export type HandleWhatsAppResult = {
  handled: boolean;
  duplicate?: boolean;
  intent?: string;
  reply?: string;
  dryRun?: boolean;
  costMicrocents?: number;
  error?: string;
};

const DEDUPE_TTL = 60 * 60 * 24;

async function alreadyHandled(messageId: string): Promise<boolean> {
  const key = `wa:msg:${messageId}`;
  const existing = await cacheGet<string>(key);
  if (existing) return true;
  await cacheSet(key, "1", DEDUPE_TTL);
  return false;
}

function baseVoiceCtx(input: {
  trip?: typeof schema.trips.$inferSelect | null;
  slug?: string | null;
  recent: Awaited<ReturnType<typeof recallWhatsAppMemory>>;
  userText: string;
  hint?: string;
  captainName?: string | null;
  memberCount?: number | null;
}): WhatsAppVoiceContext {
  return {
    tripSlug: input.slug || input.trip?.slug || null,
    tripTitle: input.trip?.title || null,
    destination: input.trip?.destination || null,
    startDate: input.trip?.startDate || null,
    endDate: input.trip?.endDate || null,
    currency: input.trip?.currency || null,
    memberCount: input.memberCount ?? null,
    captainName: input.captainName ?? null,
    recent: input.recent,
    userText: input.userText,
    hint: input.hint,
  };
}

async function loadTripContext(tripId: string) {
  if (!isDatabaseConfigured()) return null;
  const db = requireDb();
  const [trip] = await db
    .select()
    .from(schema.trips)
    .where(eq(schema.trips.id, tripId))
    .limit(1);
  if (!trip) return null;
  const members = await db
    .select()
    .from(schema.tripMembers)
    .where(eq(schema.tripMembers.tripId, tripId));
  const captain =
    members.find((m) => m.role === "captain") ||
    members.find((m) => m.userId === trip.ownerUserId) ||
    null;
  return { trip, members, captain };
}

async function replyAndRemember(input: {
  inbound: WhatsAppInboundText;
  reply: string;
  tripId?: string | null;
  config: WhatsAppConfig;
}): Promise<{ dryRun: boolean }> {
  await appendWhatsAppMemory(
    input.inbound.chatId,
    {
      messageId: `travis_${input.inbound.messageId}`,
      from: "travis",
      text: input.reply,
      at: new Date().toISOString(),
      role: "travis",
    },
    { tripId: input.tripId },
  );

  const send = await sendWhatsAppText({
    to: input.inbound.isGroup ? input.inbound.chatId : input.inbound.from,
    body: input.reply,
    isGroup: input.inbound.isGroup,
    config: input.config,
  });
  return { dryRun: send.dryRun };
}

/**
 * Process one inbound WhatsApp text message.
 */
export async function handleWhatsAppInbound(
  inbound: WhatsAppInboundText,
  opts?: { config?: WhatsAppConfig | null },
): Promise<HandleWhatsAppResult> {
  const config = opts?.config === undefined ? getWhatsAppConfig() : opts.config;
  if (!config) {
    return { handled: false, error: "whatsapp-not-configured" };
  }

  if (await alreadyHandled(inbound.messageId)) {
    return { handled: true, duplicate: true };
  }

  await appendWhatsAppMemory(inbound.chatId, {
    messageId: inbound.messageId,
    from: inbound.from,
    text: inbound.text,
    at: new Date(Number(inbound.timestamp) * 1000 || Date.now()).toISOString(),
    role: "user",
  });

  const recent = await recallWhatsAppMemory(inbound.chatId);
  const intent = classifyWhatsAppIntent(inbound.text);
  let binding = await getWhatsAppBinding(inbound.chatId);

  // --- Bind trip from pasted /t link or code ---
  if (intent.kind === "bind_trip") {
    if (!isDatabaseConfigured()) {
      const reply = humanizeTravisReply(
        localWhatsAppReply(
          baseVoiceCtx({
            slug: intent.link.slug,
            recent,
            userText: inbound.text,
            hint: "bound",
          }),
        ),
      );
      // Cache-only bind when DB is down (preview / local).
      await upsertWhatsAppBinding({
        externalChatId: inbound.chatId,
        tripId: `slug:${intent.link.slug}`,
        tripSlug: intent.link.slug,
        isGroup: inbound.isGroup,
      });
      const sent = await replyAndRemember({
        inbound,
        reply,
        config,
      });
      return {
        handled: true,
        intent: intent.kind,
        reply,
        dryRun: sent.dryRun,
        costMicrocents: 0,
      };
    }

    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, intent.link.slug);
    if (!trip) {
      const reply = humanizeTravisReply(
        `Couldn't find trip ${intent.link.slug}. Double-check the /t link?`,
      );
      const sent = await replyAndRemember({ inbound, reply, config });
      return {
        handled: true,
        intent: intent.kind,
        reply,
        dryRun: sent.dryRun,
        costMicrocents: 0,
      };
    }

    const attr = await attributeWhatsAppSender({
      db,
      tripId: trip.id,
      phone: inbound.from,
      profileName: inbound.profileName,
    });

    binding = await upsertWhatsAppBinding({
      externalChatId: inbound.chatId,
      tripId: trip.id,
      tripSlug: trip.slug,
      boundByMemberId: attr.ok ? attr.member?.id ?? null : null,
      isGroup: inbound.isGroup,
    });

    const ctx = await loadTripContext(trip.id);
    const capWarn = groupParticipantCapWarning(ctx?.members.length ?? 0);
    const voice = await generateWhatsAppVoiceReply(
      baseVoiceCtx({
        trip,
        slug: trip.slug,
        recent,
        userText: inbound.text,
        hint: "bound",
        captainName: ctx?.captain?.displayName ?? null,
        memberCount: ctx?.members.length ?? null,
      }),
    );
    let reply = voice.reply;
    if (capWarn) reply = `${reply} ${capWarn}`;
    // Always include the concrete link (groups: plain text).
    if (!reply.includes(`/t/${trip.slug}`)) {
      reply = `${reply} ${tripUrl(config.publicOrigin, trip.slug)}`;
    }

    const sent = await replyAndRemember({
      inbound,
      reply: humanizeTravisReply(reply),
      tripId: trip.id,
      config,
    });
    return {
      handled: true,
      intent: intent.kind,
      reply: humanizeTravisReply(reply),
      dryRun: sent.dryRun,
      costMicrocents: voice.costMicrocents,
    };
  }

  // Unbound chat: nudge to paste trip link (except help).
  if (!binding) {
    const hint = intent.kind === "help" ? "help" : "unbound";
    const voice = await generateWhatsAppVoiceReply(
      baseVoiceCtx({ recent, userText: inbound.text, hint }),
    );
    const sent = await replyAndRemember({
      inbound,
      reply: voice.reply,
      config,
    });
    return {
      handled: true,
      intent: intent.kind,
      reply: voice.reply,
      dryRun: sent.dryRun,
      costMicrocents: voice.costMicrocents,
    };
  }

  const tripId = binding.tripId.startsWith("slug:") ? null : binding.tripId;
  const ctx = tripId ? await loadTripContext(tripId) : null;
  const trip = ctx?.trip ?? null;
  const slug = binding.tripSlug;

  // Attribute sender when DB+trip exist.
  let payerMemberId: string | null = null;
  if (tripId && isDatabaseConfigured()) {
    const attr = await attributeWhatsAppSender({
      db: requireDb(),
      tripId,
      phone: inbound.from,
      profileName: inbound.profileName,
    });
    if (attr.ok) payerMemberId = attr.member?.id ?? null;
  }

  if (intent.kind === "drop_trip_link" || intent.kind === "help") {
    const voice = await generateWhatsAppVoiceReply(
      baseVoiceCtx({
        trip,
        slug,
        recent,
        userText: inbound.text,
        hint: intent.kind === "help" ? "help" : "trip_link",
        captainName: ctx?.captain?.displayName ?? null,
        memberCount: ctx?.members.length ?? null,
      }),
    );
    let reply = voice.reply;
    if (intent.kind === "drop_trip_link" && !reply.includes(`/t/${slug}`)) {
      reply = `${reply} ${tripUrl(config.publicOrigin, slug)}`;
    }
    reply = humanizeTravisReply(reply);
    const sent = await replyAndRemember({
      inbound,
      reply,
      tripId,
      config,
    });
    return {
      handled: true,
      intent: intent.kind,
      reply,
      dryRun: sent.dryRun,
      costMicrocents: voice.costMicrocents,
    };
  }

  if (intent.kind === "drop_votes_link") {
    const voice = await generateWhatsAppVoiceReply(
      baseVoiceCtx({
        trip,
        slug,
        recent,
        userText: inbound.text,
        hint: "votes",
        captainName: ctx?.captain?.displayName ?? null,
        memberCount: ctx?.members.length ?? null,
      }),
    );
    let reply = voice.reply;
    const vUrl = votesUrl(config.publicOrigin, slug);
    if (!reply.includes("tab=votes")) reply = `${reply} ${vUrl}`;
    reply = humanizeTravisReply(reply);
    const sent = await replyAndRemember({
      inbound,
      reply,
      tripId,
      config,
    });
    return {
      handled: true,
      intent: intent.kind,
      reply,
      dryRun: sent.dryRun,
      costMicrocents: voice.costMicrocents,
    };
  }

  if (intent.kind === "log_expense") {
    if (!tripId || !trip || !isDatabaseConfigured() || !payerMemberId || !ctx) {
      const voice = await generateWhatsAppVoiceReply(
        baseVoiceCtx({
          trip,
          slug,
          recent,
          userText: inbound.text,
          hint: "expense_need_trip",
        }),
      );
      const sent = await replyAndRemember({
        inbound,
        reply: voice.reply,
        tripId,
        config,
      });
      return {
        handled: true,
        intent: intent.kind,
        reply: voice.reply,
        dryRun: sent.dryRun,
        costMicrocents: voice.costMicrocents,
      };
    }

    const currency =
      intent.expense.currency || trip.currency || "USD";
    const memberIds = ctx.members.map((m) => m.id);
    const splits = equalSplitCents(intent.expense.amountCents, memberIds);
    const idempotencyKey = `wa:${inbound.messageId}`;
    const db = requireDb();

    try {
      await db.insert(schema.ledgerEntries).values({
        tripId,
        entryType: "group_expense",
        payerMemberId,
        currency,
        amountCents: intent.expense.amountCents,
        splitsJson: splits,
        note: intent.expense.note,
        idempotencyKey,
      });
    } catch (err) {
      if (!isUniqueViolation(err)) {
        console.error("[travis/whatsapp] ledger insert failed", err);
      }
    }

    const amountLabel = `${(intent.expense.amountCents / 100).toFixed(
      intent.expense.amountCents % 100 === 0 ? 0 : 2,
    )} ${currency}`;
    const voice = await generateWhatsAppVoiceReply(
      baseVoiceCtx({
        trip,
        slug,
        recent,
        userText: inbound.text,
        hint: `expense:${amountLabel} ${intent.expense.note}`,
        captainName: ctx.captain?.displayName ?? null,
        memberCount: ctx.members.length,
      }),
    );
    const reply = humanizeTravisReply(voice.reply);
    const sent = await replyAndRemember({
      inbound,
      reply,
      tripId,
      config,
    });
    return {
      handled: true,
      intent: intent.kind,
      reply,
      dryRun: sent.dryRun,
      costMicrocents: voice.costMicrocents,
    };
  }

  // Quick trip Q&A / unknown → voice with trip context.
  const voice = await generateWhatsAppVoiceReply(
    baseVoiceCtx({
      trip,
      slug,
      recent,
      userText: inbound.text,
      hint: intent.kind === "trip_question" ? "question" : "unknown",
      captainName: ctx?.captain?.displayName ?? null,
      memberCount: ctx?.members.length ?? null,
    }),
  );
  const reply = humanizeTravisReply(voice.reply);
  const sent = await replyAndRemember({
    inbound,
    reply,
    tripId,
    config,
  });
  return {
    handled: true,
    intent: intent.kind,
    reply,
    dryRun: sent.dryRun,
    costMicrocents: voice.costMicrocents,
  };
}
