import type { TripQueryPlan } from "@/lib/ai/schemas";
import { buildRoomOccupancies, isUnresolvedOriginRaw } from "@/lib/ai/trip-planner";
import {
  buildTripDateState,
  dateStateFromTrip,
  shiftTripRoute,
  tripDateMatrix,
  tripDateShortLabel,
  nightsBetweenIso,
} from "@/lib/brain/dates";
import { normalizedHash } from "@/lib/ai/query-gate";
import { tripOrigins } from "@/lib/trips/edit-trip-origins";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { crewMixCounts } from "@/lib/trips/crew";

// Stored plans contain additional multi-city fields outside the base plan schema.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;

export type EditTripInput = {
  origins: string[];
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  travelers?: number;
  currency?: string;
  guestRoster?: unknown;
};

function rooming(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((g: GuestRosterEntry) => g?.travelerType || "shared")
    : [];
}

export function editTripNeedsSearch(
  trip: { destination: string | null; startDate: string | null; endDate: string | null; currency: string },
  meta: Record<string, unknown>,
  plan: TripQueryPlan,
  input: EditTripInput,
): boolean {
  const beforeOrigins = tripOrigins(meta);
  const beforeTravelers =
    (typeof meta.travelerCount === "number" && meta.travelerCount) || plan.party.travelers;
  const before = {
    primaryOrigin: beforeOrigins[0] || "",
    origins: beforeOrigins,
    destination: trip.destination || "",
    startDate: trip.startDate || plan.dates.anchorDepart,
    endDate: trip.endDate || plan.dates.anchorReturn,
    travelers: beforeTravelers,
    currency: (trip.currency || plan.currency || "USD").toUpperCase(),
    rooming: rooming(meta.guestRoster),
  };
  const after = {
    primaryOrigin: input.origins[0] || before.primaryOrigin,
    origins: input.origins.length ? input.origins : beforeOrigins,
    destination: input.destination ?? before.destination,
    startDate: input.startDate || before.startDate,
    endDate: input.endDate || before.endDate,
    travelers: input.travelers ?? before.travelers,
    currency: (input.currency || before.currency).toUpperCase(),
    rooming: input.guestRoster !== undefined ? rooming(input.guestRoster) : before.rooming,
  };
  return normalizedHash(before) !== normalizedHash(after);
}

const unresolved = (value: string): TripQueryPlan["origin"] => ({
  raw: value,
  label: value,
  countryCode: null,
  duffel: null,
  nuitee: null,
  confidence: 0,
  alternatives: [],
});

function editedParty(
  previous: TripQueryPlan["party"],
  travelers: number,
  roster: GuestRosterEntry[],
  roomingChanged: boolean,
): TripQueryPlan["party"] {
  const childrenAges = previous.childrenAges.slice(0, Math.max(0, travelers - 1));
  const adults = travelers - childrenAges.length;
  let couples = 0;
  let solos = 0;
  let shared = 0;
  if (roomingChanged && roster.some((g) => g.individual)) {
    const mix = crewMixCounts(roster);
    couples = Math.min(mix.couples, Math.floor(adults / 2));
    solos = Math.min(mix.solos, adults - couples * 2);
    shared = Math.min(mix.shared, adults - couples * 2 - solos);
  } else if (roomingChanged && roster.length) {
    for (const guest of roster) {
      const used = couples * 2 + solos + shared;
      if (guest.travelerType === "couple" && used + 2 <= adults) couples++;
      else if (guest.travelerType === "solo" && used + 1 <= adults) solos++;
      else if (used + 1 <= adults) shared++;
    }
  } else if (!roomingChanged) {
    couples = Math.min(previous.couples, Math.floor(adults / 2));
    solos = Math.min(previous.solos, adults - couples * 2);
    shared = Math.min(previous.shared, adults - couples * 2 - solos);
  }
  const remaining = adults - couples * 2 - solos - shared;
  if (couples || solos || shared || previous.shared || (roomingChanged && roster.length)) {
    shared += remaining;
  }
  return {
    travelers,
    adults,
    childrenAges,
    couples,
    solos,
    shared,
    rooms: buildRoomOccupancies({ couples, solos, shared, adults, childrenAges }),
  };
}

