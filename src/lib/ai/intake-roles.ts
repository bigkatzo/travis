/**
 * Small, focused parallel role calls for intake-chat.
 * extract + voice run together; shaping only when showAreaGuide is true.
 * Zero long em dashes.
 */

import { z } from "zod";
import {
  generateStructured,
  generateTravisText,
  type IntelligenceTier,
} from "@/lib/ai/gateway";
import {
  modelsForRole,
  roleTelemetry,
  timeoutForRole,
  type RoleTelemetry,
  type TravisModelRole,
} from "@/lib/ai/model-router";
import {
  AreaGuideSchema,
  type AreaGuide,
} from "@/lib/ai/area-guide";
import {
  TRAVIS_VOICE_LAWS,
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_CORE_SOUL,
  TRAVIS_TRUTHFULNESS_RULES,
} from "@/lib/ai/prompts";
import { computeTravelerMix } from "@/lib/ai/traveler-mix";
import type { TripProfile } from "@/lib/ai/trip-profile";

export type IntakeRoleMessage = {
  role: "user" | "assistant";
  content: string;
};

/** Tiny extract schema: profile facts only. */
export const IntakeExtractSchema = z.object({
  destination: z.string().nullable(),
  origin: z.string().nullable(),
  dates: z
    .object({
      start: z.string().nullable(),
      end: z.string().nullable(),
      label: z.string().nullable(),
    })
    .nullable(),
  travelersCount: z.number().int().positive().nullable(),
  travelerMix: z
    .object({
      couples: z.number().int().min(0).nullable(),
      solos: z.number().int().min(0).nullable(),
      shared: z.number().int().min(0).nullable(),
    })
    .nullable(),
  guestRoster: z
    .array(
      z.object({
        name: z.string(),
        travelerType: z.enum(["solo", "shared", "couple"]),
        partnerName: z.string().nullable(),
      }),
    )
    .nullable(),
  budgetPerPerson: z.number().nullable(),
  stayStyle: z.string().nullable(),
  userRecommendations: z.array(z.string()).nullable(),
  dietary: z.string().nullable(),
  mustDos: z.array(z.string()).nullable(),
});

export type IntakeExtractObject = z.infer<typeof IntakeExtractSchema>;

/** Tiny voice schema: reply + chips + close flags. */
export const IntakeVoiceSchema = z.object({
  reply: z.string().min(1).max(600),
  suggestions: z.array(z.string().min(1).max(48)).min(1).max(3),
  readyToBuild: z.boolean(),
  showAreaGuide: z.boolean(),
  areaFocus: z.string().nullable(),
});

export type IntakeVoiceObject = z.infer<typeof IntakeVoiceSchema>;

export type RoleCallResult<T> = {
  ok: boolean;
  object: T | null;
  model: string;
  latencyMs: number;
  costMicrocents: number;
  error?: string;
  telemetry: RoleTelemetry;
};

function emptyRoleResult<T>(
  role: TravisModelRole,
  error: string,
): RoleCallResult<T> {
  return {
    ok: false,
    object: null,
    model: modelsForRole(role)[0],
    latencyMs: 0,
    costMicrocents: 0,
    error,
    telemetry: roleTelemetry({
      role,
      model: modelsForRole(role)[0],
      latencyMs: 0,
      costMicrocents: 0,
      ok: false,
      error,
    }),
  };
}

function stripEmDashes(text: string): string {
  return text.replace(/\u2014/g, "-").replace(/\s{2,}/g, " ").trim();
}

function conversationBlob(messages: IntakeRoleMessage[]): string {
  return messages
    .map((m) => `${m.role === "user" ? "User" : "Travis"}: ${m.content}`)
    .join("\n");
}

const EXTRACT_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_TRUTHFULNESS_RULES,
  `You extract structured trip profile facts from the conversation.
Rules:
- Only fill fields the user actually stated or clearly implied.
- dates.start/end must be YYYY-MM-DD when specific days are given (e.g. Feb 14 to 18 2027 => 2027-02-14 / 2027-02-18). NEVER invent mid-month defaults when specific days exist.
- Bare months without days: set dates.label with year (e.g. "February 2027") and leave start/end null unless you can infer a real range.
- travelersCount: count ALL people. "1 couple, 1 solo, 5 shared" = 8. "7 of the boys" = 7.
- guestRoster: clean names only ("Maia", never "Maia are"). partnerName is the partner's first name only.
- userRecommendations: string[] of place names only (Ajax Tavern, Guatape). Never objects.
- mustDos: day trips / anchors like Guatape.
- dietary: short free text when mentioned.
- stayStyle: slopeside, boutique, villa, hostel, etc. when mentioned.
- budgetPerPerson: number only (1500 for $1500/person).
- Use null for unknown fields. Zero long em dashes.`,
].join("\n\n");

