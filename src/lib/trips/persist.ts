/**
 * Postgres trip create / list / load for Wave 1 guest-captain wiring.
 */
import { asc, desc, eq, inArray } from "drizzle-orm";
import { TripQueryPlanSchema } from "@/lib/ai/schemas";
import type { TravisDb, TravisTx } from "@/db";
import { schema } from "@/db";
import { GUEST_EMAIL_DOMAIN } from "@/lib/guest-session";
import { generateShareCode } from "@/lib/share-code";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  exploreItemsToLivePayload,
  planSnapshotMetadata,
  recommendationsToExploreItems,
  type ExploreItemInsert,
  type LiveExplorePayload,
  type TripPlanSnapshot,
} from "@/lib/trips/explore-persist";

const MAX_EXPLORE_ITEMS = 120;

export class TripInputError extends Error {}

export type CreateTripInput = {
  title?: string;
  destination?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  currency?: string;
  displayName?: string;
  status?: "draft" | "planning" | "booking" | "active" | "archived";
  metadata?: Record<string, unknown>;
  exploreItems?: ExploreItemInsert[];
  /** When set, ranked recommendations are flattened into explore_items. */
  planSnapshot?: TripPlanSnapshot;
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
 * Ensure a shadow user row exists so the trips.owner_user_id FK stays valid
 * for zero-wall guest captains. The .invalid domain can never receive mail.
 */
export async function ensureGuestOwnerUser(
  tx: TravisTx,
  guestId: string,
  displayName: string,
): Promise<void> {
  const name = displayName.trim() || "Guest";
  const email = guestEmailFor(guestId);
  const [existing] = await tx
    .select()
    .from(schema.user)
    .where(eq(schema.user.id, guestId))
    .limit(1);
  if (existing) {
    if (existing.email !== email) throw new Error("Guest identity conflict");
    if (existing.name !== name) {
      await tx
        .update(schema.user)
        .set({ name, updatedAt: new Date() })
        .where(eq(schema.user.id, guestId))
        .returning();
    }
    return;
  }
  await tx
    .insert(schema.user)
    .values({ id: guestId, name, email, emailVerified: false })
    .onConflictDoNothing();
}

async function mintUniqueShareCode(tx: TravisTx, label?: string | null): Promise<string> {
  const taken: string[] = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateShareCode({ label: label || undefined, existing: taken });
    const [hit] = await tx
      .select({ id: schema.trips.id })
      .from(schema.trips)
      .where(eq(schema.trips.slug, code))
      .limit(1);
    if (!hit) return code;
    taken.push(code);
  }
  throw new Error("Could not mint a unique share code");
}

