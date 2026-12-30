/**
 * /t/<code> resolution: Madrid demo vs Postgres trips.
 */
import {
  canonicalizeShareCode,
  codesMatch,
  isValidShareCodeFormat,
  MADRID_SHARE_CODE,
} from "@/lib/share-code";

export const TRIP_NOT_FOUND_PATH = "/trip-not-found";

const MADRID_DEMO_IDS = new Set([
  "rafa-maia-madrid-2027",
  "trip_demo_madrid",
  "madrid-2027",
]);

/** Matches the trips_slug_format check on Postgres trips.slug. */
const TRIP_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)?$/;

export function isMadridDemoCode(raw: string | null | undefined): boolean {
  const value = String(raw || "").trim();
  if (!value) return false;
  return MADRID_DEMO_IDS.has(value.toLowerCase()) || codesMatch(value, MADRID_SHARE_CODE);
}

export type ShareResolveKind = "invalid" | "madrid_demo" | "postgres_lookup";

export type ShareResolveDecision = {
  kind: ShareResolveKind;
  /** Canonical lowercase code or slug when valid. */
  code: string | null;
};

export function classifyShareCode(raw: string | null | undefined): ShareResolveDecision {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 128) return { kind: "invalid", code: null };
  if (isMadridDemoCode(trimmed)) {
    return { kind: "madrid_demo", code: MADRID_SHARE_CODE };
  }
  if (isValidShareCodeFormat(trimmed)) {
    return { kind: "postgres_lookup", code: canonicalizeShareCode(trimmed) };
  }
  const slug = trimmed.toLowerCase();
  if (TRIP_SLUG_RE.test(slug)) return { kind: "postgres_lookup", code: slug };
  return { kind: "invalid", code: null };
}

export type ShareLinkResolution<T> =
  | { kind: "madrid_demo"; code: string }
  | { kind: "trip"; code: string; trip: T }
  | { kind: "not_found" };

/** Resolve a /t/<code> link. Unknown codes never fall back to the Madrid demo. */
export async function resolveShareLink<T extends { slug: string }>(
  raw: string | null | undefined,
  findTrip: (code: string) => Promise<T | null>,
): Promise<ShareLinkResolution<T>> {
  const decision = classifyShareCode(raw);
  if (decision.kind === "invalid" || !decision.code) return { kind: "not_found" };
  if (decision.kind === "madrid_demo") return { kind: "madrid_demo", code: decision.code };

  const trip = await findTrip(String(raw).trim());
  if (!trip) return { kind: "not_found" };
  return { kind: "trip", code: trip.slug, trip };
}

export type TripNotFoundCopy = {
  badge: string;
  title: string;
  body: string;
  primaryLabel: string;
  primaryHref: string;
  secondaryLabel: string;
  secondaryHref: string;
};

/** Travis-branded 404 copy for unknown /t/<code> links. */
export function tripNotFoundCopy(): TripNotFoundCopy {
  return {
    badge: "404",
    title: "Trip not found",
    body: "This invite link is missing or expired. Start a new trip or open My Trips.",
    primaryLabel: "Create a trip",
    primaryHref: "/app/create?new=1",
    secondaryLabel: "My Trips",
    secondaryHref: "/app",
  };
}
