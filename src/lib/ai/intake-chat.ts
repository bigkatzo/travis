/**
 * Conversational brain-picking intake for /app/create.
 * Builds a TripProfile across turns, sparks ideas mid-chat, and gates
 * readyForApproval until search fields + user alignment are present.
 */

import { asksAboutGroup } from "@/lib/ai/trip-group";
import {
  areaDiscussion,
  mentionsCity,
  parseAreaGuide,
  enrichAreaGuide,
  resolveAreaGuideForTurn,
  signalsAreaGuideRefine,
  type AreaGuideWithPhotos,
} from "@/lib/ai/area-guide";
import {
  closerSuggestionChips,
  countUserTurns,
  enforceFirstPersonVoice,
  extractPreferredAreaFromText,
  isPlausiblePreferredArea,
  userStatedTripSpan,
  hasCloserEssentials,
  hasEnoughCuratedJuice,
  hasGroupDynamics,
  looksLikeAhaSynthesis,
  looksLikeGroupSynthesis,
  isBadSuggestionChip,
  isBuildSuggestionChip,
  missingCoreJuice,
  prioritizeJuiceAsks,
  shouldForceClose,
  shouldSoftPropose,
  signalsNeighborhoodOrStayConfirm,
  signalsTakeTheLead,
  unaskedMissingCoreJuice,
  type CoreJuiceKey,
  type IntakeChatMessageLike,
} from "@/lib/ai/intake-closer";
import {
  assistantOffersBuild,
  userDeclinesBuild,
  signalsBuildOfferConfirm,
  userSignalsExplicitBuild,
} from "@/lib/ai/intake-closer";
import {
  chipMentionsSkipped,
  nextSkippedCategories,
  nextEngagementState,
  stripSkippedCategoryAsks,
} from "@/lib/ai/intake-categories";
import { captureSharedPreferences } from "@/lib/ai/trip-group";
import { detectFlightType, nextFlightIntent } from "@/lib/ai/flight-intent";
import { alignEventCityDates, pendingAreaCities, properCityName, sameCityKey, syncMultiCity, tripStartForEvent } from "@/lib/ai/multi-city";
import { humanizeTravisReply } from "@/lib/ai/humanize-reply";
import {
  buildIntakeChatSystemPrompt,
} from "@/lib/ai/prompts";
import {
  generateStructured,
  generateTravisText,
  isAiGatewayConfigured,
  resolveTierModels,
  sanitizeErrorMessage,
  type IntelligenceTier,
} from "@/lib/ai/gateway";
import {
  modelsForRole,
  type RoleTelemetry,
} from "@/lib/ai/model-router";
import {
  extractObjectToPatch,
  runExtractRole,
  runShapingRole,
  runVoiceRole,
} from "@/lib/ai/intake-roles";
import { stripEmDashes } from "@/lib/ai/text-sanitize";
import { resolveSharedLinks } from "@/lib/ai/intake-links";
import { researchForTurn } from "@/lib/browse/research";
import { currentDate } from "@/lib/ai/current-date";
import { adjustProposedDates } from "@/lib/ai/date-proposal";
import { mergeAnchorEvents } from "@/lib/ai/trip-profile";
import { isPlausibleOrigin, refersToCurrentLocation } from "@/lib/geo/request-origin-hint";
import {
  buildTasteSlice,
  detectTripArchetype,
  type DietaryProfile,
  type DiscoveryStyle,
  type TripArchetype,
} from "@/lib/ai/taste-engine";
import {
  computeTravelerMix,
  extractGuestRosterFromText,
  inferTravelerMixFromText,
  isPlaceholderGuestName,
  roomingProbeChips,
  roomingProbeMessage,
  type GuestRosterEntry,
  type TravelerMix,
  type TravelerType,
} from "@/lib/ai/traveler-mix";
import {
  ensureFutureDateRange,
  ensureYearOnMonthLabel,
  resolveFuzzyMonthRange,
  syncDateLabelToRange,
} from "@/lib/ai/trip-planner";
import { extractAnchorsAndWishesFromText } from "@/lib/ai/itinerary-anchors";
import {
  buildTripBrief,
  createEmptyTripProfile,
  extractUserRecommendations,
  isSearchReady,
  mergeTripProfile,
  missingSearchFields,
  userSignalsApproval,
  type TripBrief,
  type TripProfile,
} from "@/lib/ai/trip-profile";
import { z } from "zod";

export { extractUserRecommendations };

/** Drop invented nights/end and pronoun "areas" the traveler never chose. */
export function sanitizeLiveIntakeProfile(
  profile: TripProfile,
  messages: IntakeChatMessageLike[],
  prior?: TripProfile,
): TripProfile {
  let next = profile;
  if (next.preferredArea && !isPlausiblePreferredArea(next.preferredArea)) {
    next = { ...next, preferredArea: "" };
  }
  const userDates = messages
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n");
  const mentionedDays = new Set<number>();
  for (const match of userDates.matchAll(
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/gi,
  )) {
    mentionedDays.add(Number(match[1]));
  }
  for (const match of userDates.matchAll(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/gi,
  )) {
    mentionedDays.add(Number(match[1]));
  }
  for (const match of userDates.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi)) {
    mentionedDays.add(Number(match[1]));
  }
  for (const match of userDates.matchAll(/\bthe\s+(\d{1,2})\b/gi)) {
    mentionedDays.add(Number(match[1]));
  }
  const startDay = next.dates.start ? Number(next.dates.start.slice(8, 10)) : NaN;
  if (
    mentionedDays.size > 0 &&
    Number.isFinite(startDay) &&
    !mentionedDays.has(startDay)
  ) {
    const priorDay = prior?.dates.start
      ? Number(prior.dates.start.slice(8, 10))
      : NaN;
    const priorStartOk =
      Boolean(prior?.dates.start) &&
      Number.isFinite(priorDay) &&
      mentionedDays.has(priorDay);
    next = {
      ...next,
      dates: {
        ...next.dates,
        start: priorStartOk ? prior?.dates.start : undefined,
      },
    };
  }
  if (
    !userStatedTripSpan(messages) &&
    (next.dates.nights || (next.dates.start && next.dates.end))
  ) {
    next = {
      ...next,
      dates: {
        ...next.dates,
        end: undefined,
        nights: undefined,
      },
    };
  }
  return next;
}

/**
 * NS-4: never paste brochure overview into chat. Cap to one short reaction
 * (about 1 sentence / ~140 chars) so Travis voice stays 1–2 short sentences.
 */
export function capAreaGuideOverview(
  overview: string | null | undefined,
  city?: string,
): string {
  const raw = stripEmDashes(String(overview || "").replace(/\s+/g, " ").trim());
  if (!raw) {
    return city ? `${city} has a few strong bases` : "A few strong bases stand out";
  }
  const firstSentence = raw.split(/(?<=[.!?])\s+/)[0] || raw;
  let capped =
    firstSentence.length > 140
      ? `${firstSentence.slice(0, 137).replace(/\s+\S*$/, "")}...`
      : firstSentence;
  capped = capped.replace(/\s*[.!?]*$/, "");
  // Keep the city name in the reaction when overview prose omits it.
  if (city && !new RegExp(city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(capped)) {
    capped = `${city}: ${capped}`;
  }
  return capped;
}

/**
 * Prefer still-missing people/group keys even if already asked once.
 * Then never-asked juice; then any remaining missing juice.
 */
function prioritizeAskableJuice(
  profile: TripProfile,
  messages: IntakeChatMessageLike[],
): CoreJuiceKey[] {
  const missing = missingCoreJuice(profile, messages);
  const critical = missing.filter((k) =>
    (
      [
        "travelers",
        "occasion",
        "group_dynamics",
        "stay_dynamic",
      ] as CoreJuiceKey[]
    ).includes(k),
  );
  if (critical.length) return prioritizeJuiceAsks(critical, 2);
  const unasked = unaskedMissingCoreJuice(profile, messages);
  if (unasked.length) return prioritizeJuiceAsks(unasked, 2);
  return prioritizeJuiceAsks(missing, 2);
}

export type IntakeChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type IntakeChatRequest = {
  messages: IntakeChatMessage[];
  profile?: TripProfile;
  /** Force the approval card even without an explicit GOT IT signal. */
  forceApproval?: boolean;
  /** Best-effort departure city from request geo (one-tap confirm). */
  originHintCity?: string | null;
  originHintCountryCode?: string | null;
};

export type IntakeChatResponse = {
  assistantMessage: string;
  profile: TripProfile;
  profilePatch: Partial<TripProfile>;
  missingFields: string[];
  readyForApproval: boolean;
  /** Alias / hard-close flag that triggers trip-building handoff. */
  readyToBuild: boolean;
  tripBrief: TripBrief | null;
  suggestions: string[];
  /** Suggested flying-from city from geo (chip only; never forced). */
  originHintCity?: string | null;
  /** Inline neighborhood orientation card (once per city). */
  areaGuide: AreaGuideWithPhotos | null;
  meta: {
    usedLlm: boolean;
    model: string;
    tier: IntelligenceTier | null;
    /** null when structured LLM succeeded; concise reason when falling back. */
    fallbackReason: string | null;
    /** End-to-end LLM latency for this turn in ms (0 for local-heuristic). */
    latencyMs: number;
    /** Real AI spend for this turn in microcents (0 for local-heuristic). */
    costMicrocents: number;
    /** Per-role benchmark: model, latency, cost. */
    modelsUsed?: RoleTelemetry[];
  };
};

/** Concise production diagnostic line for successful intake LLM turns. */
export function logIntakeSuccess(meta: {
  model: string;
  latencyMs: number;
  fallbackReason: string | null;
}): void {
  console.info("[intake-chat]", {
    model: meta.model,
    latencyMs: meta.latencyMs,
    fallbackReason: meta.fallbackReason,
  });
}

/**
 * Wall-clock budget so intake-chat always returns HTTP 200 before Vercel's
 * 60s maxDuration. Cap attempts at 2 models so Claude Sonnet + Haiku never
 * walks a long tier chain into a 504.
 */
export const TOTAL_LLM_BUDGET_MS = 36_000;
/** Per structured attempt (clamped to remaining wall-clock budget). */
export const STRUCTURED_ATTEMPT_TIMEOUT_MS = 16_000;
/** Per text-fallback attempt (clamped to remaining wall-clock budget). */
export const TEXT_FALLBACK_TIMEOUT_MS = 10_000;
/** At most two Gateway models for intake structured / text chains. */
export const INTAKE_MODEL_LIMIT = 2;

/**
 * Preferred models for legacy helpers / tests. Live intake uses model-router
 * roles (extract / voice / shaping) via runParallelIntakeRoles.
 */
export const INTAKE_STRUCTURED_PREFERRED = modelsForRole("extract");

export const INTAKE_TEXT_PREFERRED = modelsForRole("voice");

/** Pick at most `limit` models: preferred first, then fill from the tier chain. */
export function pickIntakeModels(
  preferred: readonly string[],
  available: string[],
  limit: number = INTAKE_MODEL_LIMIT,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of preferred) {
    if (out.length >= limit) break;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  for (const id of available) {
    if (out.length >= limit) break;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Remaining wall-clock budget for LLM attempts. */
export function remainingLlmBudgetMs(
  startedAt: number,
  budgetMs: number = TOTAL_LLM_BUDGET_MS,
): number {
  return Math.max(0, budgetMs - (Date.now() - startedAt));
}

/** Clamp a per-attempt timeout to the remaining wall-clock budget. */
export function clampAttemptTimeoutMs(
  capMs: number,
  remainingMs: number,
): number {
  return Math.max(0, Math.min(capMs, remainingMs));
}

const DateFlexEnum = z.enum([
  "strict",
  "plus_minus_1",
  "plus_minus_2",
  "plus_minus_3",
  "open",
]);

/**
 * Strict-JSON-Schema-compatible intake object.
 * Prefer `.nullable()` over `.optional()` / `.default()` so OpenAI structured
 * output and Gateway providers accept the schema (same spirit as plan-from-chat).
 */
const IntakeAttendeesLlmSchema = z.object({
  travelerCount: z.number().int().positive().nullable(),
  couples: z.number().int().min(0).nullable(),
  solos: z.number().int().min(0).nullable(),
  adults: z.number().int().positive().nullable(),
  childrenAges: z.array(z.number().int()).nullable(),
  notes: z.string().nullable(),
});

const IntakeDatesLlmSchema = z.object({
  start: z.string().nullable(),
  end: z.string().nullable(),
  label: z.string().nullable(),
  nights: z.number().int().positive().nullable(),
  flexibility: DateFlexEnum.nullable(),
});

const IntakeBudgetLlmSchema = z.object({
  tier: z.string().nullable(),
  perPerson: z.number().nullable(),
  currency: z.string().nullable(),
});

const TripArchetypeSchema = z.enum([
  "bachelor_bachelorette",
  "honeymoon_romance",
  "solo",
  "friends_weekend",
  "friends_couples",
  "ski",
  "adventure",
  "party_nightlife",
  "family",
  "food_culture",
]);

const DietaryProfileSchema = z.enum([
  "omnivore",
  "vegan",
  "vegetarian",
  "pescatarian",
  "kosher",
  "halal",
  "gluten_free",
  "mixed_group",
]);

const IntakeDietaryLlmSchema = z.object({
  profiles: z.array(DietaryProfileSchema).nullable(),
  mixedGroup: z.boolean().nullable(),
  notes: z.string().nullable(),
});

const IntakeProfilePatchLlmSchema = z.object({
  purpose: z.string().nullable(),
  vibe: z.string().nullable(),
  archetype: TripArchetypeSchema.nullable(),
  dietary: IntakeDietaryLlmSchema.nullable(),
  discoveryStyle: z.enum(["iconic", "balanced", "insider"]).nullable(),
  activities: z.array(z.string()).nullable(),
  audience: z.string().nullable(),
  attendees: IntakeAttendeesLlmSchema.nullable(),
  origin: z.string().nullable(),
  origins: z.array(z.string()).nullable(),
  destination: z.string().nullable(),
  destinations: z.array(z.string()).nullable(),
  destinationOpen: z.boolean().nullable(),
  dates: IntakeDatesLlmSchema.nullable(),
  budget: IntakeBudgetLlmSchema.nullable(),
  stayStyle: z.string().nullable(),
  nonNegotiables: z.array(z.string()).nullable(),
  userRecommendations: z.array(z.string()).nullable(),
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
        notes: z.string().nullable(),
        dietary: z.string().nullable(),
      }),
    )
    .nullable(),
  needsRoomingProbe: z.boolean().nullable(),
  title: z.string().nullable(),
});

const AreaGuideLlmSchema = z
  .object({
    city: z.string(),
    overview: z.string(),
    areas: z
      .array(
        z.object({
          name: z.string(),
          lat: z.number(),
          lng: z.number(),
          vibe: z.string(),
          bestFor: z.string(),
          stayStyle: z.string().nullable(),
          photoQuery: z.string(),
        }),
      )
      .nullable(),
    whatsappPollOptions: z.array(z.string()).nullable(),
  })
  .nullable();

export const IntakeLlmSchema = z.object({
  assistantMessage: z.string().min(1),
  profilePatch: IntakeProfilePatchLlmSchema,
  suggestions: z.array(z.string()),
  readyForApproval: z.boolean(),
  areaGuide: AreaGuideLlmSchema,
});

export type IntakeLlmObject = z.infer<typeof IntakeLlmSchema>;

const KNOWN_DESTINATIONS = [
  "Tulum",
  "Cancun",
  "Ibiza",
  "Kyoto",
  "Bali",
  "Cartagena",
  "Miami",
  "Aspen",
  "Medellin",
  "Medellín",
  "Cabo",
  "Mykonos",
  "Amalfi",
  "Lisbon",
  "Lisboa",
  "Madrid",
  "Barcelona",
  "Paris",
  "Tokyo",
  "Rio de Janeiro",
  "Rio",
  "Mexico City",
  "New York",
  "London",
  "Tel Aviv",
  "Chamonix",
  "Niseko",
  "Santorini",
  "Positano",
  "Split",
  "Dubrovnik",
  "Phuket",
  "Chiang Mai",
  "Seoul",
  "Cape Town",
  "Marrakech",
  "Reykjavik",
  "Reykjavík",
  "Porto",
  "Prague",
  "Berlin",
  "Amsterdam",
  "Rome",
  "Florence",
  "Venice",
  "Hawaii",
  "Maui",
  "Honolulu",
] as const;

const SKIP_PLACE =
  /^(We|I|You|They|Want|Need|Family|Trip|Bachelor|Friends|Wedding|Somewhere|Europe|Plan|The|Our|A|An)$/i;

function lastUserMessage(messages: IntakeChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]!.role === "user") return messages[i]!.content;
  }
  return "";
}

const MONTH_TO_INDEX: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

/**
 * Parse explicit day ranges like "Feb 14 to 18 2027" / "February 14-18, 2027".
 * Returns null for bare months so fuzzy mid-month can still apply.
 */
