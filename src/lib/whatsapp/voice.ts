/**
 * Travis voice replies for WhatsApp thin member.
 * Uses the existing model-router voice role + Gateway metering (real usage).
 * Falls back to short local lines when Gateway is unset (CI / feature-off).
 * Zero long em dashes. Mascot Travis, role tag Captain.
 */

import {
  generateTravisText,
  isAiGatewayConfigured,
} from "@/lib/ai/gateway";
import { humanizeTravisReply } from "@/lib/ai/humanize-reply";
import {
  attemptTimeoutsForRole,
  maxOutputTokensForRole,
  modelsForRole,
  microcentsToCostCents,
} from "@/lib/ai/model-router";
import {
  TRAVIS_CORE_SOUL,
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_VOICE_LAWS,
} from "@/lib/ai/prompts";
import { formatMemoryForPrompt, type WhatsAppMemoryMessage } from "@/lib/whatsapp/memory";

export type WhatsAppVoiceResult = {
  reply: string;
  usedLlm: boolean;
  model: string | null;
  costMicrocents: number;
  costCents: number;
};

const WHATSAPP_VOICE_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_CORE_SOUL,
  TRAVIS_VOICE_LAWS,
  `You are Travis inside a WhatsApp group (or 1:1). Thin member mode, NOT full intake.
Rules:
- 1 short sentence, maybe a second. Friend texting energy. Hype lightly. Never robotic.
- Plain text only. No buttons, no chip lists, no markdown tables.
- Always say Travis for the mascot and Captain for the organizer.
- You may drop /t/<slug> and votes links when helpful.
- Never invent live prices or bookings. Never ask a form checklist.
- Zero long em dashes.
Reply with ONLY the message body text (no REPLY: prefix, no FLAGS).`,
].join("\n\n");

export type WhatsAppVoiceContext = {
  tripSlug: string | null;
  tripTitle: string | null;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string | null;
  memberCount: number | null;
  captainName: string | null;
  recent: WhatsAppMemoryMessage[];
  userText: string;
  hint?: string;
};

/** Local one-liners when Gateway is off (still Travis voice, not clerk). */
export function localWhatsAppReply(ctx: WhatsAppVoiceContext): string {
  const dest = ctx.destination || ctx.tripTitle || "the trip";
  const hint = (ctx.hint || "").toLowerCase();

  if (hint === "unbound") {
    return `I'm in. Drop your travis.run/t/ link (or trip code) and I'll lock this chat to the trip.`;
  }
  if (hint === "bound") {
    const slug = ctx.tripSlug || "your-trip";
    return `Locked to ${dest}. Trip: https://travis.run/t/${slug}`;
  }
  if (hint === "trip_link" && ctx.tripSlug) {
    return `Here's the trip: https://travis.run/t/${ctx.tripSlug}`;
  }
  if (hint === "votes" && ctx.tripSlug) {
    return `Votes live here: https://travis.run/t/${ctx.tripSlug}?tab=votes`;
  }
  if (hint.startsWith("expense:")) {
    const note = hint.slice("expense:".length) || "that";
    return `Logged ${note} on the Tab. Nice.`;
  }
  if (hint === "help") {
    return `I can drop the trip link, the votes link, log "paid 120 dinner", or answer quick trip questions.`;
  }
  if (hint === "expense_need_trip") {
    return `Link the trip first (paste the /t/ link), then hit me with paid 120 dinner.`;
  }

  if (ctx.destination && /\b(where|destination)\b/i.test(ctx.userText)) {
    return `We're pointed at ${ctx.destination}.`;
  }
  if (ctx.startDate && /\b(when|dates?)\b/i.test(ctx.userText)) {
    const end = ctx.endDate ? ` to ${ctx.endDate}` : "";
    return `Dates on the board: ${ctx.startDate}${end}.`;
  }
  if (ctx.captainName && /\bcaptain\b/i.test(ctx.userText)) {
    return `${ctx.captainName} is Captain on this one.`;
  }
  if (ctx.tripSlug) {
    return `I'm on it for ${dest}. Need the link, votes, or a Tab expense?`;
  }
  return `I'm Travis. Paste your /t/ trip link and I'll stick with the crew.`;
}

/**
 * Generate a WhatsApp reply via voice-role models when Gateway is configured.
 * Always meters real Gateway / token cost (no fake flat numbers).
 */
export async function generateWhatsAppVoiceReply(
  ctx: WhatsAppVoiceContext,
): Promise<WhatsAppVoiceResult> {
  if (!isAiGatewayConfigured()) {
    const reply = humanizeTravisReply(localWhatsAppReply(ctx));
    return {
      reply,
      usedLlm: false,
      model: null,
      costMicrocents: 0,
      costCents: 0,
    };
  }

  const models = modelsForRole("voice");
  const timeouts = attemptTimeoutsForRole("voice");
  const prompt = JSON.stringify({
    channel: "whatsapp",
    trip: {
      slug: ctx.tripSlug,
      title: ctx.tripTitle,
      destination: ctx.destination,
      startDate: ctx.startDate,
      endDate: ctx.endDate,
      currency: ctx.currency,
      memberCount: ctx.memberCount,
      captainName: ctx.captainName,
    },
    hint: ctx.hint || null,
    recent: formatMemoryForPrompt(ctx.recent, 6),
    user: ctx.userText,
  });

  try {
    const text = await generateTravisText({
      system: WHATSAPP_VOICE_SYSTEM,
      prompt,
      tier: "fast",
      models: models.slice(0, 2),
      perModelTimeoutMs: timeouts.slice(0, 2),
      useGatewayFallbacks: false,
      maxOutputTokens: Math.min(256, maxOutputTokensForRole("voice")),
    });
    const reply = humanizeTravisReply(text.text || localWhatsAppReply(ctx));
    return {
      reply,
      usedLlm: true,
      model: text.model,
      costMicrocents: text.costMicrocents,
      costCents: microcentsToCostCents(text.costMicrocents),
    };
  } catch (err) {
    console.warn("[travis/whatsapp] voice failed, local fallback", err);
    const reply = humanizeTravisReply(localWhatsAppReply(ctx));
    const costMicrocents =
      err && typeof err === "object" && "costMicrocents" in err
        ? Number((err as { costMicrocents?: number }).costMicrocents) || 0
        : 0;
    return {
      reply,
      usedLlm: false,
      model: null,
      costMicrocents,
      costCents: microcentsToCostCents(costMicrocents),
    };
  }
}
