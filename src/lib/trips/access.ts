/**
 * Trip resolution and membership / booking-mutation access checks.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { TravisDb, TravisTx } from "@/db";
import { schema } from "@/db";
import { canonicalizeShareCode } from "@/lib/share-code";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/**
 * Resolve a trip by UUID id or public slug / share code.
 * Prefer exact slug match when multiple candidates resolve.
 */
export async function resolveTripBySlugOrId(
  db: TravisDb,
  raw: string,
): Promise<typeof schema.trips.$inferSelect | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (isUuid(trimmed)) {
    const [byId] = await db
      .select()
      .from(schema.trips)
      .where(eq(schema.trips.id, trimmed))
      .limit(1);
    if (byId) return byId;
  }

  const slug = trimmed.toLowerCase();
  const candidates = [
    ...new Set([slug, canonicalizeShareCode(slug)].filter(Boolean)),
  ];
  if (candidates.length === 0) return null;

  const rows = await db
    .select()
    .from(schema.trips)
    .where(inArray(schema.trips.slug, candidates));
  return rows.find((row) => row.slug === slug) ?? rows[0] ?? null;
}

/** Signed-in user must have a trip_members row for this trip. */
export async function findTripMembership(
  db: TravisDb | TravisTx,
  tripId: string,
  userId: string,
): Promise<typeof schema.tripMembers.$inferSelect | null> {
  const [member] = await db
    .select()
    .from(schema.tripMembers)
    .where(
      and(
        eq(schema.tripMembers.tripId, tripId),
        eq(schema.tripMembers.userId, userId),
      ),
    )
    .limit(1);
  return member ?? null;
}

export type BookingMutatorResult =
  | { ok: true; booking: typeof schema.bookings.$inferSelect }
  | { ok: false; reason: "not_found" | "forbidden" };

/**
 * Booking mutations require the signed-in owner, or the trip Captain.
 */
export async function assertBookingMutator(
  db: TravisDb,
  bookingId: string,
  userId: string,
): Promise<BookingMutatorResult> {
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.id, bookingId))
    .limit(1);
  if (!booking) return { ok: false, reason: "not_found" };
  if (booking.userId === userId) return { ok: true, booking };

  const [captain] = await db
    .select({ id: schema.tripMembers.id })
    .from(schema.tripMembers)
    .where(
      and(
        eq(schema.tripMembers.tripId, booking.tripId),
        eq(schema.tripMembers.userId, userId),
        eq(schema.tripMembers.role, "captain"),
      ),
    )
    .limit(1);

  if (captain) return { ok: true, booking };
  return { ok: false, reason: "forbidden" };
}