export function parseNaturalMonthDayRange(
  text: string,
  today: string,
): { start: string; end: string; label: string } | null {
  const months =
    "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec";
  // "Feb 14 to 18 2027", plus a repeated or second month: "May 26 to May 31, 2027", "May 30 to June 2".
  const re = new RegExp(
    "\\b(" + months + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\s*(?:to|-|–|through)\\s*(?:(" + months + ")\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b",
    "i",
  );
  const match = text.match(re);
  if (!match) return null;
  const monthKey = match[1]!.toLowerCase();
  const monthIndex = MONTH_TO_INDEX[monthKey];
  const endMonthKey = match[4] ? match[4].toLowerCase() : null;
  const endMonthIndex = endMonthKey ? MONTH_TO_INDEX[endMonthKey] : monthIndex;
  if (monthIndex == null || endMonthIndex == null) return null;
  const dayStart = Number(match[2]);
  const dayEnd = Number(match[5]);
  if (
    !Number.isFinite(dayStart) ||
    !Number.isFinite(dayEnd) ||
    dayStart < 1 ||
    dayStart > 31 ||
    dayEnd < 1 ||
    dayEnd > 31
  ) {
    return null;
  }
  const year =
    match[6] ||
    match[3] ||
    resolveFuzzyMonthRange(match[1]!, { today })?.start.slice(0, 4) ||
    today.slice(0, 4);
  const y = Number(year);
  const pad = (n: number) => String(n).padStart(2, "0");
  const start = `${y}-${pad(monthIndex + 1)}-${pad(dayStart)}`;
  let endMonth = endMonthIndex;
  let endYear = y;
  if (endMonthKey) {
    // Explicit second month, e.g. "May 30 to June 2" or "December 28 to January 3".
    if (endMonth < monthIndex) endYear = y + 1;
  } else if (dayEnd < dayStart) {
    // Cross-month rare case: bump end month.
    endMonth = monthIndex === 11 ? 0 : monthIndex + 1;
    endYear = monthIndex === 11 ? y + 1 : y;
  }
  let end = `${endYear}-${pad(endMonth + 1)}-${pad(dayEnd)}`;
  const guarded = ensureFutureDateRange(start, end, today);
  const monthLabel = monthKey[0]!.toUpperCase() + monthKey.slice(1);
  return {
    start: guarded.start,
    end: guarded.end,
    label: `${monthLabel} ${guarded.start.slice(0, 4)}`,
  };
}

/** A single explicit day: "March 18", "18th of March", "18 March 2027". */
export function parseNaturalSingleDay(text: string, today: string): string | null {
  const months =
    "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec";
  const a = text.match(new RegExp("\\b(" + months + ")\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b", "i"));
  const b = a ? null : text.match(new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(" + months + ")(?:,?\\s*(20\\d{2}))?\\b", "i"));
  const monthKey = (a?.[1] || b?.[2] || "").toLowerCase();
  const day = Number(a?.[2] || b?.[1]);
  const monthIndex = MONTH_TO_INDEX[monthKey];
  if (monthIndex == null || !(day >= 1 && day <= 31)) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const explicitYear = a?.[3] || b?.[3];
  let year = Number(explicitYear || today.slice(0, 4));
  let iso = `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
  if (!explicitYear && iso < today) {
    year += 1;
    iso = `${year}-${pad(monthIndex + 1)}-${pad(day)}`;
  }
  return iso;
}

/** Coerce recommendation values to clean strings (never "[object Object]"). */
export function normalizeRecommendationList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    if (typeof raw === "string" && raw.trim() && raw !== "[object Object]") {
      return [raw.trim()];
    }
    return [];
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const t = item.trim();
      if (t && t !== "[object Object]") out.push(t);
      continue;
    }
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      const name =
        (typeof rec.name === "string" && rec.name.trim()) ||
        (typeof rec.place === "string" && rec.place.trim()) ||
        (typeof rec.title === "string" && rec.title.trim()) ||
        (typeof rec.label === "string" && rec.label.trim()) ||
        "";
      if (name && name !== "[object Object]") out.push(name);
    }
  }
  return out;
}

/** Strip trailing grammar junk from guest names ("Maia are" -> "Maia"). */
export function cleanGuestName(name: string): string {
  return name
    .trim()
    .replace(/\s+(?:are|is|and|with|wants?|needs?)$/i, "")
    .replace(/[.,!;:]+$/g, "")
    .trim();
}

/** Drop null / empty nested objects so LLM nulls never overwrite prior profile fields. */
export function normalizeNullableProfilePatch(
  raw: unknown,
): Partial<TripProfile> {
  if (!raw || typeof raw !== "object") return {};
  const src = raw as Record<string, unknown>;
  const patch: Partial<TripProfile> = {};

  const takeString = (key: keyof TripProfile) => {
    const value = src[key as string];
    if (typeof value === "string" && value.trim()) {
      (patch as Record<string, unknown>)[key] = value.trim();
    }
  };
  const takeStringArray = (key: keyof TripProfile) => {
    const value = src[key as string];
    if (Array.isArray(value)) {
      const cleaned = value
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim());
      if (cleaned.length) (patch as Record<string, unknown>)[key] = cleaned;
    }
  };
  const takeBoolean = (key: keyof TripProfile) => {
    const value = src[key as string];
    if (typeof value === "boolean") {
      (patch as Record<string, unknown>)[key] = value;
    }
  };

  takeString("purpose");
  takeString("vibe");
  takeString("audience");
  takeString("origin");
  takeString("destination");
  takeString("stayStyle");
  takeString("title");
  takeString("orientedCity");
  takeString("preferredArea");
  takeStringArray("activities");
  takeStringArray("origins");
  takeStringArray("destinations");
  takeStringArray("nonNegotiables");
  takeStringArray("userRecommendations");
  takeBoolean("destinationOpen");
  takeBoolean("needsRoomingProbe");

  if (src.travelerMix && typeof src.travelerMix === "object") {
    const m = src.travelerMix as Record<string, unknown>;
    const couples = typeof m.couples === "number" ? m.couples : 0;
    const solos = typeof m.solos === "number" ? m.solos : 0;
    const shared = typeof m.shared === "number" ? m.shared : 0;
    patch.travelerMix = computeTravelerMix({ couples, solos, shared });
  }
  if (Array.isArray(src.guestRoster)) {
    const roster: GuestRosterEntry[] = [];
    for (const raw of src.guestRoster) {
      if (!raw || typeof raw !== "object") continue;
      const g = raw as Record<string, unknown>;
      if (typeof g.name !== "string" || !g.name.trim()) continue;
      const travelerType = String(g.travelerType || "shared");
      if (!["solo", "shared", "couple"].includes(travelerType)) continue;
      roster.push({
        id:
          typeof g.id === "string"
            ? g.id
            : `guest:${g.name.toLowerCase().replace(/\s+/g, "-")}`,
        name: g.name.trim(),
        travelerType: travelerType as TravelerType,
        partnerName:
          typeof g.partnerName === "string" ? g.partnerName : undefined,
        notes: typeof g.notes === "string" ? g.notes : undefined,
        dietary: typeof g.dietary === "string" ? g.dietary : undefined,
      });
    }
    if (roster.length) patch.guestRoster = roster;
  }

  if (
    typeof src.archetype === "string" &&
    TripArchetypeSchema.safeParse(src.archetype).success
  ) {
    patch.archetype = src.archetype as TripArchetype;
  }
  if (
    typeof src.discoveryStyle === "string" &&
    ["iconic", "balanced", "insider"].includes(src.discoveryStyle)
  ) {
    patch.discoveryStyle = src.discoveryStyle as DiscoveryStyle;
  }
  if (src.dietary && typeof src.dietary === "object") {
    const d = src.dietary as Record<string, unknown>;
    const profiles = Array.isArray(d.profiles)
      ? d.profiles.filter(
          (p): p is DietaryProfile =>
            typeof p === "string" && DietaryProfileSchema.safeParse(p).success,
        )
      : [];
    if (profiles.length || typeof d.mixedGroup === "boolean" || typeof d.notes === "string") {
      patch.dietary = {
        profiles,
        mixedGroup: Boolean(d.mixedGroup),
        notes: typeof d.notes === "string" ? d.notes.trim() || undefined : undefined,
      };
    }
  }

  if (src.attendees && typeof src.attendees === "object") {
    const a = src.attendees as Record<string, unknown>;
    const attendees: TripProfile["attendees"] = { childrenAges: [] };
    let touched = false;
    if (typeof a.travelerCount === "number") {
      attendees.travelerCount = a.travelerCount;
      touched = true;
    }
    if (typeof a.couples === "number") {
      attendees.couples = a.couples;
      touched = true;
    }
    if (typeof a.solos === "number") {
      attendees.solos = a.solos;
      touched = true;
    }
    if (typeof a.adults === "number") {
      attendees.adults = a.adults;
      touched = true;
    }
    if (Array.isArray(a.childrenAges)) {
      attendees.childrenAges = a.childrenAges.filter(
        (n): n is number => typeof n === "number",
      );
      touched = true;
    }
    if (typeof a.notes === "string" && a.notes.trim()) {
      attendees.notes = a.notes.trim();
      touched = true;
    }
    if (touched) patch.attendees = attendees;
  }

  if (src.dates && typeof src.dates === "object") {
    const d = src.dates as Record<string, unknown>;
    const dates: TripProfile["dates"] = {};
    let touched = false;
    if (typeof d.start === "string" && d.start.trim()) {
      dates.start = d.start.trim();
      touched = true;
    }
    if (typeof d.end === "string" && d.end.trim()) {
      dates.end = d.end.trim();
      touched = true;
    }
    if (typeof d.label === "string" && d.label.trim()) {
      dates.label = d.label.trim();
      touched = true;
    }
    if (typeof d.nights === "number") {
      dates.nights = d.nights;
      touched = true;
    }
    if (
      typeof d.flexibility === "string" &&
      DateFlexEnum.safeParse(d.flexibility).success
    ) {
      dates.flexibility = d.flexibility as TripProfile["dates"]["flexibility"];
      touched = true;
    }
    if (touched) {
      if (dates.start && dates.end) {
        const guarded = ensureFutureDateRange(dates.start, dates.end);
        dates.start = guarded.start;
        dates.end = guarded.end;
        dates.label = syncDateLabelToRange(dates.label, guarded.start);
      } else if (dates.start) {
        const guarded = ensureFutureDateRange(dates.start, dates.start);
        dates.start = guarded.start;
        dates.label = syncDateLabelToRange(dates.label, guarded.start);
      }
      patch.dates = dates;
    }
  }

  if (src.budget && typeof src.budget === "object") {
    const b = src.budget as Record<string, unknown>;
    const budget: NonNullable<TripProfile["budget"]> = {};
    let touched = false;
    if (typeof b.tier === "string" && b.tier.trim()) {
      budget.tier = b.tier.trim();
      touched = true;
    }
    if (typeof b.perPerson === "number") {
      budget.perPerson = b.perPerson;
      touched = true;
    } else if (b.perPerson === null) {
      // Explicit null is fine to leave unset; do not wipe prior.
    }
    if (typeof b.currency === "string" && b.currency.trim()) {
      budget.currency = b.currency.trim().toUpperCase();
      touched = true;
    }
    if (touched) patch.budget = budget;
  }

  return patch;
}

/** Parse IntakeLlmSchema-shaped JSON, tolerating partial / nullable fields. */
export function parseIntakeLlmObject(raw: unknown): IntakeLlmObject {
  const base =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const patchRaw =
    base.profilePatch && typeof base.profilePatch === "object"
      ? (base.profilePatch as Record<string, unknown>)
      : {};

  const nullableString = (v: unknown) =>
    typeof v === "string" ? v : v === null || v === undefined ? null : String(v);
  const nullableStringArray = (v: unknown) => {
    if (v === null || v === undefined) return null;
    const normalized = normalizeRecommendationList(v);
    return normalized.length ? normalized : Array.isArray(v) ? [] : null;
  };
  const nullableNumber = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v)
      ? v
      : v === null || v === undefined
        ? null
        : null;
  const nullableBoolean = (v: unknown) =>
    typeof v === "boolean" ? v : v === null || v === undefined ? null : null;

  const attendeesRaw =
    patchRaw.attendees && typeof patchRaw.attendees === "object"
      ? (patchRaw.attendees as Record<string, unknown>)
      : null;
  const datesRaw =
    patchRaw.dates && typeof patchRaw.dates === "object"
      ? (patchRaw.dates as Record<string, unknown>)
      : null;
  const budgetRaw =
    patchRaw.budget && typeof patchRaw.budget === "object"
      ? (patchRaw.budget as Record<string, unknown>)
      : null;
  const dietaryRaw =
    patchRaw.dietary && typeof patchRaw.dietary === "object"
      ? (patchRaw.dietary as Record<string, unknown>)
      : null;

  const normalized = {
    assistantMessage:
      typeof base.assistantMessage === "string" && base.assistantMessage.trim()
        ? base.assistantMessage.trim()
        : "What else should I lock in for this trip?",
    profilePatch: {
      purpose: nullableString(patchRaw.purpose),
      vibe: nullableString(patchRaw.vibe),
      archetype: TripArchetypeSchema.safeParse(patchRaw.archetype).success
        ? (patchRaw.archetype as TripArchetype)
        : null,
      dietary: dietaryRaw
        ? {
            profiles: Array.isArray(dietaryRaw.profiles)
              ? dietaryRaw.profiles.filter(
                  (p): p is DietaryProfile =>
                    typeof p === "string" &&
                    DietaryProfileSchema.safeParse(p).success,
                )
              : null,
            mixedGroup: nullableBoolean(dietaryRaw.mixedGroup),
            notes: nullableString(dietaryRaw.notes),
          }
        : null,
      discoveryStyle:
        typeof patchRaw.discoveryStyle === "string" &&
        ["iconic", "balanced", "insider"].includes(patchRaw.discoveryStyle)
          ? (patchRaw.discoveryStyle as "iconic" | "balanced" | "insider")
          : null,
      activities: nullableStringArray(patchRaw.activities),
      audience: nullableString(patchRaw.audience),
      attendees: attendeesRaw
        ? {
            travelerCount: nullableNumber(attendeesRaw.travelerCount),
            couples: nullableNumber(attendeesRaw.couples),
            solos: nullableNumber(attendeesRaw.solos),
            adults: nullableNumber(attendeesRaw.adults),
            childrenAges: Array.isArray(attendeesRaw.childrenAges)
              ? attendeesRaw.childrenAges.filter(
                  (n): n is number => typeof n === "number",
                )
              : null,
            notes: nullableString(attendeesRaw.notes),
          }
        : null,
      origin: nullableString(patchRaw.origin),
      origins: nullableStringArray(patchRaw.origins),
      destination: nullableString(patchRaw.destination),
      destinations: nullableStringArray(patchRaw.destinations),
      destinationOpen: nullableBoolean(patchRaw.destinationOpen),
      dates: datesRaw
        ? {
            start: nullableString(datesRaw.start),
            end: nullableString(datesRaw.end),
            label: nullableString(datesRaw.label),
            nights: nullableNumber(datesRaw.nights),
            flexibility: DateFlexEnum.safeParse(datesRaw.flexibility).success
              ? (datesRaw.flexibility as z.infer<typeof DateFlexEnum>)
              : null,
          }
        : null,
      budget: budgetRaw
        ? {
            tier: nullableString(budgetRaw.tier),
            perPerson:
              typeof budgetRaw.perPerson === "number"
                ? budgetRaw.perPerson
                : budgetRaw.perPerson === null
                  ? null
                  : null,
            currency: nullableString(budgetRaw.currency),
          }
        : null,
      stayStyle: nullableString(patchRaw.stayStyle),
      nonNegotiables: nullableStringArray(patchRaw.nonNegotiables),
      userRecommendations: nullableStringArray(patchRaw.userRecommendations),
      travelerMix:
        patchRaw.travelerMix && typeof patchRaw.travelerMix === "object"
          ? {
              couples: nullableNumber(
                (patchRaw.travelerMix as Record<string, unknown>).couples,
              ),
              solos: nullableNumber(
                (patchRaw.travelerMix as Record<string, unknown>).solos,
              ),
              shared: nullableNumber(
                (patchRaw.travelerMix as Record<string, unknown>).shared,
              ),
            }
          : null,
      guestRoster: Array.isArray(patchRaw.guestRoster)
        ? patchRaw.guestRoster
            .filter(
              (g): g is Record<string, unknown> =>
                Boolean(g) && typeof g === "object",
            )
            .map((g) => ({
              name: String(g.name || "").trim(),
              travelerType: (["solo", "shared", "couple"].includes(
                String(g.travelerType),
              )
                ? String(g.travelerType)
                : "shared") as TravelerType,
              partnerName:
                typeof g.partnerName === "string" ? g.partnerName : null,
              notes: typeof g.notes === "string" ? g.notes : null,
              dietary: typeof g.dietary === "string" ? g.dietary : null,
            }))
            .filter((g) => g.name)
        : null,
      needsRoomingProbe: nullableBoolean(patchRaw.needsRoomingProbe),
      title: nullableString(patchRaw.title),
    },
    suggestions: Array.isArray(base.suggestions)
      ? base.suggestions.filter((s): s is string => typeof s === "string")
      : [],
    readyForApproval: Boolean(base.readyForApproval),
    areaGuide:
      base.areaGuide && typeof base.areaGuide === "object"
        ? (() => {
            const g = base.areaGuide as Record<string, unknown>;
            const areas = Array.isArray(g.areas)
              ? g.areas
                  .filter(
                    (a): a is Record<string, unknown> =>
                      Boolean(a) && typeof a === "object",
                  )
                  .map((a) => ({
                    name: String(a.name || "").trim(),
                    lat: typeof a.lat === "number" ? a.lat : 0,
                    lng: typeof a.lng === "number" ? a.lng : 0,
                    vibe: String(a.vibe || "").trim(),
                    bestFor: String(a.bestFor || "").trim(),
                    stayStyle:
                      typeof a.stayStyle === "string" && a.stayStyle.trim()
                        ? a.stayStyle.trim()
                        : null,
                    photoQuery: String(a.photoQuery || a.name || "").trim(),
                  }))
                  .filter((a) => a.name)
              : null;
            return {
              city: String(g.city || "").trim() || "City",
              overview: String(g.overview || "").trim() || "Key areas",
              areas,
              whatsappPollOptions: Array.isArray(g.whatsappPollOptions)
                ? g.whatsappPollOptions
                    .filter((o): o is string => typeof o === "string")
                    .map((o) => o.trim())
                    .filter(Boolean)
                : null,
            };
          })()
        : null,
  };

  return IntakeLlmSchema.parse(normalized);
}

/**
 * Strip origin phrases ("from Mexico City", "flying from CDMX", "out of NYC")
 * so matchKnownDestination never treats departure cities as destinations.
 */
function stripOriginPhrases(text: string): string {
  return text
    .replace(
      /\b(?:flying from|leaving from|departing from|out of|from)\s+[A-Za-zÀ-ÿ.'-]{2,40}(?:\s+[A-Za-zÀ-ÿ.'-]{2,40})?\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function matchKnownDestination(text: string): string | undefined {
  const lower = stripOriginPhrases(text).toLowerCase();
  if (!lower) return undefined;
  // Longer names first so "Mexico City" wins over "Mexico".
  const ranked = [...KNOWN_DESTINATIONS].sort((a, b) => b.length - a.length);
  for (const place of ranked) {
    const escaped = place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`\\b${escaped}\\b`, "i");
    if (re.test(lower)) {
      // Preserve canonical casing from the list.
      return place.normalize("NFC");
    }
  }
  return undefined;
}

function extractAudience(lower: string): string | undefined {
  if (
    /\bwith (?:the )?friends\b/.test(lower) ||
    /\bfriends?(?:\s+trip)?\b/.test(lower) ||
    /\bcrew\b/.test(lower) ||
    /\bthe boys\b|\bthe girls\b|\bthe guys\b/.test(lower)
  ) {
    return "friends";
  }
  if (/boys trip|bachelor/.test(lower)) return "friends";
  if (/girls trip|bachelorette|\bhen\b/.test(lower)) return "friends";
  if (/\bcouple\b|\bmy partner\b|\bjust us two\b/.test(lower)) return "couple";
  if (/\bfamily\b/.test(lower)) return "family";
  // Whole-trip solo only (not "Eitan is solo" rooming notes).
  if (
    /\bsolo\b/.test(lower) &&
    !/\b[a-zà-ü][a-zà-ÿ'’-]*\s+(?:is|wants?|needs?)\s+(?:a\s+)?solo\b/i.test(
      lower,
    ) &&
    !/\bthe rest(?: of us)?\b/.test(lower)
  ) {
    return "solo";
  }
  return undefined;
}

const ORIGIN_ALIASES: Record<string, string> = {
  cdmx: "Mexico City",
  "mexico city": "Mexico City",
  nyc: "New York",
  "new york": "New York",
  "new york city": "New York",
  la: "Los Angeles",
  "los angeles": "Los Angeles",
  tlv: "Tel Aviv",
  "tel aviv": "Tel Aviv",
  sf: "San Francisco",
  "san francisco": "San Francisco",
};

/** Normalize airport/city shorthand used in "from X" phrases. */
function canonicalizeOriginPlace(rawPlace: string): string | undefined {
  const trimmed = rawPlace.trim().replace(/[.,!?]+$/, "");
  if (!trimmed || SKIP_PLACE.test(trimmed)) return undefined;
  const aliased = ORIGIN_ALIASES[trimmed.toLowerCase()];
  if (aliased) return aliased;
  const known = matchKnownDestination(trimmed);
  if (known) return known;
  // Accept capitalized place names / multi-word places.
  if (/^[A-ZÀ-Ü]/.test(trimmed) || /^[A-Z]{3}$/.test(trimmed)) {
    return trimmed
      .split(/\s+/)
      .map((w) =>
        /^[A-Z]{2,}$/.test(w)
          ? w
          : w[0]!.toUpperCase() + w.slice(1).toLowerCase(),
      )
      .join(" ");
  }
  return undefined;
}

/**
 * Extract departure city from phrases like:
 * "from Mexico City", "flying from CDMX", "leaving from Miami", "out of NYC".
 */
function extractOriginFromText(
  raw: string,
  lower: string,
): string | undefined {
  const patterned = raw.match(
    /\b(?:flying from|leaving from|departing from|out of|from)\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?|[A-Za-z]{3})\b/,
  );
  if (patterned?.[1]) {
    const place = canonicalizeOriginPlace(patterned[1]);
    if (place) return place;
  }

  // Lowercase aliases after "from" / "out of" (e.g. "from cdmx", "out of nyc").
  const lowerMatch = lower.match(
    /\b(?:flying from|leaving from|departing from|out of|from)\s+([a-zà-ü][a-zà-ÿ.'-]{1,24}(?:\s+[a-zà-ü][a-zà-ÿ.'-]{1,24})?|[a-z]{3})\b/,
  );
  if (lowerMatch?.[1]) {
    const place = canonicalizeOriginPlace(lowerMatch[1]);
    if (place) return place;
  }

  return undefined;
}

/** Strip fabricated couples from an LLM patch unless the user said couples. */
export function sanitizeCouplesFromPatch(
  patch: Partial<TripProfile>,
  userText: string,
): Partial<TripProfile> {
  const lower = userText.toLowerCase();
  const explicit =
    /\b\d+\s+couples?\b/.test(lower) ||
    (/\bcouple\b/.test(lower) && !/\bof us\b/.test(lower)) ||
    /\bhoneymoon\b|\banniversary\b/.test(lower) ||
    /\b(?:with my (?:partner|fianc[eé]e|wife|husband|girlfriend|gf|boyfriend|bf)|me and my partner|my partner and i|just (?:the )?two of us|as a couple)\b/.test(
      lower,
    );
  if (explicit || !patch.attendees) return patch;
  if ((patch.attendees.couples || 0) <= 0) return patch;
  const count =
    patch.attendees.travelerCount ||
    (patch.attendees.couples || 0) * 2 + (patch.attendees.solos || 0);
  return {
    ...patch,
    attendees: {
      ...patch.attendees,
      couples: 0,
      solos: patch.attendees.solos || count,
      travelerCount: count || patch.attendees.travelerCount,
    },
  };
}

/** Local extractor so CI / demos work without AI Gateway keys. */
export function extractProfilePatchFromText(
  text: string,
  prior: TripProfile,
  options: { today?: string } = {},
): Partial<TripProfile> {
  const raw = text.trim();
  if (!raw) return {};
  const lower = raw.toLowerCase();
  const today = options.today || currentDate();
  const patch: Partial<TripProfile> = {};

  const toMatch = raw.match(
    /\b([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?)\s+to\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?)\b/,
  );
  if (
    toMatch &&
    isPlausibleOrigin(toMatch[1]) &&
    !SKIP_PLACE.test(toMatch[1]!.trim()) &&
    !SKIP_PLACE.test(toMatch[2]!.trim())
  ) {
    // Explicit "City to City" always wins so tweaks can replace an earlier guess.
    patch.origin = toMatch[1]!.trim();
    patch.origins = [toMatch[1]!.trim()];
    patch.destination = toMatch[2]!.trim();
    patch.destinations = [toMatch[2]!.trim()];
    patch.destinationOpen = false;
  } else if (!prior.destination && !prior.destinations.length) {
    const known = matchKnownDestination(raw);
    const tripTo = raw.match(
      /\b(?:trip to|going to|headed to|flying to|visit(?:ing)?)\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?)\b/,
    );
    const placeWith = raw.match(
      /^([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?)\s+with\b/,
    );
    const destOnly = raw.match(
      /\b(?:to|in)\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ\s-]{2,40}?)(?:\s+for|\s+in|\s+with|,|\.|$)/,
    );

    let dest: string | undefined = known;
    if (!dest && tripTo && !SKIP_PLACE.test(tripTo[1]!.trim())) {
      dest = tripTo[1]!.trim();
    }
    if (!dest && placeWith && !SKIP_PLACE.test(placeWith[1]!.trim())) {
      dest = placeWith[1]!.trim();
    }
    if (!dest && destOnly) {
      const candidate = destOnly[1]!.trim();
      if (!SKIP_PLACE.test(candidate)) dest = candidate;
    }
    // Carnival / Brazil in Feb (or explicit carnival) => Rio, not a vague country stall.
    if (
      !dest &&
      /\b(?:brazil|brasil|carnival|carnaval)\b/i.test(lower) &&
      (/\bcarnival|carnaval\b/i.test(lower) ||
        /\bfebruary|feb\b/i.test(lower) ||
        /\bboys?\b|\bguys\b|\bcrew\b|\bfriends?\b/i.test(lower))
    ) {
      dest = "Rio de Janeiro";
    }
    if (dest && /^rio$/i.test(dest)) dest = "Rio de Janeiro";

    if (dest) {
      patch.destination = dest;
      patch.destinations = [dest];
      patch.destinationOpen = false;
    }
  }

  // Origin phrases that are not "City to City": from / flying from / leaving from / out of.
  // Explicit origin phrases always win so follow-ups can replace an earlier guess.
  // Never let an origin overwrite an already-extracted destination.
  const fromOrigin = extractOriginFromText(raw, lower);
  if (fromOrigin) {
    patch.origin = fromOrigin;
    patch.origins = [fromOrigin];
    if (
      patch.destination &&
      patch.destination.toLowerCase() === fromOrigin.toLowerCase()
    ) {
      delete patch.destination;
      delete patch.destinations;
      delete patch.destinationOpen;
    }
  }

  if (/\bopen (?:to ideas|destination)|not sure where|somewhere warm\b/i.test(lower)) {
    patch.destinationOpen = true;
  }

  const audience = extractAudience(lower);
  if (audience) patch.audience = audience;

  const dates = raw.match(/\d{4}-\d{2}-\d{2}/g) || [];
  let explicitCalendarDates = false;
  if (dates.length >= 2) {
    const guarded = ensureFutureDateRange(dates[0]!, dates[1]!, today);
    patch.dates = {
      ...(prior.dates || {}),
      start: guarded.start,
      end: guarded.end,
    };
    explicitCalendarDates = true;
  } else if (dates.length === 1) {
    const guarded = ensureFutureDateRange(dates[0]!, dates[0]!, today);
    patch.dates = { ...(prior.dates || {}), start: guarded.start };
    explicitCalendarDates = true;
  } else {
    // Natural "Feb 14 to 18 2027" / "February 14-18, 2027" (never overwrite with mid-month).
    const natural = parseNaturalMonthDayRange(raw, today);
    if (natural) {
      patch.dates = {
        ...(prior.dates || {}),
        start: natural.start,
        end: natural.end,
        label: natural.label,
      };
      explicitCalendarDates = true;
    }
  }

  const nightsMatch = raw.match(/\b(\d{1,2})\s*nights?\b/i);
  const maxDaysMatch = raw.match(
    /\b(?:up to|max(?:imum)?|at most|no more than|under)\s*(\d{1,2})\s*days?\b/i,
  );
  const daysMatch = maxDaysMatch || raw.match(/\b(\d{1,2})\s*days?\b/i);
  const strictDurationMentioned =
    Boolean(maxDaysMatch) ||
    /\b(?:strict(?:ly)?(?:\s+about\s+it)?|hard cap|cannot exceed|can'?t exceed|no longer than)\b/i.test(
      lower,
    );
  const nightCountForFuzzy = nightsMatch
    ? Number(nightsMatch[1])
    : daysMatch
      ? Math.max(1, Number(daysMatch[1]) - 1)
      : /\blong weekend\b/i.test(lower)
        ? 3
        : undefined;
  if (nightCountForFuzzy) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      nights: nightCountForFuzzy,
      ...(maxDaysMatch ? { maxDays: Number(maxDaysMatch[1]) } : {}),
      ...(strictDurationMentioned ? { durationStrict: true } : {}),
    };
  } else if (strictDurationMentioned && (prior.dates?.nights || prior.dates?.maxDays)) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      durationStrict: true,
    };
  }

  // Only use default mid-month fuzzy dates when the user gave a bare month
  // without specific days. Never overwrite explicit day ranges.
  if (
    !explicitCalendarDates &&
    (!patch.dates?.start || !patch.dates?.end) &&
    !dates.length
  ) {
    const fuzzy = resolveFuzzyMonthRange(raw, {
      today,
      nights: nightCountForFuzzy || prior.dates.nights,
    });
    if (fuzzy) {
      patch.dates = {
        ...(patch.dates || prior.dates || {}),
        start: fuzzy.start,
        label: fuzzy.label,
        // Bare month is not a stay length. Keep end/nights only when stated.
        ...(nightCountForFuzzy || prior.dates.nights
          ? {
              end: fuzzy.end,
              nights: nightCountForFuzzy || prior.dates.nights,
            }
          : {}),
      };
    }
  }

  const month =
    lower.match(
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/,
    )?.[1] ||
    lower.match(/\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/)?.[1];
  const year = lower.match(/\b(20\d{2})\b/)?.[1];
  if (month && !patch.dates?.label && !prior.dates.label) {
    // Prefer the resolved future ISO year over a bare month or a past year.
    const resolvedYear =
      year ||
      patch.dates?.start?.slice(0, 4) ||
      resolveFuzzyMonthRange(raw, { today })?.start.slice(0, 4);
    const label = ensureYearOnMonthLabel(
      [month[0]!.toUpperCase() + month.slice(1), resolvedYear]
        .filter(Boolean)
        .join(" "),
      { today, start: patch.dates?.start },
    );
    patch.dates = { ...(patch.dates || prior.dates || {}), label };
  } else if (patch.dates?.label) {
    patch.dates = {
      ...patch.dates,
      label: ensureYearOnMonthLabel(patch.dates.label, {
        today,
        start: patch.dates.start,
      }),
    };
  }
  if (nightCountForFuzzy && !patch.dates?.nights) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      nights: nightCountForFuzzy,
    };
  } else if (/\blong weekend\b/i.test(lower) && !patch.dates?.nights) {
    patch.dates = { ...(patch.dates || prior.dates || {}), nights: 3 };
  }

  if (/exact dates|locked dates|fixed dates|strict(?:ly)?\s+about\s+(?:it|dates|the\s+days)|strict\s+(?:dates|limit|cap)/i.test(lower)) {
    patch.dates = { ...(patch.dates || prior.dates || {}), flexibility: "strict" };
  } else if (/\+\/-?\s*3|±\s*3|three days (?:either|flex)/i.test(lower)) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      flexibility: "plus_minus_3",
    };
  } else if (/\+\/-?\s*2|±\s*2|two days (?:either|flex)/i.test(lower)) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      flexibility: "plus_minus_2",
    };
  } else if (
    /\+\/-?\s*1|±\s*1|give or take|a day or two|flex(?:ible)?\s*(?:by\s*)?1/i.test(
      lower,
    )
  ) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      flexibility: "plus_minus_1",
    };
  } else if (/flexible|dates open|still figuring/i.test(lower)) {
    patch.dates = { ...(patch.dates || prior.dates || {}), flexibility: "open" };
  }

  const couplesMatch = lower.match(/(\d+)\s+couples?/);
  const solosMatch = lower.match(/(\d+)\s+(?:solos?|singles?)\b/);
  const friendsOnlyMatch = lower.match(/(\d+)\s+friends?\b/);
  const withFriendsMatch = lower.match(/\bwith\s+(\d{1,2})\s+friends?\b/);
  const peopleMatch =
    lower.match(
      /\b(\d{1,2})\s*(?:people|of us|travelers|pax|boys|girls|guys)\b/,
    ) ||
    lower.match(
      /\b(\d{1,2})\s+of\s+(?:the\s+)?(?:boys|girls|guys|friends|crew)\b/,
    ) ||
    lower.match(/\b(?:we are|we're|group of|party of|crew of)\s*(\d{1,2})\b/) ||
    // "for 8" headcount, but never "for 5 days/nights".
    lower.match(/\bfor\s+(\d{1,2})\b(?!\s*(?:days?|nights?|weeks?|months?))/);
  const withPartner =
    /\b(?:with my (?:partner|fianc[eé]e|fiancee|wife|husband|girlfriend|gf|boyfriend|bf)|me and my partner|my partner and i|just (?:the )?two of us|as a couple)\b/i.test(
      lower,
    );

  const attendees: TripProfile["attendees"] = {
    childrenAges: prior.attendees.childrenAges || [],
  };
  let touchedAttendees = false;
  if (couplesMatch) {
    attendees.couples = Number(couplesMatch[1]);
    touchedAttendees = true;
  }
  if (solosMatch) {
    attendees.solos = Number(solosMatch[1]);
    touchedAttendees = true;
  }
  const sharedHeadcountMatch = lower.match(/(\d+)\s+shared\b/);
  if (sharedHeadcountMatch) {
    attendees.shared = Number(sharedHeadcountMatch[1]);
    touchedAttendees = true;
  }
  if (withFriendsMatch) {
    // "with 4 friends" => user + 4 friends = 5 (do not invent solos=4).
    attendees.travelerCount = Number(withFriendsMatch[1]) + 1;
    touchedAttendees = true;
  } else if (peopleMatch) {
    attendees.travelerCount = Number(peopleMatch[1]);
    touchedAttendees = true;
  } else if (friendsOnlyMatch && !couplesMatch) {
    attendees.travelerCount = Number(friendsOnlyMatch[1]);
    touchedAttendees = true;
  } else if (
    /\bsolo\b/i.test(lower) &&
    !solosMatch &&
    !couplesMatch &&
    !sharedHeadcountMatch &&
    // Named guest "Eitan is solo" must NOT collapse the whole trip to 1 traveler.
    !/\b[A-ZÀ-Ü][A-Za-zÀ-ÿ'’-]*\s+(?:is|wants?|needs?)\s+(?:a\s+)?solo\b/i.test(
      raw,
    ) &&
    !/\bthe rest(?: of us)?\b/i.test(lower) &&
    !/\btravels? with\b/i.test(lower)
  ) {
    attendees.travelerCount = 1;
    attendees.solos = 1;
    touchedAttendees = true;
  } else if ((/\bcouple\b/i.test(lower) || withPartner) && !couplesMatch) {
    const priorCount =
      prior.travelerMix?.travelerCount || prior.attendees.travelerCount || 0;
    if (priorCount > 2) {
      // Keep the crew size; mark at least one couple inside it.
      attendees.travelerCount = priorCount;
      attendees.couples = Math.max(prior.attendees.couples || 0, 1);
      attendees.shared = Math.max(0, priorCount - attendees.couples * 2);
      attendees.solos = 0;
    } else {
      attendees.travelerCount = 2;
      attendees.couples = 1;
      attendees.solos = 0;
      attendees.shared = 0;
    }
    touchedAttendees = true;
  }
  if (touchedAttendees) {
    if (
      attendees.travelerCount == null &&
      (attendees.couples != null ||
        attendees.solos != null ||
        attendees.shared != null)
    ) {
      attendees.travelerCount =
        (attendees.couples || 0) * 2 +
        (attendees.solos || 0) +
        (attendees.shared || 0);
    }
    // When couples*2 + solos already equals travelerCount, shared must stay 0.
    if (
      attendees.travelerCount != null &&
      (attendees.couples || 0) * 2 + (attendees.solos || 0) ===
        attendees.travelerCount
    ) {
      attendees.shared = 0;
    }
    patch.attendees = attendees;
  }

  if (/\bwedding\b/i.test(lower)) patch.purpose = "wedding";
  else if (/\bbachelor(?:s|'s)?\b|\bboys'? trip\b/i.test(lower)) patch.purpose = "boys_trip";
  else if (/\bbachelorette\b|\bgirls'? trip\b|\bhen (?:do|party|night|weekend)\b/i.test(lower)) {
    patch.purpose = "girls_trip";
  } else if (/\b(?:with my (?:girlfriend|gf|boyfriend|bf|partner|wife|husband|fianc[eé]e?)|my gf\b|with my gf\b)\b/i.test(lower)) {
    patch.purpose = "romantic_getaway";
  } else if (/honeymoon|romantic|anniversary/i.test(lower)) {
    patch.purpose = "romantic_getaway";
  } else if (/birthday/i.test(lower)) patch.purpose = "birthday";
  else if (/workation|remote work|business trip|work trip|conference|corporate trip|viaje de negocios/i.test(lower)) patch.purpose = "workation";
  else if (/family/i.test(lower)) patch.purpose = "family_trip";
  else if (/solo reset|solo trip/i.test(lower)) patch.purpose = "solo_reset";

  if (/\b(?:nightlife|party|clubs|beach clubs)\b/i.test(lower)) patch.vibe = "nightlife";
  else if (/\b(?:food|wine|culinary|ramen)\b/i.test(lower)) {
    patch.vibe = "food_and_wine";
  } else if (
    /quiet villa|villa week|chill|relax|slow wellness|cenotes?\s+pace|quiet ryokan/i.test(
      lower,
    )
  ) {
    patch.vibe = "chill_beach";
  } else if (/beach|mix of both|balanced mix/i.test(lower)) {
    patch.vibe = /mix of both|balanced mix/i.test(lower) ? "mixed" : "chill_beach";
  } else if (/luxury|minimalist|a bit of luxury/i.test(lower)) {
    patch.vibe = "luxury_minimalist";
  } else if (/museum|culture|design|temples|walkable culture/i.test(lower)) {
    patch.vibe = "culture_and_design";
  } else if (/\b(?:hik(?:e|es|ing)|adventure|nature|ski(?:ing)?|powder)\b/i.test(lower)) {
    patch.vibe = "nature_adventure";
  } else if (/social evenings|livelier nights|walkable nights/i.test(lower)) {
    patch.vibe = "nightlife";
  } else if (/relaxed pace/i.test(lower)) {
    patch.vibe = "chill_beach";
  }

  if (/aldea zama|la veleta|shared villa|private villa|private apartment/i.test(lower)) {
    patch.stayStyle = "airbnb_villa";
  } else if (/\bslopeside\b|\bski[- ]?in\b|\blift[- ]?close\b/i.test(lower)) {
    patch.stayStyle = "slopeside";
  } else if (/beachfront boutique|beach boutique|gion boutique|chiado boutique/i.test(lower)) {
    patch.stayStyle = "boutique_hotel";
  } else if (/split the stay|mix\b/i.test(lower) && /stay|boutique|villa|hotel|airbnb/i.test(lower)) {
    patch.stayStyle = "mix";
  } else if (/\bresort\b/i.test(lower)) patch.stayStyle = "resort";
  else if (/\bairbnb\b|\bvilla\b|\bapartment\b|ryokan/i.test(lower)) {
    patch.stayStyle = /ryokan/i.test(lower) ? "boutique_hotel" : "airbnb_villa";
  } else if (/\bhostel\b/i.test(lower)) patch.stayStyle = "hostel";
  else if (/\bboutique\b|\bhotel\b/i.test(lower)) {
    patch.stayStyle = "boutique_hotel";
  }

  // Stay dynamic (social model) - distinct from property stayStyle.
  if (
    /\bshared villa\b|\bunder one roof\b|\bone roof\b|\beveryone together\b|\bhouse with (?:a )?pool\b|\bbig house\b/i.test(
      lower,
    )
  ) {
    patch.stayDynamic = "shared_villa";
    patch.separateHotelsOk = false;
    if (!patch.stayStyle) patch.stayStyle = "airbnb_villa";
  } else if (
    /\bseparate (?:boutique )?rooms?\b|\bboutique rooms?\b|\bown hotel rooms?\b|\bhotel rooms?\b/i.test(
      lower,
    ) &&
    !/\bshared villa\b/i.test(lower)
  ) {
    patch.stayDynamic = "boutique_rooms";
  } else if (/mix of both|mix of (?:villa|rooms)/i.test(lower)) {
    patch.stayDynamic = "mix";
  }

  // Separate hotels / one-roof preference (group dynamics).
  if (
    /\bseparate hotels?\b|\bdifferent hotels?\b|\bsplit (?:across|between) (?:hotels?|buildings?)\b|\bfine (?:in|with) separate\b/i.test(
      lower,
    )
  ) {
    patch.separateHotelsOk = true;
  } else if (
    /\b(?:no|not|don't|dont) (?:want )?(?:to )?(?:be in )?separate hotels?\b|\bmust (?:be )?under one roof\b|\bsame (?:hotel|building|property)\b|\beveryone (?:in )?(?:the )?same (?:place|hotel|villa)\b/i.test(
      lower,
    )
  ) {
    patch.separateHotelsOk = false;
  }

  // Spending style basics.
  if (/\bbudget af\b|\bcheap stays?\b|\bkeep it cheap\b|\blow budget\b/i.test(lower)) {
    patch.spendingStyle = "budget_af";
    if (!patch.budget) patch.budget = { currency: "USD", tier: "smart" };
  } else if (
    /\bsmart saver\b|\bsplurge on (?:the )?worthy\b|\bsmart spend\b/i.test(lower)
  ) {
    patch.spendingStyle = "smart_saver";
    if (!patch.budget) patch.budget = { currency: "USD", tier: "balanced" };
  } else if (/\bluxury only\b|\ball luxury\b|\bsplurge only\b/i.test(lower)) {
    patch.spendingStyle = "luxury_only";
    if (!patch.budget) patch.budget = { currency: "USD", tier: "splurge" };
  }

  // Planned schedule / already locked.
  if (
    /\bnothing locked\b|\bnothing (?:on the )?calendar\b|\bno (?:fixed|locked) (?:plans?|dates?)\b|\bopen schedule\b/i.test(
      lower,
    )
  ) {
    patch.plannedSchedule = { hasPlans: false };
  } else if (
    /\bwedding is fixed\b|\bconcert (?:already )?booked\b|\balready (?:booked|planned|locked)\b|\bwork meetings?\b|\bon the calendar\b|\bfixed dates?\b/i.test(
      lower,
    )
  ) {
    const notes = /\bwedding\b/i.test(lower)
      ? "wedding"
      : /\bconcert\b/i.test(lower)
        ? "concert"
        : /\bwork meetings?\b/i.test(lower)
          ? "work meetings"
          : undefined;
    patch.plannedSchedule = { hasPlans: true, notes };
  }

  // Occasion chips / phrases.
  if (/\bbirthday trip\b|\bbirthday\b/i.test(lower) && !/\bwedding\b/i.test(lower)) {
    patch.occasion = patch.occasion || "birthday";
  } else if (/\bjust because\b/i.test(lower)) {
    patch.occasion = patch.occasion || "just because";
  } else if (
    /\bfriend'?s wedding\b|\bwedding weekend\b|\bwedding\b/i.test(lower)
  ) {
    patch.occasion = patch.occasion || "wedding";
    patch.purpose = patch.purpose || "wedding";
  } else if (/\bboys? trip\b|\bbachelor\b|\bjust the boys\b/i.test(lower)) {
    patch.occasion = patch.occasion || "boys trip";
  }

  // Must-nots / hard nos.
  if (/\bno tourist traps?\b/i.test(lower)) {
    patch.mustNots = [...(patch.mustNots || []), "no tourist traps"];
  }
  if (/\bno hostels?\b/i.test(lower)) {
    patch.mustNots = [...(patch.mustNots || []), "no hostels"];
  }
  if (/\bmust hit a day trip\b|\bone big night out\b/i.test(lower)) {
    const must = /\bday trip\b/i.test(lower)
      ? "day trip"
      : "one big night out";
    patch.mustHaves = [...(patch.mustHaves || []), must];
  }

  // Splurge focus.
  if (
    /\bsplurge on (?:the )?stay\b|\bsplurge stay\b|\blean stay\b.*\bgo big\b|\bgo big on (?:dinners?|dining|food)\b/i.test(
      lower,
    )
  ) {
    if (/stay/i.test(lower) && !/go big on (?:dinners?|dining|food|beach|boat)/i.test(lower)) {
      patch.splurgeFocus = "stay";
    } else if (/dinner|dining|food/i.test(lower)) {
      patch.splurgeFocus = "dining";
    }
  } else if (/\bprivate boat\b|\bbeach clubs?\b|\bexperiences?\b/i.test(lower) && /\bsplurge|go big|spend\b/i.test(lower)) {
    patch.splurgeFocus = /boat|beach club|experience/i.test(lower)
      ? /boat|beach club/i.test(lower)
        ? "experiences"
        : "experiences"
      : "experiences";
  } else if (/\bsplurge on (?:the )?stay\b/i.test(lower)) {
    patch.splurgeFocus = "stay";
  } else if (/\bgo big on dinners?\b|\bkiller dinners?\b/i.test(lower)) {
    patch.splurgeFocus = "dining";
  } else if (/\bprivate boat day\b|\bprivate boat\b/i.test(lower)) {
    patch.splurgeFocus = "experiences";
  } else if (/\bbeach clubs?\b/i.test(lower) && /\bsplurge|go big|spend\b/i.test(lower)) {
    patch.splurgeFocus = "nightlife";
  }

  // Daily rhythm.
  if (/\bearly risers?\b|\bmorning (?:hikes?|beach|coffee)\b/i.test(lower)) {
    patch.dailyRhythm = "early_riser";
  } else if (
    /\blate[- ]?night(?: crew)?\b|\bslow mornings?\b|\bpast midnight\b|\bgoing out late\b/i.test(
      lower,
    )
  ) {
    patch.dailyRhythm = "late_night";
  } else if (/\bone strong anchor\b|\bone anchor(?:\/|\s+per\s+)day\b/i.test(lower)) {
    patch.dailyRhythm = "one_anchor";
  } else if (/\bpacked days?\b/i.test(lower)) {
    patch.dailyRhythm = "packed";
  }

  // Discovery / taste.
  if (/\bsceney\b|\bVIP\b|\brooftops?\b|\bhigh[- ]?energy\b/i.test(lower)) {
    patch.discoveryStyle = "iconic";
  } else if (
    /\blocal gems?\b|\bhidden bars?\b|\bneighborhood gems?\b|\binsider\b/i.test(
      lower,
    )
  ) {
    patch.discoveryStyle = "insider";
  }

  // Flexible departure.
  if (
    /\bflights? flexible\b|\bflexible on flights?\b|\bdeparture (?:tbd|flexible)\b|\bfigure (?:out )?flights? later\b/i.test(
      lower,
    )
  ) {
    patch.originFlexible = true;
  }
  if (/\bdifferent cities\b|\bmultiple (?:cities|hubs|origins)\b|\bfrom different\b/i.test(lower)) {
    // Signal multi-hub without inventing cities.
    patch.originFlexible = patch.originFlexible ?? true;
  }

  // Length chips
  if (/long weekend/i.test(lower) && !patch.dates?.nights) {
    patch.dates = { ...(patch.dates || prior.dates || {}), nights: 3, label: patch.dates?.label || prior.dates?.label || "long weekend" };
  } else if (/about a week|full week|a week\b/i.test(lower) && !patch.dates?.nights) {
    patch.dates = { ...(patch.dates || prior.dates || {}), nights: 7, label: patch.dates?.label || prior.dates?.label || "about a week" };
  } else if (/5-7 days|5 to 7/i.test(lower) && !patch.dates?.nights) {
    patch.dates = { ...(patch.dates || prior.dates || {}), nights: 6, label: patch.dates?.label || prior.dates?.label || "5-7 days" };
  } else if (/next month/i.test(lower) && !patch.dates?.label) {
    patch.dates = { ...(patch.dates || prior.dates || {}), label: "next month" };
  }

  if (/\bsplurge\b|\bluxury\b/i.test(lower)) {
    patch.budget = { ...(prior.budget || {}), tier: "splurge" };
    if (!patch.splurgeFocus && /\bstay\b/i.test(lower)) patch.splurgeFocus = "stay";
  } else if (/\bbudget\b|\bcheap\b|\bsmart\b/i.test(lower)) {
    patch.budget = { ...(prior.budget || {}), tier: "smart" };
  } else if (/\bbalanced\b|\bmoderate\b/i.test(lower)) {
    patch.budget = { ...(prior.budget || {}), tier: "balanced" };
    if (!patch.splurgeFocus) patch.splurgeFocus = "balanced";
  }
  // Keep the traveler's own unit: "$200 a night per room", "$150 per night", "$300 per room".
  const stayUnitMatch =
    raw.match(
      /(?:[$€£]|\b(?:usd|eur|gbp)\b)\s*([\d,]+(?:\.\d+)?)\s*(?:\/|\ba\b|\bper\b)?\s*(night|room)\b(?:\s*(?:\/|\ba\b|\bper\b)?\s*(night|room)\b)?/i,
    ) ||
    raw.match(
      /\b([\d,]+(?:\.\d+)?)\s*(?:usd|eur|gbp|dollars?|euros?)\s*(?:\/|\ba\b|\bper\b)?\s*(night|room)\b(?:\s*(?:\/|\ba\b|\bper\b)?\s*(night|room)\b)?/i,
    );
  if (stayUnitMatch) {
    const amount = Number(stayUnitMatch[1]!.replace(/,/g, ""));
    const units = [stayUnitMatch[2], stayUnitMatch[3]]
      .filter(Boolean)
      .map((u) => String(u).toLowerCase());
    const unit =
      units.includes("night") && units.includes("room")
        ? "per_room_night"
        : units.includes("room")
          ? "per_room"
          : "per_night";
    if (Number.isFinite(amount) && amount > 0) {
      patch.budget = {
        ...(patch.budget || prior.budget || {}),
        total: amount,
        perPerson: null,
        scope: "total",
        unit,
        currency: (prior.budget?.currency || "USD").toUpperCase(),
      };
    }
  }
  const perPersonMatch = stayUnitMatch
    ? null
    :
    raw.match(
      /\$\s*([\d,]+(?:\.\d+)?)\s*(?:\/|\bper\b)\s*(?:person|pax)|\$\s*([\d,]+(?:\.\d+)?)\s*(?:each|pp)\b/i,
    ) ||
    raw.match(
      /\b([\d,]+(?:\.\d+)?)\s*(?:usd|dollars?)\s*(?:\/|\bper\b)\s*person/i,
    );
  if (perPersonMatch) {
    const perPerson = Number(
      (perPersonMatch[1] || perPersonMatch[2] || "").replace(/,/g, ""),
    );
    if (Number.isFinite(perPerson) && perPerson > 0) {
      patch.budget = {
        ...(patch.budget || prior.budget || {}),
        perPerson,
        scope: "per_person",
        currency: (prior.budget?.currency || "USD").toUpperCase(),
      };
    }
  } else {
    const totalMatch = raw.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(?:budget|total)?\b/i);
    if (totalMatch && !/\bper\s*person\b|\beach\b|\bpp\b/i.test(lower)) {
      const total = Number(totalMatch[1]!.replace(/,/g, ""));
      if (Number.isFinite(total) && total > 0) {
        patch.budget = {
          ...(patch.budget || prior.budget || {}),
          total,
          scope: "total",
          currency: (prior.budget?.currency || "USD").toUpperCase(),
        };
      }
    }
  }
  const currency =
    raw.match(/\b(USD|MXN|EUR|GBP|ILS|AED|CAD|AUD|JPY|BRL|COP)\b/i)?.[1] ||
    (/\b(?:pesos?|mx\$)\b/i.test(lower) ? "MXN" : undefined);
  if (currency) {
    patch.budget = {
      ...(patch.budget || prior.budget || {}),
      currency: currency.toUpperCase(),
    };
  }

  const nonNeg: string[] = [];
  if (/nonstop|non-stop|direct flight/i.test(lower)) nonNeg.push("nonstop flights");
  if (/free cancellation|refundable/i.test(lower)) {
    nonNeg.push("free cancellation");
  }
  if (/kosher/i.test(lower)) nonNeg.push("kosher");
  if (/\bhalal\b/i.test(lower)) nonNeg.push("halal");
  if (/\bvegan\b/i.test(lower)) nonNeg.push("vegan");
  if (/near (?:the )?venue|close to (?:the )?venue/i.test(lower)) {
    nonNeg.push("near the venue");
  }
  if (nonNeg.length) patch.nonNegotiables = nonNeg;

  const activities: string[] = [];
  if (/toledo/i.test(lower)) activities.push("Toledo day trip");
  if (/tapas|dinner|dining/i.test(lower)) activities.push("group dinners");
  if (/museum/i.test(lower)) activities.push("museums");
  if (/beach/i.test(lower)) activities.push("beach time");
  if (/ski/i.test(lower)) activities.push("skiing");
  if (/great coffee|coffee|espresso|cafe\b|café\b/i.test(lower)) {
    activities.push("great coffee");
    if (!patch.vibe) patch.vibe = "food_and_wine";
  }
  if (activities.length) patch.activities = activities;

  const friendRecs = [
    ...extractUserRecommendations(raw),
    ...(/great coffee/i.test(lower) ? ["great coffee"] : []),
  ];
  if (friendRecs.length) {
    patch.userRecommendations = friendRecs;
    const withFriends = [
      ...(activities.length ? activities : []),
      ...friendRecs.map((p) => `friend pick: ${p}`),
    ];
    const seen = new Set<string>();
    patch.activities = withFriends.filter((v) => {
      const key = v.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  const taste = buildTasteSlice({
    text: raw,
    purpose: patch.purpose || prior.purpose,
    vibe: patch.vibe || prior.vibe,
    prior: {
      archetype: prior.archetype,
      dietary: prior.dietary?.profiles,
      mixedGroup: prior.dietary?.mixedGroup,
      dietaryNotes: prior.dietary?.notes,
      discoveryStyle: prior.discoveryStyle,
    },
  });
  if (taste.archetype) patch.archetype = taste.archetype as TripArchetype;
  if (taste.dietary?.length || taste.mixedGroup) {
    patch.dietary = {
      profiles: (taste.dietary || []) as DietaryProfile[],
      mixedGroup: taste.mixedGroup,
      notes: taste.dietaryNotes,
    };
  }
  if (taste.discoveryStyle) {
    patch.discoveryStyle = taste.discoveryStyle as DiscoveryStyle;
  }
  if (
    /with the friends|friend group|friends weekend|\bof us\b|\bboys\b|\bguys\b/i.test(
      lower,
    ) &&
    !couplesMatch
  ) {
    patch.audience = patch.audience || "friends";
  }

  // Never invent couples from headcount alone (partner phrasing is real).
  if (
    patch.attendees &&
    !couplesMatch &&
    !/\bcouple\b/i.test(lower) &&
    !withPartner
  ) {
    if (patch.attendees.couples && patch.attendees.couples > 0) {
      const count =
        patch.attendees.travelerCount ||
        patch.attendees.couples * 2 + (patch.attendees.solos || 0);
      patch.attendees = {
        ...patch.attendees,
        couples: 0,
        solos: patch.attendees.solos || count,
        travelerCount: count,
      };
    }
  }

  // Traveler types + named guest roster (solo / shared / couple).
  const roster = extractGuestRosterFromText(raw, prior.guestRoster || []);
  const mixSlice = inferTravelerMixFromText(raw, {
    prior: prior.travelerMix,
    roster: roster.length ? roster : prior.guestRoster,
    travelerCountHint:
      patch.attendees?.travelerCount || prior.attendees.travelerCount,
  });
  if (roster.length) patch.guestRoster = roster;
  else if (mixSlice.guestRoster?.length) {
    patch.guestRoster = mixSlice.guestRoster;
  }
  if (mixSlice.travelerMix) {
    patch.travelerMix = mixSlice.travelerMix;
    patch.attendees = {
      ...(patch.attendees || prior.attendees),
      couples: mixSlice.travelerMix.couples,
      solos: mixSlice.travelerMix.solos,
      shared: mixSlice.travelerMix.shared,
      travelerCount:
        mixSlice.travelerMix.travelerCount ||
        patch.attendees?.travelerCount ||
        prior.attendees.travelerCount,
      childrenAges:
        patch.attendees?.childrenAges || prior.attendees.childrenAges || [],
    };
  }
  if (typeof mixSlice.needsRoomingProbe === "boolean") {
    patch.needsRoomingProbe = mixSlice.needsRoomingProbe;
  }
  if (mixSlice.flexibleLodging && !patch.stayStyle) {
    if (/chalet|luxury chalet/i.test(lower)) patch.stayStyle = "airbnb_villa";
    else if (/hostel|bunk/i.test(lower)) patch.stayStyle = "hostel";
  }
  if (/we(?:'re| are)? sharing|all sharing/i.test(lower) && !patch.stayStyle) {
    // Leave stay open; chips will offer hostel vs chalet.
  }
  if (/luxury chalet/i.test(lower)) patch.stayStyle = "airbnb_villa";
  if (/^own rooms$/i.test(raw.trim()) || /\bown rooms\b/i.test(lower)) {
    // Chip: convert remaining headcount to solos when no roster.
    const count =
      patch.attendees?.travelerCount ||
      prior.attendees.travelerCount ||
      mixSlice.travelerMix?.travelerCount ||
      0;
    if (count > 0 && !(patch.guestRoster?.length || prior.guestRoster?.length)) {
      const mix = inferTravelerMixFromText("everyone wants their own room", {
        travelerCountHint: count,
      }).travelerMix;
      if (mix) {
        patch.travelerMix = mix;
        patch.attendees = {
          ...(patch.attendees || prior.attendees),
          couples: mix.couples,
          solos: mix.solos,
          shared: mix.shared,
          travelerCount: mix.travelerCount,
          childrenAges:
            patch.attendees?.childrenAges || prior.attendees.childrenAges || [],
        };
        patch.needsRoomingProbe = false;
      }
    }
  }

  const preferredArea = extractPreferredAreaFromText(raw);
  if (preferredArea) {
    patch.preferredArea = preferredArea;
  }

  // Wish-list ideas + locked anchor events (wedding ceremony, rehearsal, etc.).
  const anchorsPatch = extractAnchorsAndWishesFromText(raw, prior);
  if (anchorsPatch.wishList?.length) {
    patch.wishList = anchorsPatch.wishList;
  }
  if (anchorsPatch.anchorEvents?.length) {
    patch.anchorEvents = anchorsPatch.anchorEvents;
  }
  if (anchorsPatch.plannedSchedule) {
    patch.plannedSchedule = anchorsPatch.plannedSchedule;
  }

  return patch;
}

type ChipBeat =
  | "destination"
  | "vibe"
  | "dates"
  | "travelers"
  | "rooming"
  | "origin"
  | "budget"
  | "stay"
  | "pitch"
  | "lockin";

const STATIC_DEST_CHIPS = /^(Lisbon|Mexico City|somewhere warm)$/i;

function takeThree(chips: string[]): string[] {
  const cleaned = chips
    .map((c) => c.trim())
    .filter(Boolean)
    .filter(
      (c, i, arr) =>
        arr.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i,
    )
    .slice(0, 3);
  return cleaned.slice(0, 3);
}

function destKey(profile: TripProfile): string {
  return (profile.destination || profile.destinations[0] || "").toLowerCase();
}

function isBeachDest(dest: string): boolean {
  return /tulum|cancun|cabo|miami|bali|mykonos|amalfi|ibiza|phuket|hawaii|maui/i.test(
    dest,
  );
}

function isSkiDest(dest: string, vibe?: string): boolean {
  return (
    /aspen|chamonix|niseko|ski/i.test(dest) || /ski/.test(String(vibe || ""))
  );
}

function isCityDest(dest: string): boolean {
  return /tokyo|kyoto|seoul|paris|lisbon|madrid|rome|florence|berlin|amsterdam|porto|prague/i.test(
    dest,
  );
}

/** Concierge-curated chips that answer the exact question just asked. Always 3. */
export function contextChipsForBeat(
  beat: ChipBeat,
  profile: TripProfile,
): string[] {
  const dest = destKey(profile);

  switch (beat) {
    case "destination":
      if (/ski|snow/i.test(JSON.stringify(profile))) {
        return takeThree(["Aspen", "Chamonix", "Niseko"]);
      }
      return takeThree(["Lisbon", "Mexico City", "somewhere warm"]);
    case "vibe":
      if (/tulum/.test(dest)) {
        return takeThree([
          "Beach clubs + cenotes",
          "Quiet villa week",
          "Mix of both",
        ]);
      }
      if (isBeachDest(dest)) {
        return takeThree([
          "Beach clubs + nights",
          "Quiet villa week",
          "Mix of both",
        ]);
      }
      if (isSkiDest(dest, profile.vibe)) {
        return takeThree(["Ski-focused days", "Apres + spa", "Balanced mix"]);
      }
      if (/kyoto/.test(dest)) {
        return takeThree(["Temples + walks", "Food-led days", "Quiet ryokan"]);
      }
      if (/lisbon|lisboa/.test(dest)) {
        return takeThree(["Food + evenings", "Walkable culture", "Quiet base"]);
      }
      if (isCityDest(dest)) {
        return takeThree(["Food-forward", "Walkable nights", "Culture mix"]);
      }
      if (
        profile.audience === "friends" ||
        profile.purpose === "boys_trip" ||
        profile.purpose === "girls_trip"
      ) {
        return takeThree(["Social evenings", "Quiet villa week", "Mix of both"]);
      }
      return takeThree(["Relaxed pace", "Food & wine", "Livelier nights"]);
    case "dates":
      return takeThree(["Long weekend", "5-7 days", "Next month"]);
    case "travelers":
      if (profile.audience === "friends") {
        return takeThree(["4 friends", "6 friends", "8 friends"]);
      }
      if (profile.audience === "couple") {
        return takeThree(["Just us two", "Plus kids", "With friends"]);
      }
      if (profile.audience === "family") {
        return takeThree(["Family of 4", "Family of 6", "Multi-gen"]);
      }
      return takeThree(["Just us two", "6 friends", "8 friends"]);
    case "rooming": {
      const ski =
        isSkiDest(dest, profile.vibe) ||
        profile.archetype === "ski" ||
        /ski/i.test(String(profile.purpose || ""));
      return takeThree(roomingProbeChips({ ski }));
    }
    case "origin":
      if (/tulum|cancun|cabo|mexico/.test(dest)) {
        return takeThree(["Mexico City", "New York", "Miami"]);
      }
      return takeThree(["New York", "Tel Aviv", "London"]);
    case "budget":
      return takeThree(["Smart spend", "Balanced", "A bit of luxury"]);
    case "stay":
      if (/tulum/.test(dest)) {
        return takeThree([
          "Aldea Zama villa",
          "Beachfront boutique",
          "Split the stay",
        ]);
      }
      if (/lisbon|lisboa/.test(dest)) {
        return takeThree(["Príncipe Real", "Chiado boutique", "Baixa base"]);
      }
      if (/kyoto/.test(dest)) {
        return takeThree(["Quiet ryokan", "Gion boutique", "Downtown hotel"]);
      }
      if (isBeachDest(dest)) {
        return takeThree(["Shared villa", "Beach boutique", "Split the stay"]);
      }
      return takeThree(["Boutique hotel", "Private apartment", "Mix"]);
    case "pitch":
      return takeThree(["That works", "Refine the stay", "Adjust dates"]);
    case "lockin":
      return takeThree([
        "Got it, create trip",
        "Refine the stay",
        "Adjust dates",
      ]);
    default:
      return takeThree(["Long weekend", "5-7 days", "Open to ideas"]);
  }
}

/** Destination trade-offs a real concierge would surface. */
function conciergeInsight(profile: TripProfile): string | null {
  const dest = destKey(profile);
  if (/tulum/.test(dest)) {
    return "The main fork is beachfront hotel-zone energy versus a private villa in Aldea Zama or La Veleta, usually flying CUN (TQO if the routing is clean).";
  }
  if (/cancun/.test(dest)) {
    return "I'd keep you beach-close without living inside the strip rush.";
  }
  if (/cabo/.test(dest)) {
    return "Cabo works best when we decide early: quiet corridor vs marina evenings.";
  }
  if (/lisbon|lisboa/.test(dest)) {
    return "Baixa is convenient, Chiado is lively at night, Príncipe Real is the calmer walkable base.";
  }
  if (/madrid/.test(dest)) {
    return "Chamberí or Malasaña keeps you walkable without Sol chaos.";
  }
  if (/paris/.test(dest)) {
    return "Le Marais or the 11th gives food and evenings without tourist-trap pricing.";
  }
  if (/kyoto/.test(dest)) {
    return "For short stays I'd choose a quiet ryokan or a boutique near Gion over hopping neighborhoods.";
  }
  if (/tokyo/.test(dest)) {
    return "Shinjuku or Shibuya as a base; Kyoto only if you have seven-plus nights.";
  }
  if (/ibiza/.test(dest)) {
    return "I'd decide early whether beach days or late nights set the pace.";
  }
  if (/bali/.test(dest)) {
    return "Canggu for cafes and ease, Uluwatu if you want cliffs and quieter evenings.";
  }
  if (/aspen|chamonix|niseko/.test(dest)) {
    return "Ski-in lodging is worth it if powder days are the point.";
  }
  return null;
}

function stageReadyToPitch(profile: TripProfile): boolean {
  const dest = profile.destination || profile.destinations[0];
  const hasGroup =
    Boolean(profile.audience) ||
    Boolean(profile.attendees.travelerCount) ||
    (profile.attendees.couples || 0) + (profile.attendees.solos || 0) > 0;
  return Boolean(dest && hasGroup && profile.vibe);
}

function nextQuestion(profile: TripProfile): {
  message: string;
  suggestions: string[];
  beat: ChipBeat;
} {
  const missing = missingSearchFields(profile);
  const dest = profile.destination || profile.destinations[0] || "";
  const insight = conciergeInsight(profile);

  if (missing.includes("destination") && !profile.destinationOpen) {
    if (/ski|snow/i.test(JSON.stringify(profile))) {
      return {
        message:
          "A ski trip. Do you already have a mountain in mind, or should I narrow a few?",
        suggestions: contextChipsForBeat("destination", profile),
        beat: "destination",
      };
    }
    return {
      message:
        "Where should we plan for? A city works, or say you are open and I will suggest angles.",
      suggestions: contextChipsForBeat("destination", profile),
      beat: "destination",
    };
  }

  if (dest && !profile.destinationOpen && !profile.vibe) {
    if (/tulum/.test(dest.toLowerCase())) {
      return {
        message: insight
          ? `${insight} Are you leaning beach clubs and later nights, or a quieter villa and cenotes pace?`
          : "Are you leaning beach clubs and later nights, or a quieter villa and cenotes pace?",
        suggestions: contextChipsForBeat("vibe", profile),
        beat: "vibe",
      };
    }
    if (isBeachDest(dest)) {
      return {
        message:
          "Should the days stay social and beach-led, or quieter with a private villa pace?",
        suggestions: contextChipsForBeat("vibe", profile),
        beat: "vibe",
      };
    }
    if (isSkiDest(dest, profile.vibe)) {
      return {
        message: "Powder-first days, a softer apres pace, or a balanced mix?",
        suggestions: contextChipsForBeat("vibe", profile),
        beat: "vibe",
      };
    }
    if (/kyoto/.test(dest.toLowerCase())) {
      return {
        message:
          "Temples and slow walks, a food-led itinerary, or a quieter ryokan-centered stay?",
        suggestions: contextChipsForBeat("vibe", profile),
        beat: "vibe",
      };
    }
    if (/lisbon|lisboa/i.test(dest)) {
      return {
        message:
          "Food-led evenings, walkable culture, or a quieter residential base?",
        suggestions: contextChipsForBeat("vibe", profile),
        beat: "vibe",
      };
    }
    return {
      message:
        "What pace fits best: relaxed, food-forward, livelier nights, or a mix?",
      suggestions: contextChipsForBeat("vibe", profile),
      beat: "vibe",
    };
  }

  if (missing.includes("travelers")) {
    return {
      message:
        "How many people are coming? I'll sort private rooms vs shared once I know the crew.",
      suggestions: contextChipsForBeat("travelers", profile),
      beat: "travelers",
    };
  }

  const roomingOpen =
    Boolean(profile.needsRoomingProbe) ||
    (Boolean(profile.attendees.travelerCount || profile.travelerMix?.travelerCount) &&
      !(
        (profile.travelerMix?.couples || 0) +
          (profile.travelerMix?.solos || 0) +
          (profile.travelerMix?.shared || 0) >
        0
      ) &&
      (profile.audience === "friends" ||
        profile.archetype === "friends_weekend" ||
        profile.archetype === "ski" ||
        profile.archetype === "bachelor_bachelorette" ||
        profile.purpose === "boys_trip" ||
        profile.purpose === "girls_trip"));

  // Ask rooming as soon as headcount is known (before dates/origin) so Turn 1/2
  // never skips the natural share-vs-private question.
  if (roomingOpen) {
    return {
      message: roomingProbeMessage({
        travelerCount:
          profile.travelerMix?.travelerCount ||
          profile.attendees.travelerCount,
        purpose: String(profile.purpose || ""),
        vibe: String(profile.vibe || profile.archetype || ""),
        destination: dest,
      }),
      suggestions: contextChipsForBeat("rooming", profile),
      beat: "rooming",
    };
  }

  if (missing.includes("dates")) {
    return {
      message: "Roughly how long, and when are you hoping to go?",
      suggestions: contextChipsForBeat("dates", profile),
      beat: "dates",
    };
  }

  if (missing.includes("origin")) {
    if (/tulum|cancun|cabo/i.test(dest)) {
      return {
        message:
          "Where is everyone flying from? That also decides whether CUN or TQO is the cleaner arrival.",
        suggestions: contextChipsForBeat("origin", profile),
        beat: "origin",
      };
    }
    return {
      message: "Where is everyone flying from?",
      suggestions: contextChipsForBeat("origin", profile),
      beat: "origin",
    };
  }

  if (stageReadyToPitch(profile) && !profile.stayStyle) {
    if (/tulum/i.test(dest)) {
      return {
        message:
          "For the stay, would you rather an Aldea Zama villa, a beachfront boutique, or split the week?",
        suggestions: contextChipsForBeat("stay", profile),
        beat: "stay",
      };
    }
    if (/lisbon|lisboa/i.test(dest)) {
      return {
        message:
          "For the base, Príncipe Real, a Chiado boutique, or something simpler in Baixa?",
        suggestions: contextChipsForBeat("stay", profile),
        beat: "stay",
      };
    }
    if (/kyoto/i.test(dest)) {
      return {
        message:
          "Quiet ryokan, a boutique near Gion, or a practical downtown hotel?",
        suggestions: contextChipsForBeat("stay", profile),
        beat: "stay",
      };
    }
    return {
      message: insight
        ? `${insight} Boutique hotel, private apartment, or a mix?`
        : `For ${dest || "the trip"}, boutique hotel, private apartment, or a mix?`,
      suggestions: contextChipsForBeat("stay", profile),
      beat: "stay",
    };
  }

  if (!profile.budget?.tier) {
    return {
      message: "What budget comfort feels right: smart spend, balanced, or a bit of luxury?",
      suggestions: contextChipsForBeat("budget", profile),
      beat: "budget",
    };
  }

  if (stageReadyToPitch(profile)) {
    return {
      message: insight
        ? `${insight} Shall I lock the brief, or refine one piece first?`
        : `I have a clear angle. Shall I lock the brief, or refine one piece first?`,
      suggestions: contextChipsForBeat("lockin", profile),
      beat: "lockin",
    };
  }

  const brief = buildTripBrief(profile);
  return {
    message: `Here is what I have: ${brief.route}, ${brief.datesLabel}, ${brief.travelersLabel}. Say got it when you want me to search, or tell me what to refine.`,
    suggestions: contextChipsForBeat("lockin", profile),
    beat: "lockin",
  };
}

function sanitizeSuggestionChips(
  suggestions: string[],
  profile: TripProfile,
  beat?: ChipBeat,
): string[] {
  const destKnown = Boolean(
    profile.destination || profile.destinations[0] || profile.destinationOpen,
  );
  let chips = suggestions
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !isBadSuggestionChip(s))
    .filter((s) => {
      // Once a destination is known, drop generic destination-picker chips,
      // except on the origin beat where hubs like Mexico City are valid.
      if (!destKnown || !STATIC_DEST_CHIPS.test(s)) return true;
      return beat === "origin";
    });

  return takeThree(chips);
}


const cityKeyOf = (v: string) => sameCityKey(v);

function cardCityName(city: string, generated?: string): string {
  const name = properCityName(city);
  const fromGuide = properCityName(generated);
  if (!fromGuide) return name;
  if (/^[A-Z]{2,3}$/.test(fromGuide) && name && fromGuide !== name) return name;
  return fromGuide;
}

function discussedNextCity(profile: TripProfile, reply: string): string | null {
  const next = pendingAreaCities(profile)[0];
  if (!next) return null;
  const focus = areaDiscussion(reply);
  if (!focus) return null;
  const cities = (profile.cityStops || []).map((c) => c.city);
  const inFocus = cities.filter((c) => mentionsCity(focus, c));
  const mentioned = inFocus.length ? inFocus : cities.filter((c) => mentionsCity(reply, c));
  if (mentioned.length && !mentioned.some((c) => sameCityKey(c) === sameCityKey(next))) return null;
  if (inFocus.length > 1) return null;
  return next;
}

/** Multi-city trips: one area card per city, on the reply discussing that city's stay area. */
async function attachMultiCityAreaGuide(
  profile: TripProfile,
  cities: string[],
  llmGuide: unknown,
  userText: string | undefined,
  assistantMessage: string,
): Promise<{ areaGuide: AreaGuideWithPhotos | null; profile: TripProfile; profilePatch: Partial<TripProfile> }> {
  const shown = [...(profile.orientedCities || [])];
  let cityAreas = [...(profile.cityAreas || [])];
  let current = profile.areaGuideCity;
  let text = String(userText || "");
  const tap = text.trim().match(/^(base us in\s+.+?)\s+in\s+(.+)$/i);
  if (tap) {
    const city = cities.find((c) => sameCityKey(c) === sameCityKey(tap[2]));
    if (city) text = tap[1] + " in " + city;
  }
  // Card taps send "Base us in <area> in <city>", so an older city's card still saves to its own city.
  const named = cities.find((c) => new RegExp(`\bin ${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\s*$`, "i").test(text.trim()));
  if (named) {
    current = named;
    text = text.trim().slice(0, text.trim().length - named.length - 4).trim();
  }
  if (current && text) {
    const picked = extractPreferredAreaFromText(text)
      || (current === profile.areaGuideCity ? (profile.areaPins || []).map((p) => p.name).find((n) => n && text.toLowerCase().includes(n.toLowerCase())) : null)
      || null;
    if (picked && !cities.some((c) => sameCityKey(c) === sameCityKey(picked))) {
      cityAreas = [...cityAreas.filter((c) => cityKeyOf(c.city) !== cityKeyOf(current!)), { city: properCityName(current), area: picked }];
    }
  }
  const next = discussedNextCity({ ...profile, cityAreas }, assistantMessage);
  const saveChoice: Partial<TripProfile> = { cityAreas };
  if (!next) {
    return { areaGuide: null, profile: mergeTripProfile(profile, saveChoice), profilePatch: saveChoice };
  }
  let guide: AreaGuideWithPhotos | null = null;
  const fromLlm = parseAreaGuide(llmGuide);
  if (fromLlm && sameCityKey(fromLlm.city) === sameCityKey(next)) guide = await enrichAreaGuide(fromLlm);
  if (!guide) {
    const shaped = await runShapingRole({ destination: next, userText: text, groupProfile: profile.groupProfile });
    if (shaped.ok && shaped.object) guide = await enrichAreaGuide(shaped.object);
  }
  if (!guide) {
    return { areaGuide: null, profile: mergeTripProfile(profile, saveChoice), profilePatch: saveChoice };
  }
  guide = { ...guide, city: next };
  const patch: Partial<TripProfile> = {
    ...saveChoice,
    orientedCities: [...shown, next],
    areaGuideCity: next,
    orientedCity: profile.orientedCity || next,
    areaPins: guide.areas
      .filter((a) => Number.isFinite(a.lat) && Number.isFinite(a.lng) && !(a.lat === 0 && a.lng === 0))
      .map((a) => ({ name: a.name, lat: a.lat, lng: a.lng })),
  };
  return { areaGuide: guide, profile: mergeTripProfile(profile, patch), profilePatch: patch };
}

async function attachAreaGuide(
  profile: TripProfile,
  llmGuide: unknown,
  readyToBuild: boolean,
  userText: string | undefined,
  assistantMessage: string,
): Promise<{
  areaGuide: AreaGuideWithPhotos | null;
  profile: TripProfile;
  profilePatch: Partial<TripProfile>;
}> {
  if ((profile.cityStops?.length || 0) < 2 && (profile.flightType === "multi_city" || profile.flightType === "open_jaw")) {
    const synced = syncMultiCity(profile);
    if (synced.cityStops?.length) profile = { ...profile, cityStops: synced.cityStops };
  }
  const cities = (profile.cityStops || []).map((c) => c.city).filter(Boolean);
  if (cities.length >= 2 && !readyToBuild && !profile.skippedCategories?.includes("stays")) {
    return attachMultiCityAreaGuide(profile, cities, llmGuide, userText, assistantMessage);
  }
  const destination = profile.destination || profile.destinations[0];
  const alreadyShown = Boolean(profile.orientedCity && (!destination || sameCityKey(profile.orientedCity) === sameCityKey(destination)));
  const allowed = Boolean(areaDiscussion(assistantMessage)) && cities.length < 2 && !profile.preferredArea?.trim() && !alreadyShown;
  let areaGuide = profile.skippedCategories?.includes("stays") || !allowed
    ? null
    : await resolveAreaGuideForTurn({
    destination: profile.destination || profile.destinations[0],
    orientedCity: profile.orientedCity,
    llmGuide,
    readyToBuild,
    userText,
  });
  if (!areaGuide) {
    return { areaGuide: null, profile, profilePatch: {} };
  }
  areaGuide = { ...areaGuide, city: cardCityName(destination || areaGuide.city, areaGuide.city) };
  const orientedPatch: Partial<TripProfile> = {
    orientedCity: areaGuide.city,
    areaPins: areaGuide.areas
      .filter(
        (a) =>
          Number.isFinite(a.lat) &&
          Number.isFinite(a.lng) &&
          !(a.lat === 0 && a.lng === 0),
      )
      .map((a) => ({ name: a.name, lat: a.lat, lng: a.lng })),
  };
  return {
    areaGuide,
    profile: mergeTripProfile(profile, orientedPatch),
    profilePatch: orientedPatch,
  };
}

function applyHardClose(input: {
  request: IntakeChatRequest;
  profile: TripProfile;
  patch: Partial<TripProfile>;
  last: string;
  assistantMessage?: string;
  suggestions?: string[];
  voiceAha?: boolean;
  voiceReady?: boolean;
}): {
  readyToBuild: boolean;
  readyForApproval: boolean;
  assistantMessage: string;
  suggestions: string[];
  tripBrief: TripBrief | null;
  profile: TripProfile;
  patch: Partial<TripProfile>;
} {
  const userTurnCount = countUserTurns(input.request.messages);
  const refiningAreas = signalsAreaGuideRefine(input.last);
  const takeLead = signalsTakeTheLead(input.last);
  // Broad "sounds good" mid-chat is NOT a hard close - only dive-in / build language.
  const forceClose = shouldForceClose({
    profile: input.profile,
    userTurnCount,
    userText: input.last,
    forceApproval: input.request.forceApproval,
    // Take-the-lead / build always wins over refine phrasing.
    refiningAreas: refiningAreas && !takeLead,
    messages: input.request.messages,
  });
  // Never readyToBuild without people/group understanding (except forceApproval).
  const voiceConfirms =
    Boolean(input.voiceReady) &&
    !/\btake the lead\b/i.test(input.last) &&
    !userDeclinesBuild(input.last) &&
    Boolean(input.profile.destination || input.profile.destinations[0]) &&
    (signalsBuildOfferConfirm(input.last) ||
      userSignalsExplicitBuild(input.last) ||
      /\b(?:build|create|go|do it|yes|yeah|yep|sure|ok(?:ay)?|proceed|search|find|show me|let'?s)\b/i.test(input.last));
  const said = input.assistantMessage || "";
  // If Travis already says it is doing it, build now instead of waiting for another ok.
  const commitsNow =
    !/\btake the lead\b/i.test(input.last) &&
    !userDeclinesBuild(input.last) &&
    Boolean(input.profile.destination || input.profile.destinations[0]) &&
    Boolean(input.profile.dates.start || input.profile.dates.label || input.profile.dates.nights) &&
    !said.includes("?") &&
    (Boolean(input.voiceReady) ||
      /\b(?:i'?ll|i will|i'?m|i am|let me|let'?s)\s+(?:go ahead and\s+)?(?:now\s+)?(?:get|secure|build|building|create|creating|put|putting|lock|locking|set|setting|start|starting|find|finding|search|searching|pull|pulling|look|looking|book|plan|planning|make|making|line|lining|grab|grabbing|handle|handling)\b/i.test(said));
  const skippedCats = input.profile.skippedCategories || [];
  const p = { ...input.profile, ...nextEngagementState(input.request.profile || createEmptyTripProfile(), input.request.messages) };
  const narrowComplete =
    skippedCats.length >= 2 &&
    !said.includes("?") &&
    !/\btake the lead\b/i.test(input.last) &&
    !userDeclinesBuild(input.last) &&
    Boolean(p.destination || p.destinations[0]) &&
    Boolean(p.dates.start || p.dates.label) &&
    (skippedCats.includes("flights") || Boolean(p.origin || p.origins?.[0])) &&
    (skippedCats.includes("stays") || Boolean((p.dates.start && p.dates.end) || p.dates.nights));
  const ahaNow =
    Boolean(input.voiceAha) &&
    !/\btake the lead\b/i.test(input.last) &&
    !userDeclinesBuild(input.last) &&
    shouldSoftPropose({
      profile: input.profile,
      userTurnCount,
      userText: input.last,
      refiningAreas: refiningAreas && !takeLead,
      messages: input.request.messages,
      voiceAha: true,
    });
  const offeredNow =
    assistantOffersBuild(said) &&
    !/\btake the lead\b/i.test(input.last) &&
    !userDeclinesBuild(input.last) &&
    Boolean(p.destination || p.destinations[0]) &&
    Boolean(p.dates.start || p.dates.label || p.dates.nights);
  const needsFlightOrigin =
    !skippedCats.includes("flights") &&
    !p.originFlexible &&
    !(p.origin || p.origins?.[0]) &&
    (skippedCats.length >= 2 || p.flightType === "one_way");
  const needsFlightDate =
    !skippedCats.includes("flights") &&
    p.flightType === "one_way" &&
    !(p.dates.start || p.dates.label);
  const quickComplete =
    (p.intakeScope?.mode === "business" || p.intakeScope?.mode === "quick" || p.engagement?.score === 0) &&
    !userDeclinesBuild(input.last) &&
    Boolean(p.destination || p.destinations[0]) &&
    Boolean(p.dates.start || p.dates.label || p.dates.nights) &&
    Boolean(p.dates.end || p.dates.nights) &&
    (Boolean(input.voiceReady) || Boolean(input.voiceAha) || !said.includes("?"));
  const readyToBuild =
    forceClose ||
    (!needsFlightOrigin && !needsFlightDate && (offeredNow || ahaNow || voiceConfirms || commitsNow || narrowComplete || quickComplete)) ||
    (Boolean(input.request.forceApproval) &&
      hasCloserEssentials(input.profile));

  const voiceAha = Boolean(input.voiceAha);
  const softPropose =
    !readyToBuild &&
    shouldSoftPropose({
      profile: input.profile,
      userTurnCount,
      userText: input.last,
      refiningAreas: refiningAreas && !takeLead,
      messages: input.request.messages,
      voiceAha,
    });

  if (!readyToBuild) {
    const llmReply = input.assistantMessage?.trim() || "";
    // Card only when the voice model flagged aha AND delivered a synthesis with a proposal.
    // Never auto-AHA on an echo or city+"trip" statement.
    const synthesisReady =
      voiceAha &&
      (looksLikeAhaSynthesis(llmReply) ||
        looksLikeGroupSynthesis(llmReply, input.profile));

    if (softPropose && synthesisReady) {
      const propose = llmReply;
      return {
        readyToBuild: false,
        readyForApproval: true,
        assistantMessage: humanizeTravisReply(propose),
        suggestions: sanitizeSuggestionChips(
          closerSuggestionChips(false, input.profile, { softPropose: true }),
          input.profile,
        ),
        tripBrief: buildTripBrief(input.profile),
        profile: input.profile,
        patch: input.patch,
      };
    }

    return {
      readyToBuild: false,
      readyForApproval: false,
      assistantMessage: humanizeTravisReply(llmReply),
      suggestions: sanitizeSuggestionChips(
        input.suggestions?.length
          ? input.suggestions
          : closerSuggestionChips(false, input.profile),
        input.profile,
      ),
      tripBrief: hasCloserEssentials(input.profile)
        ? buildTripBrief(input.profile)
        : null,
      profile: input.profile,
      patch: input.patch,
    };
  }

  // Expert takes the wheel: fill soft stay defaults when missing.
  let profile = input.profile;
  let patch = { ...input.patch };
  if (!profile.stayStyle && /rio|carnival/i.test(String(profile.destination || ""))) {
    patch = { ...patch, stayStyle: "boutique_hotel" };
    profile = mergeTripProfile(profile, { stayStyle: "boutique_hotel" });
  }

  // Keep the LLM's own closing reply when present. Never force slang overwrite.
  const llmReply = input.assistantMessage?.trim();
  let honestCloser = (llmReply || "")
    .replace(/[^.!?]*\b(?:want me to|shall i|should i|ready to)\b[^.!?]*\?\s*$/i, "")
    .trim() || llmReply || "";
  // Closing means areaGuide is null: never claim we're dropping a neighborhood guide.
  honestCloser = enforceFirstPersonVoice(honestCloser)
    .replace(
      /\b(?:dropping|showing|here(?:'?s| is)(?: a)?)\s+(?:a\s+)?(?:neighborhood|area)\s+guide\b[^.?!]*[.?!]?\s*/gi,
      "",
    )
    .replace(/\b\d+-day\b/gi, (m) => {
      // Don't invent trip lengths the user never stated.
      const nights = profile.dates.nights;
      if (nights && m === `${nights + 1}-day`) return m;
      if (profile.dates.start && profile.dates.end) return m;
      return "this trip";
    })
    .replace(/^(Got it,?\s*|Understood,?\s*|Noted,?\s*)/i, "");

  return {
    readyToBuild: true,
    readyForApproval: true,
    assistantMessage: humanizeTravisReply(honestCloser),
    suggestions: closerSuggestionChips(true, profile),
    tripBrief: buildTripBrief(profile),
    profile,
    patch,
  };
}

export { stripEmDashes as sanitizeEmDashes };

function tasteContextFromProfile(profile: TripProfile, text?: string) {
  const taste = buildTasteSlice({
    text,
    purpose: profile.purpose,
    vibe: profile.vibe,
    prior: {
      archetype: profile.archetype,
      dietary: profile.dietary?.profiles,
      mixedGroup: profile.dietary?.mixedGroup,
      dietaryNotes: profile.dietary?.notes,
      discoveryStyle: profile.discoveryStyle,
    },
  });
  return {
    taste,
    destination: profile.destination || profile.destinations[0],
    travelerMix: profile.travelerMix,
    guestRoster: profile.guestRoster,
    needsRoomingProbe: profile.needsRoomingProbe,
  };
}

function extractJsonObject(text: string): unknown | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || text.trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

function buildIntakePrompt(request: IntakeChatRequest, prior: TripProfile): string {
  const userTurnCount = countUserTurns(request.messages);
  const gatheringGoals = missingCoreJuice(prior, request.messages);
  return JSON.stringify({
    messages: request.messages,
    profile: prior,
    forceApproval: Boolean(request.forceApproval),
    userTurnCount,
    /** Background goals to learn eventually. NOT a script or questionnaire. */
    gatheringGoals,
    ...(request.originHintCity && !(prior.origin || prior.origins?.[0] || prior.originFlexible)
      ? { originHintCity: request.originHintCity }
      : {}),
    notes: [
      "You drive the conversation like a person. Extract everything the latest user message already implies. NEVER re-ask known facts.",
      "gatheringGoals are background context only: learn them naturally over turns. Do NOT dump them as a form, chip wall, or Budget-af / Smart saver / Luxury only script.",
      "Pick up the user's actual words. Ask ONE natural follow-up. If they get excited about a topic (food, nightlife, a place), go deeper on THAT before moving on.",
      "Move to the next missing goal only when the current topic is covered or they give a short answer / change subject.",
      "Style: 'Seven, love it. Who's the crew?' Dig into people before logistics. Soft assumptions they can correct.",
      "HARD BAN: Understood / Got it / Noted / Sounds great / immediately brings X to mind / is an incredible experience / vibrant / diverse experiences / offers something for everyone / whether you're looking for. Never echo the user.",
      "HARD BAN canned field questions and preset chips: Budget af / Smart saver / Luxury only, Flying from NYC, Ski weekend, Wedding is fixed, generic adventure-or-chill when they already named a vibe.",
      "HARD BAN micro-logistics A-or-B: never ask cabs vs car service, same-night transitions, or Lapa vs Zona Sul as a binary.",
      "AHA moment: once the profile is rich (people + dynamics + basics filled or reasonably inferred), synthesize THIS group specifically (who they are, the trip you have in mind, 1-2 concrete details only this chat would know). Offer to build. No generic 'good read on this crew' line. readyToBuild stays false until they confirm.",
      `Soft-propose only after enough understanding and >=3 user turns (current userTurnCount=${userTurnCount}). Missing logistics alone must never force a form question.`,
      "If they say 'You take the lead' / 'you pick' / 'take the wheel', it means 'I don't know, recommend something concrete on the current topic and keep gathering info'. Give a specific recommendation and ask the next natural question. NEVER offer the trip card or set readyToBuild from 'You take the lead'.",
      "When traveling with a girlfriend, partner, spouse, or specific friend, naturally ask about them and what they enjoy (food, pace, experiences) before building.",
      "If originHintCity is provided and origin is still missing, naturally ask once if they are flying out of that city.",
      "areaGuide for ANY city: 3-4 areas with real lat/lng, vibe, bestFor, stayStyle, photoQuery, plus whatsappPollOptions. Re-show a refined areaGuide when they ask to adjust neighborhoods.",
      "Yearless months must become dates.label with the next upcoming year relative to the current date, never a bare month. Never ask the traveler for public event dates; use webResearch and propose the next upcoming occurrence.",
      "On multi-city trips, an event anchors the stay in the city where it happens. If that city is not first, start the trip earlier by the total nights in the preceding cities and keep each city's stated nights.",
      "Keep replies to 1 to 2 short sentences. One question max unless a second pulls several facts at once. Zero long em dashes.",
      "Suggestion chips ONLY when they speed a real binary/ternary choice. Open questions return []. At the AHA moment prefer Let's dive in / Build my trip. Mid-chat often returns zero chips. Geo departure chip is fine when offered by the client.",
      "Never invent couples from a headcount. Lock friend-named places into userRecommendations.",
      "Zero fake scarcity. Warm curiosity is the close. No help-desk filler. No bro-y slang.",
    ],
  });
}

async function finalizeLlmTurn(input: {
  request: IntakeChatRequest;
  prior: TripProfile;
  llmObject: IntakeLlmObject;
  model: string;
  tier: IntelligenceTier;
  fallbackReason?: string | null;
  latencyMs?: number;
  costMicrocents?: number;
}): Promise<IntakeChatResponse> {
  const { request, prior, llmObject, model, tier } = input;
  const rawPatch = normalizeNullableProfilePatch(llmObject.profilePatch);
  const last = lastUserMessage(request.messages);
  const localPatch = extractProfilePatchFromText(last, prior);
  let patch = sanitizeCouplesFromPatch(
    { ...localPatch, ...rawPatch },
    last,
  );
  // An explicit day range parsed from the traveler's words wins over the LLM dates,
  // which often come back as a month label with a null end.
  if (localPatch.dates?.start && localPatch.dates?.end) {
    patch = {
      ...patch,
      dates: {
        ...(patch.dates || {}),
        start: localPatch.dates.start,
        end: localPatch.dates.end,
        label: localPatch.dates.label || patch.dates?.label,
      },
    };
  }
  // Prefer a year-qualified local month label over a bare LLM "February".
  if (
    localPatch.dates?.label &&
    /\b20\d{2}\b/.test(localPatch.dates.label) &&
    patch.dates?.label &&
    !/\b20\d{2}\b/.test(patch.dates.label)
  ) {
    patch = {
      ...patch,
      dates: { ...patch.dates, label: localPatch.dates.label },
    };
  }
  if (patch.dates?.start && patch.dates?.end) {
    const guarded = ensureFutureDateRange(patch.dates.start, patch.dates.end);
    patch.dates = {
      ...patch.dates,
      start: guarded.start,
      end: guarded.end,
      label: ensureYearOnMonthLabel(patch.dates.label, {
        start: guarded.start,
      }),
    };
  } else if (patch.dates?.start) {
    const guarded = ensureFutureDateRange(patch.dates.start, patch.dates.start);
    patch.dates = {
      ...patch.dates,
      start: guarded.start,
      label: ensureYearOnMonthLabel(patch.dates.label, {
        start: guarded.start,
      }),
    };
  } else if (patch.dates?.label) {
    patch.dates = {
      ...patch.dates,
      label: ensureYearOnMonthLabel(patch.dates.label),
    };
  }
  const mergedPatch = mergeTripProfile(createEmptyTripProfile(), patch);
  let profile = mergeTripProfile(prior, {
    ...patch,
    activities: mergedPatch.activities,
    origins: mergedPatch.origins,
    destinations: mergedPatch.destinations,
    nonNegotiables: mergedPatch.nonNegotiables,
    userRecommendations: mergedPatch.userRecommendations,
  });

  const missing = missingSearchFields(profile);
  const closed = applyHardClose({
    request,
    profile,
    patch,
    last,
    assistantMessage: llmObject.assistantMessage,
    suggestions: llmObject.suggestions,
  });
  profile = closed.profile;
  patch = closed.patch;

  const skipGuide = closed.readyToBuild || closed.readyForApproval;
  const guided = skipGuide
    ? { areaGuide: null as AreaGuideWithPhotos | null, profile, profilePatch: {} }
    : await attachAreaGuide(
        profile,
        "areaGuide" in llmObject ? (llmObject as { areaGuide?: unknown }).areaGuide : null,
        false,
        last,
        closed.assistantMessage,
      );
  profile = guided.profile;
  patch = { ...patch, ...guided.profilePatch };

  const fallbackReason = input.fallbackReason ?? null;
  const latencyMs = input.latencyMs ?? 0;
  logIntakeSuccess({ model, latencyMs, fallbackReason });

  return {
    assistantMessage: closed.assistantMessage,
    profile,
    profilePatch: patch,
    missingFields: missing,
    readyForApproval: closed.readyForApproval,
    readyToBuild: closed.readyToBuild,
    tripBrief: closed.tripBrief,
    suggestions: skipGuide
      ? closed.suggestions
      : sanitizeSuggestionChips(
          hasCloserEssentials(profile)
            ? closerSuggestionChips(false)
            : llmObject.suggestions || [],
          profile,
        ).filter((s) => !isBuildSuggestionChip(s)),
    areaGuide: guided.areaGuide,
    meta: {
      usedLlm: true,
      model,
      tier,
      fallbackReason,
      latencyMs,
      costMicrocents: input.costMicrocents ?? 0,
    },
  };
}

async function tryStructuredIntake(
  request: IntakeChatRequest,
  prior: TripProfile,
  startedAt: number,
): Promise<IntakeChatResponse> {
  const remaining = remainingLlmBudgetMs(startedAt);
  const timeoutMs = clampAttemptTimeoutMs(
    STRUCTURED_ATTEMPT_TIMEOUT_MS,
    remaining,
  );
  if (timeoutMs < 250) {
    throw new Error("wall-clock budget exhausted before structured attempt");
  }
  // At most 2 fast models so 2 × 8s stays under the 32s wall-clock budget.
  const models = pickIntakeModels(
    INTAKE_STRUCTURED_PREFERRED,
    resolveTierModels("structured"),
  );
  const last = lastUserMessage(request.messages);
  const promptCtx = tasteContextFromProfile(prior, last);
  const result = await generateStructured({
    schema: IntakeLlmSchema,
    system: buildIntakeChatSystemPrompt(promptCtx),
    prompt: buildIntakePrompt(request, prior),
    tier: "structured",
    models,
    timeoutMs,
    deadlineAt: startedAt + TOTAL_LLM_BUDGET_MS,
  });
  const llmObject = parseIntakeLlmObject(result.object);
  return await finalizeLlmTurn({
    request,
    prior,
    llmObject,
    model: result.model,
    tier: result.tier,
    latencyMs: result.latencyMs,
    costMicrocents: result.costMicrocents,
  });
}

async function tryTextJsonFallback(
  request: IntakeChatRequest,
  prior: TripProfile,
  structuredFailureReason: string,
  startedAt: number,
): Promise<IntakeChatResponse> {
  const remaining = remainingLlmBudgetMs(startedAt);
  const timeoutMs = clampAttemptTimeoutMs(TEXT_FALLBACK_TIMEOUT_MS, remaining);
  if (timeoutMs < 250) {
    throw new Error("wall-clock budget exhausted before text fallback");
  }
  const models = pickIntakeModels(
    INTAKE_TEXT_PREFERRED,
    resolveTierModels("fast"),
  );
  const lastMsg = lastUserMessage(request.messages);
  const promptCtx = tasteContextFromProfile(prior, lastMsg);
  const result = await generateTravisText({
    system: [
      buildIntakeChatSystemPrompt(promptCtx),
      "Return a single JSON object only (no markdown) with keys:",
      "assistantMessage (string), profilePatch (object with nullable fields), suggestions (string[]), readyForApproval (boolean), areaGuide (object|null).",
      "If you cannot fill a field, use null. Never use long em dashes.",
    ].join("\n"),
    prompt: buildIntakePrompt(request, prior),
    tier: "fast",
    models,
    timeoutMs,
    deadlineAt: startedAt + TOTAL_LLM_BUDGET_MS,
  });

  const fallbackReason = `structured-failed: ${structuredFailureReason}`;
  const parsed = extractJsonObject(result.text);
  if (!parsed) {
    // Conversational text without JSON: keep the reply, merge local extraction.
    const last = lastUserMessage(request.messages);
    const localPatch = extractProfilePatchFromText(last, prior);
    let profile = mergeTripProfile(prior, localPatch);
    const missing = missingSearchFields(profile);
    const closed = applyHardClose({
      request,
      profile,
      patch: localPatch,
      last,
      assistantMessage: result.text,
    });
    profile = closed.profile;
    const guided =
      closed.readyToBuild || closed.readyForApproval
        ? { areaGuide: null as AreaGuideWithPhotos | null, profilePatch: {} }
        : await attachAreaGuide(profile, null, false, last, closed.assistantMessage);
    profile = mergeTripProfile(profile, guided.profilePatch);
    logIntakeSuccess({
      model: result.model,
      latencyMs: result.latencyMs,
      fallbackReason,
    });
    return {
      assistantMessage: closed.assistantMessage,
      profile,
      profilePatch: { ...closed.patch, ...guided.profilePatch },
      missingFields: missing,
      readyForApproval: closed.readyForApproval,
      readyToBuild: closed.readyToBuild,
      tripBrief: closed.tripBrief,
      suggestions: closed.suggestions,
      areaGuide: guided.areaGuide,
      meta: {
        usedLlm: true,
        model: result.model,
        tier: result.tier,
        fallbackReason,
        latencyMs: result.latencyMs,
        costMicrocents: result.costMicrocents,
      },
    };
  }

  const llmObject = parseIntakeLlmObject(parsed);
  return await finalizeLlmTurn({
    request,
    prior,
    llmObject,
    model: result.model,
    tier: result.tier,
    fallbackReason,
    latencyMs: result.latencyMs,
    costMicrocents: result.costMicrocents,
  });
}

/**
 * Prefer local explicit calendar dates over an LLM mid-month overwrite.
 * Prefer local recommendations / roster when LLM returns junk.
 */
function mergeExtractWithLocal(
  localPatch: Partial<TripProfile>,
  extractPatch: Partial<TripProfile>,
  last: string,
  prior: TripProfile = createEmptyTripProfile(),
): Partial<TripProfile> {
  const combined = sanitizeCouplesFromPatch(
    { ...localPatch, ...extractPatch },
    last,
  );

  // Explicit local dates always win over fuzzy LLM mid-month.
  const localExplicit =
    Boolean(localPatch.dates?.start && localPatch.dates?.end) &&
    Boolean(parseNaturalMonthDayRange(last, new Date().toISOString().slice(0, 10)) ||
      /\d{4}-\d{2}-\d{2}/.test(last));
  if (localExplicit && localPatch.dates) {
    combined.dates = {
      ...(combined.dates || {}),
      ...localPatch.dates,
    };
  }

  // Never keep "[object Object]" recommendations.
  const recs = normalizeRecommendationList(
    combined.userRecommendations ??
      extractPatch.userRecommendations ??
      localPatch.userRecommendations,
  );
  if (recs.length) combined.userRecommendations = recs;
  else delete combined.userRecommendations;

  // Clean guest names ("Maia are" -> "Maia"); drop ALL synthetic placeholders.
  if (combined.guestRoster?.length) {
    combined.guestRoster = combined.guestRoster
      .map((g) => ({
        ...g,
        name: cleanGuestName(g.name),
        partnerName: g.partnerName
          ? cleanGuestName(g.partnerName)
          : g.partnerName,
      }))
      .filter(
        (g) =>
          g.name &&
          !isPlaceholderGuestName(g.name) &&
          !(g.partnerName && isPlaceholderGuestName(g.partnerName)),
      );
    if (!combined.guestRoster.length) delete combined.guestRoster;
  }

  // Preserve prior couples when a later extract zeros them.
  if (
    (prior.attendees?.couples || 0) > 0 &&
    combined.attendees &&
    (combined.attendees.couples == null || combined.attendees.couples === 0) &&
    !/\b0\s+couples?\b|\bno couples?\b/i.test(last)
  ) {
    combined.attendees = {
      ...combined.attendees,
      couples: prior.attendees.couples,
    };
  }

  // Neighborhood / boutique confirm must not flip shared → N solos / private rooms.
  if (
    !signalsExplicitRoomingChange(last) &&
    ((prior.travelerMix?.shared || 0) > 0 || (prior.attendees?.shared || 0) > 0)
  ) {
    const priorShared =
      prior.travelerMix?.shared || prior.attendees?.shared || 0;
    const priorSolos = prior.travelerMix?.solos || prior.attendees?.solos || 0;
    const priorCouples =
      prior.travelerMix?.couples || prior.attendees?.couples || 0;
    const nextShared =
      combined.travelerMix?.shared ?? combined.attendees?.shared ?? 0;
    const nextSolos =
      combined.travelerMix?.solos ?? combined.attendees?.solos ?? 0;
    if (priorShared > 0 && nextShared === 0 && nextSolos >= priorShared) {
      const restored = computeTravelerMix({
        couples: priorCouples,
        solos: priorSolos,
        shared: priorShared,
        travelerCount:
          prior.travelerMix?.travelerCount ||
          prior.attendees.travelerCount ||
          undefined,
      });
      combined.travelerMix = restored;
      combined.attendees = {
        ...(combined.attendees || prior.attendees),
        couples: restored.couples,
        solos: restored.solos,
        shared: restored.shared,
        travelerCount: restored.travelerCount,
        childrenAges:
          combined.attendees?.childrenAges ||
          prior.attendees.childrenAges ||
          [],
      };
    }
  }

  return combined;
}

/** True when the user explicitly changed rooming (not just boutique / Ipanema). */
export function signalsExplicitRoomingChange(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return /\b(?:own rooms?|private rooms?|everyone wants? (?:their|his|her) own|no sharing|we(?:'re| are)? sharing|all sharing|the rest(?: of us)? (?:can )?shar(?:e|ing)|\d+\s+(?:solos?|singles?|shared|couples?)|some want own)\b/i.test(
    t,
  );
}

/** Parallel extract + voice (+ early shaping) intake turn. */
async function runParallelIntakeRoles(
  request: IntakeChatRequest,
  prior: TripProfile,
  startedAt: number,
): Promise<IntakeChatResponse> {
  const deadlineAt = startedAt + TOTAL_LLM_BUDGET_MS;
  const last = lastUserMessage(request.messages);
  const modelsUsed: RoleTelemetry[] = [];

  const localEarly = extractProfilePatchFromText(last, prior);
  // Keyword guesses never set the occasion or vibe; the model reads those from context.
  delete localEarly.purpose;
  delete localEarly.vibe;
  delete localEarly.archetype;
  // 1) extract + voice in parallel
  const [extractResult, voiceResult] = await Promise.all([
    runExtractRole({
      messages: request.messages,
      prior,
      deadlineAt,
    }),
    runVoiceRole({
      messages: request.messages,
      originHintCity: request.originHintCity,
      prior: mergeTripProfile(prior, localEarly),
      gatheringGoals: filterGoalsForSkipped(
        missingCoreJuice(mergeTripProfile(prior, localEarly), request.messages),
        nextSkippedCategories(prior, request.messages),
      ),
      deadlineAt,
    }),
  ]);
  modelsUsed.push(extractResult.telemetry, voiceResult.telemetry);
  // No canned replies: without a model reply the client shows a connection notice.
  if (!voiceResult.object?.reply?.trim()) {
    throw new Error(`intake voice unavailable: ${voiceResult.error || "empty reply"}`);
  }

  const localPatch = localEarly;
  const extractPatch = extractResult.object
    ? extractObjectToPatch(extractResult.object)
    : {};
  let patch = mergeExtractWithLocal(localPatch, extractPatch, last, prior);
  if (patch.origin !== undefined || patch.origins) {
    const hubs = (patch.origins || []).filter(isPlausibleOrigin);
    const origin = isPlausibleOrigin(patch.origin) ? patch.origin : hubs[0];
    patch = { ...patch, origin, origins: hubs.length ? hubs : origin ? [origin] : undefined };
    if (!origin) {
      delete patch.origin;
      delete patch.origins;
    }
  }
  if (request.originHintCity && refersToCurrentLocation(last)) {
    patch = { ...patch, origin: request.originHintCity.trim(), origins: [request.originHintCity.trim()], originFlexible: false };
  }

  if (!userStatedTripSpan(request.messages) || !(patch.dates?.start && patch.dates?.end)) {
    const todayIso = currentDate();
    const userTexts = request.messages.filter((m) => m.role === "user").map((m) => m.content);
    const hasRange = userTexts.some((t) => parseNaturalMonthDayRange(t, todayIso));
    const latestDated = [...userTexts].reverse().find((t) =>
      /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b/i.test(t),
    );
    const single = hasRange || !latestDated ? null : parseNaturalSingleDay(latestDated, todayIso);
    if (single) {
      patch = { ...patch, dates: { ...(patch.dates || {}), start: single, end: undefined } };
    }
  }
  if ((prior.sharedLinks?.some((l) => l.status === "ok") || prior.webResearch?.length) && !patch.dates?.start && !prior.dates?.start) {
    const firstAnchor = [...(prior.anchorEvents || []), ...(patch.anchorEvents || [])]
      .filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a.date || ""))
      .sort((a, b) => a.date!.localeCompare(b.date!))[0];
    if (firstAnchor) {
      const eventRoute = syncMultiCity({
        flightType: patch.flightType || prior.flightType || nextFlightIntent(prior, request.messages).flightType,
        cityStops: patch.cityStops || prior.cityStops,
        flightLegs: patch.flightLegs || prior.flightLegs,
        origin: patch.origin || prior.origin,
        origins: prior.origins,
        dates: prior.dates,
      }, prior);
      const first = tripStartForEvent(eventRoute, firstAnchor);
      patch = { ...patch, dates: { ...(patch.dates || {}), start: first } };
    }
  }
  if (patch.dates?.start && !patch.dates.end) {
    const guarded = ensureFutureDateRange(patch.dates.start, patch.dates.start);
    patch = { ...patch, dates: { ...patch.dates, start: guarded.start } };
  }
  if (
    patch.originFlexible &&
    !prior.originFlexible &&
    !localPatch.originFlexible &&
    !/\b(?:flexible|tbd|later|any(?:where| city)|whatever|doesn'?t matter|not sure)\b/i.test(last)
  ) {
    patch = { ...patch, originFlexible: undefined };
  }

  // Guard dates.
  if (patch.dates?.start && patch.dates?.end) {
    const future = ensureFutureDateRange(patch.dates.start, patch.dates.end, currentDate());
    const adjusted = adjustProposedDates(future.start, future.end, request.messages.filter((m) => m.role === "user").map((m) => m.content), currentDate());
    const guarded = { start: adjusted.start, end: adjusted.end };
    patch.dates = {
      ...patch.dates,
      start: guarded.start,
      end: guarded.end,
      label: ensureYearOnMonthLabel(patch.dates.label, {
        start: guarded.start,
      }),
    };
  } else if (patch.dates?.label) {
    patch.dates = {
      ...patch.dates,
      label: ensureYearOnMonthLabel(patch.dates.label),
    };
  }

  // Persist chosen neighborhood from "Base us in X" / confirm / voice focus.
  {
    const fromText = extractPreferredAreaFromText(last);
    const fromFocus =
      voiceResult.object?.areaFocus &&
      (signalsNeighborhoodOrStayConfirm(last) ||
        voiceResult.object.readyToBuild ||
        /\bbase us in\b/i.test(last))
        ? voiceResult.object.areaFocus
        : null;
    const preferredRaw = fromText || fromFocus || null;
    const preferred =
      preferredRaw && isPlausiblePreferredArea(preferredRaw)
        ? preferredRaw
        : null;
    if (preferred) {
      patch = { ...patch, preferredArea: preferred };
    }
  }

  let profile = sanitizeLiveIntakeProfile(
    mergeTripProfile(prior, patch),
    request.messages,
    prior,
  );
  patch = {
    ...patch,
    dates: profile.dates,
    preferredArea: profile.preferredArea,
  };
  // Never clobber previously extracted couples on later turns.
  if (
    (prior.attendees?.couples || 0) > 0 &&
    (profile.attendees?.couples || 0) === 0 &&
    !/\b0\s+couples?\b|\bno couples?\b/i.test(last)
  ) {
    profile = mergeTripProfile(profile, {
      attendees: {
        ...profile.attendees,
        couples: prior.attendees.couples,
        travelerCount:
          profile.travelerMix?.travelerCount ||
          profile.attendees.travelerCount ||
          prior.attendees.travelerCount,
        childrenAges: profile.attendees.childrenAges || [],
      },
    });
    if (profile.travelerMix && prior.travelerMix) {
      profile = mergeTripProfile(profile, {
        travelerMix: {
          ...profile.travelerMix,
          couples: Math.max(
            profile.travelerMix.couples,
            prior.travelerMix.couples,
          ),
        },
      });
    }
  }

  // Sync attendees <-> travelerMix on every turn (counts + couple/solo/shared).
  {
    const mix = profile.travelerMix;
    const att = profile.attendees;
    const couples = mix?.couples ?? att.couples ?? 0;
    const solos = mix?.solos ?? att.solos ?? 0;
    const shared = mix?.shared ?? att.shared ?? 0;
    const synced = computeTravelerMix({
      couples,
      solos,
      shared,
      travelerCount:
        mix?.travelerCount ||
        att.travelerCount ||
        couples * 2 + solos + shared ||
        undefined,
    });
    if (synced.travelerCount > 0) {
      profile = mergeTripProfile(profile, {
        travelerMix: synced,
        attendees: {
          ...att,
          couples: synced.couples,
          solos: synced.solos,
          shared: synced.shared,
          travelerCount: synced.travelerCount,
          childrenAges: att.childrenAges || [],
        },
      });
      patch = {
        ...patch,
        travelerMix: synced,
        attendees: {
          ...(patch.attendees || att),
          couples: synced.couples,
          solos: synced.solos,
          shared: synced.shared,
          travelerCount: synced.travelerCount,
          childrenAges: att.childrenAges || [],
        },
      };
    }
  }

  // Drop leftover placeholder roster entries.
  if (profile.guestRoster?.length) {
    const cleaned = profile.guestRoster.filter(
      (g) => g.name && !isPlaceholderGuestName(g.name),
    );
    if (cleaned.length !== profile.guestRoster.length) {
      profile = { ...profile, guestRoster: cleaned };
      patch = { ...patch, guestRoster: cleaned };
    }
  }

  const voice = voiceResult.object;
  if (extractResult.object?.groupProfile?.corrected && patch.groupProfile) {
    profile = { ...profile, groupProfile: patch.groupProfile };
  }
  if ((voice.askedAboutGroup || voice.groupTurn) && !voice.readyToBuild) {
    const previous = Math.max(
      prior.groupQuestions || 0,
      request.messages.filter((m) => m.role === "assistant" && asksAboutGroup(m.content)).length,
    );
    profile = { ...profile, groupQuestions: previous + 1 };
    patch = { ...patch, groupQuestions: previous + 1 };
  }
  const voiceReady = Boolean(voice?.readyToBuild);
  const route = syncMultiCity({
    ...profile,
    flightType: profile.flightType || nextFlightIntent(prior, request.messages).flightType,
  }, prior);
  if (route.cityStops?.length) profile = { ...profile, cityStops: route.cityStops };

  // Generate a single-city guide only after seeing what Travis actually replied.
  // Multi-city guides are generated by attachAreaGuide for the matching city.
  let llmGuide: unknown = null;
  const dest = profile.destination || profile.destinations[0] || "";
  const showGuide =
    !nextSkippedCategories(prior, request.messages).includes("stays") &&
    (profile.cityStops?.length || 0) < 2 &&
    Boolean(dest) &&
    Boolean(areaDiscussion(voice?.reply)) &&
    !profile.preferredArea?.trim() &&
    !(profile.orientedCity && sameCityKey(profile.orientedCity) === sameCityKey(dest)) &&
    remainingLlmBudgetMs(startedAt) > 500;
  if (showGuide) {
    const shaping = await runShapingRole({
      destination: properCityName(dest),
      userText: last,
      groupProfile: profile.groupProfile,
      areaFocus: voice?.areaFocus,
      deadlineAt,
    });
    modelsUsed.push(shaping.telemetry);
    if (shaping.ok && shaping.object) llmGuide = shaping.object;
  }

  const closed = applyHardClose({
    request,
    profile,
    patch,
    last,
    assistantMessage: voice?.reply,
    suggestions: voice?.suggestions,
    voiceAha: Boolean(voice?.aha),
    voiceReady,
  });
  profile = closed.profile;
  patch = closed.patch;

  const skipGuide = closed.readyToBuild || closed.readyForApproval;
  const guided = skipGuide
    ? {
        areaGuide: null as AreaGuideWithPhotos | null,
        profile,
        profilePatch: {} as Partial<TripProfile>,
      }
    : await attachAreaGuide(profile, llmGuide, false, last, closed.assistantMessage);
  profile = guided.profile;
  patch = { ...patch, ...guided.profilePatch };

  const usedLlm = extractResult.ok || voiceResult.ok;
  const costMicrocents = modelsUsed.reduce(
    (sum, t) => sum + Math.round(t.costCents * 10_000),
    0,
  );
  const latencyMs = Date.now() - startedAt;
  const primaryModel =
    voiceResult.ok
      ? voiceResult.model
      : extractResult.ok
        ? extractResult.model
        : "local-heuristic";

  const assistantMessage = closed.assistantMessage;

  logIntakeSuccess({
    model: primaryModel,
    latencyMs,
    fallbackReason: usedLlm
      ? null
      : "partial-roles",
  });

  return {
    assistantMessage: humanizeTravisReply(assistantMessage),
    profile,
    profilePatch: patch,
    missingFields: missingSearchFields(profile),
    readyForApproval: closed.readyForApproval,
    readyToBuild: closed.readyToBuild,
    tripBrief: closed.tripBrief,
    suggestions: skipGuide
      ? closed.suggestions.filter((s) => !isBadSuggestionChip(s))
      : sanitizeSuggestionChips(voice?.suggestions || [], profile).filter(
          (s) => !isBuildSuggestionChip(s),
        ),
    areaGuide: guided.areaGuide,
    meta: {
      usedLlm: true,
      model: primaryModel,
      tier: "structured",
      fallbackReason: null,
      latencyMs,
      costMicrocents,
      modelsUsed,
    },
  };
}

/** Prefer a one-tap geo origin chip when departure is still open. */
function withOriginHint(
  response: IntakeChatResponse,
  request: IntakeChatRequest,
): IntakeChatResponse {
  const city = request.originHintCity?.trim() || null;
  const out: IntakeChatResponse = {
    ...response,
    originHintCity: city,
  };
  if (!city) return out;
  if (
    response.profile.origin ||
    response.profile.origins?.[0] ||
    response.profile.originFlexible ||
    response.profile.skippedCategories?.includes("flights")
  ) {
    return out;
  }
  const chip = `Flying from ${city}`;
  const rest = (response.suggestions || []).filter(
    (s) => !/^Flying from /i.test(s),
  );
  return {
    ...out,
    suggestions: [chip, ...rest].slice(0, 3),
  };
}

function filterGoalsForSkipped<T extends string>(
  goals: T[],
  skipped: string[],
): T[] {
  return goals.filter((g) => {
    if (skipped.includes("stays") && /stay|room|area|neighbo/i.test(g)) return false;
    if (skipped.includes("activities") && /activit|taste|goal/i.test(g)) return false;
    if (skipped.includes("flights") && /departure|origin|flight/i.test(g)) return false;
    return true;
  });
}

/**
 * Record skipped categories and whether Travis offered to build, and stop
 * asking about dismissed categories.
 */
function applyConversationState(
  response: IntakeChatResponse,
  request: IntakeChatRequest,
): IntakeChatResponse {
  const prior = request.profile || createEmptyTripProfile();
  const { skippedCategories: skipped, ...engagementState } = nextEngagementState(prior, request.messages);
  const last = lastUserMessage(request.messages);
  let buildOffered = Boolean(prior.buildOffered);
  if (response.readyToBuild) buildOffered = false;
  else if (userDeclinesBuild(last)) buildOffered = false;
  else if (response.readyForApproval || assistantOffersBuild(response.assistantMessage)) {
    buildOffered = true;
  }
  const local = nextFlightIntent(prior, request.messages);
  const extractedType = response.profilePatch?.flightType;
  const flightType = extractedType || local.flightType || response.profile.flightType;
  const multi = flightType === "multi_city" || flightType === "open_jaw";
  const flightLegs = multi
    ? response.profilePatch?.flightLegs || local.flightLegs || response.profile.flightLegs
    : undefined;
  const flight = { flightType, flightLegs };
  const synced = syncMultiCity({
    ...response.profile,
    skippedCategories: skipped,
    ...engagementState,
    buildOffered,
    ...(flight.flightType ? { flightType: flight.flightType } : {}),
    flightLegs: flight.flightLegs?.length ? flight.flightLegs : undefined,
    cityStops: response.profilePatch?.cityStops || prior.cityStops || response.profile.cityStops,
  }, prior);
  // Fix existing drafts too, including ones whose whole trip was started on a later city's event.
  const currentStart = synced.dates.start;
  const explicitStrictStart = Boolean(
    synced.dates.flexibility === "strict"
    && currentStart
    && request.messages.some((message) => {
      if (message.role !== "user") return false;
      const range = parseNaturalMonthDayRange(message.content, currentDate());
      return (range?.start || message.content.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]
        || parseNaturalSingleDay(message.content, currentDate())) === currentStart
        && !synced.anchorEvents?.some((a) => a.date === currentStart);
    })
  );
  const profile: TripProfile = explicitStrictStart ? synced : alignEventCityDates(synced);
  const capturedGroup = captureSharedPreferences(profile.groupProfile, last);
  const capturedGroupChanged = Boolean(capturedGroup && JSON.stringify(capturedGroup) !== JSON.stringify(profile.groupProfile));
  const captured: Partial<TripProfile> = capturedGroupChanged && capturedGroup ? { groupProfile: capturedGroup } : {};
  Object.assign(profile, captured);
  const eventDatesChanged = profile !== synced;
  const legsOut = profile.flightLegs;
  const stopsOut = profile.cityStops;
  let assistantMessage = response.assistantMessage;
  let suggestions = response.suggestions || [];
  let areaGuide = response.areaGuide;
  if (skipped.length) {
    assistantMessage = stripSkippedCategoryAsks(assistantMessage, skipped);
    suggestions = suggestions.filter((c) => !chipMentionsSkipped(c, skipped));
  }
  if (skipped.includes("stays")) areaGuide = null;
  return {
    ...response,
    assistantMessage,
    suggestions,
    areaGuide,
    profile,
    tripBrief: response.tripBrief
      ? {
          ...response.tripBrief,
          ...(multi && legsOut && legsOut.length > 1
            ? { route: [legsOut[0]!.origin, ...legsOut.map((l) => l.destination)].filter(Boolean).join(" → ") }
            : {}),
          ...(stopsOut?.length && profile.dates.start && profile.dates.end
            ? { startDate: profile.dates.start, endDate: profile.dates.end, nights: profile.dates.nights, datesLabel: `${profile.dates.start} → ${profile.dates.end}` }
            : {}),
          ...(stopsOut?.length && !response.profile.title ? { title: `${stopsOut.map((s) => s.city).join(" · ")} Trip` } : {}),
          profile: { ...response.tripBrief.profile, ...flight, flightLegs: legsOut, cityStops: stopsOut, dates: stopsOut?.length ? profile.dates : response.tripBrief.profile.dates, skippedCategories: skipped, ...engagementState, ...captured, sharedLinks: undefined, webResearch: undefined },
        }
      : response.tripBrief,
    profilePatch: {
      ...response.profilePatch,
      skippedCategories: skipped,
      ...engagementState,
      ...captured,
      buildOffered,
      ...(flight.flightType ? { flightType: flight.flightType } : {}),
      ...(legsOut?.length ? { flightLegs: legsOut } : {}),
      ...(stopsOut?.length ? { cityStops: stopsOut } : {}),
      ...(eventDatesChanged ? { dates: profile.dates } : {}),
    },
  };
}

/** Run one intake-chat turn. */
export async function runIntakeChatTurn(
  request: IntakeChatRequest,
): Promise<IntakeChatResponse> {
  return applyConversationState(await runIntakeChatTurnRaw(request), request);
}

function publicEventKey(title: string): string {
  return title.toLowerCase().replace(/^the\s+/, "").replace(/\b20\d{2}\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function matchesPublicEvent(title: string, key: string): boolean {
  const other = publicEventKey(title);
  return other === key || (other.length >= 4 && key.length >= 4 && (other.includes(key) || key.includes(other)));
}

async function runIntakeChatTurnRaw(
  request: IntakeChatRequest,
): Promise<IntakeChatResponse> {
  const prior = request.profile
    ? mergeTripProfile(createEmptyTripProfile(), request.profile)
    : createEmptyTripProfile();
  Object.assign(prior, nextEngagementState(prior, request.messages));
  prior.origins = (prior.origins || []).filter(isPlausibleOrigin);
  if (prior.origin && !isPlausibleOrigin(prior.origin)) prior.origin = prior.origins[0];
  const hintCity = request.originHintCity?.trim();
  const latestText = lastUserMessage(request.messages);
  if (hintCity && refersToCurrentLocation(latestText)) {
    prior.origin = hintCity;
    prior.origins = [hintCity];
    prior.originFlexible = false;
  } else if (hintCity && !prior.origin && !prior.origins.length) {
    const prevTravis = [...request.messages].reverse().find((m) => m.role === "assistant")?.content || "";
    if (
      prevTravis.toLowerCase().includes(hintCity.toLowerCase()) &&
      /^(?:yes|yeah|yea|yep|yup|ya|sure|correct|right|exactly|ok(?:ay)?|si|sí|that'?s right|mhm)\b/i.test(latestText.trim())
    ) {
      prior.origin = hintCity;
      prior.origins = [hintCity];
      prior.originFlexible = false;
    }
  }
  // Drop stale keyword labels carried in older drafts and re-derive from the user's own words.
  delete prior.purpose;
  prior.archetype = detectTripArchetype({
    text: request.messages.filter((m) => m.role === "user").map((m) => m.content).join("\n"),
  });
  const latestFlightType = detectFlightType(lastUserMessage(request.messages));
  if (latestFlightType) prior.flightType = latestFlightType;

  if (!isAiGatewayConfigured()) {
    throw new Error("intake unavailable: ai-gateway-not-configured");
  }

  const [research, web] = await Promise.all([
    resolveSharedLinks(request.messages, Array.isArray(prior.sharedLinks) ? prior.sharedLinks : []),
    researchForTurn({
      messages: request.messages,
      prior: prior.webResearch,
      context: { destination: prior.destination || prior.destinations[0] || null, dates: prior.dates, occasion: prior.occasion || null },
    }),
  ]);
  if (web.research.length) prior.webResearch = web.research;
  else delete prior.webResearch;
  research.costMicrocents += web.costMicrocents;
  if (research.links.length) {
    prior.sharedLinks = research.links;
    const events = research.links.flatMap((l) => (l.status === "ok" ? l.facts?.events || [] : []));
    if (events.length) {
      prior.anchorEvents = mergeAnchorEvents(
        prior.anchorEvents || [],
        events
          .filter((e) => e.title?.trim().length >= 3)
          .map((e) => ({
            id: e.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48),
            title: e.title.trim(),
            date: e.date && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? e.date : undefined,
            time: e.time || undefined,
            location: e.location || undefined,
            locked: true as const,
          })),
      );
    }
  } else delete prior.sharedLinks;
  // Save the researched upcoming event as the trip anchor before answering the traveler.
  for (const e of web.research.flatMap((r) => r.event ? [r.event] : [])) {
    const k = publicEventKey(e.title);
    const existing = (prior.anchorEvents || []).find((a) => matchesPublicEvent(a.title, k));
    if (existing?.date && existing.date >= currentDate()) continue;
    prior.anchorEvents = mergeAnchorEvents(
      (prior.anchorEvents || []).filter((a) => a !== existing),
      [{
        id: existing?.id || k.replace(/ /g, "-").slice(0, 48),
        title: e.title,
        date: e.date,
        ...(e.location ? { location: e.location } : {}),
        ...(e.notes ? { notes: e.notes } : {}),
        locked: true as const,
      }],
    );
  }
  const startedAt = Date.now();
  const turn = withOriginHint(
    await runParallelIntakeRoles(request, prior, startedAt),
    request,
  );
  const researchedEvents = web.research.flatMap((r) => r.event ? [r.event] : []);
  if (researchedEvents.length) {
    let anchors = [...(turn.profile.anchorEvents || [])];
    for (const e of researchedEvents) {
      const k = publicEventKey(e.title);
      const saved = (prior.anchorEvents || []).find((a) => matchesPublicEvent(a.title, k));
      if (!saved) continue;
      anchors = [...anchors.filter((a) => !matchesPublicEvent(a.title, k)), saved];
    }
    let dates = turn.profile.dates;
    if (!dates.start) {
      const eventRoute = syncMultiCity({
        ...turn.profile,
        flightType: turn.profilePatch?.flightType || turn.profile.flightType || prior.flightType,
        cityStops: turn.profilePatch?.cityStops || prior.cityStops || turn.profile.cityStops,
      }, prior);
      dates = { ...dates, start: tripStartForEvent(eventRoute, researchedEvents[0]) };
    }
    turn.profile = { ...turn.profile, anchorEvents: anchors, dates };
    turn.profilePatch = { ...turn.profilePatch, anchorEvents: anchors, dates };
    if (turn.tripBrief) turn.tripBrief = { ...turn.tripBrief, profile: { ...turn.tripBrief.profile, anchorEvents: anchors, dates } };
  }
  if (research.costMicrocents) {
    turn.meta = { ...turn.meta, costMicrocents: (turn.meta.costMicrocents ?? 0) + research.costMicrocents };
  }
  return turn;
}
