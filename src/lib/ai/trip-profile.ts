/**
 * Structured trip profile built across multi-turn intake-chat.
 */

import {
  mergeGroupProfiles,
  type TripGroupProfile,
} from "@/lib/ai/trip-group";
import type {
  DietaryProfile,
  DiscoveryStyle,
  TripArchetype,
} from "@/lib/ai/taste-engine";
import {
  computeTravelerMix,
  emptyTravelerMix,
  mergeGuestRoster,
  mergeTravelerMix,
  type GuestRosterEntry,
  type TravelerMix,
} from "@/lib/ai/traveler-mix";

export type TripPurpose =
  | "wedding"
  | "boys_trip"
  | "girls_trip"
  | "romantic_getaway"
  | "birthday"
  | "workation"
  | "family_trip"
  | "solo_reset"
  | "other";

export type TripVibe =
  | "luxury_minimalist"
  | "food_and_wine"
  | "nightlife"
  | "chill_beach"
  | "culture_and_design"
  | "nature_adventure"
  | "mixed";

export type StayStylePreference =
  | "boutique_hotel"
  | "airbnb_villa"
  | "resort"
  | "hostel"
  | "mix";

/** Shared villa/house under one roof vs separate boutique hotel rooms. */
export type StayDynamic =
  | "shared_villa"
  | "boutique_rooms"
  | "resort"
  | "hostel"
  | "mix";

/** Where the crew actually wants to spend. */
export type SplurgeFocus =
  | "stay"
  | "dining"
  | "experiences"
  | "nightlife"
  | "balanced";

/** Early-riser mornings vs late-night crew energy. */
export type DailyRhythm =
  | "early_riser"
  | "late_night"
  | "balanced"
  | "packed"
  | "one_anchor";

export type DateFlexibility = "strict" | "plus_minus_1" | "plus_minus_2" | "plus_minus_3" | "open";

/** Traveler spending posture (basics checklist). */
export type SpendingStyle =
  | "budget_af"
  | "smart_saver"
  | "luxury_only"
  | string;

export type TripDietary = {
  profiles: DietaryProfile[];
  mixedGroup: boolean;
  notes?: string;
};

/** Fixed schedule / already-booked anchors (concert, wedding, work). */
export type PlannedSchedule = {
  hasPlans: boolean;
  /** Short note: business meetings, concert, wedding ceremony, etc. */
  notes?: string;
};

/**
 * User-mentioned ideas to keep on the agenda (not forgotten).
 * Status tracks refine / keep / drop across turns.
 */
export type WishListItem = {
  id: string;
  title: string;
  notes?: string;
  status: "open" | "kept" | "changed" | "dropped";
};

/**
 * Untouchable itinerary anchors (wedding ceremony, rehearsal, concert).
 * Planner builds around these; never over them.
 */
export type AnchorEvent = {
  id: string;
  title: string;
  /** YYYY-MM-DD when known. */
  date?: string;
  /** Clock label or free text (e.g. 16:00, evening). */
  time?: string;
  location?: string;
  locked: true;
  notes?: string;
};

export type DecisionInsight = {
  id: string;
  topic: "nonstop" | "dates" | "time" | "area" | "refundable_flights" | "refundable_stays" | "board";
  facts: Record<string, string | number | boolean | null>;
  optionIds: string[];
  priority: number;
  status: "unasked" | "asked" | "answered";
  askedTurn?: number;
  answer?: string;
};

