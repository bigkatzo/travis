/**
 * Postgres trip create / list / load for Wave 1 guest-captain wiring.
 */
import { desc, eq, inArray } from "drizzle-orm";
import { savedFlightSearchStatus } from "@/lib/trips/flight-search-status";
import type { TravisDb, TravisTx } from "@/db";
import { schema } from "@/db";
import { generateShareCode, shareCodeMatchKey } from "@/lib/share-code";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  exploreItemsToLivePayload,
  recommendationsToExploreItems,
  type ExploreItemInsert,
  type LiveExplorePayload,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";
import type { GuestRosterEntry, TravelerMix } from "@/lib/ai/traveler-mix";
import { mapMetadataCrew } from "@/lib/trips/crew";
import { syncCrewMembers } from "@/lib/trips/crew-persist";
import {
  rosterSeatLabel,
  rosterSeatPartySize,
} from "@/lib/ai/traveler-mix";

const GUEST_EMAIL_DOMAIN = "guests.travis.local";

export type CreateTripInput = {
  title?: string;
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  currency?: string;
  /** Planned traveler count for the invite / party (not just joined members). */
  travelers?: number;
  displayName?: string;
  status?: "draft" | "planning" | "booking" | "active" | "archived";
  metadata?: Record<string, unknown>;
  exploreItems?: ExploreItemInsert[];
  /** When set, ranked recommendations are flattened into explore_items. */
  planSnapshot?: TripPlanSnapshot;
  /** Named guest roster from intake (persisted as open claim seats). */
  guestRoster?: GuestRosterEntry[];
  travelerMix?: TravelerMix;
};

export type CreateTripActor =
  | { kind: "user"; userId: string; displayName: string }
  | { kind: "guest"; guestId: string; displayName: string };

export type CreatedTripResult = {
  trip: typeof schema.trips.$inferSelect;
  member: typeof schema.tripMembers.$inferSelect;
  exploreItems: Array<typeof schema.exploreItems.$inferSelect>;
};

function guestEmailFor(guestId: string): string {
  return `guest-${guestId.replace(/-/g, "")}@${GUEST_EMAIL_DOMAIN}`;
}

/**
 * Ensure a shadow Better Auth user exists so trips.owner_user_id FK stays valid
 * for zero-wall guest captains.
 */
export async function ensureGuestOwnerUser(
  tx: TravisTx,
  guestId: string,
  displayName: string,
): Promise<typeof schema.user.$inferSelect> {
  const [existing] = await tx
    .select()
    .from(schema.user)
    .where(eq(schema.user.id, guestId))
    .limit(1);
  if (existing) {
    if (displayName.trim() && existing.name !== displayName.trim()) {
      const [updated] = await tx
        .update(schema.user)
        .set({ name: displayName.trim(), updatedAt: new Date() })
        .where(eq(schema.user.id, guestId))
        .returning();
      return updated ?? existing;
    }
    return existing;
  }

  const [created] = await tx
    .insert(schema.user)
    .values({
      id: guestId,
      name: displayName.trim() || "Guest",
      email: guestEmailFor(guestId),
      emailVerified: false,
    })
    .returning();
  return created;
}

async function mintUniqueShareCode(
  tx: TravisTx,
  label?: string | null,
): Promise<string> {
  const existingRows = await tx
    .select({ slug: schema.trips.slug })
    .from(schema.trips)
    .limit(500);
  const existing = existingRows.map((r) => r.slug);
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateShareCode({
      label: label || undefined,
      existing,
    });
    const [hit] = await tx
      .select({ id: schema.trips.id })
      .from(schema.trips)
      .where(eq(schema.trips.slug, code))
      .limit(1);
    if (!hit) return code;
    existing.push(code);
  }
  return generateShareCode({
    label: label || undefined,
    existing: [...existing, crypto.randomUUID()],
  });
}