/** Heuristic plans can return lowercase place names such as "rome". */
function titleCaseIfLower(value: string): string {
  if (value !== value.toLowerCase()) return value;
  return value.replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

export async function createTripWithCaptain(
  db: TravisDb,
  actor: CreateTripActor,
  input: CreateTripInput,
): Promise<CreatedTripResult> {
  const metadata: Record<string, unknown> = {
    ...(input.metadata || {}),
    ...(input.planSnapshot ? planSnapshotMetadata(input.planSnapshot) : {}),
  };
  delete metadata.guestOwnerId;
  const parsedPlan = metadata.plan ? TripQueryPlanSchema.safeParse(metadata.plan) : null;
  const plan = parsedPlan?.success ? parsedPlan.data : null;
  if (metadata.plan && !plan) throw new TripInputError("Invalid trip plan");

  const rawDestination = input.destination?.trim() || plan?.destination.label || null;
  const destination = rawDestination ? titleCaseIfLower(rawDestination) : null;
  const title = titleCaseIfLower(input.title?.trim() || destination?.split(",")[0]?.trim() || "Trip");
  const currency = (input.currency || plan?.currency || "USD").toUpperCase();
  const displayName = actor.displayName.trim() || (actor.kind === "guest" ? "Guest" : "Captain");
  const startDate = input.startDate || plan?.dates.anchorDepart || null;
  const endDate = input.endDate || plan?.dates.anchorReturn || null;
  if (startDate && endDate && endDate < startDate) {
    throw new TripInputError("endDate must be on or after startDate");
  }

  let fromPlan: ExploreItemInsert[] = [];
  if (input.planSnapshot) {
    try {
      fromPlan = recommendationsToExploreItems(input.planSnapshot);
    } catch {
      throw new TripInputError("Invalid recommendations");
    }
  }
  const exploreItems = [...fromPlan, ...(input.exploreItems || [])].slice(0, MAX_EXPLORE_ITEMS);

  return db.transaction(async (tx) => {
    const ownerUserId = actor.kind === "user" ? actor.userId : actor.guestId;
    if (actor.kind === "guest") {
      await ensureGuestOwnerUser(tx, actor.guestId, displayName);
    }
    const slug = await mintUniqueShareCode(tx, destination || title);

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
        partySize: Math.min(50, Math.max(1, plan?.party.travelers || 1)),
        claimedAt: actor.kind === "user" ? new Date() : null,
      })
      .returning();

    let insertedExplore: Array<typeof schema.exploreItems.$inferSelect> = [];
    if (exploreItems.length) {
      insertedExplore = await tx
        .insert(schema.exploreItems)
        .values(
          exploreItems.map((item, index) => ({
            tripId: trip.id,
            category: item.category,
            provider: item.provider ?? null,
            externalId: item.externalId ?? null,
            title: item.title,
            priceMinor: item.priceMinor ?? null,
            currency: item.currency ?? null,
            cancellationPolicy: item.cancellationPolicy ?? null,
            location: item.location ?? null,
            metadata: { order: index, ...(item.metadata || {}) },
            createdByMemberId: member.id,
          })),
        )
        .returning();
    }

    return { trip, member, exploreItems: insertedExplore };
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

  return trips.map((trip) => {
    const tripMembers = members
      .filter((m) => m.tripId === trip.id)
      .map((m, i) => ({
        id: m.id,
        displayName: m.displayName,
        role: m.role,
        avatarUrl: m.avatarUrl,
        color: MEMBER_COLORS[i % MEMBER_COLORS.length]!,
      }));
    const meta = (trip.metadata || {}) as Record<string, unknown>;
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

/** Keys safe to share with anyone holding the trip link. */
const PUBLIC_METADATA_KEYS = ["coverImageUrl", "plan", "dateMatrix", "advocacyHighlights", "perPerson"];

function publicMetadata(raw: unknown): Record<string, unknown> {
  const meta = (raw || {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of PUBLIC_METADATA_KEYS) {
    if (meta[key] !== undefined) out[key] = meta[key];
  }
  return out;
}

export async function loadTripExploreBySlug(
  db: TravisDb,
  rawSlug: string,
  viewerIds: Array<string | null | undefined> = [],
): Promise<LiveExplorePayload | null> {
  const trip = await resolveTripBySlugOrId(db, rawSlug);
  if (!trip) return null;

  const [members, exploreItems] = await Promise.all([
    db
      .select()
      .from(schema.tripMembers)
      .where(eq(schema.tripMembers.tripId, trip.id))
      .orderBy(asc(schema.tripMembers.createdAt)),
    db
      .select()
      .from(schema.exploreItems)
      .where(eq(schema.exploreItems.tripId, trip.id))
      .orderBy(asc(schema.exploreItems.createdAt)),
  ]);

  const viewer = members.find((m) => m.userId && viewerIds.includes(m.userId));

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
      metadata: publicMetadata(trip.metadata),
    },
    viewerMemberId: viewer?.id ?? null,
    members: members.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      role: m.role,
      avatarUrl: m.avatarUrl,
      partySize: m.partySize,
    })),
    exploreItems: exploreItems.map((item) => ({
      id: item.id,
      category: item.category,
      provider: item.provider,
      externalId: item.externalId,
      title: item.title,
      priceMinor: item.priceMinor,
      currency: item.currency,
      cancellationPolicy: (item.cancellationPolicy as Record<string, unknown> | null) ?? null,
      location: (item.location as Record<string, unknown> | null) ?? null,
      metadata: (item.metadata || {}) as Record<string, unknown>,
    })),
  });
}

