/**
 * Signed guest-session helper for zero-wall /t/<hash> joins.
 * The httpOnly cookie carries a signed trip + member identity; only a hash of
 * the random token is stored on trip_members.guest_token_hash.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { requireDb, schema } from "@/db";

export const GUEST_COOKIE_NAME = "travis_guest";
export const GUEST_SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export type GuestSessionPayload = {
  tripId: string;
  memberId: string;
  token: string;
  /** Unix seconds */
  exp: number;
};

function getSigningKey(): Buffer | null {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (!secret) return null;
  // Domain-separated key so guest signatures never reuse the raw auth secret.
  return createHmac("sha256", secret).update("travis:guest-session:v1").digest();
}

function sign(payloadPart: string, key: Buffer): Buffer {
  return createHmac("sha256", key).update(payloadPart).digest();
}

export function createGuestToken(): string {
  return randomBytes(32).toString("base64url");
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

export function signGuestSession(
  payload: Omit<GuestSessionPayload, "exp"> & { exp?: number },
  ttlSeconds = GUEST_SESSION_TTL_SECONDS,
): string {
  const key = getSigningKey();
  if (!key) {
    throw new Error("BETTER_AUTH_SECRET is required to sign guest sessions");
  }

  const body: GuestSessionPayload = {
    tripId: payload.tripId,
    memberId: payload.memberId,
    token: payload.token,
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + ttlSeconds,
  };

  const payloadPart = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  return `${payloadPart}.${sign(payloadPart, key).toString("base64url")}`;
}

export function verifyGuestSession(raw: string | null | undefined): GuestSessionPayload | null {
  if (!raw || raw.length > 2048) return null;
  const key = getSigningKey();
  if (!key) return null;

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
    const parsed = JSON.parse(
      Buffer.from(payloadPart, "base64url").toString("utf8"),
    ) as Partial<GuestSessionPayload>;
    if (
      typeof parsed?.tripId !== "string" ||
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
      tripId: parsed.tripId,
      memberId: parsed.memberId,
      token: parsed.token,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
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
  if (!getSigningKey()) {
    throw new Error("BETTER_AUTH_SECRET is required to sign guest sessions");
  }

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

  const cookieValue = signGuestSession({ tripId: member.tripId, memberId: member.id, token });
  return { member, cookieValue };
}
