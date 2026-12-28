/**
 * Signed guest-session helpers.
 *
 * Wave 1 identity cookie (`travis_guest`): stable guest UUID + optional display
 * name for zero-wall trip create / My Trips. Trip-join cookies (tripId +
 * memberId + token) remain supported for claim flows.
 */
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { requireDb, schema } from "@/db";

export const GUEST_COOKIE_NAME = "travis_guest";
/** Reserved domain for shadow guest owner rows. */
export const GUEST_EMAIL_DOMAIN = "guests.travis.invalid";
/** Identity guest TTL: 90 days. */
export const GUEST_SESSION_TTL_SECONDS = 60 * 60 * 24 * 90;
/** Trip-join guest TTL (shorter; claim happens sooner). */
export const GUEST_TRIP_JOIN_TTL_SECONDS = 60 * 60 * 24 * 30;

const DEV_FALLBACK_SECRET = "travis-dev-guest-session-v1";

export type GuestIdentityPayload = {
  v: 2;
  guestId: string;
  displayName?: string;
  /** Unix seconds */
  exp: number;
};

export type GuestTripJoinPayload = {
  v?: 1;
  tripId: string;
  memberId: string;
  token: string;
  /** Unix seconds */
  exp: number;
};

/** @deprecated Prefer GuestTripJoinPayload; kept for claim callers. */
export type GuestSessionPayload = GuestTripJoinPayload;

function getSigningKey(): Buffer | null {
  const secret =
    process.env.BETTER_AUTH_SECRET?.trim() ||
    (process.env.NODE_ENV !== "production" ? DEV_FALLBACK_SECRET : "");
  if (!secret) return null;
  // Domain-separated key so guest signatures never reuse the raw auth secret.
  return createHmac("sha256", secret).update("travis:guest-session:v1").digest();
}

function requireSigningKey(): Buffer {
  const key = getSigningKey();
  if (!key) {
    throw new Error("BETTER_AUTH_SECRET is required to sign guest sessions");
  }
  return key;
}

function sign(payloadPart: string, key: Buffer): Buffer {
  return createHmac("sha256", key).update(payloadPart).digest();
}

function encodeSigned(body: object, key: Buffer): string {
  const payloadPart = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  return `${payloadPart}.${sign(payloadPart, key).toString("base64url")}`;
}

function decodeSigned(raw: string, key: Buffer): unknown | null {
  if (!raw || raw.length > 2048) return null;
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [payloadPart, sigPart] = parts;
  if (!payloadPart || !sigPart) return null;

  const expected = sign(payloadPart, key);
  const actual = Buffer.from(sigPart, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    return JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

export function createGuestToken(): string {
  return randomBytes(32).toString("base64url");
}

const GUEST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createGuestId(): string {
  return randomUUID();
}

/** SHA-256 of the high-entropy token; stable across auth secret rotation. */
export function hashGuestToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function guestTokenMatches(token: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const actual = Buffer.from(hashGuestToken(token), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function signGuestIdentity(
  payload: Omit<GuestIdentityPayload, "v" | "exp"> & { exp?: number },
  ttlSeconds = GUEST_SESSION_TTL_SECONDS,
): string {
  const key = requireSigningKey();
  const body: GuestIdentityPayload = {
    v: 2,
    guestId: payload.guestId,
    ...(payload.displayName?.trim()
      ? { displayName: payload.displayName.trim().slice(0, 80) }
      : {}),
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  return encodeSigned(body, key);
}

export function verifyGuestIdentity(
  raw: string | null | undefined,
): GuestIdentityPayload | null {
  const key = getSigningKey();
  if (!key) return null;
  const parsed = decodeSigned(raw ?? "", key) as Partial<GuestIdentityPayload> | null;
  if (!parsed || parsed.v !== 2) return null;
  if (typeof parsed.guestId !== "string" || !GUEST_ID_RE.test(parsed.guestId)) return null;
  if (typeof parsed.exp !== "number") return null;
  if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
  return {
    v: 2,
    guestId: parsed.guestId,
    ...(typeof parsed.displayName === "string" && parsed.displayName.trim()
      ? { displayName: parsed.displayName.trim() }
      : {}),
    exp: parsed.exp,
  };
}

export function signGuestSession(
  payload: Omit<GuestTripJoinPayload, "exp" | "v"> & { exp?: number },
  ttlSeconds = GUEST_TRIP_JOIN_TTL_SECONDS,
): string {
  const key = requireSigningKey();
  const body: GuestTripJoinPayload = {
    v: 1,
    tripId: payload.tripId,
    memberId: payload.memberId,
    token: payload.token,
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  return encodeSigned(body, key);
}

export function verifyGuestSession(raw: string | null | undefined): GuestTripJoinPayload | null {
  const key = getSigningKey();
  if (!key) return null;
  const parsed = decodeSigned(raw ?? "", key) as Partial<GuestTripJoinPayload> | null;
  if (!parsed) return null;
  // Identity cookies are not trip-join sessions.
  if ((parsed as { v?: number }).v === 2) return null;
  if (
    typeof parsed.tripId !== "string" ||
    typeof parsed.memberId !== "string" ||
    typeof parsed.token !== "string" ||
    typeof parsed.exp !== "number" ||
    !parsed.tripId ||
    !parsed.memberId ||
    !parsed.token
  ) {
    return null;
  }
  if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
  return {
    v: 1,
    tripId: parsed.tripId,
    memberId: parsed.memberId,
    token: parsed.token,
    exp: parsed.exp,
  };
}

export function guestCookieOptions(maxAgeSeconds = GUEST_SESSION_TTL_SECONDS) {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/**
 * Read an existing identity guest cookie or mint a new stable guest UUID.
 * Returns the payload and whether the cookie must be set on the response.
 */
export function resolveGuestIdentity(
  rawCookie: string | null | undefined,
  displayName?: string,
): { identity: GuestIdentityPayload; cookieValue: string; isNew: boolean } {
  const existing = verifyGuestIdentity(rawCookie);
  if (existing) {
    const nextName = displayName?.trim().slice(0, 80) || existing.displayName;
    if (nextName && nextName !== existing.displayName) {
      const cookieValue = signGuestIdentity({
        guestId: existing.guestId,
        displayName: nextName,
      });
      return {
        identity: verifyGuestIdentity(cookieValue)!,
        cookieValue,
        isNew: false,
      };
    }
    return {
      identity: existing,
      cookieValue: rawCookie!,
      isNew: false,
    };
  }

  const guestId = createGuestId();
  const cookieValue = signGuestIdentity({
    guestId,
    displayName: displayName?.trim() || undefined,
  });
  return {
    identity: verifyGuestIdentity(cookieValue)!,
    cookieValue,
    isNew: true,
  };
}

/**
 * Create a guest trip_members row for a zero-wall join and return the signed
 * cookie value to set with guestCookieOptions().
 */
export async function createGuestMember(input: {
  tripId: string;
  displayName: string;
  partySize?: number;
  avatarUrl?: string | null;
}) {
  const displayName = input.displayName.trim();
  if (!displayName) throw new Error("displayName is required");
  requireSigningKey();

  const token = createGuestToken();
  const [member] = await requireDb()
    .insert(schema.tripMembers)
    .values({
      tripId: input.tripId,
      displayName,
      partySize: input.partySize ?? 1,
      avatarUrl: input.avatarUrl ?? null,
      role: "guest",
      guestTokenHash: hashGuestToken(token),
    })
    .returning();

  const cookieValue = signGuestSession({
    tripId: member.tripId,
    memberId: member.id,
    token,
  });
  return { member, cookieValue };
}