export async function createTripWithCaptain(
  db: TravisDb,
  actor: CreateTripActor,
  input: CreateTripInput,
): Promise<CreatedTripResult> {
  const title =
    input.title?.trim() ||
    input.destination?.split(",")[0]?.trim() ||
    "Trip";
  const destination = input.destination?.trim() || null;
  const plan = input.planSnapshot?.plan;
  const currency = (
    input.currency ||
    plan?.currency ||
    "USD"
  ).toUpperCase();
  const displayName =
    actor.displayName.trim() ||
    (actor.kind === "guest" ? "Guest" : "Captain");
  const travelers = Math.max(
    1,
    input.travelers ||
      plan?.party.travelers ||
      1,
  );

  const exploreFromPlan = input.planSnapshot
    ? recommendationsToExploreItems(input.planSnapshot)
    : [];
  const exploreItems = [
    ...exploreFromPlan,
    ...(input.exploreItems || []),
  ];

  const metadata: Record<string, unknown> = {
    ...(input.metadata || {}),
  };
  if (input.planSnapshot) {
    metadata.plan = input.planSnapshot.plan;
    if (input.planSnapshot.plan.dates.system) metadata.tripDateState = input.planSnapshot.plan.dates.system;
    metadata.dateMatrix = input.planSnapshot.dateMatrix;
    metadata.advocacyHighlights = input.planSnapshot.advocacyHighlights;
    metadata.perPerson = input.planSnapshot.recommendations.perPerson;
    const flightSearchStatus = savedFlightSearchStatus(input.planSnapshot);
    if (flightSearchStatus) metadata.flightSearchStatus = flightSearchStatus;
  }
  metadata.travelerCount = travelers;
  const rosterFromMeta = Array.isArray(metadata.guestRoster)
    ? (metadata.guestRoster as GuestRosterEntry[])
    : [];
  const suppliedRoster = input.guestRoster?.length
    ? input.guestRoster
    : rosterFromMeta;
  const hasIntake = Boolean(
    (metadata.intakeProfile && typeof metadata.intakeProfile === "object") ||
    (metadata.tripBrief && typeof metadata.tripBrief === "object"),
  );
  const guestRoster = hasIntake
    ? mapMetadataCrew(metadata, { partySize: travelers, captainName: displayName, existing: suppliedRoster })
    : suppliedRoster;
  metadata.crewProfiles = hasIntake;

  const travelerMix =
    input.travelerMix ||
    (metadata.travelerMix as TravelerMix | undefined) ||
    undefined;
  if (guestRoster.length) metadata.guestRoster = guestRoster;
  if (travelerMix) metadata.travelerMix = travelerMix;
  if (actor.kind === "guest") {
    metadata.guestOwnerId = actor.guestId;
  }

  return db.transaction(async (tx) => {
    let ownerUserId = actor.kind === "user" ? actor.userId : actor.guestId;
    if (actor.kind === "guest") {
      await ensureGuestOwnerUser(tx, actor.guestId, displayName);
      ownerUserId = actor.guestId;
    }

    const slug = await mintUniqueShareCode(tx, destination || title);
    const startDate =
      input.startDate ||
      plan?.dates.anchorDepart ||
      null;
    const endDate =
      input.endDate ||
      plan?.dates.anchorReturn ||
      null;

    const [trip] = await tx
      .insert(schema.trips)
      .values({
        slug,
        title,
        destination,
        startDate,
        endDate,
        currency,
        ownerUserId,
        status: input.status || "planning",
        metadata,
      })
      .returning();

    const [member] = await tx
      .insert(schema.tripMembers)
      .values({
        tripId: trip.id,
        userId: ownerUserId,
        displayName,
        role: "captain",
        partySize: travelers,
        travelerType: null,
        claimedAt: actor.kind === "user" ? new Date() : null,
      })
      .returning();

    // Persist mapped roster as open guest seats for Netflix-style claim on /t/<slug>.
    // Columns are additive; if the migration is not applied yet, insert without them.
    if (hasIntake) {
      metadata.guestRoster = await tx.transaction(async (nested) =>
        syncCrewMembers(nested, trip.id, guestRoster),
      );
      await tx.update(schema.trips).set({ metadata }).where(eq(schema.trips.id, trip.id));
    } else if (guestRoster.length) {
      const rosterRows = guestRoster.map((g) => ({
        tripId: trip.id,
        userId: null as string | null,
        displayName: rosterSeatLabel(g),
        role: "guest" as const,
        partySize: rosterSeatPartySize(g),
        travelerType: g.travelerType,
        phoneNumber: g.phoneNumber ?? null,
        whatsappPhone: g.whatsappPhone ?? null,
        claimedAt: null as Date | null,
      }));
      try {
        const inserted = await tx
          .insert(schema.tripMembers)
          .values(rosterRows)
          .returning();
        const byLabel = new Map(
          inserted.map((row) => [row.displayName.toLowerCase(), row.id]),
        );
        metadata.guestRoster = guestRoster.map((g) => ({
          ...g,
          memberId: byLabel.get(rosterSeatLabel(g).toLowerCase()) || g.memberId,
          claimStatus: g.claimStatus || "open",
        }));
        await tx
          .update(schema.trips)
          .set({ metadata })
          .where(eq(schema.trips.id, trip.id));
      } catch {
        // Migration not applied yet: keep roster in metadata only.
        metadata.guestRoster = guestRoster;
      }
    }

    let insertedExplore: Array<typeof schema.exploreItems.$inferSelect> = [];
    if (exploreItems.length) {
      insertedExplore = await tx
        .insert(schema.exploreItems)
        .values(
          exploreItems.map((item) => ({
            tripId: trip.id,
            category: item.category,
            provider: item.provider ?? null,
            externalId: item.externalId ?? null,
            title: item.title,
            priceMinor: item.priceMinor ?? null,
            currency: item.currency ?? null,
            cancellationPolicy: item.cancellationPolicy ?? null,
            location: item.location ?? null,
            metadata: item.metadata || {},
            createdByMemberId: member.id,
          })),
        )
        .returning();
    }

    return { trip: hasIntake ? { ...trip, metadata } : trip, member, exploreItems: insertedExplore };
  });
}