const VOICE_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_CORE_SOUL,
  TRAVIS_VOICE_LAWS,
  `You are Lead Travis on /app/create. Write the next chat reply.
Rules:
- 2 to 3 crisp sentences. Natural, sharp, confident. Your own words.
- Zero long em dashes. Zero robotic openers (Understood, Got it, Noted, Sounds great).
- Zero micro-logistics (cabs vs car service, Lapa vs Zona Sul as a binary).
- Proactive cultural / seasonal insight when it helps (Carnival window, ski season, etc.).
- Take the lead and close in 2 to 3 turns once destination + rough dates + group vibe exist.
- readyToBuild true when closing. When origin is still TBD, do NOT claim you are pulling flights; say you are locking stays and the itinerary blueprint and will add flights once they drop a departure city.
- showAreaGuide true on first city orientation OR when they refine areas ("closer to nightlife", "what about Santa Teresa?").
- areaFocus: optional neighborhood hint when refining.
- suggestions: exactly 3 short chips. Prefer "You take the lead", "Build my trip", plus one refine option once essentials exist.
- Never invent missing cities or dates. Never invent couples from a headcount.`,
].join("\n\n");

const SHAPING_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_TRUTHFULNESS_RULES,
  `You generate a neighborhood Area Guide for ANY city in the world.
Return city, overview (1 to 2 short sentences), and 3 to 4 real neighborhoods with:
- name, lat, lng (real coordinates), vibe, bestFor, stayStyle, photoQuery
- whatsappPollOptions: short labels matching the areas
When the user asks to refine (closer to nightlife, quieter, what about X?), UPDATE neighborhoods / overview / center toward that request.
Zero long em dashes. No invented fake neighborhoods.`,
].join("\n\n");