export type TripProfile = {
  /** Tradeoffs derived from real search results, with conversation state. */
  decisionInsights?: DecisionInsight[];
  /** Random capability id for this intake session's prefetched searches; survives login with the draft. */
  prefetchId?: string;
  purpose?: TripPurpose | string;
  vibe?: TripVibe | string;
  /** Savvy-friend trip archetype from the taste engine. */
  archetype?: TripArchetype;
  /** Occasion in plain words (wedding, birthday, boys trip, just because). */
  occasion?: string;
  /** Dietary needs, including explicit mixed_group conflicts. */
  dietary?: TripDietary;
  /** Iconic vs insider discovery preference. */
  discoveryStyle?: DiscoveryStyle;
  activities: string[];
  audience?: string;
  attendees: {
    travelerCount?: number;
    couples?: number;
    solos?: number;
    /** Shared-room friends (open to splitting). Distinct from private-room solos. */
    shared?: number;
    adults?: number;
    childrenAges: number[];
    notes?: string;
  };
  /**
   * Live traveler mix: couples / solos / shared with room + Tab math.
   * Updates incrementally as intake reveals details.
   */
  travelerMix?: TravelerMix;
  /** Named guests with travelerType for Captain mapping + invite claim. */
  guestRoster?: GuestRosterEntry[];
  /** Private: travelers, key people, individual interests and the group's backstory. */
  groupProfile?: TripGroupProfile;
  /** How many times Travis asked to get to know the group during intake. */
  groupQuestions?: number;
  /** True when headcount is known but rooming preference is still open. */
  needsRoomingProbe?: boolean;
  origin?: string;
  origins: string[];
  destination?: string;
  destinations: string[];
  destinationOpen?: boolean;
  dates: {
    start?: string;
    end?: string;
    label?: string;
    nights?: number;
    /** Hard upper bound on trip length in days (e.g. "up to 9 days"). */
    maxDays?: number;
    /** True when the traveler stated the duration limit is strict. */
    durationStrict?: boolean;
    flexibility?: DateFlexibility;
  };
  budget?: {
    tier?: "smart" | "balanced" | "splurge" | string;
    perPerson?: number | null;
    /** Total trip budget when the user did not say per person. */
    total?: number | null;
    scope?: "per_person" | "total";
    /** Unit the traveler used, when it is not per person or total (e.g. "$200 a night per room"). */
    unit?: "per_room_night" | "per_night" | "per_room";
    currency?: string;
  };
  /**
   * Spending style basics: budget af / smart saver who splurges on worthy moments /
   * luxury only. Complements budget.tier + splurgeFocus.
   */
  spendingStyle?: SpendingStyle;
  stayStyle?: StayStylePreference | string;
  /**
   * Group stay dynamic: shared villa/house with pool vs separate boutique rooms.
   * Distinct from stayStyle (property type) — this is the social/privacy model.
   */
  stayDynamic?: StayDynamic | string;
  /**
   * True when the crew is fine splitting across separate hotels / buildings.
   * False when they want everyone under one roof (or undecided when unset).
   */
  separateHotelsOk?: boolean;
  /** Where the group wants to splurge vs save (stay, dining, experiences, nightlife). */
  splurgeFocus?: SplurgeFocus | string;
  /** Daily energy arc: early risers, late nights, packed days, one strong anchor. */
  dailyRhythm?: DailyRhythm | string;
  /**
   * User said departure is flexible / TBD / "figure flights later".
   * Counts as acknowledged departure juice without a specific hub.
   */
  originFlexible?: boolean;
  /** Must-haves / goals to hit (can overlap nonNegotiables). */
  mustHaves: string[];
  /** Hard avoids / must-nots. */
  mustNots: string[];
  /** Exclusions the traveler asked for in chat; later searches leave these out. */
  searchExclusions?: { names?: string[]; kinds?: string[]; noLayovers?: boolean; maxPrice?: number };
  nonNegotiables: string[];
  /**
   * Anything already on the calendar: yes/no + what (business, concert, event).
   */
  plannedSchedule?: PlannedSchedule;
  /**
   * Ideas the traveler already has in mind. Captured into the trip agenda and
   * updated (kept / changed / dropped) rather than forgotten.
   */
  wishList: WishListItem[];
  /**
   * Fixed anchor events (wedding ceremony, rehearsal). Always locked.
   * Suggestions and day flow build around these, never over them.
   */
  anchorEvents: AnchorEvent[];
  /**
   * Bring-your-own friend recommendations ("my friend told me to go to Compa Chava").
   * Always researched and floated to the top; never blocked if off-engine.
   */
  userRecommendations: string[];
  title?: string;
  /**
   * City key already oriented with an inline Area Guide card this intake.
   * Prevents repeating the map/photo card every turn.
   */
  /**
   * Categories the traveler explicitly dismissed in chat (only flights, no stays...).
   * Chat stops asking about them; trip creation may still add them as suggestions.
   */
  skippedCategories?: Array<"flights" | "stays" | "activities">;
  /** Persisted scope and willingness to share planning context. */
  intakeScope?: import("@/lib/ai/engagement").IntakeScope;
  engagement?: import("@/lib/ai/engagement").Engagement;
  /** Travis offered to build / move forward; the next confirmation closes intake. */
  buildOffered?: boolean;
  /** Flight shape: round trip (default), one-way, multi-city, or open-jaw. */
  flightType?: "round_trip" | "one_way" | "multi_city" | "open_jaw";
  /** Legs for multi-city / open-jaw trips, in travel order. */
  flightLegs?: Array<{ origin?: string; destination?: string; date?: string }>;
  /** Cities on a multi-city trip with the nights the traveler stated for each. */
  cityStops?: Array<{ city: string; nights?: number; area?: string }>;
  /** Links the traveler pasted in chat and what was actually read from them. */
  sharedLinks?: import("@/lib/ai/intake-links").SharedLink[];
  /** Facts Travis looked up on the web for this trip. */
  webResearch?: import("@/lib/browse/research").WebResearch[];
  orientedCity?: string;
  /** Multi-city: cities whose area card was already shown. */
  orientedCities?: string[];
  /** Multi-city: city of the area card shown last. */
  areaGuideCity?: string;
  /** Multi-city: chosen stay area per city. */
  cityAreas?: Array<{ city: string; area: string }>;
  /**
   * Neighborhood / area the user confirmed (Ipanema, Laureles, Downtown Aspen).
   * Drives closing chips and the trip brief home base.
   */
  preferredArea?: string;
  /**
   * Neighborhood pins from the Area Guide card shown in chat (name + real lat/lng).
   * Lets stay ranking favor the chosen area without geocoding.
   */
  areaPins?: Array<{ name: string; lat: number; lng: number }>;
};

export type TripBrief = {
  title: string;
  route: string;
  datesLabel: string;
  flexibilityLabel: string;
  travelersLabel: string;
  roomsLabel: string;
  vibePurpose: string;
  stayStyle: string;
  /** Confirmed neighborhood when the user picked one. */
  preferredArea?: string;
  /** Shared villa vs boutique rooms social model. */
  stayDynamic?: string;
  /** Splurge-vs-save angle for curation. */
  splurgeFocus?: string;
  /** Early riser vs late-night energy arc. */
  dailyRhythm?: string;
  budgetCurrency: string;
  activities: string[];
  origin: string;
  destination: string;
  startDate?: string;
  endDate?: string;
  travelerCount: number;
  couples: number;
  solos: number;
  nights?: number;
  flexibilityDays: number;
  currency: string;
  summary: string;
  profile: TripProfile;
};

export const EMPTY_TRIP_PROFILE: TripProfile = {
  activities: [],
  attendees: { childrenAges: [] },
  origins: [],
  destinations: [],
  dates: {},
  mustHaves: [],
  mustNots: [],
  nonNegotiables: [],
  wishList: [],
  anchorEvents: [],
  userRecommendations: [],
};