export type ListedTrip = {
  id: string;
  slug: string;
  shareCode: string;
  title: string;
  name: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  status: string;
  coverImageUrl?: string | null;
  createdAt: string;
  role: string;
  members: Array<{
    id: string;
    displayName: string;
    role: string;
    avatarUrl: string | null;
    color: string;
  }>;
};

const MEMBER_COLORS = [
  "#19C76B",
  "#65B8F5",
  "#A58BF6",
  "#FF9B62",
  "#FFDA55",
  "#073B30",
  "#E85D75",
  "#2BBBAD",
];

export async function listTripsForActor(
  db: TravisDb,
  actor: { userId?: string | null; guestId?: string | null },
): Promise<ListedTrip[]> {
  const ids = [actor.userId, actor.guestId].filter(
    (v): v is string => Boolean(v),
  );
  if (!ids.length) return [];

  const memberships = await db
    .select({
      tripId: schema.tripMembers.tripId,
      role: schema.tripMembers.role,
    })
    .from(schema.tripMembers)
    .where(inArray(schema.tripMembers.userId, ids));

  const owned = await db
    .select({ id: schema.trips.id })
    .from(schema.trips)
    .where(inArray(schema.trips.ownerUserId, ids));

  const tripIds = [
    ...new Set([
      ...memberships.map((m) => m.tripId),
      ...owned.map((o) => o.id),
    ]),
  ];
  if (!tripIds.length) return [];

  const trips = await db
    .select()
    .from(schema.trips)
    .where(inArray(schema.trips.id, tripIds))
    .orderBy(desc(schema.trips.createdAt));

  const members = await db
    .select()
    .from(schema.tripMembers)
    .where(inArray(schema.tripMembers.tripId, tripIds));

  const roleByTrip = new Map(memberships.map((m) => [m.tripId, m.role]));

  return trips
    .filter((trip) => trip.status !== "archived")
    .map((trip) => {
    const meta = (trip.metadata || {}) as Record<string, unknown>;
    const hidden = new Set(
      meta.crewProfiles && (roleByTrip.get(trip.id) || "captain") !== "captain" && Array.isArray(meta.guestRoster)
        ? (meta.guestRoster as GuestRosterEntry[]).filter((g) => g.surprise && g.memberId).map((g) => g.memberId)
        : [],
    );
    const tripMembers = members
      .filter((m) => m.tripId === trip.id)
      .map((m, i) => ({
        id: hidden.has(m.id) ? "hidden-member-" + (i + 1) : m.id,
        displayName: hidden.has(m.id) ? "Traveler" : m.displayName,
        role: m.role,
        avatarUrl: hidden.has(m.id) ? null : m.avatarUrl,
        color: MEMBER_COLORS[i % MEMBER_COLORS.length]!,
      }));
    return {
      id: trip.id,
      slug: trip.slug,
      shareCode: trip.slug,
      title: trip.title,
      name: trip.title,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      currency: trip.currency,
      status: trip.status,
      coverImageUrl:
        typeof meta.coverImageUrl === "string" ? meta.coverImageUrl : null,
      createdAt: trip.createdAt.toISOString(),
      role: roleByTrip.get(trip.id) || "captain",
      members: tripMembers,
    };
  });
}

