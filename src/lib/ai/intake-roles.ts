/**
 * Small, focused parallel role calls for intake-chat.
 * extract + voice run together; shaping only when areaGuide is needed.
 * Zero long em dashes.
 */

import { z } from "zod";
import {
  generateStructured,
  generateTravisText,
  type IntelligenceTier,
  type ModelAttemptFailure,
} from "@/lib/ai/gateway";
import {
  attemptTimeoutsForRole,
  modelsForRole,
  roleTelemetry,
  type RoleModelAttempt,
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
import { stripEmDashes } from "@/lib/ai/text-sanitize";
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
      nights: z.number().int().positive().nullable(),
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
  budgetAmount: z.number().nullable(),
  budgetScope: z.enum(["per_person", "total"]).nullable(),
  stayStyle: z.string().nullable(),
  vibe: z.string().nullable(),
  userRecommendations: z.array(z.string()).nullable(),
  dietary: z.string().nullable(),
  mustDos: z.array(z.string()).nullable(),
  interests: z.array(z.string()).nullable(),
});

export type IntakeExtractObject = z.infer<typeof IntakeExtractSchema>;

/** Tiny voice schema (parsed from delimited plain text). */
export type IntakeVoiceObject = {
  reply: string;
  suggestions: string[];
  readyToBuild: boolean;
  showAreaGuide: boolean;
  areaFocus: string | null;
};

export type RoleCallResult<T> = {
  ok: boolean;
  object: T | null;
  model: string;
  latencyMs: number;
  costMicrocents: number;
  error?: string;
  telemetry: RoleTelemetry;
};

function toRoleAttempts(
  attempts: ModelAttemptFailure[] | undefined,
): RoleModelAttempt[] {
  if (!attempts?.length) return [];
  return attempts.map((a) => ({
    model: a.model,
    ms: a.ms ?? 0,
    ok: Boolean(a.ok),
    error: a.ok ? undefined : a.error || undefined,
  }));
}