function text(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function currency(value: unknown): string | null {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

function isoDate(value: unknown, field: string): string | null {
  if (value == null || value === "") return null;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  ) {
    throw new TripInputError(`${field} must be YYYY-MM-DD`);
  }
  return value;
}

/** Normalize optional explore_items from a POST body. */
export function normalizeExploreItemsBody(raw: unknown): ExploreItemInsert[] {
  if (!Array.isArray(raw)) return [];
  const out: ExploreItemInsert[] = [];
  for (const row of raw.slice(0, MAX_EXPLORE_ITEMS)) {
    const item = object(row);
    if (!item) continue;
    const category = item.category;
    if (category !== "flight" && category !== "stay" && category !== "activity" && category !== "food") {
      continue;
    }
    const title = text(item.title, 200);
    if (!title) continue;
    const price = item.priceMinor ?? item.price_minor;
    out.push({
      category,
      provider: text(item.provider, 60) ?? null,
      externalId: text(item.externalId ?? item.external_id, 200) ?? null,
      title,
      priceMinor:
        typeof price === "number" && Number.isFinite(price) && price >= 0 && price < 1e12
          ? Math.round(price)
          : null,
      currency: currency(item.currency),
      cancellationPolicy: object(item.cancellationPolicy ?? item.cancellation_policy),
      location: object(item.location),
      metadata: object(item.metadata) ?? {},
    });
  }
  return out;
}

/** Validate and normalize a POST /api/trips body. */
export function parseCreateTripBody(raw: unknown): CreateTripInput {
  const body = object(raw);
  if (!body) throw new TripInputError("Invalid JSON body");

  const metadata = { ...(object(body.metadata) ?? {}) };
  if (body.plan !== undefined) metadata.plan = body.plan;
  if (body.dateMatrix !== undefined) metadata.dateMatrix = body.dateMatrix;
  if (body.advocacyHighlights !== undefined) metadata.advocacyHighlights = body.advocacyHighlights;
  for (const key of ["dateMatrix", "advocacyHighlights"] as const) {
    if (metadata[key] !== undefined && !Array.isArray(metadata[key])) {
      throw new TripInputError(`${key} must be an array`);
    }
  }
  const cover = metadata.coverImageUrl;
  if (cover !== undefined && !(typeof cover === "string" && /^(\/images\/|https:\/\/)/.test(cover))) {
    delete metadata.coverImageUrl;
  }

  let planSnapshot: TripPlanSnapshot | undefined;
  const recommendations = object(body.recommendations);
  if (recommendations) {
    const plan = TripQueryPlanSchema.safeParse(metadata.plan);
    if (!plan.success) throw new TripInputError("recommendations require a valid plan");
    planSnapshot = {
      plan: plan.data,
      recommendations: recommendations as TripPlanSnapshot["recommendations"],
      dateMatrix: (metadata.dateMatrix as TripPlanSnapshot["dateMatrix"]) ?? [],
      advocacyHighlights: (metadata.advocacyHighlights as TripPlanSnapshot["advocacyHighlights"]) ?? [],
    };
  }

  if (body.currency != null && !currency(body.currency)) {
    throw new TripInputError("currency must be an ISO 4217 code");
  }
  const startDate = isoDate(body.startDate, "startDate");
  const endDate = isoDate(body.endDate, "endDate");
  if (startDate && endDate && endDate < startDate) {
    throw new TripInputError("endDate must be on or after startDate");
  }

  return {
    title: text(body.title ?? body.name, 120),
    destination: text(body.destination, 160) ?? null,
    startDate,
    endDate,
    currency: currency(body.currency) ?? undefined,
    displayName: text(body.displayName, 80),
    status: body.status === "draft" ? "draft" : "planning",
    metadata,
    exploreItems: normalizeExploreItemsBody(body.exploreItems ?? body.explore_items),
    planSnapshot,
  };
}
