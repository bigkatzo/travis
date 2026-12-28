/**
 * Anonymous AI credit / spend limits for unauthenticated PLG callers.
 *
 * Identity: signed travis_guest cookie (guestId) as the primary spend key so
 * mobile Wi-Fi/cellular IP changes do not split one visitor across counters.
 * Falls back to hashed client IP only when no guest cookie/id is available.
 * Storage: Upstash Redis via cache helpers when configured (also reads Vercel
 * KV_REST_API_*); in-memory fallback for local/CI. Rolling 24h window.
 *
 * Spend is real AI cost in integer microcents (1 cent = 10_000 microcents),
 * metered from Gateway `providerMetadata.gateway.cost` or token usage rates.
 * Pre-flight only checks whether accumulated spend already hit the cap; there
 * is no flat per-endpoint charge.
 *
 * Authenticated Better Auth sessions bypass the cap entirely.
 */

import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { cacheGet, cacheSet } from "@/lib/cache/redis";
import {
  GUEST_COOKIE_NAME,
  guestCookieOptions,
  resolveGuestIdentity,
  verifyGuestIdentity,
} from "@/lib/guest-session";
import {
  limitCentsToMicrocents,
  MICROCENTS_PER_CENT,
  microcentsToDisplayCents,
} from "@/lib/ai/metering";
import { clientIpFromRequest } from "@/lib/security/rate-limit";
import {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
} from "@/lib/security/anon-credits-shared";

export {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
} from "@/lib/security/anon-credits-shared";

/** Rolling window for anonymous AI spend. */
export const ANON_CREDIT_WINDOW_SECONDS = 60 * 60 * 24;

/**
 * Default allowance in USD cents ($0.75).
 * Matches production TRAVIS_ANON_CREDIT_LIMIT_CENTS.
 */
export const DEFAULT_ANON_CREDIT_LIMIT_CENTS = 75;

/**
 * Legacy turn-unit env multiplier when TRAVIS_ANON_CREDIT_LIMIT is set without
 * _CENTS. Approximates one flash intake turn at ~10¢.
 */
const LEGACY_TURN_UNIT_CENTS = 10;

/** Logical endpoint labels (no flat cost weights). */
export const ANON_CREDIT_ENDPOINTS = [
  "intake-chat",
  "intake",
  "plan-from-chat",
  "ai-chat",
] as const;

export type AnonCreditEndpoint = (typeof ANON_CREDIT_ENDPOINTS)[number];

export type AnonCreditSnapshot = {
  limitCents: number;
  /** Accumulated spend in cents, up to 4 decimal places (e.g. 0.24). */
  usedCents: number;
  remainingCents: number;
  windowSeconds: number;
  /** This call's spend in cents (4 decimal places). */
  costCents: number;
  /** Exact integer counters used for persistence. */
  usedMicrocents: number;
  costMicrocents: number;
  limitMicrocents: number;
};

export type AnonCreditGuardOk = {
  ok: true;
  authenticated: boolean;
  /** Present when the caller is anonymous (for response metadata + cookie). */
  identityKey?: string;
  guestCookieValue?: string | null;
  snapshot?: AnonCreditSnapshot;
};

export type AnonCreditGuardBlocked = {
  ok: false;
  response: NextResponse;
  guestCookieValue?: string | null;
};

export type AnonCreditGuardResult = AnonCreditGuardOk | AnonCreditGuardBlocked;

type StoredSpend = {
  usedMicrocents: number;
  /** Epoch ms when the rolling window started (first spend in window). */
  windowStartedAt: number;
};

const globalForAnon = globalThis as typeof globalThis & {
  __travisAnonCredits?: Map<string, StoredSpend>;
};

