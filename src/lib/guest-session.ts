/**
 * Signed guest-session helper for zero-wall /t/<hash> joins.
 * Cookie carries trip + member identity; guest_token_hash lives on trip_members.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const GUEST_COOKIE_NAME = "travis_guest";

export type GuestSessionPayload = {
  tripId: string;
  memberId: string;
  token: string;
  /** Unix seconds */
  exp: number;
};

function getSigningSecret(): string | null {
  const secret =
    process.env.BETTER_AUTH_SECRET?.trim() ||
    process.env.GUEST_SESSION_SECRET?.trim();
  return secret || null;
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromB64url(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  return Buffer.from(padded + pad, "base64");
}

export function createGuestToken(bytes = 32): string {
  return b64url(randomBytes(bytes));
}

export function hashGuestToken(token: string): string {
  const secret = getSigningSecret() || "travis-dev-guest-hash";
  return createHmac("sha256", secret).update(token).digest("hex");
}

export function signGuestSession(
  payload: Omit<GuestSessionPayload, "exp"> & { exp?: number },
  ttlSeconds = 60 * 60 * 24 * 30,
): string {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required to sign guest sessions");
  }

  const body: GuestSessionPayload = {
    tripId: payload.tripId,
    memberId: payload.memberId,
    token: payload.token,
    exp: payload.exp ?? Math.floor(Date.now() / 1000) + ttlSeconds,
  };

  const payloadPart = b64url(JSON.stringify(body));
  const sig = createHmac("sha256", secret).update(payloadPart).digest();
  return `${payloadPart}.${b64url(sig)}`;
}

export function verifyGuestSession(raw: string | null | undefined): GuestSessionPayload | null {
  if (!raw) return null;
  const secret = getSigningSecret();
  if (!secret) return null;

  const [payloadPart, sigPart] = raw.split(".");
  if (!payloadPart || !sigPart) return null;

  const expected = createHmac("sha256", secret).update(payloadPart).digest();
  const actual = fromB64url(sigPart);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  try {
    const json = fromB64url(payloadPart).toString("utf8");
    const parsed = JSON.parse(json) as GuestSessionPayload;
    if (
      !parsed?.tripId ||
      !parsed?.memberId ||
      !parsed?.token ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function guestCookieOptions(maxAgeSeconds = 60 * 60 * 24 * 30) {
  return {
    httpOnly: true as const,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
