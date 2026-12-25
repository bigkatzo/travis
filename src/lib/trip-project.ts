/**
 * Universal Trip/Project entity.
 *
 * One canonical record keyed by stable `id`, joinable/shareable by `shareCode`.
 * Members, votes, calendar, notes, expenses, assistant messages, and tab UI
 * all hang off the same trip id so chat, /app, and /plan read and write the
 * same project once Supabase is wired (no external DB deps yet).
 */

import type {
  AssistantMessage,
  DemoStore,
  Expense,
  Invite,
  Mission,
  Note,
  Settlement,
  Trip,
  TripMember,
  TripOption,
  Vote,
} from "./types";
import {
  canonicalizeShareCode,
  codesMatch,
  generateShareCode,
  isCanonicalHashFormat,
  MADRID_SHARE_CODE,
  shareCodeMatchKey,
} from "./share-code";

/** Madrid wedding demo: stable id + hashed share code across plan and app stores. */
export const MADRID_DEMO = {
  /** Demo-store trip id (`travis_demo_v2`). */
  appTripId: "trip_demo_madrid",
  /** Static /plan trip id (`public/plan/data.js`). */
  planTripId: "rafa-maia-madrid-2027",
  shareCode: MADRID_SHARE_CODE,
  name: "Rafa & Maia · Madrid Wedding",
  destination: "Madrid, Spain",
  startDate: "2027-05-25",
  endDate: "2027-06-01",
  dateLabel: "May 2027",
  planPath: "/plan?trip=rafa-maia-madrid-2027",
} as const;

/**
 * Canonical project snapshot assembled from the local demo store.
 * Ready to map 1:1 onto a future Supabase `trips` row + related tables.
 */
export type TripProject = {
  id: string;
  shareCode: string;
  meta: Trip;
  members: TripMember[];
  invites: Invite[];
  options: TripOption[];
  votes: Vote[];
  notes: Note[];
  expenses: Expense[];
  settlements: Settlement[];
  missions: Mission[];
  assistantMessages: AssistantMessage[];
};

export function existingShareCodes(trips: Trip[]): Set<string> {
  return new Set(
    trips
      .map((t) => shareCodeMatchKey(t.shareCode || ""))
      .filter(Boolean),
  );
}

/** Ensure every trip has a unique mass-ready shareCode (Madrid → mad-9k4x7p2q). */
export function ensureTripShareCode(trip: Trip, taken: Set<string>): Trip {
  if (trip.id === MADRID_DEMO.appTripId || trip.id === MADRID_DEMO.planTripId) {
    taken.add(shareCodeMatchKey(MADRID_SHARE_CODE));
    return { ...trip, shareCode: MADRID_SHARE_CODE };
  }

  const current = trip.shareCode ? canonicalizeShareCode(trip.shareCode) : "";
  const currentKey = current ? shareCodeMatchKey(current) : "";

  // Keep valid crypto-hash codes; migrate old city+year / short codes.
  if (
    current &&
    isCanonicalHashFormat(current) &&
    !codesMatch(current, MADRID_SHARE_CODE) &&
    !taken.has(currentKey)
  ) {
    taken.add(currentKey);
    return { ...trip, shareCode: current };
  }

  const next = generateShareCode({
    label: trip.destination || trip.name,
    existing: taken,
  });
  taken.add(shareCodeMatchKey(next));
  return { ...trip, shareCode: next };
}

/** Backfill share codes across a trip list without collisions. */
export function backfillTripShareCodes(trips: Trip[]): Trip[] {
  const taken = new Set<string>();
  return trips.map((trip) => ensureTripShareCode(trip, taken));
}

export function findTripByShareCode(
  trips: Trip[],
  code: string,
): Trip | undefined {
  const needle = canonicalizeShareCode(code);
  if (!needle) return undefined;

  if (isMadridShareCode(needle)) {
    return (
      trips.find((t) => t.id === MADRID_DEMO.appTripId) ||
      trips.find((t) => codesMatch(t.shareCode || "", MADRID_SHARE_CODE))
    );
  }

  return trips.find((t) => codesMatch(t.shareCode || "", needle));
}

/** Assemble the universal project for a trip id from the demo store. */
export function buildTripProject(
  store: DemoStore,
  tripId: string,
): TripProject | null {
  const meta = store.trips.find((t) => t.id === tripId);
  if (!meta) return null;
  const shareCode =
    meta.shareCode ||
    (tripId === MADRID_DEMO.appTripId ? MADRID_SHARE_CODE : "");
  return {
    id: meta.id,
    shareCode,
    meta: { ...meta, shareCode },
    members: store.members.filter((m) => m.tripId === tripId),
    invites: store.invites.filter((i) => i.tripId === tripId),
    options: store.options.filter((o) => o.tripId === tripId),
    votes: store.votes.filter((v) => v.tripId === tripId),
    notes: store.notes.filter((n) => n.tripId === tripId),
    expenses: store.expenses.filter((e) => e.tripId === tripId),
    settlements: store.settlements.filter((s) => s.tripId === tripId),
    missions: store.missions.filter((m) => m.tripId === tripId),
    assistantMessages: store.assistantMessages.filter((m) => m.tripId === tripId),
  };
}

export function isMadridShareCode(code: string): boolean {
  return codesMatch(code, MADRID_SHARE_CODE);
}