export function createEmptyTripProfile(): TripProfile {
  return {
    activities: [],
    attendees: { childrenAges: [] },
    origins: [],
    destinations: [],
    dates: {},
    mustHaves: [],
    mustNots: [],
    nonNegotiables: [],
    wishList: [],
    anchorEvents: [],
    userRecommendations: [],
  };
}

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Extract bring-your-own friend place recommendations from free text. */
const GENERIC_USER_REC =
  /^(beach|good food|nightlife|food|party|skiing|museums?|dinner|lunch|breakfast|hotels?|flights?|vibes?|fun|chill|relax|adventure|nature|great food)$/i;

const NEIGHBORHOOD_ONLY_USER_REC =
  /^(ipanema|leblon|copacabana|lapa|santa teresa|downtown|ajax|snowmass|el poblado|laureles|chiado|baixa|pr[ií]ncipe real)$/i;

export function extractUserRecommendations(text: string): string[] {
  const raw = text.trim();
  if (!raw) return [];
  const found: string[] = [];
  const placeToken =
    "([A-ZÀ-Ü][\\wÀ-ÿ'&.\\-]*(?:\\s+[A-ZÀ-Ü0-9][\\wÀ-ÿ'&.\\-]*){0,5})";
  const patterns: RegExp[] = [
    new RegExp(
      `\\bmy (?:friends?|buddys?|buddies) told me to (?:go to|try|check out|visit)\\s+${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:a |my )?(?:friend|buddy|mate|pal)(?: of mine)? (?:told me to|recommended|suggests?|said to) (?:go to|try|check out|visit|see)?\\s*${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:friends?|buddys?|buddies) recommended\\s+${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:we |I )?must (?:go to|try|visit|check out)\\s+${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:please )?add\\s+${placeToken}(?:\\s+to (?:the )?(?:list|trip|plan))?\\b`,
      "gi",
    ),
    new RegExp(`\\bheard great things about\\s+${placeToken}`, "gi"),
    new RegExp(
      `\\bfriend(?:'s)? (?:rec|recommendation|tip)(?:\\s+for)?\\s+${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:want to |wanna )?(?:hit|try|visit|check out)\\s+${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:day trip to|excursion to|must[- ]?do)\\s+${placeToken}`,
      "gi",
    ),
    new RegExp(
      `\\b(?:eat|dine|dinner|lunch|brunch|breakfast|book(?: a table)?|reservation) at\\s+([A-ZÀ-Ü][\\wÀ-ÿ'&.\-]*(?:\\s+(?!and\\b|or\\b|to\\b|for\\b|with\\b|on\\b|in\\b|at\\b|before\\b|after\\b)[A-ZÀ-Ü0-9][\\wÀ-ÿ'&.\-]*){0,4})`,
      "gi",
    ),
  ];
  const skip =
    /^(The|A|An|Our|My|This|That|Somewhere|Anywhere|Everywhere|Dinner|Lunch|Breakfast|Hotel|Flight|To|Try|Check|Visit|See)$/i;
  const push = (place: string) => {
    const cleaned = place.trim().replace(/[.,!;:]+$/, "");
    if (!cleaned || cleaned.length < 2) return;
    if (skip.test(cleaned)) return;
    if (GENERIC_USER_REC.test(cleaned)) return;
    if (NEIGHBORHOOD_ONLY_USER_REC.test(cleaned)) return;
    if (!found.some((f) => f.toLowerCase() === cleaned.toLowerCase())) {
      found.push(cleaned);
    }
  };
  for (const re of patterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(raw)) !== null) {
      push(match[1]!);
    }
  }
  // Bare well-known venues / excursions mentioned by name.
  if (/\bAjax Tavern\b/i.test(raw)) push("Ajax Tavern");
  if (/\bGuatap[eé]\b/i.test(raw)) push(raw.match(/\bGuatap[eé]\b/i)?.[0] || "Guatape");
  return found;
}