/** Apply the structured values from Edit trip without sending them through an LLM. */
export function applyEditTrip(
  trip: { destination: string | null; startDate: string | null; endDate: string | null },
  meta: Record<string, unknown>,
  parsed: TripQueryPlan,
  input: EditTripInput,
): TripQueryPlan {
  const plan: Obj = { ...structuredClone((meta.plan || {}) as Obj), ...structuredClone(parsed) };
  plan.revision = parsed.revision + 1;

  const beforeOrigins = tripOrigins(meta);
  if (input.origins.length) {
    const first = input.origins[0]!;
    if (
      beforeOrigins[0] !== first ||
      (beforeOrigins.length > 1 && parsed.origin.raw !== first)
    ) {
      plan.origin = unresolved(first);
    }
    plan.origins = [...input.origins];
  }

  if (input.destination && input.destination !== trip.destination) {
    plan.destination = unresolved(input.destination);
  }
  if (input.currency) plan.currency = input.currency.toUpperCase();

  const start = input.startDate || trip.startDate || parsed.dates.anchorDepart;
  const end = input.endDate || trip.endDate || parsed.dates.anchorReturn;
  const oldStart = trip.startDate || parsed.dates.anchorDepart;
  const oldEnd = trip.endDate || parsed.dates.anchorReturn;
  if (start !== oldStart || end !== oldEnd) {
    const previous = dateStateFromTrip(meta, trip);
    const window = previous.window
      ? {
          start: start < previous.window.start ? start : previous.window.start,
          end: start > previous.window.end ? start : previous.window.end,
        }
      : null;
    const sameLength = nightsBetweenIso(start, end) === nightsBetweenIso(oldStart, oldEnd);
    const next = buildTripDateState({
      anchorDepart: start,
      anchorReturn: end,
      mode: previous.mode === "unset" ? "flexible" : previous.mode,
      window,
      flexibilityDays: parsed.dates.flexibilityDays,
      events: parsed.activities.lockedAnchors || [],
      customPicks: sameLength ? previous.customPicks : [],
      explicit: true,
      preserveAnchor: true,
      vibe: parsed.vibe,
      countryCode: plan.destination.countryCode,
      destination: plan.destination.label || plan.destination.raw,
      lockedByBooking: previous.lockedByBooking,
      unlockedByCaptain: previous.unlockedByCaptain,
    });
    const offset = Math.round(
      (Date.parse(start) - Date.parse(parsed.dates.anchorDepart)) / 86400000,
    );
    const shifted = shiftTripRoute(
      { cityItinerary: plan.cityItinerary as Array<{ checkIn: string; checkOut: string }> | undefined,
        flightLegs: plan.flightLegs as Array<{ date?: string; origin?: string; destination?: string }> | undefined },
      offset,
    );
    if (plan.cityItinerary) plan.cityItinerary = shifted.cityItinerary;
    if (plan.flightLegs) plan.flightLegs = shifted.flightLegs;
    plan.dates = {
      ...parsed.dates,
      anchorDepart: start,
      anchorReturn: end,
      matrix: tripDateMatrix(next),
      system: next,
    };
  } else {
    plan.dates = { ...parsed.dates, system: dateStateFromTrip(meta, trip) };
  }

  const previousOrigins = beforeOrigins;
  if (Array.isArray(plan.flightLegs) && input.origins.length && previousOrigins[0] !== input.origins[0]) {
    const old = [parsed.origin.raw, parsed.origin.label, previousOrigins[0]]
      .filter(Boolean).map((v) => String(v).split(",")[0]!.trim().toLowerCase());
    const matchesOld = (v: unknown) =>
      typeof v === "string" && old.includes(v.split(",")[0]!.trim().toLowerCase());
    plan.flightLegs = plan.flightLegs.map((leg: Obj, i: number, all: Obj[]) => ({
      ...leg,
      ...(i === 0 && matchesOld(leg.origin) ? { origin: input.origins[0] } : {}),
      ...(i === all.length - 1 && matchesOld(leg.destination) ? { destination: input.origins[0] } : {}),
    }));
  }

  const roomingChanged =
    input.guestRoster !== undefined &&
    normalizedHash(rooming(input.guestRoster)) !== normalizedHash(rooming(meta.guestRoster));
  const travelers = input.travelers ?? parsed.party.travelers;
  if (travelers !== parsed.party.travelers || roomingChanged) {
    const roster = Array.isArray(input.guestRoster)
      ? (input.guestRoster as GuestRosterEntry[])
      : Array.isArray(meta.guestRoster) ? (meta.guestRoster as GuestRosterEntry[]) : [];
    plan.party = editedParty(parsed.party, travelers, roster, roomingChanged);
  }
  return plan as TripQueryPlan;
}

export function syncEditedTripMetadata(
  latest: Record<string, unknown>,
  origins: string[],
  changedDates: { start: string; end: string } | null,
): Record<string, unknown> {
  const meta: Obj = { ...latest };
  const flexible = origins.length === 1 && isUnresolvedOriginRaw(origins[0]);
  if (origins.length) {
    meta.origin = origins[0];
    if (meta.plan) meta.plan = { ...meta.plan, origins: [...origins] };
  }
  const dates = changedDates
    ? {
        start: changedDates.start,
        end: changedDates.end,
        label: tripDateShortLabel(changedDates.start, changedDates.end),
        nights: nightsBetweenIso(changedDates.start, changedDates.end),
      }
    : null;
  const syncProfile = (profile: Obj): Obj => ({
    ...profile,
    ...(origins.length ? {
      origin: flexible ? profile.origin : origins[0],
      origins: flexible ? [] : [...origins],
      originFlexible: flexible,
    } : {}),
    ...(dates ? { dates: { ...(profile.dates || {}), ...dates, flexibility: profile.dates?.flexibility === "strict" ? "strict" : profile.dates?.flexibility } } : {}),
  });
  if (meta.intakeProfile) meta.intakeProfile = syncProfile(meta.intakeProfile);
  if (meta.tripBrief) {
    meta.tripBrief = {
      ...meta.tripBrief,
      ...(origins.length ? { origin: origins[0] } : {}),
      ...(changedDates ? {
        startDate: changedDates.start,
        endDate: changedDates.end,
        nights: dates!.nights,
        datesLabel: dates!.label,
      } : {}),
      ...(meta.tripBrief.profile ? { profile: syncProfile(meta.tripBrief.profile) } : {}),
    };
  }
  return meta;
}