function emptyRoleResult<T>(
  role: TravisModelRole,
  error: string,
  attempts?: RoleModelAttempt[],
): RoleCallResult<T> {
  return {
    ok: false,
    object: null,
    model: modelsForRole(role)[0]!,
    latencyMs: 0,
    costMicrocents: 0,
    error,
    telemetry: roleTelemetry({
      role,
      model: modelsForRole(role)[0]!,
      latencyMs: 0,
      costMicrocents: 0,
      ok: false,
      error,
      attempts,
    }),
  };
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
- "5 days" => dates.nights = 4 (nights = days - 1). "4 nights" => nights = 4.
- travelersCount: count ALL people. "with 4 friends" = 5 (user + friends). "1 couple, 1 solo, 5 shared" = 8. "7 of the boys" = 7.
- guestRoster: real first names only. NEVER invent "User", "partner", "friend", "guest".
- partnerName is the partner's first name only ("Maia", never "Maia are").
- userRecommendations / interests: place names AND food/drink interests like "great coffee". Never objects.
- mustDos: day trips / anchors like Guatape.
- vibe: short label when clear (nightlife, food_and_wine, chill_beach, etc.).
- stayStyle: slopeside, boutique, villa, hostel, etc. when mentioned.
- budgetAmount + budgetScope: "$1500/person" or "$1500 each" => per_person. Bare "$1500 budget" => total.
- Use null for unknown fields. Zero long em dashes.`,
].join("\n\n");

const VOICE_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_CORE_SOUL,
  TRAVIS_VOICE_LAWS,
  `You are Lead Travis on /app/create. Write the next chat reply as plain delimited text (NOT JSON).
Rules:
- 2 to 3 crisp sentences. Natural, sharp, warm, confident. Your own words.
- Zero long em dashes. Prefer commas or short sentences instead.
- Zero robotic openers (Understood, Got it, Noted, Sounds great).
- Zero micro-logistics (cabs vs car service, Lapa vs Zona Sul as a binary).
- HARD BAN: "itinerary blueprint", "blueprint", "legit", forced slang catchphrases.
- Origin / departure city is NEVER a close blocker. Do NOT ask "where are you flying from?" more than once, and never stall closing on it.
- Once destination + rough timing + crew/vibe exist (by Turn 2, hard-cap Turn 3), TAKE THE LEAD, propose a concrete plan, and close.
- ready=true when closing (user confirms an area / vibe, or says build / take the lead, or essentials exist on Turn 2+).
- When origin is still TBD on close, say you are locking stays and the day plan, and will add flights once they drop a departure city. Never claim flights are pulling yet.
- When ready=true, NEVER say you are dropping a neighborhood guide / map, and NEVER invent a trip length (no "4-day" unless the user stated days/nights).
- Never invent specific calendar dates for moving holidays. Rio Carnival 2027 is early February (about Feb 5 to 13), NOT late February / March. Prefer "early February Carnival window" unless you have verified dates.
- guide=true ONLY on first city orientation OR when they explicitly ask to compare / redraw areas ("show me how the areas work", "closer to nightlife", "what about Santa Teresa?"). Confirming a neighborhood ("Ipanema sounds right") is NOT a redraw.
- CHIP lines must be contextual to THIS turn (neighborhood names, "You take the lead", "Build my trip", date tweaks). Never always return the same three static chips.
- Never invent missing cities or dates. Never invent couples from a headcount.

Return exactly these lines:
REPLY: <2-3 sentence reply>
CHIP1: <chip>
CHIP2: <chip>
CHIP3: <chip>
FLAGS: ready=<true|false>; guide=<true|false>; focus=<neighborhood or ->`,
].join("\n\n");

const SHAPING_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_TRUTHFULNESS_RULES,
  `You generate a neighborhood Area Guide for ANY city in the world.
Return city, overview (1 to 2 short sentences), and 3 to 4 real neighborhoods with:
- name, lat, lng (real coordinates), vibe, bestFor, stayStyle, photoQuery
- vibe / bestFor / stayStyle: complete punchy 6 to 10 word descriptions. Never truncated mid-phrase.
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
          couples: input.prior.attendees.couples,
        },
      }),
      tier: "structured" as IntelligenceTier,
      models,
      perModelTimeoutMs: attemptTimeoutsForRole(role),
      useGatewayFallbacks: false,
      deadlineAt: input.deadlineAt,
    });
    const latencyMs = Date.now() - started;
    const attempts = toRoleAttempts(result.attempts);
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
        attempts,
      }),
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const error = err instanceof Error ? err.message : String(err);
    const attempts = toRoleAttempts(
      (err as { attempts?: ModelAttemptFailure[] })?.attempts,
    );
    return {
      ...emptyRoleResult(role, error, attempts),
      latencyMs,
      costMicrocents:
        typeof (err as { costMicrocents?: number })?.costMicrocents === "number"
          ? (err as { costMicrocents: number }).costMicrocents
          : 0,
      telemetry: roleTelemetry({
        role,
        model: models[0]!,
        latencyMs,
        costMicrocents:
          typeof (err as { costMicrocents?: number })?.costMicrocents ===
          "number"
            ? (err as { costMicrocents: number }).costMicrocents
            : 0,
        ok: false,
        error,
        attempts,
      }),
    };
  }
}

/** Run lead voice reply via plain generateText (no JSON schema overhead). */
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
      orientedCity: input.prior.orientedCity || null,
      stayStyle: input.prior.stayStyle || null,
    },
  });

  try {
    const text = await generateTravisText({
      system: VOICE_SYSTEM,
      prompt,
      tier: "fast",
      models,
      perModelTimeoutMs: attemptTimeoutsForRole(role),
      useGatewayFallbacks: false,
      maxOutputTokens: 280,
      deadlineAt: input.deadlineAt,
    });
    const parsed = parseDelimitedVoice(text.text);
    const latencyMs = Date.now() - started;
    const attempts = toRoleAttempts(text.attempts);
    if (!parsed) {
      return {
        ...emptyRoleResult(role, "voice-text-parse-failed", attempts),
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
          attempts,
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
        attempts,
      }),
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const error = err instanceof Error ? err.message : String(err);
    const attempts = toRoleAttempts(
      (err as { attempts?: ModelAttemptFailure[] })?.attempts,
    );
    return {
      ...emptyRoleResult(role, error, attempts),
      latencyMs,
      costMicrocents:
        typeof (err as { costMicrocents?: number })?.costMicrocents === "number"
          ? (err as { costMicrocents: number }).costMicrocents
          : 0,
      telemetry: roleTelemetry({
        role,
        model: models[0]!,
        latencyMs,
        costMicrocents:
          typeof (err as { costMicrocents?: number })?.costMicrocents ===
          "number"
            ? (err as { costMicrocents: number }).costMicrocents
            : 0,
        ok: false,
        error,
        attempts,
      }),
    };
  }
}

