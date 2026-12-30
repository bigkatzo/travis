/**
 * Smart tier selection for Create-Trip / plan-from-chat flows.
 * Default: Tier 2 (structured). Escalate to Tier 3 (deep) for complex
 * multi-city / multi-constraint group planning, or when callers pass tier: "deep".
 */

import {
  isAiGatewayConfigured,
  type IntelligenceTier,
  type ModelAttemptFailure,
  type TokenUsage,
} from "@/lib/ai/gateway";
import {
  applyPlanPatch,
  draftToPartialPlan,
  isUnresolvedOriginRaw,
  parsePlanPatchFromChat,
  parseTripDraftFromChat,
  TripQueryPlanSchema,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import { resolveLocation } from "@/lib/ai/search-orchestrator";
import { nanoid } from "nanoid";
import type { TripGroupProfile } from "@/lib/ai/trip-group";

export type PlanFromChatMeta = {
  usedLlm: boolean;
  tier: IntelligenceTier | null;
  model: string;
  latencyMs: number;
  usage: TokenUsage;
  attempts: ModelAttemptFailure[];
  aiGatewayConfigured: boolean;
  fallbackReason: string | null;
  /** Real AI spend for this call in microcents (0 for local-heuristic). */
  costMicrocents: number;
};

export type PlanFromChatResult = {
  plan: TripQueryPlan;
  meta: PlanFromChatMeta;
};

const COMPLEX_SIGNAL =
  /\b(multi[- ]?city|multi[- ]?stop|visa|dietary|kosher|halal|vegan|allerg(?:y|ies)|trade[- ]?off|tradeoff|group budget|conflicting|itinerary across|stopover)\b/i;

/** English "to" that is not a city-chain separator (want to / go to / need to…). */
const ENGLISH_TO =
  /\b(?:want|going|need|like|have|plan|hoping|looking|ought|used|able|try|trying|get|ready|about|how|where|when|what|who|something|nothing|everything|anything)\s+to\b/gi;

/**
 * Count distinct destination cities / stops the traveler actually asked for.
 * Origin -> destination alone is one leg (2 place tokens) and is not multi-stop.
 * Triggers only for 2+ destination cities (3+ place tokens in a city chain),
 * explicit "N cities/stops", or arrow chains.
 *
 * Avoids false positives from English "want to go to Tulum with the friends".
 */
export function countTripStops(message: string): number {
  const withoutDates = message.replace(/\d{4}-\d{2}-\d{2}/g, " ");
  const listed = withoutDates.match(/\b(\d+)\s+(?:cities|stops|destinations)\b/i);
  if (listed) return Number(listed[1]);

  // Neutralize English infinitive "to" before splitting city chains.
  const normalized = withoutDates.replace(ENGLISH_TO, " ");

  const arrowParts = normalized
    .split(/\s*(?:->|→|➜)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (arrowParts.length >= 2) {
    return countPlaceTokens(arrowParts.join(" to "));
  }

  // Require a clear City to City (+ to City…) pattern with capitalized place names
  // or IATA-like tokens; ignore prose "trip to Tulum with friends".
  const chain = normalized.match(
    /\b([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,32}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,32}){0,2})\s+to\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,32}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,32}){0,2}(?:\s+to\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,32}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,32}){0,2})*)\b/,
  );
  if (!chain) return 1;

  return countPlaceTokens(`${chain[1]} to ${chain[2]}`);
}

function countPlaceTokens(chain: string): number {
  const skip =
    /^(for|the|a|an|and|with|around|give|take|day|days|from|our|my|we|us|group|then|via|trip|plan|want|go|going|need|like|have|friends?|family|wedding|somewhere|europe|week|nights?)$/i;
  const segments = chain
    .split(/\s+to\s+/i)
    .map((s) =>
      s
        .trim()
        .replace(/[,:;].*$/, "")
        .replace(/\s+(for|around|with|and|give|near)\b.*$/i, "")
        .trim(),
    )
    .filter((s) => {
      if (s.length < 2 || s.length > 48) return false;
      if (!/[A-Za-zÀ-ÿ]/.test(s)) return false;
      if (/^\d/.test(s)) return false;
      if (skip.test(s)) return false;
      return true;
    });

  const unique: string[] = [];
  for (const seg of segments) {
    const key = seg.toLowerCase();
    if (!unique.includes(key)) unique.push(key);
  }
  return Math.max(1, unique.length);
}

/** Heuristic: escalate structured -> deep for complex multi-city / trade-off planning. */
export function detectPlanComplexity(message: string): {
  escalate: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  const stops = countTripStops(message);
  // Origin + 2 destinations (or 3+ place tokens) is a real multi-stop itinerary.
  if (stops >= 3) {
    reasons.push(`multi-stop itinerary (${stops} stops)`);
  }
  if (COMPLEX_SIGNAL.test(message)) {
    reasons.push("complex constraint / group trade-off language");
  }
  // Multi-constraint stack: budget + refundability + dietary/visa/wedding
  const constraintHits = [
    /\bbudget\b|\bunder\s*\$?\d/i.test(message),
    /\bvisa\b/i.test(message),
    /\bdietary|kosher|halal|vegan|allerg/i.test(message),
    /\bwedding|honeymoon/i.test(message),
    /\bfree cancellation|refundable/i.test(message),
  ].filter(Boolean).length;
  if (constraintHits >= 3) {
    reasons.push(`stacked constraints (${constraintHits})`);
  }
  return { escalate: reasons.length > 0, reasons };
}

