/**
 * Structured trip profile built across multi-turn intake-chat.
 */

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

export type TripDietary = {
  profiles: DietaryProfile[];
  mixedGroup: boolean;
  notes?: string;
};

export type TripProfile = {
  purpose?: TripPurpose | string;
  vibe?: TripVibe | string;
  /** Savvy-friend trip archetype from the taste engine. */
  archetype?: TripArchetype;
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
    flexibility?: DateFlexibility;
  };
  budget?: {
    tier?: "smart" | "balanced" | "splurge" | string;
    perPerson?: number | null;
    /** Total trip budget when the user did not say per person. */
    total?: number | null;
    scope?: "per_person" | "total";
    currency?: string;
  };
  stayStyle?: StayStylePreference | string;
  /**
   * Group stay dynamic: shared villa/house with pool vs separate boutique rooms.
   * Distinct from stayStyle (property type) — this is the social/privacy model.
   */
  stayDynamic?: StayDynamic | string;
  /** Where the group wants to splurge vs save (stay, dining, experiences, nightlife). */
  splurgeFocus?: SplurgeFocus | string;
  /** Daily energy arc: early risers, late nights, packed days, one strong anchor. */
  dailyRhythm?: DailyRhythm | string;
  /**
   * User said departure is flexible / TBD / "figure flights later".
   * Counts as acknowledged departure juice without a specific hub.
   */
  originFlexible?: boolean;
  nonNegotiables: string[];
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
  orientedCity?: string;
  /**
   * Neighborhood / area the user confirmed (Ipanema, Laureles, Downtown Aspen).
   * Drives closing chips and the trip brief home base.
   */
  preferredArea?: string;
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
  nonNegotiables: [],
  userRecommendations: [],
};

export function createEmptyTripProfile(): TripProfile {
  return {
    activities: [],
    attendees: { childrenAges: [] },
    origins: [],
    destinations: [],
    dates: {},
    nonNegotiables: [],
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
    userRecommendations: patch.userRecommendations
      ? unique([
          ...(base.userRecommendations || []),
          ...patch.userRecommendations,
        ])
      : base.userRecommendations || [],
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
    needsRoomingProbe:
      typeof patch.needsRoomingProbe === "boolean"
        ? patch.needsRoomingProbe
        : base.needsRoomingProbe,
    dates: {
      ...base.dates,
      ...patch.dates,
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
  /\b(got it|love it|let'?s do it|create it|perfect|sounds good|lock it in|approve|yes,? (?:that'?s|looks) (?:great|perfect|good)|ready|ship it|do it|you take the lead|take the lead|build my trip|build it|let'?s build)\b/i;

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
  const count =
    profile.attendees.travelerCount ||
    profile.attendees.adults ||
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
  const datesLabel =
    profile.dates.start && profile.dates.end
      ? `${profile.dates.start} → ${profile.dates.end}`
      : profile.dates.label ||
        (profile.dates.nights ? `${profile.dates.nights} nights` : "Dates TBD");
  const flexibilityLabel = flexLabel(profile.dates.flexibility);
  const vibePurpose =
    [profile.archetype, profile.purpose, profile.vibe]
      .filter(Boolean)
      .join(" · ") || "Vibe TBD";
  const preferredArea = profile.preferredArea?.trim() || undefined;
  const stayStyle = preferredArea
    ? preferredArea
    : String(profile.stayStyle || "Stay TBD");
  const budgetCurrency = profile.budget?.perPerson
    ? `~${currency} ${profile.budget.perPerson}/person`
    : profile.budget?.total
      ? `~${currency} ${profile.budget.total} total`
      : profile.budget?.tier
        ? `${String(profile.budget.tier)} · ${currency}`
        : currency;
  const title =
    profile.title ||
    (preferredArea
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
  const roomsLabel =
    mix.roomsLabel && mix.roomsLabel !== "Rooms TBD"
      ? mix.roomsLabel
      : couples > 0 || solos > 0
        ? rooms === 1
          ? "1 private room"
          : `${rooms} private rooms`
        : rooms === 1
          ? "1 room"
          : `${rooms} rooms (confirm sharing)`;

  const stayDynamic = profile.stayDynamic
    ? String(profile.stayDynamic).replace(/_/g, " ")
    : undefined;
  const splurgeFocus = profile.splurgeFocus
    ? String(profile.splurgeFocus).replace(/_/g, " ")
    : undefined;
  const dailyRhythm = profile.dailyRhythm
    ? String(profile.dailyRhythm).replace(/_/g, " ")
    : undefined;
  const originLabel = profile.originFlexible && origin === "Origin TBD"
    ? "Flexible departure"
    : origin;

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
    route: `${originLabel} → ${destination}`,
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
export function tripBriefToSearchMessage(brief: TripBrief): string {
  const bits: string[] = [
    `${brief.origin} to ${brief.destination}`,
  ];
  if (brief.startDate && brief.endDate) {
    bits.push(`${brief.startDate} to ${brief.endDate}`);
  } else if (brief.datesLabel && brief.datesLabel !== "Dates TBD") {
    bits.push(brief.datesLabel);
  }
  if (brief.nights) bits.push(`${brief.nights} nights`);
  if (brief.flexibilityDays > 0) {
    bits.push(`give or take ${brief.flexibilityDays} day${brief.flexibilityDays > 1 ? "s" : ""}`);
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
  if (brief.profile.dietary?.mixedGroup) {
    bits.push("mixed dietary group");
  } else if (brief.profile.dietary?.profiles?.length) {
    bits.push(brief.profile.dietary.profiles.join(" "));
  }
  if (brief.profile.discoveryStyle) {
    bits.push(`${brief.profile.discoveryStyle} discovery`);
  }
  if (brief.profile.stayStyle) bits.push(String(brief.profile.stayStyle).replace(/_/g, " "));
  if (brief.profile.vibe) bits.push(String(brief.profile.vibe).replace(/_/g, " "));
  if (brief.activities.length) bits.push(brief.activities.join(", "));
  if (brief.profile.nonNegotiables.length) {
    bits.push(brief.profile.nonNegotiables.join(", "));
  }
  if (brief.profile.userRecommendations?.length) {
    bits.push(
      `must include friend picks: ${brief.profile.userRecommendations.join(", ")}`,
    );
  }
  if (brief.currency) bits.push(brief.currency);
  return bits.join(", ");
}