export async function loadTripExploreBySlug(
  db: TravisDb,
  rawSlug: string,
): Promise<LiveExplorePayload | null> {
  const trip = await resolveTripBySlugOrId(db, rawSlug);
  if (!trip) return null;

  const [members, exploreItems] = await Promise.all([
    db
      .select()
      .from(schema.tripMembers)
      .where(eq(schema.tripMembers.tripId, trip.id)),
    db
      .select()
      .from(schema.exploreItems)
      .where(eq(schema.exploreItems.tripId, trip.id))
      .orderBy(desc(schema.exploreItems.createdAt)),
  ]);

  return exploreItemsToLivePayload({
    trip: {
      id: trip.id,
      slug: trip.slug,
      title: trip.title,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      currency: trip.currency,
      status: trip.status,
      metadata: (trip.metadata || {}) as Record<string, unknown>,
    },
    members: members.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      role: m.role,
      avatarUrl: m.avatarUrl,
      userId: m.userId,
    })),
    exploreItems: exploreItems.filter((item) => item.provider !== "date_proposal").map((item) => ({
      id: item.id,
      category: item.category,
      provider: item.provider,
      externalId: item.externalId,
      title: item.title,
      priceMinor: item.priceMinor,
      currency: item.currency,
      cancellationPolicy:
        (item.cancellationPolicy as Record<string, unknown> | null) ?? null,
      location: (item.location as Record<string, unknown> | null) ?? null,
      metadata: (item.metadata || {}) as Record<string, unknown>,
    })),
  });
}

/** Pure helper used by unit tests for slug collision / match keys. */
export function shareCodesCollide(a: string, b: string): boolean {
  const ka = shareCodeMatchKey(a);
  const kb = shareCodeMatchKey(b);
  return Boolean(ka && kb && ka === kb);
}

/** Normalize optional explore_items from a POST body. */
export function normalizeExploreItemsBody(
  raw: unknown,
): ExploreItemInsert[] {
  if (!Array.isArray(raw)) return [];
  const out: ExploreItemInsert[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const category = item.category;
    if (
      category !== "flight" &&
      category !== "stay" &&
      category !== "activity" &&
      category !== "food"
    ) {
      continue;
    }
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;
    out.push({
      category,
      provider: typeof item.provider === "string" ? item.provider : null,
      externalId:
        typeof item.externalId === "string" ? item.externalId : null,
      title,
      priceMinor:
        typeof item.priceMinor === "number" ? item.priceMinor : null,
      currency: typeof item.currency === "string" ? item.currency : null,
      cancellationPolicy:
        item.cancellationPolicy &&
        typeof item.cancellationPolicy === "object"
          ? (item.cancellationPolicy as Record<string, unknown>)
          : null,
      location:
        item.location && typeof item.location === "object"
          ? (item.location as Record<string, unknown>)
          : null,
      metadata:
        item.metadata && typeof item.metadata === "object"
          ? (item.metadata as Record<string, unknown>)
          : {},
    });
  }
  return out;
}
