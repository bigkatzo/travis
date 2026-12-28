/**
 * Anonymous AI credit / spend limits for unauthenticated PLG callers.
 *
 * Identity: signed travis_guest cookie (guestId) + hashed client IP so clearing
 * localStorage or refreshing cannot bypass the cap alone.
 * Storage: Upstash Redis via cache helpers when configured; in-memory fallback
 * for local/CI. Rolling 24h window.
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
 * Default allowance in estimated USD cents ($0.75).
 * Matches production TRAVIS_ANON_CREDIT_LIMIT_CENTS; with Token Pass / flash
 * weights below, that is ~7 intake turns or a few intake turns + one plan.
 */
export const DEFAULT_ANON_CREDIT_LIMIT_CENTS = 75;

/** Deterministic per-call cost weights (estimated USD cents; flash-model scale). */
export const ANON_CREDIT_COSTS = {
  "intake-chat": 10,
  intake: 10,
  "plan-from-chat": 25,
  "ai-chat": 10,
} as const;

export type AnonCreditEndpoint = keyof typeof ANON_CREDIT_COSTS;

export type AnonCreditSnapshot = {
  limitCents: number;
  usedCents: number;
  remainingCents: number;
  windowSeconds: number;
  costCents: number;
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
  usedCents: number;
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
    // Legacy/unit env: treat as number of intake-chat turns × intake-chat cost.
    return (
      positiveInt(units, 5) * ANON_CREDIT_COSTS["intake-chat"]
    );
  }
  return DEFAULT_ANON_CREDIT_LIMIT_CENTS;
}

export function costForEndpoint(endpoint: AnonCreditEndpoint): number {
  return ANON_CREDIT_COSTS[endpoint];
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

export function buildAnonCreditIdentityKey(guestId: string, ipHash: string): string {
  return `anoncred:v1:${guestId}:${ipHash}`;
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

async function readSpend(identityKey: string, now: number): Promise<StoredSpend> {
  const key = cacheKeyForIdentity(identityKey);
  const cached = await cacheGet<StoredSpend>(key);
  if (cached) {
    const live = pruneExpired(cached, now);
    if (live) return live;
  }

  const memory = getMemoryStore().get(key);
  if (memory) {
    const live = pruneExpired(memory, now);
    if (live) return live;
    getMemoryStore().delete(key);
  }

  return { usedCents: 0, windowStartedAt: now };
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
  usedCents: number,
  costCents: number,
): AnonCreditSnapshot {
  const limitCents = getAnonCreditLimitCents();
  return {
    limitCents,
    usedCents,
    remainingCents: Math.max(0, limitCents - usedCents),
    windowSeconds: ANON_CREDIT_WINDOW_SECONDS,
    costCents,
  };
}

/**
 * Check whether an anonymous caller still has credit for this endpoint call.
 * Does not increment; call {@link recordAnonCreditSpend} after a successful AI turn.
 */
export async function peekAnonCredit(
  identityKey: string,
  endpoint: AnonCreditEndpoint,
): Promise<{ allowed: boolean; snapshot: AnonCreditSnapshot }> {
  const now = Date.now();
  const costCents = costForEndpoint(endpoint);
  const spend = await readSpend(identityKey, now);
  const canAfford = spend.usedCents + costCents <= getAnonCreditLimitCents();
  return {
    allowed: canAfford,
    snapshot: snapshotFrom(spend.usedCents, costCents),
  };
}

/** Increment spend after a successful anonymous AI call. */
export async function recordAnonCreditSpend(
  identityKey: string,
  endpoint: AnonCreditEndpoint,
): Promise<AnonCreditSnapshot> {
  const now = Date.now();
  const costCents = costForEndpoint(endpoint);
  const spend = await readSpend(identityKey, now);
  const next: StoredSpend = {
    usedCents: spend.usedCents + costCents,
    windowStartedAt:
      spend.usedCents === 0 ? now : spend.windowStartedAt,
  };
  // If window was empty, start fresh window at now.
  if (spend.usedCents === 0) {
    next.windowStartedAt = now;
  }
  await writeSpend(identityKey, next);
  return snapshotFrom(next.usedCents, costCents);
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
 * Resolve or mint guest identity + hashed IP for anonymous credit keys.
 * Returns cookie value that should be set when a new/refreshed guest cookie is needed.
 */
export function resolveAnonCreditIdentity(
  request: Request,
  rawGuestCookie?: string | null,
): { identityKey: string; guestCookieValue: string; isNew: boolean } {
  const raw = rawGuestCookie ?? readGuestCookieFromRequest(request);
  const resolved = resolveGuestIdentity(raw);
  const ipHash = hashClientIp(clientIpFromRequest(request));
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
 * Anonymous: peek credit; if blocked return 402 response; else return identity for post-success record.
 */
export async function enforceAnonAiCredit(
  request: Request,
  endpoint: AnonCreditEndpoint,
  extraHeaders?: HeadersInit,
): Promise<AnonCreditGuardResult> {
  const userId = await resolveAuthUserId(request);
  if (userId) {
    return { ok: true, authenticated: true };
  }

  const { identityKey, guestCookieValue, isNew } = resolveAnonCreditIdentity(
    request,
  );

  const { allowed, snapshot } = await peekAnonCredit(identityKey, endpoint);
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
 * After a successful anonymous AI call: record spend and merge anonCredits into JSON body.
 * No-op when authenticated or when identityKey is missing.
 */
export async function finalizeAnonAiCredit(opts: {
  guard: AnonCreditGuardOk;
  endpoint: AnonCreditEndpoint;
  body: Record<string, unknown>;
  headers?: HeadersInit;
}): Promise<NextResponse> {
  const { guard, endpoint, body, headers } = opts;
  if (guard.authenticated || !guard.identityKey) {
    return applyGuestCookie(
      NextResponse.json(body, {
        status: 200,
        headers: { "Cache-Control": "no-store", ...(headers || {}) },
      }),
      guard.guestCookieValue,
    );
  }

  const snapshot = await recordAnonCreditSpend(guard.identityKey, endpoint);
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

/** Test helper: seed used cents for an identity key. */
export async function __seedAnonCreditForTests(
  identityKey: string,
  usedCents: number,
): Promise<void> {
  const now = Date.now();
  await writeSpend(identityKey, { usedCents, windowStartedAt: now });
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
