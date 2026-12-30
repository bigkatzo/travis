/**
 * Canonical TripState shared by intake and the in-trip chat.
 * Separates locked search inputs (govern provider fetches) from soft preferences,
 * group feedback (votes + removals), and cached analysis.
 */
import type { AnalysisResult } from "@/lib/ai/option-analysis";
import type { DecisionInsight, TripProfile } from "@/lib/ai/trip-profile";
import type { TripGroupProfile } from "@/lib/ai/trip-group";
import { mapTripCrew, redactCrewPayload } from "@/lib/trips/crew";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { analysisPreferences, normalizedHash } from "@/lib/ai/query-gate";
import type { FeedbackState } from "@/lib/brain/feedback";
import { addDaysIso, buildTripDateState, resolveFuzzyMonthRange, type TripDateMode, type TripDateState } from "@/lib/brain/dates";

export type LockedTripFields = {
  origin: string | null;
  origins: string[];
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  flexibility: string | null;
  partySize: number | null;
  childrenAges: number[];
  flightType: string;
  cityStops: Array<{ city: string; nights?: number }>;
};

export type TripState = {
  id: string;
  dates: TripDateState;
  locked: LockedTripFields;
  lockedHash: string;
  preferences: Record<string, unknown>;
  profileHash: string;
  profile: TripProfile;
  groupProfile: TripGroupProfile | null;
  crew?: GuestRosterEntry[];
  insights: DecisionInsight[];
  feedback: FeedbackState | null;
  analysis: AnalysisResult | null;
};

/** Build a canonical TripState from a TripProfile and optional feedback/analysis. */
export function buildTripState(input: {
  id: string;
  profile: TripProfile;
  userText?: string;
  feedback?: FeedbackState | null;
  analysis?: AnalysisResult | null;
  dates?: TripDateState | null;
  crew?: GuestRosterEntry[];
  captainName?: string;
}): TripState {
  const p = input.profile;
  const locked: LockedTripFields = {
    origin: p.origin || p.origins?.[0] || null,
    origins: (p.origins || []).length > 1 ? [...p.origins!] : [],
    destination: p.destination || p.destinations?.[0] || null,
    startDate: p.dates?.start || null,
    endDate: p.dates?.end || null,
    flexibility: p.dates?.flexibility || null,
    partySize: p.travelerMix?.travelerCount || p.attendees?.travelerCount || null,
    childrenAges: p.attendees?.childrenAges || [],
    flightType: p.flightType || "round_trip",
    cityStops: (p.cityStops || []).map((c) => ({ city: c.city, ...(c.nights ? { nights: c.nights } : {}) })),
  };
  const basePrefs = analysisPreferences(p, input.userText || "");
  const preferences: Record<string, unknown> = input.feedback
    ? {
        ...basePrefs,
        learnedFeedback: input.feedback.learned,
        consensusIds: input.feedback.consensusPicks.map((c) => c.externalId || c.exploreItemId),
      }
    : basePrefs;

  const label = p.dates?.label || "";
  const fuzzy = !p.dates?.start && label ? resolveFuzzyMonthRange(label, { nights: p.dates?.nights || undefined }) : null;
  const mode: TripDateMode = !p.dates?.start && !fuzzy
    ? "unset"
    : p.dates?.flexibility === "strict"
      ? "strict"
      : label && /^(early |mid |late |end of )?[a-z]+( 20\d{2})?$/i.test(label.trim()) && !/^20\d{2}$/.test(label.trim())
        ? "window"
        : "flexible";
  return {
    id: input.id,
    dates: input.dates || buildTripDateState({
      anchorDepart: p.dates?.start || fuzzy?.start,
      anchorReturn: p.dates?.end || (p.dates?.start ? p.dates.nights ? addDaysIso(p.dates.start, p.dates.nights) : undefined : fuzzy?.end),
      mode,
      events: (p.anchorEvents || []).filter((e) => e.locked).map((e) => ({ date: e.date, title: e.title })),
      vibe: [p.vibe, p.occasion].filter((v): v is string => typeof v === "string"),
      explicit: Boolean(p.dates?.flexibility === "strict"),
    }),
    locked,
    lockedHash: normalizedHash(locked),
    preferences,
    profileHash: normalizedHash(preferences),
    profile: p,
    groupProfile: p.groupProfile || null,
    ...(locked.partySize || input.crew?.length ? {
      crew: locked.partySize
        ? mapTripCrew({ profile: p, partySize: locked.partySize, existing: input.crew, captainName: input.captainName })
        : input.crew,
    } : {}),
    insights: p.decisionInsights || [],
    feedback: input.feedback || null,
    analysis: input.analysis || null,
  };
}

/**
 * Server-side privacy projection: hides groupProfile from non-captains
 * whenever a surprise key person exists.
 */
export function projectTripStateForMember(
  state: TripState,
  options: { isCaptain: boolean },
): TripState {
  if (options.isCaptain) return state;
  const crew = state.crew
    ? redactCrewPayload({ crew: state.crew }, state.crew, false).crew
    : undefined;
  const projected = crew ? { ...state, crew } : state;
  const hasSurprise = Boolean(state.groupProfile?.keyPeople?.some((k) => k.surprise) || state.crew?.some((g) => g.surprise));
  if (!hasSurprise) return projected;
  const profile = { ...state.profile };
  delete profile.groupProfile;
  return { ...projected, profile, groupProfile: null };
}
