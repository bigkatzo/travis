/**
 * Shared invite-poster copy for /t/[code] OG images + generateMetadata.
 * Never uses the dark-green + yellow Voyager placeholder as a cover.
 */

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

export type TripInvitePoster = {
  code: string;
  title: string;
  destination: string;
  dateLine: string | null;
  going: number | null;
  /** Public path under /public, e.g. /images/trips/….jpg */
  coverPath: string;
  known: boolean;
  shareUrl: string;
  hostPath: string;
};

function formatInviteDateRange(startDate?: string, endDate?: string): string | null {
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

/** Seeded / known trips that have rich invite posters without localStorage. */
export function resolveTripInvitePoster(rawCode: string): TripInvitePoster {
  const code = canonicalizeShareCode(rawCode);
  const safeCode = code || "trip";
  const shareUrl = shareUrlForCode(safeCode, SITE_URL);
  const hostPath = `travis.run/t/${safeCode}`;

  if (code && isMadridShareCode(code)) {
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

  // Unknown / custom codes: tasteful atmospheric cover, never the green+mascot placeholder.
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
