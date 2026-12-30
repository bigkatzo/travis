/**
 * Captain-scoped trip update / delete helpers for /api/trips/[slug].
 */
import { eq } from "drizzle-orm";
import { syncEditedTripMetadata } from "@/lib/trips/edit-trip";
import { savedFlightSearchStatus } from "@/lib/trips/flight-search-status";
import { sameCityName } from "@/lib/ai/origin-intent";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import type { TripQueryPlan } from "@/lib/ai/trip-planner";
import {
  isItinerarySeedExploreItem,
  recommendationsToExploreItems,
  type ExploreItemInsert,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import type { TripMemberRow } from "@/lib/trips/membership";
import { supportsCrewProfiles, updateStoredCrew } from "@/lib/trips/crew-persist";

export type TripPatchInput = {
  title?: string;
  destination?: string | null;
  origin?: string | null;
  origins?: string[];
  editedDates?: { start: string; end: string } | null;
  startDate?: string | null;
  endDate?: string | null;
  travelers?: number;
  currency?: string;
  vibe?: string | null;
  notes?: string | null;
  status?: "draft" | "planning" | "booking" | "active" | "archived";
  /** Captain-mapped guest roster for invite claim seats. */
  guestRoster?: unknown;
  travelerMix?: unknown;
  /** When set, replace explore_items from a fresh plan-from-chat run. */
  planSnapshot?: TripPlanSnapshot;
};

export function isCaptainMember(member: TripMemberRow | null | undefined): boolean {
  return member?.role === "captain";
}

/** Strip internal identity fields from anonymous GET /api/trips/[slug] payloads. */
export function sanitizeAnonymousTripPayload<T extends {
  trip: { metadata?: Record<string, unknown> | null };
  members: Array<Record<string, unknown>>;
}>(payload: T): T {
  const meta = { ...(payload.trip.metadata || {}) };
  delete meta.guestOwnerId;
  delete meta.guest_owner_id;
  return {
    ...payload,
    trip: {
      ...payload.trip,
      metadata: meta,
    },
    members: payload.members.map((m) => {
      const next = { ...m };
      delete next.userId;
      delete next.user_id;
      return next;
    }),
  };
}

export async function updateTripAsCaptain(
  db: TravisDb,
  tripId: string,
  captain: TripMemberRow,
  input: TripPatchInput,
): Promise<typeof schema.trips.$inferSelect> {
  const [existing] = await db
    .select()
    .from(schema.trips)
    .where(eq(schema.trips.id, tripId))
    .limit(1);
  if (!existing) throw new Error("Trip not found");

  const meta: Record<string, unknown> = {
    ...((existing.metadata || {}) as Record<string, unknown>),
  };
  if (input.origin !== undefined) meta.origin = input.origin;
  if (input.vibe !== undefined) meta.vibe = input.vibe;
  if (input.notes !== undefined) meta.notes = input.notes;
  if (input.guestRoster !== undefined) meta.guestRoster = input.guestRoster;
  if (input.travelerMix !== undefined) meta.travelerMix = input.travelerMix;
  if (typeof input.travelers === "number" && input.travelers > 0) {
    meta.travelerCount = Math.floor(input.travelers);
  }
  if (input.planSnapshot) {
    meta.plan = input.planSnapshot.plan;
    if (input.planSnapshot.plan.dates.system) meta.tripDateState = input.planSnapshot.plan.dates.system;
    meta.dateMatrix = input.planSnapshot.dateMatrix;
    meta.advocacyHighlights = input.planSnapshot.advocacyHighlights;
    meta.perPerson = input.planSnapshot.recommendations.perPerson;
    const flightSearchStatus = savedFlightSearchStatus(input.planSnapshot);
    if (flightSearchStatus) meta.flightSearchStatus = flightSearchStatus;
    else delete meta.flightSearchStatus;
    if (input.planSnapshot.plan?.party?.travelers) {
      meta.travelerCount = input.planSnapshot.plan.party.travelers;
    }
    // Initial build may replace a destination that was mistakenly saved as the departure city.
    if (meta.briefOnly && !input.origins?.length) {
      const built = input.planSnapshot.plan;
      const profile = meta.intakeProfile as { origin?: string; origins?: string[]; destination?: string } | undefined;
      const builtOrigin = built?.origin?.raw;
      if (
        profile?.origin && builtOrigin && built?.destination &&
        sameCityName(profile.origin, profile.destination || built.destination.raw) &&
        !sameCityName(profile.origin, builtOrigin)
      ) {
        const kept = (profile.origins || []).filter((o) => !sameCityName(o, profile.origin));
        const origins = builtOrigin === "Flexible departure" ? kept : [...new Set([builtOrigin, ...kept])];
        const fix = <T extends { origin?: string; origins?: string[] }>(p: T): T => ({
          ...p,
          origin: builtOrigin === "Flexible departure" ? undefined : builtOrigin,
          origins,
        });
        meta.intakeProfile = fix(profile);
        const brief = meta.tripBrief as { origin?: string; route?: string; summary?: string; destination?: string; profile?: typeof profile } | undefined;
        if (brief) {
          const oldCity = profile.origin.split(",")[0]!.trim();
          const newCity = builtOrigin.split(",")[0]!.trim();
          const dest = String(brief.destination || built.destination.raw).split(",")[0]!.trim();
          meta.tripBrief = {
            ...brief,
            origin: builtOrigin,
            ...(typeof brief.route === "string" && brief.route.startsWith(oldCity + " → ")
              ? { route: newCity + brief.route.slice(oldCity.length) } : {}),
            ...(typeof brief.summary === "string"
              ? { summary: brief.summary.replace(oldCity + " to " + dest, newCity + " to " + dest) } : {}),
            ...(brief.profile ? { profile: fix(brief.profile) } : {}),
          };
        }
      }
    }
  }

  if (input.origins?.length) {
    Object.assign(meta, syncEditedTripMetadata(meta, input.origins, input.editedDates || null));
  }

  const crewChanged =
    supportsCrewProfiles(meta) &&
    (input.guestRoster !== undefined || input.travelers !== undefined || Boolean(input.planSnapshot));
  const patch: Partial<typeof schema.trips.$inferInsert> = {
    metadata: meta,
    updatedAt: new Date(),
  };
  if (typeof input.title === "string" && input.title.trim()) {
    patch.title = input.title.trim();
  }
  if (input.destination !== undefined) {
    patch.destination = input.destination?.trim() || null;
  }
  if (input.startDate !== undefined) patch.startDate = input.startDate;
  if (input.endDate !== undefined) patch.endDate = input.endDate;
  if (typeof input.currency === "string" && input.currency.trim()) {
    patch.currency = input.currency.trim().toUpperCase();
  }
  if (input.status) patch.status = input.status;

  let updated: typeof schema.trips.$inferSelect | undefined;
  if (crewChanged) {
    updated = await db.transaction(async (tx) => {
      const [latest] = await tx.select().from(schema.trips)
        .where(eq(schema.trips.id, tripId)).for("update");
      if (!latest) throw new Error("Trip not found");
      const latestMeta = (latest.metadata || {}) as Record<string, unknown>;
      const initial = (existing.metadata || {}) as Record<string, unknown>;
      // Preserve concurrent chat and claim updates.
      const merged: Record<string, unknown> = { ...latestMeta };
      for (const [key, value] of Object.entries(meta)) {
        if (JSON.stringify(value) !== JSON.stringify(initial[key])) merged[key] = value;
      }
      for (const key of Object.keys(initial)) {
        if (!(key in meta)) delete merged[key];
      }
      merged.guestRoster = latestMeta.guestRoster || [];
      if (latestMeta.crewRemoved) merged.crewRemoved = latestMeta.crewRemoved;
      const travelers =
        typeof input.travelers === "number" && input.travelers > 0
          ? Math.floor(input.travelers)
          : Number(merged.travelerCount) || input.planSnapshot?.plan?.party?.travelers;
      const crew = await updateStoredCrew(tx, tripId, merged, {
        travelers,
        guestRoster: input.guestRoster,
        captainName: captain.displayName || undefined,
        usePlanParty: Boolean(input.planSnapshot),
      });
      const [row] = await tx.update(schema.trips)
        .set({ ...patch, metadata: { ...merged, ...crew } })
        .where(eq(schema.trips.id, tripId))
        .returning();
      return row;
    });
  } else {
    [updated] = await db
      .update(schema.trips)
      .set(patch)
      .where(eq(schema.trips.id, tripId))
      .returning();
  }

  const travelers =
    typeof input.travelers === "number" && input.travelers > 0
      ? Math.floor(input.travelers)
      : input.planSnapshot?.plan?.party?.travelers;
  if (typeof travelers === "number" && travelers > 0) {
    await db
      .update(schema.tripMembers)
      .set({ partySize: travelers })
      .where(eq(schema.tripMembers.id, captain.id));
  }

  if (input.planSnapshot) {
    await replaceExploreFromPlan(db, tripId, captain.id, input.planSnapshot);
  }

  return updated ?? existing;
}

function exploreInsertFromRow(row: {
  category: string;
  provider: string | null;
  externalId: string | null;
  title: string;
  priceMinor: number | null;
  currency: string | null;
  cancellationPolicy: unknown;
  location: unknown;
  metadata: unknown;
}): ExploreItemInsert {
  const category =
    row.category === "flight" ||
    row.category === "stay" ||
    row.category === "food"
      ? row.category
      : "activity";
  return {
    category,
    provider: row.provider,
    externalId: row.externalId,
    title: row.title,
    priceMinor: row.priceMinor,
    currency: row.currency,
    cancellationPolicy:
      row.cancellationPolicy && typeof row.cancellationPolicy === "object"
        ? (row.cancellationPolicy as Record<string, unknown>)
        : null,
    location:
      row.location && typeof row.location === "object"
        ? (row.location as Record<string, unknown>)
        : null,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : {},
  };
}

async function replaceExploreFromPlan(
  db: TravisDb,
  tripId: string,
  captainMemberId: string,
  snapshot: TripPlanSnapshot,
) {
  const existing = await db
    .select()
    .from(schema.exploreItems)
    .where(eq(schema.exploreItems.tripId, tripId));
  const kept = existing
    .filter((row) =>
      isItinerarySeedExploreItem({
        provider: row.provider,
        metadata: (row.metadata || {}) as Record<string, unknown>,
      }),
    )
    .map(exploreInsertFromRow);
  const items = [...kept, ...recommendationsToExploreItems(snapshot)];
  await db.delete(schema.exploreItems).where(eq(schema.exploreItems.tripId, tripId));
  if (!items.length) return;
  await db.insert(schema.exploreItems).values(
    items.map((item) => ({
      tripId,
      category: item.category,
      provider: item.provider ?? null,
      externalId: item.externalId ?? null,
      title: item.title,
      priceMinor: item.priceMinor ?? null,
      currency: item.currency ?? null,
      cancellationPolicy: item.cancellationPolicy ?? null,
      location: item.location ?? null,
      metadata: item.metadata || {},
      createdByMemberId: captainMemberId,
    })),
  );
}

/** Soft-delete: archive the trip so share links stop resolving as active. */
export async function archiveTripAsCaptain(
  db: TravisDb,
  tripId: string,
): Promise<typeof schema.trips.$inferSelect | null> {
  const [updated] = await db
    .update(schema.trips)
    .set({ status: "archived", updatedAt: new Date() })
    .where(eq(schema.trips.id, tripId))
    .returning();
  return updated ?? null;
}

/** Build a short replan message from patch fields + existing plan. */
export function buildReplanMessage(input: {
  existingPlan?: TripQueryPlan | null;
  origin?: string | null;
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  travelers?: number;
  currency?: string;
  notes?: string | null;
}): string {
  const plan = input.existingPlan;
  const origin =
    input.origin?.trim() ||
    plan?.origin?.raw ||
    plan?.origin?.label ||
    "Origin";
  const destination =
    input.destination?.trim() ||
    plan?.destination?.raw ||
    plan?.destination?.label ||
    "Destination";
  const start = input.startDate || plan?.dates.anchorDepart;
  const end = input.endDate || plan?.dates.anchorReturn;
  const travelers =
    input.travelers || plan?.party.travelers || 2;
  const currency = (input.currency || plan?.currency || "USD").toUpperCase();
  const bits = [`${origin} to ${destination}`];
  if (start && end) bits.push(`${start} to ${end}`);
  bits.push(`${travelers} travelers`);
  bits.push(currency);
  if (input.notes?.trim()) bits.push(input.notes.trim());
  return bits.join(", ");
}

export async function loadTripForMutation(
  db: TravisDb,
  slug: string,
) {
  return resolveTripBySlugOrId(db, slug);
}