export function parseDelimitedVoice(text: string): IntakeVoiceObject | null {
  const reply =
    text.match(/^REPLY:\s*(.+)$/im)?.[1]?.trim() ||
    text.match(/REPLY:\s*([\s\S]+?)(?=\nCHIP1:|\nFLAGS:|$)/i)?.[1]?.trim();
  if (!reply) return null;
  const chips = [1, 2, 3]
    .map((n) =>
      text.match(new RegExp(`^CHIP${n}:\\s*(.+)$`, "im"))?.[1]?.trim(),
    )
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
    suggestions: chips.slice(0, 3).map(stripEmDashes),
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
      models,
      perModelTimeoutMs: attemptTimeoutsForRole(role),
      useGatewayFallbacks: false,
      deadlineAt: input.deadlineAt,
    });
    const latencyMs = Date.now() - started;
    const attempts = toRoleAttempts(result.attempts);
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
        attempts,
      }),
    };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const error = err instanceof Error ? err.message : String(err);
    const attempts = toRoleAttempts(
      (err as { attempts?: ModelAttemptFailure[] })?.attempts,
    );
    return {
      ...emptyRoleResult(role, error, attempts),
      latencyMs,
      costMicrocents:
        typeof (err as { costMicrocents?: number })?.costMicrocents === "number"
          ? (err as { costMicrocents: number }).costMicrocents
          : 0,
      telemetry: roleTelemetry({
        role,
        model: models[0]!,
        latencyMs,
        costMicrocents:
          typeof (err as { costMicrocents?: number })?.costMicrocents ===
          "number"
            ? (err as { costMicrocents: number }).costMicrocents
            : 0,
        ok: false,
        error,
        attempts,
      }),
    };
  }
}

const PLACEHOLDER_GUEST =
  /^(user|partner|friend|guest|traveler|traveller|someone|person)$/i;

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
      nights: typeof d.nights === "number" ? d.nights : undefined,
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
    patch.guestRoster = extract.guestRoster
      .map((g) => ({
        id: g.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, ""),
        name: g.name.trim(),
        travelerType: g.travelerType,
        partnerName: g.partnerName?.trim() || undefined,
      }))
      .filter(
        (g) =>
          g.name &&
          !PLACEHOLDER_GUEST.test(g.name) &&
          !(g.partnerName && PLACEHOLDER_GUEST.test(g.partnerName)),
      );
  }
  if (typeof extract.budgetAmount === "number" && extract.budgetAmount > 0) {
    const scope = extract.budgetScope || "total";
    patch.budget = {
      currency: "USD",
      scope,
      ...(scope === "per_person"
        ? { perPerson: extract.budgetAmount }
        : { total: extract.budgetAmount }),
    };
  }
  if (extract.stayStyle?.trim()) {
    patch.stayStyle = extract.stayStyle.trim();
  }
  if (extract.vibe?.trim()) {
    patch.vibe = extract.vibe.trim();
  }
  const recs = [
    ...(extract.userRecommendations || []),
    ...(extract.interests || []),
  ]
    .map((s) => String(s).trim())
    .filter((s) => s && s !== "[object Object]");
  if (recs.length) patch.userRecommendations = recs;
  if (extract.mustDos?.length) {
    patch.nonNegotiables = extract.mustDos
      .map((s) => String(s).trim())
      .filter(Boolean);
  }
  if (extract.interests?.length) {
    patch.activities = extract.interests.map((s) => String(s).trim()).filter(Boolean);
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
