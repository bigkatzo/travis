/**
 * Pure helpers for /t/<code> resolution: Madrid demo vs Postgres trips.
 * Kept side-effect free so unit tests can cover the branching without a DB.
 */
import {
  canonicalizeShareCode,
  isValidShareCodeFormat,
  MADRID_SHARE_CODE,
  codesMatch,
} from "@/lib/share-code";

export type ShareResolveKind = "invalid" | "madrid_demo" | "postgres_lookup";

export type ShareResolveDecision = {
  kind: ShareResolveKind;
  /** Canonical lowercase share code when format is valid. */
  code: string | null;
};

/**
 * Decide how a /t/<code> path should be handled before hitting Postgres.
 * Invalid formats and unknown Postgres rows both end as HTTP 404 (caller).
 * Madrid never falls through to a silent demo when another code is requested.
 */
export function classifyShareCode(raw: string | null | undefined): ShareResolveDecision {
  const trimmed = String(raw || "").trim();
  if (!trimmed || !isValidShareCodeFormat(trimmed)) {
    return { kind: "invalid", code: null };
  }
  const code = canonicalizeShareCode(trimmed);
  if (!code) return { kind: "invalid", code: null };
  if (codesMatch(code, MADRID_SHARE_CODE)) {
    return { kind: "madrid_demo", code: MADRID_SHARE_CODE };
  }
  return { kind: "postgres_lookup", code };
}

/** True when humans may keep the hard-nav rewrite to the static plan shell. */
export function shouldRewriteShareCodeToPlanShell(raw: string | null | undefined): boolean {
  return classifyShareCode(raw).kind === "madrid_demo";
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

/** Travis-branded 404 copy for unknown /t/<code> links (no em dashes). */
export function tripNotFoundCopy(): TripNotFoundCopy {
  return {
    badge: "404",
    title: "Trip not found",
    body: "That invite link is missing or expired. Create a trip or open My Trips.",
    primaryLabel: "Create a trip",
    primaryHref: "/app/create",
    secondaryLabel: "My Trips",
    secondaryHref: "/app",
  };
}
