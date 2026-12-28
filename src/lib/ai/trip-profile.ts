/**
 * Structured trip profile built across multi-turn intake-chat.
 */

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

export type DateFlexibility = "strict" | "plus_minus_1" | "plus_minus_2" | "plus_minus_3" | "open";

export type TripProfile = {
  purpose?: TripPurpose | string;
  vibe?: TripVibe | string;
  activities: string[];
  audience?: string;
  attendees: {
    travelerCount?: number;
    couples?: number;
    solos?: number;
    adults?: number;
    childrenAges: number[];
    notes?: string;
  };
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
    currency?: string;
  };
  stayStyle?: StayStylePreference | string;
  nonNegotiables: string[];
  title?: string;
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
};

export function createEmptyTripProfile(): TripProfile {
  return {
    activities: [],
    attendees: { childrenAges: [] },
    origins: [],
    destinations: [],
    dates: {},
    nonNegotiables: [],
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
    attendees: {
      ...base.attendees,
      ...patch.attendees,
      childrenAges: patch.attendees?.childrenAges
        ? [...patch.attendees.childrenAges]
        : base.attendees?.childrenAges || [],
    },
    dates: {
      ...base.dates,
      ...patch.dates,
    },
    budget: patch.budget
      ? { ...base.budget, ...patch.budget }
      : base.budget,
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
    profile.attendees.travelerCount ||
    (profile.attendees.couples || 0) * 2 + (profile.attendees.solos || 0) ||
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
  /\b(got it|love it|let'?s do it|create it|perfect|sounds good|lock it in|approve|yes,? (?:that'?s|looks) (?:great|perfect|good)|ready|ship it|do it)\b/i;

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

function roomsFor(profile: TripProfile): { couples: number; solos: number; rooms: number } {
  const couples = profile.attendees.couples || 0;
  const solos = profile.attendees.solos || 0;
  if (couples || solos) {
    return { couples, solos, rooms: couples + solos };
  }
  const count =
    profile.attendees.travelerCount ||
    profile.attendees.adults ||
    2;
  // Default: treat pairs as couples when even and no makeup given.
  if (count === 1) return { couples: 0, solos: 1, rooms: 1 };
  if (count % 2 === 0) {
    const c = count / 2;
    return { couples: c, solos: 0, rooms: c };
  }
  return { couples: 0, solos: count, rooms: count };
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
  const { couples, solos, rooms } = roomsFor(profile);
  const travelerCount =
    profile.attendees.travelerCount ||
    couples * 2 + solos ||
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
  const vibePurpose = [profile.purpose, profile.vibe]
    .filter(Boolean)
    .join(" · ") || "Vibe TBD";
  const stayStyle = String(profile.stayStyle || "Stay TBD");
  const budgetCurrency = profile.budget?.perPerson
    ? `~${currency} ${profile.budget.perPerson}/person`
    : profile.budget?.tier
      ? `${String(profile.budget.tier)} · ${currency}`
      : currency;
  const title =
    profile.title ||
    `${destination.split(",")[0]!.trim()} Trip`;
  const activities = profile.activities.slice(0, 8);
  const travelersLabel =
    couples || solos
      ? `${travelerCount} travelers (${couples} couples${solos ? `, ${solos} solos` : ""})`
      : `${travelerCount} travelers`;
  const roomsLabel =
    rooms === 1 ? "1 room" : `${rooms} rooms (1 per couple / solo unit)`;

  const summaryParts = [
    `${title}: ${origin} to ${destination}`,
    datesLabel,
    travelersLabel,
    vibePurpose !== "Vibe TBD" ? vibePurpose : null,
    stayStyle !== "Stay TBD" ? stayStyle : null,
    activities.length ? `Focus: ${activities.join(", ")}` : null,
    profile.nonNegotiables.length
      ? `Non-negotiables: ${profile.nonNegotiables.join(", ")}`
      : null,
  ].filter(Boolean);

  return {
    title,
    route: `${origin} → ${destination}`,
    datesLabel,
    flexibilityLabel,
    travelersLabel,
    roomsLabel,
    vibePurpose,
    stayStyle,
    budgetCurrency,
    activities,
    origin,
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
  if (brief.couples || brief.solos) {
    const party: string[] = [];
    if (brief.couples) party.push(`${brief.couples} couples`);
    if (brief.solos) party.push(`${brief.solos} friends`);
    bits.push(party.join(" and "));
  } else {
    bits.push(`${brief.travelerCount} travelers`);
  }
  if (brief.profile.stayStyle) bits.push(String(brief.profile.stayStyle).replace(/_/g, " "));
  if (brief.profile.vibe) bits.push(String(brief.profile.vibe).replace(/_/g, " "));
  if (brief.activities.length) bits.push(brief.activities.join(", "));
  if (brief.profile.nonNegotiables.length) {
    bits.push(brief.profile.nonNegotiables.join(", "));
  }
  if (brief.currency) bits.push(brief.currency);
  return bits.join(", ");
}