function slugProfileId(prefix: string, title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${prefix}:${base || "item"}`;
}

/** Merge wish-list items by title; status updates instead of dropping. */
export function mergeWishList(
  base: WishListItem[] = [],
  patch: WishListItem[] = [],
): WishListItem[] {
  const byKey = new Map<string, WishListItem>();
  for (const item of base) {
    byKey.set(item.title.trim().toLowerCase(), { ...item });
  }
  for (const item of patch) {
    const key = item.title.trim().toLowerCase();
    if (!key) continue;
    const prior = byKey.get(key);
    if (prior) {
      byKey.set(key, {
        ...prior,
        ...item,
        id: prior.id || item.id,
        status: item.status || prior.status || "changed",
        notes: item.notes?.trim() || prior.notes,
      });
    } else {
      byKey.set(key, {
        id: item.id || slugProfileId("wish", item.title),
        title: item.title.trim(),
        notes: item.notes?.trim() || undefined,
        status: item.status || "open",
      });
    }
  }
  return [...byKey.values()];
}

/** Merge anchor events by title; locked always stays true. */
export function mergeAnchorEvents(
  base: AnchorEvent[] = [],
  patch: AnchorEvent[] = [],
): AnchorEvent[] {
  const byKey = new Map<string, AnchorEvent>();
  for (const item of base) {
    byKey.set(item.title.trim().toLowerCase(), { ...item, locked: true });
  }
  for (const item of patch) {
    const key = item.title.trim().toLowerCase();
    if (!key) continue;
    const prior = byKey.get(key);
    byKey.set(key, {
      id: prior?.id || item.id || slugProfileId("anchor", item.title),
      title: item.title.trim(),
      date: item.date || prior?.date,
      time: item.time || prior?.time,
      location: item.location?.trim() || prior?.location,
      notes: item.notes?.trim() || prior?.notes,
      locked: true,
    });
  }
  return [...byKey.values()];
}

/** Shallow merge with list concatenation for activities / destinations / etc. */
export function mergeTripProfile(
  base: TripProfile,
  patch: Partial<TripProfile>,
): TripProfile {
  return {
    ...base,
    ...patch,
    activities: patch.activities
      ? unique([...(base.activities || []), ...patch.activities])
      : base.activities || [],
    origins: patch.origins
      ? unique([...(base.origins || []), ...patch.origins])
      : base.origins || [],
    destinations: patch.destinations
      ? unique([...(base.destinations || []), ...patch.destinations])
      : base.destinations || [],
    nonNegotiables: patch.nonNegotiables
      ? unique([...(base.nonNegotiables || []), ...patch.nonNegotiables])
      : base.nonNegotiables || [],
    mustHaves: patch.mustHaves
      ? unique([...(base.mustHaves || []), ...patch.mustHaves])
      : base.mustHaves || [],
    mustNots: patch.mustNots
      ? unique([...(base.mustNots || []), ...patch.mustNots])
      : base.mustNots || [],
    userRecommendations: patch.userRecommendations
      ? unique([
          ...(base.userRecommendations || []),
          ...patch.userRecommendations,
        ])
      : base.userRecommendations || [],
    wishList: patch.wishList
      ? mergeWishList(base.wishList || [], patch.wishList)
      : base.wishList || [],
    anchorEvents: patch.anchorEvents
      ? mergeAnchorEvents(base.anchorEvents || [], patch.anchorEvents)
      : base.anchorEvents || [],
    attendees: {
      ...base.attendees,
      ...patch.attendees,
      childrenAges: patch.attendees?.childrenAges
        ? [...patch.attendees.childrenAges]
        : base.attendees?.childrenAges || [],
    },
    travelerMix: patch.travelerMix
      ? mergeTravelerMix(base.travelerMix, patch.travelerMix)
      : base.travelerMix,
    guestRoster: patch.guestRoster
      ? mergeGuestRoster(base.guestRoster || [], patch.guestRoster)
      : base.guestRoster,
    ...((base.groupProfile || patch.groupProfile)
      ? { groupProfile: mergeGroupProfiles(base.groupProfile, patch.groupProfile) }
      : {}),
    needsRoomingProbe:
      typeof patch.needsRoomingProbe === "boolean"
        ? patch.needsRoomingProbe
        : base.needsRoomingProbe,
    plannedSchedule: patch.plannedSchedule
      ? {
          hasPlans: Boolean(patch.plannedSchedule.hasPlans),
          notes:
            patch.plannedSchedule.notes?.trim() ||
            base.plannedSchedule?.notes,
        }
      : base.plannedSchedule,
    separateHotelsOk:
      typeof patch.separateHotelsOk === "boolean"
        ? patch.separateHotelsOk
        : base.separateHotelsOk,
    dates: {
      ...base.dates,
      // Undefined patch fields must not erase a known start/end (LLM nulls arrive as undefined).
      ...Object.fromEntries(
        Object.entries(patch.dates || {}).filter(
          ([k, v]) =>
            v !== undefined &&
            !((k === "start" || k === "end") && (v === null || v === "")),
        ),
      ),
    },
    budget: patch.budget
      ? { ...base.budget, ...patch.budget }
      : base.budget,
    dietary: patch.dietary
      ? {
          profiles: unique([
            ...(base.dietary?.profiles || []),
            ...(patch.dietary.profiles || []),
          ]) as DietaryProfile[],
          mixedGroup: Boolean(
            patch.dietary.mixedGroup || base.dietary?.mixedGroup,
          ),
          notes: patch.dietary.notes ?? base.dietary?.notes,
        }
      : base.dietary,
  };
}

export function missingSearchFields(profile: TripProfile): string[] {
  const missing: string[] = [];
  const origin =
    profile.origin ||
    profile.origins[0] ||
    "";
  const destination =
    profile.destination ||
    profile.destinations[0] ||
    (profile.destinationOpen ? "open" : "");
  const hasDates =
    Boolean(profile.dates.start && profile.dates.end) ||
    Boolean(profile.dates.label && profile.dates.nights) ||
    Boolean(profile.dates.nights && profile.dates.label) ||
    Boolean(profile.dates.start) ||
    Boolean(profile.dates.label);
  const travelers =
    profile.travelerMix?.travelerCount ||
    profile.attendees.travelerCount ||
    (profile.attendees.couples || 0) * 2 +
      (profile.attendees.solos || 0) +
      (profile.attendees.shared || 0) ||
    profile.attendees.adults ||
    0;

  if (!origin) missing.push("origin");
  if (!destination) missing.push("destination");
  if (!hasDates) missing.push("dates");
  if (!travelers) missing.push("travelers");
  return missing;
}

export function isSearchReady(profile: TripProfile): boolean {
  return missingSearchFields(profile).length === 0;
}

const APPROVAL_SIGNAL =
  /\b(got it|love it|let'?s do it|create it|perfect|sounds good|lock it in|approve|yes,? (?:that'?s|looks) (?:great|perfect|good)|ready|ship it|do it|you take the lead|take the lead|build my (?:[\wÀ-ÿ'&.\-]+\s+){0,4}trip|build my trip|build it|let'?s build|let'?s dive in|dive in)\b/i;

export function userSignalsApproval(text: string): boolean {
  return APPROVAL_SIGNAL.test(text.trim());
}

function flexLabel(flex?: DateFlexibility): string {
  switch (flex) {
    case "strict":
      return "Exact dates";
    case "plus_minus_1":
      return "+/- 1 day";
    case "plus_minus_2":
      return "+/- 2 days";
    case "plus_minus_3":
      return "+/- 3 days";
    case "open":
      return "Dates open";
    default:
      return "Flexibility TBD";
  }
}

function flexDays(flex?: DateFlexibility): number {
  switch (flex) {
    case "plus_minus_1":
      return 1;
    case "plus_minus_2":
      return 2;
    case "plus_minus_3":
      return 3;
    default:
      return 0;
  }
}

function roomsFor(profile: TripProfile): {
  couples: number;
  solos: number;
  shared: number;
  rooms: number;
  assumedFriends: boolean;
  mix: TravelerMix;
} {
  if (profile.travelerMix && profile.travelerMix.travelerCount > 0) {
    const mix = profile.travelerMix;
    return {
      couples: mix.couples,
      solos: mix.solos,
      shared: mix.shared,
      rooms: Math.max(1, mix.privateRooms + Math.ceil(mix.sharedSpots / 2)),
      assumedFriends: mix.couples === 0 && mix.travelerCount > 1,
      mix,
    };
  }

  const couples = profile.attendees.couples || 0;
  const solos = profile.attendees.solos || 0;
  const shared = profile.attendees.shared || 0;
  if (couples > 0 || solos > 0 || shared > 0) {
    const mix = computeTravelerMix({ couples, solos, shared });
    return {
      couples,
      solos,
      shared,
      rooms: Math.max(1, mix.privateRooms + Math.ceil(mix.sharedSpots / 2)),
      assumedFriends: couples === 0,
      mix,
    };
  }
  const childrenAges = profile.attendees.childrenAges || [];
  const count =
    profile.attendees.travelerCount ||
    (profile.attendees.adults ? profile.attendees.adults + childrenAges.length : 0) ||
    0;
  if (count <= 0) {
    return {
      couples: 0,
      solos: 0,
      shared: 0,
      rooms: 1,
      assumedFriends: false,
      mix: emptyTravelerMix(),
    };
  }
  if (count === 1) {
    const mix = computeTravelerMix({ solos: 1 });
    return {
      couples: 0,
      solos: 1,
      shared: 0,
      rooms: 1,
      assumedFriends: false,
      mix,
    };
  }
  // Family with children/infants: group into family rooms rather than 1 room per child.
  if (childrenAges.length > 0) {
    const adults = Math.max(1, profile.attendees.adults || Math.max(1, count - childrenAges.length));
    const familyRooms = Math.max(1, Math.ceil(adults / 2));
    const infants = childrenAges.filter((a) => a < 2).length;
    const kids = childrenAges.length - infants;
    const parts = [`${adults} adult${adults === 1 ? "" : "s"}`];
    if (kids > 0) parts.push(`${kids} kid${kids === 1 ? "" : "s"}`);
    if (infants > 0) parts.push(`${infants} infant${infants === 1 ? "" : "s"}`);
    return {
      couples: 0,
      solos: 0,
      shared: 0,
      rooms: familyRooms,
      assumedFriends: false,
      mix: {
        ...emptyTravelerMix(),
        travelerCount: adults + childrenAges.length,
        summary: `${parts.join(", ")} · ${familyRooms} family room${familyRooms === 1 ? "" : "s"}`,
        roomsLabel: familyRooms === 1 ? "1 family room" : `${familyRooms} family rooms`,
      },
    };
  }
  // Friends / unspecified crew: never invent couples; rooming still open.
  return {
    couples: 0,
    solos: 0,
    shared: 0,
    rooms: count,
    assumedFriends: true,
    mix: {
      ...emptyTravelerMix(),
      travelerCount: count,
      summary: `${count} travelers · rooming TBD`,
      roomsLabel: "Confirm rooming",
    },
  };
}

/** Infer a local display currency from destination when the brief has none. */
export function currencyForDestination(destination?: string | null): string | null {
  const d = (destination || "").toLowerCase();
  if (!d || d.includes("tbd") || d.includes("open")) return null;
  if (/mexico|tulum|cancun|cancún|cdmx|oaxaca|cabo|guadalajara|monterrey|playa del carmen|cozumel|riviera maya|puerto vallarta/.test(d)) {
    return "MXN";
  }
  if (/israel|tel aviv|jerusalem|eilat/.test(d)) return "ILS";
  if (/uk|london|edinburgh|britain|england|scotland/.test(d)) return "GBP";
  if (/euro|paris|madrid|barcelona|rome|milan|lisbon|lisboa|berlin|amsterdam|athens|ibiza/.test(d)) {
    return "EUR";
  }
  return null;
}

/** Compile a TripBrief for the Approval Card + plan-from-chat summary. */
export function buildTripBrief(profile: TripProfile): TripBrief {
  const origin = profile.origin || profile.origins[0] || "Origin TBD";
  const destination =
    profile.destination ||
    profile.destinations.join(" · ") ||
    (profile.destinationOpen ? "Open destination" : "Destination TBD");
  const { couples, solos, shared, rooms, assumedFriends, mix } =
    roomsFor(profile);
  const travelerCount =
    mix.travelerCount ||
    profile.attendees.travelerCount ||
    couples * 2 + solos + shared ||
    profile.attendees.adults ||
    2;
  const currency = (
    profile.budget?.currency ||
    currencyForDestination(destination) ||
    "USD"
  ).toUpperCase();
  const dayLabel = (iso: string) => {
    const d = new Date(`${iso}T00:00:00Z`);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  };
  const oneWay = profile.flightType === "one_way";
  const datesLabel =
    oneWay && profile.dates.start
      ? dayLabel(profile.dates.start)
      : profile.dates.start && profile.dates.end
      ? `${profile.dates.start} → ${profile.dates.end}`
      : profile.dates.start
        ? dayLabel(profile.dates.start)
        : profile.dates.label ||
        (profile.dates.nights ? `${profile.dates.nights} nights` : "Dates TBD");
  const flexibilityLabel = flexLabel(profile.dates.flexibility);
  const vibeParts: string[] = [];
  for (const v of [profile.occasion, profile.vibe]) {
    const label = String(v || "").replace(/_/g, " ").trim();
    if (!label) continue;
    const lower = label.toLowerCase();
    if (vibeParts.some((p) => p.toLowerCase().includes(lower) || lower.includes(p.toLowerCase()))) continue;
    vibeParts.push(label);
  }
  const vibeJoined = vibeParts.join(" · ");
  const vibePurpose = vibeJoined
    ? vibeJoined[0]!.toUpperCase() + vibeJoined.slice(1)
    : "Vibe TBD";
  const preferredArea = profile.preferredArea?.trim() || undefined;
  const stayStyle = preferredArea
    ? preferredArea
    : String(profile.stayStyle || "Stay TBD");
  const budgetAmount = profile.budget?.perPerson ?? profile.budget?.total;
  const budgetUnitLabel =
    profile.budget?.unit === "per_room_night"
      ? "/night per room"
      : profile.budget?.unit === "per_night"
        ? "/night"
        : profile.budget?.unit === "per_room"
          ? "/room"
          : null;
  const budgetCurrency = budgetUnitLabel && budgetAmount
    ? `~${currency} ${budgetAmount}${budgetUnitLabel}`
    : profile.budget?.perPerson
    ? `~${currency} ${profile.budget.perPerson}/person`
    : profile.budget?.total
      ? `~${currency} ${profile.budget.total} total`
      : profile.budget?.tier
        ? `${String(profile.budget.tier)} · ${currency}`
        : `TBD · ${currency}`;
  const skipStays = Boolean(profile.skippedCategories?.includes("stays"));
  const title =
    profile.title ||
    (oneWay && skipStays
      ? `${origin.split(",")[0]!.trim()} to ${destination.split(",")[0]!.trim()} flight`
      : skipStays
      ? `${destination.split(",")[0]!.trim()} Trip`
      : preferredArea
      ? `${preferredArea} · ${destination.split(",")[0]!.trim()} Trip`
      : `${destination.split(",")[0]!.trim()} Trip`);
  const activities = profile.activities.slice(0, 8);
  const friendsSignal =
    assumedFriends ||
    /friend/i.test(profile.audience || "") ||
    profile.archetype === "friends_weekend" ||
    profile.archetype === "bachelor_bachelorette" ||
    profile.archetype === "party_nightlife";
  const travelersLabel =
    mix.couples || mix.solos || mix.shared
      ? mix.summary.split(" · ")[0] || `${travelerCount} travelers`
      : friendsSignal && travelerCount > 1
        ? `${travelerCount} friends`
        : `${travelerCount} travelers`;
  let roomsLabel =
    mix.roomsLabel && mix.roomsLabel !== "Rooms TBD"
      ? mix.roomsLabel
      : couples > 0 || solos > 0
        ? rooms === 1
          ? "1 private room"
          : `${rooms} private rooms`
        : rooms === 1
          ? "1 room"
          : `${rooms} rooms (confirm sharing)`;
  // Group dynamics: one shared stay vs OK to split hotels.
  if (
    profile.stayDynamic === "shared_villa" ||
    profile.separateHotelsOk === false
  ) {
    roomsLabel =
      couples || solos || shared
        ? `1 shared stay · ${roomsLabel}`
        : `1 shared stay · ${travelerCount} travelers`;
  } else if (profile.separateHotelsOk === true && rooms > 1) {
    roomsLabel = `${roomsLabel} · separate hotels OK`;
  }

  const stayDynamic = profile.stayDynamic
    ? String(profile.stayDynamic).replace(/_/g, " ")
    : undefined;
  const splurgeFocus = profile.splurgeFocus
    ? String(profile.splurgeFocus).replace(/_/g, " ")
    : undefined;
  const dailyRhythm = profile.dailyRhythm
    ? String(profile.dailyRhythm).replace(/_/g, " ")
    : undefined;
  const allOrigins = (profile.origins || []).map((o) => o.trim()).filter(Boolean);
  const originLabel =
    allOrigins.length > 1
      ? allOrigins.join(" / ")
      : profile.originFlexible && origin === "Origin TBD"
        ? "Flexible departure"
        : origin;
  const multiStops = (profile.cityStops || []).map((s) => s.city.trim()).filter(Boolean);
  const routeChain =
    multiStops.length >= 2
      ? `${originLabel} → ${multiStops.join(" → ")}`
      : `${originLabel} → ${destination}${oneWay ? " · one way" : ""}`;

  const summaryParts = [
    `${title}: ${originLabel} to ${destination}`,
    datesLabel,
    travelersLabel,
    vibePurpose !== "Vibe TBD" ? vibePurpose : null,
    preferredArea
      ? `Base: ${preferredArea}`
      : stayStyle !== "Stay TBD"
        ? stayStyle
        : null,
    stayDynamic ? `Stay dynamic: ${stayDynamic}` : null,
    splurgeFocus ? `Splurge focus: ${splurgeFocus}` : null,
    dailyRhythm ? `Rhythm: ${dailyRhythm}` : null,
    activities.length ? `Focus: ${activities.join(", ")}` : null,
    profile.nonNegotiables.length
      ? `Non-negotiables: ${profile.nonNegotiables.join(", ")}`
      : null,
    profile.dietary?.notes
      ? `Dietary: ${profile.dietary.notes}`
      : null,
  ].filter(Boolean);

  return {
    title,
    route: routeChain,
    datesLabel,
    flexibilityLabel,
    travelersLabel,
    roomsLabel,
    vibePurpose,
    stayStyle,
    preferredArea,
    stayDynamic,
    splurgeFocus,
    dailyRhythm,
    budgetCurrency,
    activities,
    origin: originLabel,
    destination,
    startDate: profile.dates.start,
    endDate: profile.dates.end,
    travelerCount,
    couples,
    solos,
    nights: profile.dates.nights,
    flexibilityDays: flexDays(profile.dates.flexibility),
    currency,
    summary: summaryParts.join(". ") + ".",
    profile,
  };
}

/** Natural-language search message for plan-from-chat from an approved brief. */
/** Compare area names ignoring case, accents, and stray control characters. */
export function areaMatchKey(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function tripBriefToSearchMessage(brief: TripBrief): string {
  const origin = String(brief.origin || "").trim();
  const destination = String(brief.destination || "").trim();
  const originFlexible =
    brief.profile.originFlexible ||
    !origin ||
    /^origin tbd$/i.test(origin) ||
    /^flexible departure$/i.test(origin);
  // Never emit "Origin TBD to Rio de Janeiro" — the heuristic "A to B" parser
  // truncates multi-word destinations (Rio de Janeiro → Rio) and invents a fake hub.
  const bits: string[] = originFlexible
    ? [`trip to ${destination}`, "flights flexible"]
    : [`${origin} to ${destination}`];
  const legs = brief.profile.flightLegs || [];
  const lastLegDate = [...legs].reverse().find((l) => l.date)?.date;
  const startDate = brief.startDate || legs[0]?.date;
  const endDate =
    brief.endDate ||
    (lastLegDate && startDate && lastLegDate > startDate ? lastLegDate : undefined) ||
    (brief.profile.flightType && brief.profile.flightType !== "round_trip" && startDate
      ? new Date(Date.parse(`${startDate}T00:00:00Z`) + (brief.nights || 3) * 86_400_000)
          .toISOString()
          .slice(0, 10)
      : undefined);
  if (startDate && endDate) {
    bits.push(`${startDate} to ${endDate}`);
  } else if (startDate && brief.profile.dates.label) {
    bits.push(brief.profile.dates.label);
  } else if (brief.datesLabel && brief.datesLabel !== "Dates TBD") {
    bits.push(brief.datesLabel);
  }
  if (brief.nights) bits.push(`${brief.nights} nights`);
  if (brief.flexibilityDays > 0) {
    bits.push(`give or take ${brief.flexibilityDays} day${brief.flexibilityDays > 1 ? "s" : ""}`);
  } else if (brief.profile.dates.flexibility === "strict") {
    bits.push("strict dates");
  }
  const multiOrigins = (brief.profile.origins || []).map((o) => o.trim()).filter(Boolean);
  if (multiOrigins.length > 1) {
    bits.push(`departing from ${multiOrigins.join(", ")}`);
  }
  const cityStops = (brief.profile.cityStops || []).filter((s) => s.city?.trim());
  if (cityStops.length >= 2) {
    bits.push(
      `multi-city: ${cityStops.map((s) => (s.nights ? `${s.city} (${s.nights} nights)` : s.city)).join(" -> ")}`,
    );
  }
  const mix = brief.profile.travelerMix;
  if (mix && (mix.couples > 0 || mix.solos > 0 || mix.shared > 0)) {
    // Explicit parseable mix so plan-from-chat never defaults to N solo rooms.
    const parts: string[] = [];
    if (mix.couples) parts.push(`${mix.couples} couple${mix.couples === 1 ? "" : "s"}`);
    if (mix.solos) parts.push(`${mix.solos} solo${mix.solos === 1 ? "" : "s"}`);
    if (mix.shared) parts.push(`${mix.shared} shared`);
    bits.push(parts.join(", "));
    bits.push(`${mix.travelerCount || brief.travelerCount} travelers`);
  } else if (mix?.travelerCount) {
    bits.push(mix.summary.split(" · ")[0]!);
  } else if (brief.couples > 0) {
    const party: string[] = [`${brief.couples} couples`];
    if (brief.solos) party.push(`${brief.solos} friends`);
    bits.push(party.join(" and "));
  } else if (
    brief.profile.archetype === "friends_weekend" ||
    /friend/i.test(brief.travelersLabel)
  ) {
    bits.push(`${brief.travelerCount} friends`);
  } else {
    bits.push(`${brief.travelerCount} travelers`);
  }
  if (brief.profile.guestRoster?.length) {
    bits.push(
      `crew: ${brief.profile.guestRoster
        .map((g) =>
          g.travelerType === "couple" && g.partnerName
            ? `${g.name} & ${g.partnerName}`
            : `${g.name} (${g.travelerType})`,
        )
        .join(", ")}`,
    );
  }
  if (brief.profile.archetype) {
    bits.push(String(brief.profile.archetype).replace(/_/g, " "));
  }
  const childrenAges = brief.profile.attendees.childrenAges || [];
  if (childrenAges.length > 0) {
    const adults =
      brief.profile.attendees.adults ||
      Math.max(1, brief.travelerCount - childrenAges.length);
    bits.push(
      `${adults} adult${adults === 1 ? "" : "s"}, ${childrenAges.length} child${childrenAges.length === 1 ? "" : "ren"} ages ${childrenAges.join(" and ")}`,
    );
  }
  if (brief.profile.dietary?.mixedGroup) {
    const dp = brief.profile.dietary.profiles || [];
    bits.push(dp.length ? `mixed dietary group (${dp.join(", ")})` : "mixed dietary group");
  } else if (brief.profile.dietary?.profiles?.length) {
    bits.push(brief.profile.dietary.profiles.join(" "));
  }
  if (brief.profile.dietary?.notes) {
    bits.push(`dietary notes: ${brief.profile.dietary.notes}`);
  }
  const skipped = brief.profile.skippedCategories || [];
  if (skipped.length > 0) {
    bits.push(`skip ${skipped.join(" and ")}`);
  }
  if (brief.profile.discoveryStyle) {
    bits.push(`${brief.profile.discoveryStyle} discovery`);
  }
  const occasion = String(
    brief.profile.occasion || brief.profile.purpose || "",
  )
    .replace(/_/g, " ")
    .trim();
  if (occasion) bits.push(occasion);
  const baseArea = brief.preferredArea || brief.profile.preferredArea || "";
  if (brief.preferredArea) bits.push(`base ${brief.preferredArea}`);
  else if (brief.profile.preferredArea) {
    bits.push(`base ${brief.profile.preferredArea}`);
  }
  if (baseArea && brief.profile.areaPins?.length) {
    const key = areaMatchKey(baseArea);
    const pin = brief.profile.areaPins.find((p) => {
      const pk = areaMatchKey(p.name);
      return pk && key && (pk === key || pk.includes(key) || key.includes(pk));
    });
    if (pin) {
      bits.push(`area pin ${pin.lat.toFixed(4)},${pin.lng.toFixed(4)}`);
    }
  }
  if (brief.profile.stayStyle) bits.push(String(brief.profile.stayStyle).replace(/_/g, " "));
  if (brief.profile.stayDynamic) {
    bits.push(String(brief.profile.stayDynamic).replace(/_/g, " "));
  }
  if (brief.profile.separateHotelsOk === true) {
    bits.push("separate hotels ok");
  } else if (brief.profile.separateHotelsOk === false) {
    bits.push("everyone under one roof");
  }
  if (brief.roomsLabel && brief.roomsLabel !== "Rooms TBD") {
    bits.push(brief.roomsLabel);
  }
  if (brief.profile.spendingStyle) {
    bits.push(String(brief.profile.spendingStyle).replace(/_/g, " "));
  }
  const briefBudgetAmount =
    brief.profile.budget?.perPerson ?? brief.profile.budget?.total;
  const briefBudgetUnit =
    brief.profile.budget?.unit === "per_room_night"
      ? "per night per room"
      : brief.profile.budget?.unit === "per_night"
        ? "per night"
        : brief.profile.budget?.unit === "per_room"
          ? "per room"
          : null;
  if (briefBudgetUnit && briefBudgetAmount) {
    bits.push(`~${brief.currency || "USD"} ${briefBudgetAmount} ${briefBudgetUnit}`);
  } else if (brief.profile.budget?.perPerson) {
    bits.push(`~${brief.currency || "USD"} ${brief.profile.budget.perPerson}/person`);
  } else if (brief.profile.budget?.total) {
    bits.push(`~${brief.currency || "USD"} ${brief.profile.budget.total} total`);
  } else if (brief.profile.budget?.tier) {
    bits.push(`${String(brief.profile.budget.tier).replace(/_/g, " ")} budget`);
  } else if (brief.budgetCurrency && brief.budgetCurrency.startsWith("TBD · ")) {
    bits.push(brief.budgetCurrency.slice(6));
  } else if (brief.budgetCurrency && brief.budgetCurrency !== "Budget TBD") {
    bits.push(brief.budgetCurrency);
  }
  if (brief.splurgeFocus || brief.profile.splurgeFocus) {
    bits.push(
      `splurge on ${String(brief.splurgeFocus || brief.profile.splurgeFocus).replace(/_/g, " ")}`,
    );
  }
  if (brief.dailyRhythm || brief.profile.dailyRhythm) {
    bits.push(
      `${String(brief.dailyRhythm || brief.profile.dailyRhythm).replace(/_/g, " ")} rhythm`,
    );
  }
  if (brief.profile.vibe) bits.push(String(brief.profile.vibe).replace(/_/g, " "));
  if (brief.activities.length) bits.push(brief.activities.join(", "));
  if (brief.profile.mustHaves?.length) {
    bits.push(`must-haves: ${brief.profile.mustHaves.join(", ")}`);
  }
  if (brief.profile.mustNots?.length) {
    bits.push(`avoid: ${brief.profile.mustNots.join(", ")}`);
  }
  if (brief.profile.nonNegotiables.length) {
    bits.push(brief.profile.nonNegotiables.join(", "));
  }
  if (brief.profile.userRecommendations?.length) {
    bits.push(
      `must include friend picks: ${brief.profile.userRecommendations.join(", ")}`,
    );
  }
  const lockedAnchors = (brief.profile.anchorEvents || []).filter(
    (a) => a.locked,
  );
  if (lockedAnchors.length) {
    bits.push(
      `locked anchors: ${lockedAnchors
        .map((a) => {
          const when = [a.date, a.time].filter(Boolean).join(" ");
          const where = a.location ? ` at ${a.location}` : "";
          return when
            ? `${a.title} (${when})${where}`
            : `${a.title}${where}`;
        })
        .join("; ")}`,
    );
  }
  const activeWishes = (brief.profile.wishList || []).filter(
    (w) => w.status !== "dropped",
  );
  if (activeWishes.length) {
    bits.push(
      `wish list: ${activeWishes.map((w) => w.title).join("; ")}`,
    );
  }
  if (brief.currency) bits.push(brief.currency);
  return bits.join(", ");
}