export function resolvePlanTier(input: {
  message: string;
  requestedTier?: IntelligenceTier | null;
}): { tier: IntelligenceTier; reason: string | null } {
  if (input.requestedTier === "deep") {
    return { tier: "deep", reason: "explicit tier=deep" };
  }
  if (input.requestedTier === "fast" || input.requestedTier === "structured") {
    return { tier: input.requestedTier, reason: `explicit tier=${input.requestedTier}` };
  }
  const complexity = detectPlanComplexity(input.message);
  if (complexity.escalate) {
    return {
      tier: "deep",
      reason: `auto-escalate: ${complexity.reasons.join("; ")}`,
    };
  }
  return { tier: "structured", reason: null };
}

function emptyUsage(): TokenUsage {
  return { inputTokens: undefined, outputTokens: undefined };
}

/**
 * Parse or patch a TripQueryPlan with smart tier selection.
 * Location resolution is included so callers get a complete plan.
 */
export async function planFromChat(input: {
  message: string;
  groupProfile?: TripGroupProfile;
  existingPlan?: TripQueryPlan;
  tripId?: string;
  currency?: string;
  tier?: IntelligenceTier | null;
}): Promise<PlanFromChatResult> {
  const message = input.message.trim();
  const { tier, reason: selectionReason } = resolvePlanTier({
    message,
    requestedTier: input.tier,
  });

  const gatewayConfigured = isAiGatewayConfigured();

  if (input.existingPlan) {
    const existing = TripQueryPlanSchema.parse(input.existingPlan);
    const patched = await parsePlanPatchFromChat({
      message,
      plan: existing,
      tier,
      ...(input.groupProfile ? { groupProfile: input.groupProfile } : {}),
    });
    const plan = applyPlanPatch(existing, patched.patch);
    return {
      plan,
      meta: {
        usedLlm: patched.usedLlm,
        tier: patched.usedLlm ? patched.tier : null,
        model: patched.model,
        latencyMs: patched.latencyMs,
        usage: patched.usage,
        attempts: patched.attempts,
        aiGatewayConfigured: gatewayConfigured,
        fallbackReason: patched.usedLlm
          ? selectionReason
          : patched.fallbackReason ?? "local-heuristic",
        costMicrocents: patched.costMicrocents,
      },
    };
  }

  const parsed = await parseTripDraftFromChat(message, { tier, ...(input.groupProfile ? { groupProfile: input.groupProfile } : {}) });
  const tripId = input.tripId?.trim() || `trip_${nanoid(10)}`;
  const partial = draftToPartialPlan(parsed.draft, tripId);
  if (input.currency) partial.currency = input.currency.toUpperCase();

  const flexibleOrigin = isUnresolvedOriginRaw(partial.originRaw);
  const [origin, destination] = await Promise.all([
    flexibleOrigin
      ? Promise.resolve({
          raw: "Flexible departure",
          label: "Flexible departure",
          countryCode: null,
          duffel: null,
          nuitee: null,
          confidence: 0,
          alternatives: [],
        })
      : resolveLocation(
          partial.originRaw,
          "flight_origin",
          partial.originCountryHint,
        ),
    resolveLocation(
      partial.destinationRaw,
      "flight_destination",
      partial.destinationCountryHint,
    ),
  ]);

  const plan = TripQueryPlanSchema.parse({
    ...partial,
    origin,
    destination,
  });

  // Area Guide coordinates for the chosen base, passed through the search message.
  const areaPin = message.match(
    /\barea pin\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
  );
  if (areaPin && plan.stays.anchors.length === 0) {
    const latitude = Number(areaPin[1]);
    const longitude = Number(areaPin[2]);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180
    ) {
      plan.stays.anchors = [
        {
          label: plan.stays.neighborhoods[0] || "preferred area",
          latitude,
          longitude,
        },
      ];
    }
  }

  return {
    plan,
    meta: {
      usedLlm: parsed.usedLlm,
      tier: parsed.usedLlm ? parsed.tier : null,
      model: parsed.model,
      latencyMs: parsed.latencyMs,
      usage: parsed.usage ?? emptyUsage(),
      attempts: parsed.attempts ?? [],
      aiGatewayConfigured: gatewayConfigured,
      fallbackReason: parsed.usedLlm
        ? selectionReason
        : parsed.fallbackReason ?? "local-heuristic",
      costMicrocents: parsed.costMicrocents,
    },
  };
}
