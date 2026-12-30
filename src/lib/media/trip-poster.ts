/**
 * Server-side invite poster loading for /t/[code] metadata and OG images.
 */
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db";
import { isTravisAssetUrl } from "@/lib/media/storage";
import { plannedTravelerCount, readTripCoverMeta } from "@/lib/media/trip-cover";
import { coverForDestination, GENERATED_COVER_PRESETS, isMadridWeddingCover } from "@/lib/trip-covers";
import {
  buildLiveTripPoster,
  resolveTripInvitePoster,
  type TripInvitePoster,
} from "@/lib/trip-invite-og";
import { classifyShareCode } from "@/lib/trips/resolve-share";
import { findTripByShareCode } from "@/lib/trips/share-lookup";

type TripRow = typeof schema.trips.$inferSelect;

/** Only curated local covers or this project's travis-assets objects are rendered. */
export function posterCoverFor(trip: Pick<TripRow, "destination" | "metadata">): string {
  const { coverImageUrl } = readTripCoverMeta(trip.metadata);
  if (isTravisAssetUrl(coverImageUrl)) return coverImageUrl;
  if (coverImageUrl && GENERATED_COVER_PRESETS.includes(coverImageUrl) && !isMadridWeddingCover(coverImageUrl)) return coverImageUrl;
  return coverForDestination(trip.destination);
}

export async function loadLiveTripPoster(trip: TripRow): Promise<TripInvitePoster> {
  const db = getDb();
  let members = 0;
  if (db) {
    const rows = await db
      .select({ id: schema.tripMembers.id })
      .from(schema.tripMembers)
      .where(eq(schema.tripMembers.tripId, trip.id));
    members = rows.length;
  }
  const meta = (trip.metadata || {}) as Record<string, unknown>;
  const cover = readTripCoverMeta(meta);
  const generated = cover.coverGeneratedAt ? Date.parse(cover.coverGeneratedAt) : NaN;
  return buildLiveTripPoster({
    slug: trip.slug,
    title: trip.title,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    travelers: Math.max(members, plannedTravelerCount(meta) ?? 0) || null,
    coverPath: posterCoverFor(trip),
    coverVersion: Number.isFinite(generated) ? String(generated) : null,
  });
}

/** Resolve the poster for an OG image request. Null when a live trip is missing. */
export async function resolveInvitePoster(rawCode: string): Promise<TripInvitePoster | null> {
  const decision = classifyShareCode(rawCode);
  if (decision.kind === "madrid_demo" && decision.code) {
    return resolveTripInvitePoster(decision.code);
  }
  const db = getDb();
  if (!db) return resolveTripInvitePoster(rawCode);
  if (decision.kind !== "postgres_lookup") return null;
  const trip = await findTripByShareCode(db, rawCode);
  return trip ? loadLiveTripPoster(trip) : null;
}