function getMemoryStore(): Map<string, StoredSpend> {
  if (!globalForAnon.__travisAnonCredits) {
    globalForAnon.__travisAnonCredits = new Map();
  }
  return globalForAnon.__travisAnonCredits;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Resolved limit from TRAVIS_ANON_CREDIT_LIMIT_CENTS or TRAVIS_ANON_CREDIT_LIMIT. */
export function getAnonCreditLimitCents(): number {
  const cents = process.env.TRAVIS_ANON_CREDIT_LIMIT_CENTS?.trim();
  if (cents) return positiveInt(cents, DEFAULT_ANON_CREDIT_LIMIT_CENTS);
  const units = process.env.TRAVIS_ANON_CREDIT_LIMIT?.trim();
  if (units) {
    // Legacy/unit env: turn count × nominal flash-turn cents.
    return positiveInt(units, 5) * LEGACY_TURN_UNIT_CENTS;
  }
  return DEFAULT_ANON_CREDIT_LIMIT_CENTS;
}

export function getAnonCreditLimitMicrocents(): number {
  return limitCentsToMicrocents(getAnonCreditLimitCents());
}

/** Stable IP hash so raw IPs are never stored as Redis keys. */
export function hashClientIp(ip: string): string {
  const salt =
    process.env.BETTER_AUTH_SECRET?.trim() ||
    "travis-dev-anon-credit-ip-v1";
  return createHash("sha256")
    .update(`travis:anon-ip:${salt}:${ip.trim() || "unknown"}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * Primary counter key: guest cookie id.
 * IP hash is only used when guestId is missing (no usable guest cookie).
 */
export function buildAnonCreditIdentityKey(
  guestId: string | null | undefined,
  ipHash?: string | null,
): string {
  const id = guestId?.trim();
  if (id) return `anoncred:v2:${id}`;
  const ip = ipHash?.trim() || "unknown";
  return `anoncred:v2:ip:${ip}`;
}

function cacheKeyForIdentity(identityKey: string): string {
  return identityKey;
}

function pruneExpired(entry: StoredSpend, now: number): StoredSpend | null {
  if (now - entry.windowStartedAt >= ANON_CREDIT_WINDOW_SECONDS * 1000) {
    return null;
  }
  return entry;
}

/** Accept new microcent rows and legacy flat usedCents rows from Redis. */
function normalizeStored(raw: unknown): StoredSpend | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (
    typeof o.usedMicrocents === "number" &&
    Number.isFinite(o.usedMicrocents) &&
    typeof o.windowStartedAt === "number"
  ) {
    return {
      usedMicrocents: Math.max(0, Math.round(o.usedMicrocents)),
      windowStartedAt: o.windowStartedAt,
    };
  }
  // Legacy flat-cent rows from earlier anon credit weights.
  if (
    typeof o.usedCents === "number" &&
    Number.isFinite(o.usedCents) &&
    typeof o.windowStartedAt === "number"
  ) {
    return {
      usedMicrocents: Math.max(0, Math.round(o.usedCents * MICROCENTS_PER_CENT)),
      windowStartedAt: o.windowStartedAt,
    };
  }
  return null;
}

async function readSpend(identityKey: string, now: number): Promise<StoredSpend> {
  const key = cacheKeyForIdentity(identityKey);
  const cached = await cacheGet<unknown>(key);
  const fromCache = normalizeStored(cached);
  if (fromCache) {
    const live = pruneExpired(fromCache, now);
    if (live) return live;
  }

  const memory = getMemoryStore().get(key);
  if (memory) {
    const live = pruneExpired(memory, now);
    if (live) return live;
    getMemoryStore().delete(key);
  }

  return { usedMicrocents: 0, windowStartedAt: now };
}

async function writeSpend(identityKey: string, spend: StoredSpend): Promise<void> {
  const key = cacheKeyForIdentity(identityKey);
  getMemoryStore().set(key, spend);
  const ttlSeconds = Math.max(
    1,
    ANON_CREDIT_WINDOW_SECONDS -
      Math.floor((Date.now() - spend.windowStartedAt) / 1000),
  );
  await cacheSet(key, spend, ttlSeconds);
}

function snapshotFrom(
  usedMicrocents: number,
  costMicrocents: number,
): AnonCreditSnapshot {
  const limitCents = getAnonCreditLimitCents();
  const limitMicrocents = limitCentsToMicrocents(limitCents);
  const usedCents = microcentsToDisplayCents(usedMicrocents);
  const remainingMicrocents = Math.max(0, limitMicrocents - usedMicrocents);
  return {
    limitCents,
    usedCents,
    remainingCents: microcentsToDisplayCents(remainingMicrocents),
    windowSeconds: ANON_CREDIT_WINDOW_SECONDS,
    costCents: microcentsToDisplayCents(costMicrocents),
    usedMicrocents,
    costMicrocents,
    limitMicrocents,
  };
}

/**
 * Pre-flight check: block when accumulated real spend already hit the cap.
 * Does not reserve or charge; call {@link recordAnonCreditSpend} after the AI call.
 */
export async function peekAnonCredit(
  identityKey: string,
): Promise<{ allowed: boolean; snapshot: AnonCreditSnapshot }> {
  const now = Date.now();
  const spend = await readSpend(identityKey, now);
  const limitMicrocents = getAnonCreditLimitMicrocents();
  const allowed = spend.usedMicrocents < limitMicrocents;
  return {
    allowed,
    snapshot: snapshotFrom(spend.usedMicrocents, 0),
  };
}

/** Increment spend by exact microcents after a successful anonymous AI call. */
export async function recordAnonCreditSpend(
  identityKey: string,
  costMicrocents: number,
): Promise<AnonCreditSnapshot> {
  const now = Date.now();
  const add = Math.max(0, Math.round(costMicrocents));
  const spend = await readSpend(identityKey, now);
  const next: StoredSpend = {
    usedMicrocents: spend.usedMicrocents + add,
    windowStartedAt:
      spend.usedMicrocents === 0 ? now : spend.windowStartedAt,
  };
  if (spend.usedMicrocents === 0) {
    next.windowStartedAt = now;
  }
  await writeSpend(identityKey, next);
  return snapshotFrom(next.usedMicrocents, add);
}

export function anonCreditLimitResponse(
  snapshot: AnonCreditSnapshot,
  headers?: HeadersInit,
): NextResponse {
  const response = NextResponse.json(
    {
      ok: false,
      code: ANON_CREDIT_LIMIT_CODE,
      message: ANON_CREDIT_LIMIT_MESSAGE,
      error: ANON_CREDIT_LIMIT_MESSAGE,
      requiresAuth: true,
      anonCredits: {
        limitCents: snapshot.limitCents,
        usedCents: snapshot.usedCents,
        remainingCents: snapshot.remainingCents,
        windowSeconds: snapshot.windowSeconds,
      },
    },
    {
      // 402 Payment Required communicates "credits exhausted"; clients may also see 429.
      status: 402,
      headers: {
        "Cache-Control": "no-store",
        ...(headers || {}),
      },
    },
  );
  return response;
}

export type AnonCreditMeta = {
  limitCents: number;
  usedCents: number;
  remainingCents: number;
  windowSeconds: number;
  costCents?: number;
};

/** Public response metadata (safe for clients; no identity keys). */
export function anonCreditMetaFromSnapshot(
  snapshot: AnonCreditSnapshot,
): AnonCreditMeta {
  return {
    limitCents: snapshot.limitCents,
    usedCents: snapshot.usedCents,
    remainingCents: snapshot.remainingCents,
    windowSeconds: snapshot.windowSeconds,
    costCents: snapshot.costCents,
  };
}

async function resolveAuthUserId(request: Request): Promise<string | null> {
  if (!isAuthConfigured()) return null;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** Read travis_guest from NextRequest cookies or the Cookie header. */
export function readGuestCookieFromRequest(request: Request): string | null {
  const nextReq = request as NextRequest;
  if (typeof nextReq.cookies?.get === "function") {
    const value = nextReq.cookies.get(GUEST_COOKIE_NAME)?.value;
    if (value) return value;
  }
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === GUEST_COOKIE_NAME) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

/**
 * Resolve or mint guest identity for anonymous credit keys.
 * Keys by guest cookie id so IP changes do not reset/split the $0.75 cap.
 * Returns cookie value that should be set when a new/refreshed guest cookie is needed.
 */
export function resolveAnonCreditIdentity(
  request: Request,
  rawGuestCookie?: string | null,
): { identityKey: string; guestCookieValue: string; isNew: boolean } {
  const raw = rawGuestCookie ?? readGuestCookieFromRequest(request);
  const resolved = resolveGuestIdentity(raw);
  const hasGuestId = Boolean(resolved.identity.guestId?.trim());
  const ipHash = hasGuestId
    ? null
    : hashClientIp(clientIpFromRequest(request));
  return {
    identityKey: buildAnonCreditIdentityKey(
      resolved.identity.guestId,
      ipHash,
    ),
    guestCookieValue: resolved.cookieValue,
    isNew: resolved.isNew || !verifyGuestIdentity(raw),
  };
}

/**
 * Full guard for unauthenticated AI endpoints.
 * Authenticated users: ok, no spend tracking.
 * Anonymous: peek accumulated real spend; if already at/over the cap return 402.
 */
export async function enforceAnonAiCredit(
  request: Request,
  _endpoint?: AnonCreditEndpoint,
  extraHeaders?: HeadersInit,
): Promise<AnonCreditGuardResult> {
  const userId = await resolveAuthUserId(request);
  if (userId) {
    return { ok: true, authenticated: true };
  }

  const { identityKey, guestCookieValue, isNew } = resolveAnonCreditIdentity(
    request,
  );

  const { allowed, snapshot } = await peekAnonCredit(identityKey);
  if (!allowed) {
    const response = anonCreditLimitResponse(snapshot, extraHeaders);
    if (isNew || guestCookieValue) {
      response.cookies.set(
        GUEST_COOKIE_NAME,
        guestCookieValue,
        guestCookieOptions(),
      );
    }
    return {
      ok: false,
      response,
      guestCookieValue,
    };
  }

  return {
    ok: true,
    authenticated: false,
    identityKey,
    guestCookieValue: isNew ? guestCookieValue : null,
    snapshot,
  };
}

/** Attach Set-Cookie for a newly minted guest identity when needed. */
export function applyGuestCookie(
  response: NextResponse,
  guestCookieValue: string | null | undefined,
): NextResponse {
  if (guestCookieValue) {
    response.cookies.set(
      GUEST_COOKIE_NAME,
      guestCookieValue,
      guestCookieOptions(),
    );
  }
  return response;
}

/**
 * After a successful anonymous AI call: record real spend and merge anonCredits.
 * Pass costMicrocents=0 for local-heuristic / no-LLM turns.
 */
export async function finalizeAnonAiCredit(opts: {
  guard: AnonCreditGuardOk;
  costMicrocents: number;
  body: Record<string, unknown>;
  headers?: HeadersInit;
  /** Optional label retained for call-site clarity; unused for billing. */
  endpoint?: AnonCreditEndpoint;
}): Promise<NextResponse> {
  const { guard, costMicrocents, body, headers } = opts;
  if (guard.authenticated || !guard.identityKey) {
    return applyGuestCookie(
      NextResponse.json(body, {
        status: 200,
        headers: { "Cache-Control": "no-store", ...(headers || {}) },
      }),
      guard.guestCookieValue,
    );
  }

  const snapshot = await recordAnonCreditSpend(
    guard.identityKey,
    costMicrocents,
  );
  return applyGuestCookie(
    NextResponse.json(
      {
        ...body,
        anonCredits: anonCreditMetaFromSnapshot(snapshot),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store", ...(headers || {}) },
      },
    ),
    guard.guestCookieValue,
  );
}

/** Test helper: clear in-memory anon credit counters. */
export function __resetAnonCreditsForTests(): void {
  getMemoryStore().clear();
}

/** Test helper: seed used microcents for an identity key. */
export async function __seedAnonCreditForTests(
  identityKey: string,
  usedMicrocents: number,
): Promise<void> {
  const now = Date.now();
  await writeSpend(identityKey, {
    usedMicrocents: Math.max(0, Math.round(usedMicrocents)),
    windowStartedAt: now,
  });
}

/**
 * Optional cookie-store helper for non-NextRequest callers (e.g. tests that
 * only pass Headers). Prefer request.cookies when available.
 */
export async function readGuestCookieFromStore(): Promise<string | null> {
  try {
    const jar = await cookies();
    return jar.get(GUEST_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}