/** Run cheap structured profile extraction. */
export async function runExtractRole(input: {
  messages: IntakeRoleMessage[];
  prior: TripProfile;
  deadlineAt?: number;
}): Promise<RoleCallResult<IntakeExtractObject>> {
  const role: TravisModelRole = "extract";
  const models = modelsForRole(role);
  const started = Date.now();
  try {
    const result = await generateStructured({
      schema: IntakeExtractSchema,
      system: EXTRACT_SYSTEM,
      prompt: JSON.stringify({
        conversation: conversationBlob(input.messages),
        priorProfileSummary: {
          destination: input.prior.destination,
          origin: input.prior.origin,
          dates: input.prior.dates,
          travelers:
            input.prior.travelerMix?.travelerCount ||
            input.prior.attendees.travelerCount,
        },
      }),
      tier: "structured" as IntelligenceTier,
      models: [...models],
      timeoutMs: timeoutForRole(role),
      deadlineAt: input.deadlineAt,
    });
    const latencyMs = Date.now() - started;
    const cost =
      result.costMicrocents +
      sumAttemptCosts(result.attempts as { costMicrocents?: number }[]);
    return {
      ok: true,
      object: result.object,
      model: result.model,
      latencyMs,
      costMicrocents: cost,
      telemetry: roleTelemetry({
        role,
        model: result.model,
        latencyMs,
        costMicrocents: cost,
        ok: true,
      }),
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const error = err instanceof Error ? err.message : String(err);
    return {
      ...emptyRoleResult(role, error),
      latencyMs,
      telemetry: roleTelemetry({
        role,
        model: models[0],
        latencyMs,
        costMicrocents: 0,
        ok: false,
        error,
      }),
    };
  }
}

/** Run lead voice reply (tiny schema; delimited text fallback). */
export async function runVoiceRole(input: {
  messages: IntakeRoleMessage[];
  prior: TripProfile;
  extractHint?: IntakeExtractObject | null;
  deadlineAt?: number;
}): Promise<RoleCallResult<IntakeVoiceObject>> {
  const role: TravisModelRole = "voice";
  const models = modelsForRole(role);
  const started = Date.now();
  const prompt = JSON.stringify({
    conversation: conversationBlob(input.messages),
    known: {
      destination:
        input.extractHint?.destination ||
        input.prior.destination ||
        input.prior.destinations[0] ||
        null,
      origin: input.extractHint?.origin || input.prior.origin || null,
      dates: input.extractHint?.dates || input.prior.dates || null,
      travelers:
        input.extractHint?.travelersCount ||
        input.prior.travelerMix?.travelerCount ||
        input.prior.attendees.travelerCount ||
        null,
    },
  });

  try {
    const result = await generateStructured({
      schema: IntakeVoiceSchema,
      system: VOICE_SYSTEM,
      prompt,
      tier: "fast" as IntelligenceTier,
      models: [...models],
      timeoutMs: timeoutForRole(role),
      deadlineAt: input.deadlineAt,
    });
    const latencyMs = Date.now() - started;
    const object: IntakeVoiceObject = {
      ...result.object,
      reply: stripEmDashes(result.object.reply),
      suggestions: result.object.suggestions.slice(0, 3).map(stripEmDashes),
    };
    return {
      ok: true,
      object,
      model: result.model,
      latencyMs,
      costMicrocents: result.costMicrocents,
      telemetry: roleTelemetry({
        role,
        model: result.model,
        latencyMs,
        costMicrocents: result.costMicrocents,
        ok: true,
      }),
    };
  } catch {
    // Lightweight delimited-text fallback if structured voice fails.
    try {
      const text = await generateTravisText({
        system: [
          VOICE_SYSTEM,
          "Return exactly 5 lines:",
          "REPLY: <your 2-3 sentence reply>",
          "CHIP1: <chip>",
          "CHIP2: <chip>",
          "CHIP3: <chip>",
          "FLAGS: ready=<true|false>; guide=<true|false>; focus=<neighborhood or ->",
        ].join("\n"),
        prompt,
        tier: "fast",
        models: [...models],
        timeoutMs: Math.min(timeoutForRole(role), 8_000),
        deadlineAt: input.deadlineAt,
      });
      const parsed = parseDelimitedVoice(text.text);
      const latencyMs = Date.now() - started;
      if (!parsed) {
        return {
          ...emptyRoleResult(role, "voice-text-parse-failed"),
          model: text.model,
          latencyMs,
          costMicrocents: text.costMicrocents,
          telemetry: roleTelemetry({
            role,
            model: text.model,
            latencyMs,
            costMicrocents: text.costMicrocents,
            ok: false,
            error: "voice-text-parse-failed",
          }),
        };
      }
      return {
        ok: true,
        object: parsed,
        model: text.model,
        latencyMs,
        costMicrocents: text.costMicrocents,
        telemetry: roleTelemetry({
          role,
          model: text.model,
          latencyMs,
          costMicrocents: text.costMicrocents,
          ok: true,
        }),
      };
    } catch (err) {
      const latencyMs = Date.now() - started;
      const error = err instanceof Error ? err.message : String(err);
      return {
        ...emptyRoleResult(role, error),
        latencyMs,
        telemetry: roleTelemetry({
          role,
          model: models[0],
          latencyMs,
          costMicrocents: 0,
          ok: false,
          error,
        }),
      };
    }
  }
}

function parseDelimitedVoice(text: string): IntakeVoiceObject | null {
  const reply = text.match(/^REPLY:\s*(.+)$/im)?.[1]?.trim();
  if (!reply) return null;
  const chips = [1, 2, 3]
    .map((n) => text.match(new RegExp(`^CHIP${n}:\\s*(.+)$`, "im"))?.[1]?.trim())
    .filter((c): c is string => Boolean(c));
  const flags = text.match(/^FLAGS:\s*(.+)$/im)?.[1] || "";
  const ready = /ready\s*=\s*true/i.test(flags);
  const guide = /guide\s*=\s*true/i.test(flags);
  const focusRaw = flags.match(/focus\s*=\s*([^;]+)/i)?.[1]?.trim();
  const areaFocus =
    focusRaw && focusRaw !== "-" && focusRaw.toLowerCase() !== "null"
      ? focusRaw
      : null;
  return {
    reply: stripEmDashes(reply),
    suggestions: (chips.length ? chips : ["You take the lead", "Build my trip", "Open to ideas"]).slice(0, 3),
    readyToBuild: ready,
    showAreaGuide: guide,
    areaFocus,
  };
}

/** Run area-guide shaping for any city (only when showAreaGuide). */
export async function runShapingRole(input: {
  destination: string;
  userText: string;
  areaFocus?: string | null;
  priorGuide?: AreaGuide | null;
  deadlineAt?: number;
}): Promise<RoleCallResult<AreaGuide>> {
  const role: TravisModelRole = "shaping";
  const models = modelsForRole(role);
  const started = Date.now();
  try {
    const result = await generateStructured({
      schema: AreaGuideSchema,
      system: SHAPING_SYSTEM,
      prompt: JSON.stringify({
        city: input.destination,
        userRequest: input.userText,
        areaFocus: input.areaFocus || null,
        priorGuide: input.priorGuide
          ? {
              city: input.priorGuide.city,
              overview: input.priorGuide.overview,
              areas: input.priorGuide.areas.map((a) => a.name),
            }
          : null,
      }),
      tier: "structured" as IntelligenceTier,
      models: [...models],
      timeoutMs: timeoutForRole(role),
      deadlineAt: input.deadlineAt,
    });
    const latencyMs = Date.now() - started;
    return {
      ok: true,
      object: result.object,
      model: result.model,
      latencyMs,
      costMicrocents: result.costMicrocents,
      telemetry: roleTelemetry({
        role,
        model: result.model,
        latencyMs,
        costMicrocents: result.costMicrocents,
        ok: true,
      }),
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const error = err instanceof Error ? err.message : String(err);
    return {
      ...emptyRoleResult(role, error),
      latencyMs,
      telemetry: roleTelemetry({
        role,
        model: models[0],
        latencyMs,
        costMicrocents: 0,
        ok: false,
        error,
      }),
    };
  }
}

function sumAttemptCosts(
  attempts: { costMicrocents?: number }[] | undefined,
): number {
  if (!attempts?.length) return 0;
  return attempts.reduce((sum, a) => sum + (a.costMicrocents || 0), 0);
}

/** Convert extract object into a Partial TripProfile patch. */
export function extractObjectToPatch(
  extract: IntakeExtractObject,
): Partial<TripProfile> {
  const patch: Partial<TripProfile> = {};
  if (extract.destination?.trim()) {
    patch.destination = extract.destination.trim();
    patch.destinations = [extract.destination.trim()];
    patch.destinationOpen = false;
  }
  if (extract.origin?.trim()) {
    patch.origin = extract.origin.trim();
    patch.origins = [extract.origin.trim()];
  }
  if (extract.dates) {
    const d = extract.dates;
    patch.dates = {
      start: d.start || undefined,
      end: d.end || undefined,
      label: d.label || undefined,
    };
  }
  if (extract.travelersCount && extract.travelersCount > 0) {
    patch.attendees = {
      travelerCount: extract.travelersCount,
      childrenAges: [],
    };
  }
  if (extract.travelerMix) {
    const couples = extract.travelerMix.couples ?? 0;
    const solos = extract.travelerMix.solos ?? 0;
    const shared = extract.travelerMix.shared ?? 0;
    const mix = computeTravelerMix({ couples, solos, shared });
    if (extract.travelersCount && extract.travelersCount > mix.travelerCount) {
      // Prefer explicit headcount when it exceeds mix math (edge cases).
      mix.travelerCount = extract.travelersCount;
    }
    patch.travelerMix = mix;
    patch.attendees = {
      ...(patch.attendees || { childrenAges: [] }),
      couples: mix.couples,
      solos: mix.solos,
      shared: mix.shared,
      travelerCount: mix.travelerCount,
      childrenAges: patch.attendees?.childrenAges || [],
    };
  }
  if (extract.guestRoster?.length) {
    patch.guestRoster = extract.guestRoster.map((g) => ({
      id: g.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
      name: g.name.trim(),
      travelerType: g.travelerType,
      partnerName: g.partnerName?.trim() || undefined,
    }));
  }
  if (typeof extract.budgetPerPerson === "number" && extract.budgetPerPerson > 0) {
    patch.budget = {
      perPerson: extract.budgetPerPerson,
      currency: "USD",
    };
  }
  if (extract.stayStyle?.trim()) {
    patch.stayStyle = extract.stayStyle.trim();
  }
  if (extract.userRecommendations?.length) {
    patch.userRecommendations = extract.userRecommendations
      .map((s) => String(s).trim())
      .filter((s) => s && s !== "[object Object]");
  }
  if (extract.mustDos?.length) {
    patch.nonNegotiables = extract.mustDos
      .map((s) => String(s).trim())
      .filter(Boolean);
  }
  if (extract.dietary?.trim()) {
    patch.dietary = {
      notes: extract.dietary.trim(),
      profiles: [],
      mixedGroup: false,
    };
  }
  return patch;
}
