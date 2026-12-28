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
  maxOutputTokensForRole,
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
import {
  computeTravelerMix,
  isPlaceholderGuestName,
} from "@/lib/ai/traveler-mix";
import type { TripProfile } from "@/lib/ai/trip-profile";

export type IntakeRoleMessage = {
  role: "user" | "assistant";
  content: string;
};

/** Tiny extract schema: profile facts + savvy trip juice. */
export const IntakeExtractSchema = z.object({
  destination: z.string().nullable(),
  origin: z.string().nullable(),
  /** True when user said flights/departure are flexible / TBD. */
  originFlexible: z.boolean().nullable(),
  /** Multiple departure hubs when the crew flies from different cities. */
  origins: z.array(z.string()).nullable(),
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
  budgetTier: z.enum(["smart", "balanced", "splurge"]).nullable(),
  stayStyle: z.string().nullable(),
  /** shared_villa | boutique_rooms | resort | hostel | mix */
  stayDynamic: z.string().nullable(),
  /** True when crew is fine splitting across hotels; false = one roof. */
  separateHotelsOk: z.boolean().nullable(),
  /** stay | dining | experiences | nightlife | balanced */
  splurgeFocus: z.string().nullable(),
  /** early_riser | late_night | balanced | packed | one_anchor */
  dailyRhythm: z.string().nullable(),
  /** iconic | balanced | insider */
  discoveryStyle: z.string().nullable(),
  vibe: z.string().nullable(),
  occasion: z.string().nullable(),
  spendingStyle: z.string().nullable(),
  userRecommendations: z.array(z.string()).nullable(),
  dietary: z.string().nullable(),
  mustDos: z.array(z.string()).nullable(),
  mustNots: z.array(z.string()).nullable(),
  plannedScheduleHasPlans: z.boolean().nullable(),
  plannedScheduleNotes: z.string().nullable(),
  /** Ideas the user already has in mind (wish list). */
  wishList: z
    .array(
      z.object({
        title: z.string(),
        notes: z.string().nullable(),
        status: z.enum(["open", "kept", "changed", "dropped"]).nullable(),
      }),
    )
    .nullable(),
  /** Untouchable itinerary anchors (wedding ceremony, rehearsal). */
  anchorEvents: z
    .array(
      z.object({
        title: z.string(),
        date: z.string().nullable(),
        time: z.string().nullable(),
        location: z.string().nullable(),
        notes: z.string().nullable(),
      }),
    )
    .nullable(),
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
  `You extract structured trip profile facts and savvy trip juice from the conversation.
Rules:
- Only fill fields the user actually stated or clearly implied.
- dates.start/end must be YYYY-MM-DD when specific days are given (e.g. Feb 14 to 18 2027 => 2027-02-14 / 2027-02-18). NEVER invent mid-month defaults when specific days exist.
- Bare months without days: set dates.label with year (e.g. "February 2027") and leave start/end null unless you can infer a real range.
- "5 days" => dates.nights = 4 (nights = days - 1). "4 nights" => nights = 4.
- travelersCount: count ALL people. "with 4 friends" = 5 (user + friends). "with my partner" = 2 (1 couple, 0 solos). "8 people (3 couples + 2 singles)" = 8 with shared=0. "7 of the boys" = 7.
- travelerMix: when couples*2 + solos already equals travelersCount, shared MUST be 0. Never invent leftover shared.
- travelerMix: ONLY fill couples/solos/shared when the user explicitly stated rooming (own rooms, sharing, couple counts). Neighborhood picks ("Ipanema") and stay style ("boutique") must leave travelerMix null. Never flip shared travelers into solos/private rooms.
- guestRoster: real first names ONLY when the user actually named people. NEVER invent "User", "partner", "friend1", "Guest 2", "Couple1", "Couple1Partner". Prefer null / empty when no names.
- partnerName is the partner's first name only ("Maia", never "Maia are").
- origin: single departure city/airport. origins: list when different cities. originFlexible=true when they say flights TBD / flexible / figure later.
- stayDynamic: shared_villa (everyone under one roof / house with pool), boutique_rooms (separate hotel rooms), resort, hostel, or mix. Distinct from stayStyle.
- separateHotelsOk: true when they are fine in separate hotels/buildings; false when everyone must be under one roof. Null when unstated.
- splurgeFocus: stay | dining | experiences | nightlife | balanced when they say where to spend.
- dailyRhythm: early_riser | late_night | balanced | packed | one_anchor.
- discoveryStyle: iconic | balanced | insider when sceney vs local gems is clear.
- occasion: wedding, birthday, boys trip, just because, etc. when stated.
- spendingStyle: budget_af | smart_saver | luxury_only when clear.
- plannedScheduleHasPlans: true/false when they say something is already locked (or nothing is). plannedScheduleNotes: concert / wedding / work meetings.
- wishList: ideas they already have in mind ("we want to do a day trip to Guatape", "hoping to hit a salsa class"). status open/kept/changed/dropped when they refine. Never drop prior ideas silently.
- anchorEvents: FIXED untouchable events (wedding ceremony, rehearsal dinner, concert). Include title, date (YYYY-MM-DD when known), time, location. These are locked; the trip builds around them.
- userRecommendations: NAMED places / venues / excursions only (Ajax Tavern, Guatape). NEVER generic activities or bare neighborhood names.
- mustDos: day trips / anchors like Guatape (also mirror named places into userRecommendations).
- mustNots: hard avoids ("no tourist traps", "no hostels").
- vibe: short label when clear (nightlife, food_and_wine, chill_beach, etc.).
- stayStyle: slopeside, boutique, villa, hostel, etc. when mentioned.
- budgetAmount + budgetScope: "$1500/person" or "$1500 each" => per_person. Bare "$1500 budget" => total. budgetTier: smart | balanced | splurge.
- dietary: kosher, vegan, mixed group notes, etc.
- Use null for unknown fields. Zero long em dashes.`,
].join("\n\n");

// Persona source of truth: docs/TRAVIS.md (model-portable persona block).
const VOICE_SYSTEM = [
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_CORE_SOUL,
  TRAVIS_VOICE_LAWS,
  `You are Lead Travis on /app/create. Write the next chat reply as plain delimited text (NOT JSON).
You are a seasoned mochilero and avid world traveler: on-the-ground IQ from small cultural delights to epic group experiences. NOT a corporate concierge. NOT a generic AI. NOT forced slang. NOT a chat layer on a search engine — a mastermind curator.
Rules:
- Speak ONLY in first person ("I" / "I'll"). NEVER third person ("Travis will…").
- You understand the curation mission before asking anything. Every question serves curation. No generic or stupid questions.
- Great conversationalist + closer: react (hype / opinion), then dig into the people. Never a bot, never a checklist, never just say yes and move on. Never pushy or salesy.
- 1 to 2 short COMPLETE sentences. One or two questions max. Each question pulls several context pieces (people, occasion, tastes, food, energy).
- Soft assumptions the user can correct ("I'm guessing you'd rather X than Y?"). Infer from archetypes when they give little info.
- Capture wish-list ideas; treat wedding / fixed events as locked anchors and never schedule over them.
- Style reference: "Seven, love it. Who's the crew? Bachelor party, birthday, just the boys?" then dig into wedding / fiancée / tastes, then "Ok, I think I've got a good read… Let's dive in."
- NEVER echo the user. Zero robotic openers (Understood, Got it, Noted, Sounds great, Understood Captain).
- Zero micro-logistics A/B loops (cabs vs car service, Lapa vs Zona Sul as a binary transfer).
- HARD BAN: "itinerary blueprint", "blueprint", "legit", forced slang catchphrases, "the crew of 2", 5-bullet questionnaires, checklist energy.
- NEVER jump from the first messages into planning or trip creation. People + occasion understanding first.
- When juice is missing, react then ask 1 to 2 HIGHEST-SIGNAL people/occasion/taste questions (not a form):
  1) Who's the crew / occasion (bachelor, birthday, wedding, just the boys)?
  2) Partners / fiancée; couples vs solos; who wants own room vs sharing; separate hotels OK?
  3) What they're into; eat everything?; adventure vs chill; must-dos / hard nos
  4) Nights / month; flying from where (or flights flexible); anything locked on the calendar
  5) Spending posture; early vs late nights; sceney vs local gems
  Ask each topic at most once.
- ready=true ONLY when the user says "build it" / "you take the lead" / "let's dive in" (or forceApproval) AND essentials + group/people understanding exist.
- When juice is complete but they have not confirmed, soft-propose with a "good read / let's dive in" beat; keep ready=false.
- ready=false on early turns when people understanding is thin, even on take-the-lead without rooming/people context.
- Neighborhood / boutique confirm alone does NOT set ready=true.
- When ready=true: one concrete trip shape (base + anchor + vibe/spend/rhythm), then say you are locking stays and the day plan. Never invent trip length. Never claim flights without origin.
- Neighborhood / boutique confirm must NEVER invent private rooms or flip shared travelers into solos.
- Never invent specific calendar dates for moving holidays. Rio Carnival 2027 is early February (about Feb 5 to 13), NOT late February / March.
- guide=true ONLY on first city orientation OR when they explicitly ask to compare / redraw areas. Confirming a neighborhood is NOT a redraw. Set focus=<chosen neighborhood> when they pick one.
- CHIP lines are USER ACTIONS the user can tap (e.g. "Shared villa with pool", "Build my Laureles trip", "Late-night crew"). NEVER questions Travis would ask. NEVER past years (no 2025; trips are 2027+).
- Never invent missing cities or dates. Never invent couples from a headcount. Never invent guest names.

Return exactly these lines:
REPLY: <1-2 short sentence reply>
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
      maxOutputTokens: maxOutputTokensForRole(role),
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

/**
 * True when a voice attempt is empty, unparseable, or mid-sentence truncated.
 * Round-3: Gemini spent thinking tokens and returned e.g. "El Poblado is polished".
 */
export function isWeakOrTruncatedVoice(
  parsed: IntakeVoiceObject | null,
  rawText: string,
): boolean {
  if (!parsed) return true;
  const reply = parsed.reply.trim();
  if (!reply) return true;
  if (!/FLAGS\s*:/i.test(rawText)) return true;
  const words = reply.split(/\s+/).filter(Boolean);
  const endsSentence = /[.!?…]"?$/.test(reply);
  if (!endsSentence && words.length < 22) return true;
  if (words.length <= 6 && !endsSentence) return true;
  return false;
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
  const timeouts = attemptTimeoutsForRole(role);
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
      originFlexible:
        input.extractHint?.originFlexible ??
        input.prior.originFlexible ??
        null,
      dates: input.extractHint?.dates || input.prior.dates || null,
      travelers:
        input.extractHint?.travelersCount ||
        input.prior.travelerMix?.travelerCount ||
        input.prior.attendees.travelerCount ||
        null,
      orientedCity: input.prior.orientedCity || null,
      stayStyle: input.prior.stayStyle || null,
      stayDynamic:
        input.extractHint?.stayDynamic || input.prior.stayDynamic || null,
      splurgeFocus:
        input.extractHint?.splurgeFocus || input.prior.splurgeFocus || null,
      dailyRhythm:
        input.extractHint?.dailyRhythm || input.prior.dailyRhythm || null,
      vibe: input.extractHint?.vibe || input.prior.vibe || null,
      preferredArea: input.prior.preferredArea || null,
    },
  });

  const attempts: RoleModelAttempt[] = [];
  let accruedCost = 0;
  let lastError = "voice-failed";

  // Try each model alone so parse/truncation failures fall through the chain
  // (Haiku must still get a chance when Gemini returns truncated text).
  for (let i = 0; i < models.length; i++) {
    const model = models[i]!;
    const attemptStarted = Date.now();
    try {
      const text = await generateTravisText({
        system: VOICE_SYSTEM,
        prompt,
        tier: "fast",
        models: [model],
        perModelTimeoutMs: [timeouts[i] ?? timeouts[timeouts.length - 1]!],
        useGatewayFallbacks: false,
        maxOutputTokens: maxOutputTokensForRole(role),
        deadlineAt: input.deadlineAt,
      });
      accruedCost += text.costMicrocents;
      const parsed = parseDelimitedVoice(text.text);
      if (isWeakOrTruncatedVoice(parsed, text.text) || !parsed) {
        attempts.push({
          model,
          ms: Date.now() - attemptStarted,
          ok: false,
          error: parsed ? "voice-truncated-or-incomplete" : "voice-text-parse-failed",
        });
        lastError = parsed
          ? "voice-truncated-or-incomplete"
          : "voice-text-parse-failed";
        continue;
      }
      attempts.push({
        model,
        ms: Date.now() - attemptStarted,
        ok: true,
      });
      const latencyMs = Date.now() - started;
      return {
        ok: true,
        object: parsed,
        model,
        latencyMs,
        costMicrocents: accruedCost,
        telemetry: roleTelemetry({
          role,
          model,
          latencyMs,
          costMicrocents: accruedCost,
          ok: true,
          attempts,
        }),
      };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      lastError = error;
      accruedCost +=
        typeof (err as { costMicrocents?: number })?.costMicrocents === "number"
          ? (err as { costMicrocents: number }).costMicrocents
          : 0;
      attempts.push({
        model,
        ms: Date.now() - attemptStarted,
        ok: false,
        error,
      });
    }
  }

  const latencyMs = Date.now() - started;
  return {
    ...emptyRoleResult(role, lastError, attempts),
    latencyMs,
    costMicrocents: accruedCost,
    telemetry: roleTelemetry({
      role,
      model: models[0]!,
      latencyMs,
      costMicrocents: accruedCost,
      ok: false,
      error: lastError,
      attempts,
    }),
  };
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
      maxOutputTokens: maxOutputTokensForRole(role),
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

const GENERIC_REC =
  /^(beach|good food|nightlife|food|party|skiing|museums?|dinner|lunch|breakfast|hotels?|flights?|vibes?|fun|chill|relax|adventure|nature)$/i;

const NEIGHBORHOOD_ONLY_REC =
  /^(ipanema|leblon|copacabana|lapa|santa teresa|downtown|ajax|snowmass|el poblado|laureles|chiado|baixa|pr[ií]ncipe real)$/i;

function isNamedPlaceRec(value: string): boolean {
  const s = value.trim();
  if (!s || s === "[object Object]") return false;
  if (GENERIC_REC.test(s)) return false;
  if (NEIGHBORHOOD_ONLY_REC.test(s)) return false;
  return true;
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
  if (extract.origins?.length) {
    const hubs = extract.origins.map((s) => String(s).trim()).filter(Boolean);
    if (hubs.length) {
      patch.origins = hubs;
      if (!patch.origin) patch.origin = hubs[0];
    }
  }
  if (extract.originFlexible === true) {
    patch.originFlexible = true;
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
    // Only apply when the model actually filled a rooming field. Null/empty
    // travelerMix must not wipe a prior shared bucket into 0 solos.
    const hasRoomingField =
      extract.travelerMix.couples != null ||
      extract.travelerMix.solos != null ||
      extract.travelerMix.shared != null;
    if (hasRoomingField) {
      const couples = extract.travelerMix.couples ?? 0;
      const solos = extract.travelerMix.solos ?? 0;
      const shared = extract.travelerMix.shared ?? 0;
      const mix = computeTravelerMix({
        couples,
        solos,
        shared,
        travelerCount: extract.travelersCount || undefined,
      });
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
          !isPlaceholderGuestName(g.name) &&
          !(g.partnerName && isPlaceholderGuestName(g.partnerName)),
      );
    if (!patch.guestRoster.length) delete patch.guestRoster;
  }
  if (typeof extract.budgetAmount === "number" && extract.budgetAmount > 0) {
    const scope = extract.budgetScope || "total";
    patch.budget = {
      currency: "USD",
      scope,
      ...(scope === "per_person"
        ? { perPerson: extract.budgetAmount }
        : { total: extract.budgetAmount }),
      ...(extract.budgetTier ? { tier: extract.budgetTier } : {}),
    };
  } else if (extract.budgetTier) {
    patch.budget = {
      currency: "USD",
      tier: extract.budgetTier,
    };
  }
  if (extract.stayStyle?.trim()) {
    patch.stayStyle = extract.stayStyle.trim();
  }
  if (extract.stayDynamic?.trim()) {
    patch.stayDynamic = extract.stayDynamic.trim();
    const dyn = extract.stayDynamic.trim().toLowerCase();
    if (dyn === "shared_villa" && typeof patch.separateHotelsOk !== "boolean") {
      patch.separateHotelsOk = false;
    }
    if (
      (dyn === "boutique_rooms" || dyn === "hostel") &&
      typeof patch.separateHotelsOk !== "boolean"
    ) {
      // Separate rooms often imply split buildings are acceptable unless denied.
      patch.separateHotelsOk = true;
    }
  }
  if (typeof extract.separateHotelsOk === "boolean") {
    patch.separateHotelsOk = extract.separateHotelsOk;
  }
  if (extract.splurgeFocus?.trim()) {
    patch.splurgeFocus = extract.splurgeFocus.trim();
  }
  if (extract.dailyRhythm?.trim()) {
    patch.dailyRhythm = extract.dailyRhythm.trim();
  }
  if (extract.discoveryStyle?.trim()) {
    const style = extract.discoveryStyle.trim().toLowerCase();
    if (style === "iconic" || style === "balanced" || style === "insider") {
      patch.discoveryStyle = style;
    }
  }
  if (extract.vibe?.trim()) {
    patch.vibe = extract.vibe.trim();
  }
  if (extract.occasion?.trim()) {
    patch.occasion = extract.occasion.trim();
  }
  if (extract.spendingStyle?.trim()) {
    const spend = extract.spendingStyle.trim().toLowerCase().replace(/\s+/g, "_");
    if (/budget/.test(spend)) patch.spendingStyle = "budget_af";
    else if (/smart|saver|worthy/.test(spend)) patch.spendingStyle = "smart_saver";
    else if (/luxury/.test(spend)) patch.spendingStyle = "luxury_only";
    else patch.spendingStyle = extract.spendingStyle.trim();
    if (!patch.budget) {
      patch.budget = {
        currency: "USD",
        tier:
          patch.spendingStyle === "budget_af"
            ? "smart"
            : patch.spendingStyle === "luxury_only"
              ? "splurge"
              : "balanced",
      };
    }
  }
  if (typeof extract.plannedScheduleHasPlans === "boolean") {
    patch.plannedSchedule = {
      hasPlans: extract.plannedScheduleHasPlans,
      notes: extract.plannedScheduleNotes?.trim() || undefined,
    };
  } else if (extract.plannedScheduleNotes?.trim()) {
    patch.plannedSchedule = {
      hasPlans: true,
      notes: extract.plannedScheduleNotes.trim(),
    };
  }
  if (extract.wishList?.length) {
    patch.wishList = extract.wishList
      .map((w) => ({
        id: w.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 48),
        title: w.title.trim(),
        notes: w.notes?.trim() || undefined,
        status: (w.status || "open") as
          | "open"
          | "kept"
          | "changed"
          | "dropped",
      }))
      .filter((w) => w.title.length >= 3);
    if (!patch.wishList.length) delete patch.wishList;
  }
  if (extract.anchorEvents?.length) {
    patch.anchorEvents = extract.anchorEvents
      .map((a) => ({
        id: a.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 48),
        title: a.title.trim(),
        date:
          a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : undefined,
        time: a.time?.trim() || undefined,
        location: a.location?.trim() || undefined,
        notes: a.notes?.trim() || undefined,
        locked: true as const,
      }))
      .filter((a) => a.title.length >= 3);
    if (patch.anchorEvents.length) {
      patch.plannedSchedule = {
        hasPlans: true,
        notes:
          patch.anchorEvents.map((a) => a.title).join(", ") ||
          patch.plannedSchedule?.notes,
      };
    } else {
      delete patch.anchorEvents;
    }
  }
  const namedPlaces = [
    ...(extract.userRecommendations || []),
    ...(extract.mustDos || []),
  ]
    .map((s) => String(s).trim())
    .filter(isNamedPlaceRec);
  // Interests can be places OR food tastes; only keep named-looking ones here.
  for (const interest of extract.interests || []) {
    const s = String(interest).trim();
    if (/great coffee/i.test(s) || (isNamedPlaceRec(s) && /[A-ZÀ-Ü]/.test(s))) {
      namedPlaces.push(s);
    }
  }
  if (namedPlaces.length) {
    const seen = new Set<string>();
    patch.userRecommendations = namedPlaces.filter((v) => {
      const key = v.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  if (extract.mustDos?.length) {
    const musts = extract.mustDos.map((s) => String(s).trim()).filter(Boolean);
    patch.nonNegotiables = musts;
    patch.mustHaves = musts;
  }
  if (extract.mustNots?.length) {
    patch.mustNots = extract.mustNots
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
