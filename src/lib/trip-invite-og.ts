/**
 * Shared invite-poster copy for /t/[code] OG images + generateMetadata.
 * Never uses the dark-green + yellow Travis placeholder as a cover.
 * Prefer cached AI covers from trips.metadata.coverImageUrl when present.
 */

import { isDatabaseConfigured, requireDb } from "@/db";
import { readTripCoverMeta } from "@/lib/media/trip-cover";
import {
  canonicalizeShareCode,
  displayShareCode,
  MADRID_SHARE_CODE,
  shareUrlForCode,
} from "./share-code";
import { SITE_URL } from "./seo";
import {
  DEFAULT_TRIP_COVER,
  MADRID_WEDDING_COVER,
  resolveTripCover,
} from "./trip-covers";
import { isMadridShareCode, MADRID_DEMO } from "./trip-project";
import { resolveTripBySlugOrId } from "@/lib/trips/access";

export type TripInvitePoster = {
  code: string;
  title: string;
  destination: string;
  dateLine: string | null;
  going: number | null;
  /**
   * Cover source for OG rendering:
   * - public path under /public (e.g. /images/trips/….jpg)
   * - or absolute https CDN URL from travis-assets
   */
  coverPath: string;
  known: boolean;
  shareUrl: string;
  hostPath: string;
};

export function formatInviteDateRange(
  startDate?: string | null,
  endDate?: string | null,
): string | null {
  if (!startDate || !endDate) return null;
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };
  // En dash (–), never em dash (—).
  return `${fmt(startDate)} – ${fmt(endDate)}`;
}

function madridPoster(): TripInvitePoster {
  return {
    code: MADRID_SHARE_CODE,
    title: MADRID_DEMO.name,
    destination: MADRID_DEMO.destination,
    dateLine: formatInviteDateRange(MADRID_DEMO.startDate, MADRID_DEMO.endDate),
    going: 7,
    coverPath: MADRID_WEDDING_COVER,
    known: true,
    shareUrl: shareUrlForCode(MADRID_SHARE_CODE, SITE_URL),
    hostPath: `travis.run/t/${MADRID_SHARE_CODE}`,
  };
}

function fallbackPoster(rawCode: string): TripInvitePoster {
  const code = canonicalizeShareCode(rawCode);
  const safeCode = code || "trip";
  const shareUrl = shareUrlForCode(safeCode, SITE_URL);
  const hostPath = `travis.run/t/${safeCode}`;
  const coverPath = resolveTripCover({
    coverImageUrl: null,
    destination: code?.slice(0, 3) || "travel",
  });

  return {
    code: safeCode,
    title: code ? `Trip ${displayShareCode(code)}` : "Trip invite",
    destination: "Join on Travis",
    dateLine: null,
    going: null,
    coverPath: coverPath || DEFAULT_TRIP_COVER,
    known: false,
    shareUrl,
    hostPath,
  };
}

/** Seeded / known trips that have rich invite posters without localStorage. */
export function resolveTripInvitePoster(rawCode: string): TripInvitePoster {
  const code = canonicalizeShareCode(rawCode);
  if (code && isMadridShareCode(code)) return madridPoster();
  return fallbackPoster(rawCode);
}

/**
 * Async poster resolution: loads live trip title/destination/dates/cover from Postgres
 * when DATABASE_URL is configured. Falls back to the sync poster otherwise.
 */
export async function resolveTripInvitePosterAsync(
  rawCode: string,
): Promise<TripInvitePoster> {
  const code = canonicalizeShareCode(rawCode);
  if (code && isMadridShareCode(code)) return madridPoster();

  const base = fallbackPoster(rawCode);
  if (!code || !isDatabaseConfigured()) return base;

  try {
    const trip = await resolveTripBySlugOrId(requireDb(), code);
    if (!trip) return base;

    const cover = readTripCoverMeta(
      (trip.metadata || {}) as Record<string, unknown>,
    );
    const coverPath = resolveTripCover({
      coverImageUrl: cover.coverImageUrl,
      destination: trip.destination,
    });

    let going: number | null = null;
    try {
      const { schema } = await import("@/db");
      const { eq, count } = await import("drizzle-orm");
      const db = requireDb();
      const [row] = await db
        .select({ n: count() })
        .from(schema.tripMembers)
        .where(eq(schema.tripMembers.tripId, trip.id));
      going = Number(row?.n) || null;
    } catch {
      going = null;
    }

    return {
      code: trip.slug,
      title: trip.title || base.title,
      destination: trip.destination || base.destination,
      dateLine: formatInviteDateRange(trip.startDate, trip.endDate),
      going,
      coverPath: coverPath || DEFAULT_TRIP_COVER,
      known: true,
      shareUrl: shareUrlForCode(trip.slug, SITE_URL),
      hostPath: `travis.run/t/${trip.slug}`,
    };
  } catch {
    return base;
  }
}

export function invitePosterDescription(poster: TripInvitePoster): string {
  if (!poster.known) {
    return "Join a shared Travis trip with a short invite code.";
  }
  return [poster.destination, poster.dateLine, poster.going != null ? `${poster.going} going` : null]
    .filter(Boolean)
    .join(" · ");
}

/** Social / OG headline for invite posters (not the browser tab title). */
export function invitePosterTitle(poster: TripInvitePoster): string {
  if (poster.known) return `Join ${poster.title}`;
  if (poster.code && poster.code !== "trip") {
    return `Join ${displayShareCode(poster.code)}`;
  }
  return "Join trip on Travis";
}

/**
 * Short trip label for the browser tab: `Madrid · Travis` (template adds · Travis).
 * Prefers destination city, then trip name, then share code.
 */
export function inviteTabTitle(poster: TripInvitePoster): string {
  if (poster.known) {
    const dest = String(poster.destination || "")
      .split(",")[0]
      .trim();
    if (dest) return dest;
    const name = String(poster.title || "").trim();
    if (name) return name;
  }
  if (poster.code && poster.code !== "trip") {
    return displayShareCode(poster.code);
  }
  return "Trip";
}
