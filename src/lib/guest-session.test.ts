import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GUEST_COOKIE_NAME,
  GUEST_SESSION_TTL_SECONDS,
  createGuestId,
  guestCookieOptions,
  hashGuestToken,
  resolveGuestIdentity,
  signGuestIdentity,
  signGuestSession,
  verifyGuestIdentity,
  verifyGuestSession,
  guestTokenMatches,
  createGuestToken,
} from "./guest-session";

describe("travis_guest identity cookie", () => {
  const prevSecret = process.env.BETTER_AUTH_SECRET;

  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "unit-test-better-auth-secret";
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prevSecret;
  });

  it("signs and verifies a stable guest UUID + display name", () => {
    const guestId = createGuestId();
    const raw = signGuestIdentity({ guestId, displayName: "Arik" });
    const parsed = verifyGuestIdentity(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.guestId).toBe(guestId);
    expect(parsed!.displayName).toBe("Arik");
    expect(parsed!.v).toBe(2);
    expect(parsed!.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it("uses a 90-day TTL by default", () => {
    expect(GUEST_SESSION_TTL_SECONDS).toBe(60 * 60 * 24 * 90);
    const raw = signGuestIdentity({ guestId: createGuestId() });
    const parsed = verifyGuestIdentity(raw)!;
    const ttl = parsed.exp - Math.floor(Date.now() / 1000);
    expect(ttl).toBeGreaterThan(60 * 60 * 24 * 89);
    expect(ttl).toBeLessThanOrEqual(GUEST_SESSION_TTL_SECONDS);
  });

  it("rejects tampered payloads", () => {
    const raw = signGuestIdentity({ guestId: createGuestId() });
    const [payload] = raw.split(".");
    expect(verifyGuestIdentity(`${payload}.dGFtcGVyZWQ`)).toBeNull();
    expect(verifyGuestIdentity("not-a-cookie")).toBeNull();
    expect(verifyGuestIdentity("")).toBeNull();
  });

  it("rejects expired identity cookies", () => {
    const raw = signGuestIdentity({
      guestId: createGuestId(),
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    expect(verifyGuestIdentity(raw)).toBeNull();
  });

  it("resolveGuestIdentity reuses an existing cookie", () => {
    const first = resolveGuestIdentity(null, "Batya");
    expect(first.isNew).toBe(true);
    const second = resolveGuestIdentity(first.cookieValue);
    expect(second.isNew).toBe(false);
    expect(second.identity.guestId).toBe(first.identity.guestId);
  });

  it("falls back to a safe dev secret when BETTER_AUTH_SECRET is unset", () => {
    // Vitest runs with NODE_ENV !== "production", so the safe fallback applies.
    delete process.env.BETTER_AUTH_SECRET;
    const raw = signGuestIdentity({ guestId: createGuestId(), displayName: "Dev" });
    expect(verifyGuestIdentity(raw)?.displayName).toBe("Dev");
  });

  it("exposes HttpOnly / SameSite cookie options with 90-day maxAge", () => {
    const opts = guestCookieOptions();
    expect(GUEST_COOKIE_NAME).toBe("travis_guest");
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe("lax");
    expect(opts.secure).toBe(false);
    expect(opts.path).toBe("/");
    expect(opts.maxAge).toBe(GUEST_SESSION_TTL_SECONDS);
    vi.stubEnv("NODE_ENV", "production");
    expect(guestCookieOptions().secure).toBe(true);
  });

  it("refuses the dev fallback secret in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(() => signGuestIdentity({ guestId: createGuestId() })).toThrow();
  });

  it("rejects a signed identity whose guest id is not a UUID", () => {
    expect(verifyGuestIdentity(signGuestIdentity({ guestId: "admin" }))).toBeNull();
  });
});

describe("travis_guest trip-join cookie (claim)", () => {
  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "unit-test-better-auth-secret";
  });

  it("still signs trip join sessions for claim", () => {
    const token = createGuestToken();
    const raw = signGuestSession({
      tripId: "11111111-1111-1111-1111-111111111111",
      memberId: "22222222-2222-2222-2222-222222222222",
      token,
    });
    const parsed = verifyGuestSession(raw);
    expect(parsed?.token).toBe(token);
    expect(guestTokenMatches(token, hashGuestToken(token))).toBe(true);
  });

  it("does not treat identity cookies as trip-join sessions", () => {
    const identity = signGuestIdentity({ guestId: createGuestId() });
    expect(verifyGuestSession(identity)).toBeNull();
  });
});
