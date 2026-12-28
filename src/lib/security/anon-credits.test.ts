import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MICROCENTS_PER_CENT,
  microcentsToDisplayCents,
  usdToMicrocents,
} from "@/lib/ai/metering";
import { __resetCacheForTests } from "@/lib/cache/redis";
import { signGuestIdentity } from "@/lib/guest-session";
import {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
  DEFAULT_ANON_CREDIT_LIMIT_CENTS,
  __resetAnonCreditsForTests,
  __seedAnonCreditForTests,
  anonCreditLimitResponse,
  buildAnonCreditIdentityKey,
  getAnonCreditLimitCents,
  getAnonCreditLimitMicrocents,
  hashClientIp,
  peekAnonCredit,
  recordAnonCreditSpend,
  resolveAnonCreditIdentity,
} from "./anon-credits";

function clearEnv() {
  delete process.env.TRAVIS_ANON_CREDIT_LIMIT_CENTS;
  delete process.env.TRAVIS_ANON_CREDIT_LIMIT;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
}

describe("anon credit config", () => {
  afterEach(() => {
    clearEnv();
  });

  it("defaults to a $0.40 real-spend allowance", () => {
    clearEnv();
    expect(getAnonCreditLimitCents()).toBe(DEFAULT_ANON_CREDIT_LIMIT_CENTS);
    expect(DEFAULT_ANON_CREDIT_LIMIT_CENTS).toBe(40);
    expect(getAnonCreditLimitMicrocents()).toBe(40 * MICROCENTS_PER_CENT);
  });

  it("reads TRAVIS_ANON_CREDIT_LIMIT_CENTS", () => {
    process.env.TRAVIS_ANON_CREDIT_LIMIT_CENTS = "180";
    expect(getAnonCreditLimitCents()).toBe(180);
  });

  it("treats TRAVIS_ANON_CREDIT_LIMIT as legacy turn units (~10¢)", () => {
    process.env.TRAVIS_ANON_CREDIT_LIMIT = "4";
    expect(getAnonCreditLimitCents()).toBe(40);
  });
});

describe("anon credit identity", () => {
  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "test-secret-for-anon-credits";
  });

  it("hashes IP stably and builds guest-only keys (IP only as fallback)", () => {
    const a = hashClientIp("1.2.3.4");
    const b = hashClientIp("1.2.3.4");
    const c = hashClientIp("9.9.9.9");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toHaveLength(32);
    expect(buildAnonCreditIdentityKey("guest-1", a)).toBe("anoncred:v3:guest-1");
    expect(buildAnonCreditIdentityKey("guest-1", a)).not.toContain(a);
    expect(buildAnonCreditIdentityKey(null, a)).toBe(`anoncred:v3:ip:${a}`);
  });

  it("mints or reuses guest identity from the request cookie", () => {
    const cookie = signGuestIdentity({ guestId: "11111111-1111-4111-8111-111111111111" });
    const req = new Request("http://localhost/api/trips/intake-chat", {
      headers: {
        cookie: `travis_guest=${cookie}`,
        "x-forwarded-for": "203.0.113.10",
      },
    });
    const resolved = resolveAnonCreditIdentity(req);
    expect(resolved.identityKey).toBe(
      "anoncred:v3:11111111-1111-4111-8111-111111111111",
    );
    expect(resolved.isNew).toBe(false);
  });

  it("keeps the same spend key when the client IP changes", () => {
    const guestId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const cookie = signGuestIdentity({ guestId });
    const wifi = new Request("http://localhost/api/trips/intake-chat", {
      headers: {
        cookie: `travis_guest=${cookie}`,
        "x-forwarded-for": "203.0.113.10",
      },
    });
    const cellular = new Request("http://localhost/api/trips/intake-chat", {
      headers: {
        cookie: `travis_guest=${cookie}`,
        "x-forwarded-for": "198.51.100.44",
      },
    });
    const a = resolveAnonCreditIdentity(wifi);
    const b = resolveAnonCreditIdentity(cellular);
    expect(a.identityKey).toBe(b.identityKey);
    expect(a.identityKey).toBe(`anoncred:v3:${guestId}`);
    expect(a.identityKey).not.toContain(hashClientIp("203.0.113.10"));
  });
});

describe("anon credit real-spend tracking + enforcement", () => {
  beforeEach(() => {
    __resetAnonCreditsForTests();
    __resetCacheForTests();
    clearEnv();
    process.env.BETTER_AUTH_SECRET = "test-secret-for-anon-credits";
    delete process.env.TRAVIS_ANON_CREDIT_LIMIT_CENTS;
    delete process.env.TRAVIS_ANON_CREDIT_LIMIT;
  });

  afterEach(() => {
    __resetAnonCreditsForTests();
    __resetCacheForTests();
    clearEnv();
    vi.restoreAllMocks();
  });

  it("accumulates sub-cent microcents without rounding to zero", async () => {
    const key = buildAnonCreditIdentityKey("g1");
    const slice = usdToMicrocents(0.002); // $0.002 = 0.2¢
    expect(slice).toBe(2_000);

    await recordAnonCreditSpend(key, slice);
    await recordAnonCreditSpend(key, slice);
    const peek = await peekAnonCredit(key);
    expect(peek.allowed).toBe(true);
    expect(peek.snapshot.usedMicrocents).toBe(4_000);
    expect(peek.snapshot.usedCents).toBe(0.4);
    expect(peek.snapshot.remainingCents).toBe(39.6);
  });

  it("records 0 for local-heuristic turns and stays under the cap", async () => {
    const key = buildAnonCreditIdentityKey("g-h");
    const snap = await recordAnonCreditSpend(key, 0);
    expect(snap.usedMicrocents).toBe(0);
    expect(snap.usedCents).toBe(0);
    expect(snap.costCents).toBe(0);
    const peek = await peekAnonCredit(key);
    expect(peek.allowed).toBe(true);
  });

  it("blocks once real spend hits the 40¢ cap", async () => {
    const key = buildAnonCreditIdentityKey("g2");
    const first = await peekAnonCredit(key);
    expect(first.allowed).toBe(true);

    await recordAnonCreditSpend(key, 40 * MICROCENTS_PER_CENT);
    const blocked = await peekAnonCredit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.snapshot.usedCents).toBe(40);
    expect(blocked.snapshot.remainingCents).toBe(0);
    expect(blocked.snapshot.limitCents).toBe(40);
  });

  it("returns ANON_CREDIT_LIMIT_REACHED with the product copy", async () => {
    const key = buildAnonCreditIdentityKey("g3");
    await __seedAnonCreditForTests(key, 40 * MICROCENTS_PER_CENT);
    const response = anonCreditLimitResponse({
      limitCents: 40,
      usedCents: 40,
      remainingCents: 0,
      windowSeconds: 86_400,
      costCents: 0,
      usedMicrocents: 40 * MICROCENTS_PER_CENT,
      costMicrocents: 0,
      limitMicrocents: 40 * MICROCENTS_PER_CENT,
    });
    expect(response.status).toBe(402);
    const body = await response.json();
    expect(body.code).toBe(ANON_CREDIT_LIMIT_CODE);
    expect(body.message).toBe(ANON_CREDIT_LIMIT_MESSAGE);
    expect(body.requiresAuth).toBe(true);
    expect(body.anonCredits.usedCents).toBe(40);
  });

  it("exposes 4-decimal usedCents for fractional spend", async () => {
    const key = buildAnonCreditIdentityKey("g4");
    await recordAnonCreditSpend(key, 2_400); // 0.24¢
    const peek = await peekAnonCredit(key);
    expect(peek.snapshot.usedCents).toBe(0.24);
    expect(microcentsToDisplayCents(2_400)).toBe(0.24);
  });
});

describe("enforceAnonAiCredit authenticated bypass (mocked auth)", () => {
  beforeEach(() => {
    __resetAnonCreditsForTests();
    __resetCacheForTests();
    clearEnv();
    process.env.BETTER_AUTH_SECRET = "test-secret-for-anon-credits";
    delete process.env.TRAVIS_ANON_CREDIT_LIMIT_CENTS;
    delete process.env.TRAVIS_ANON_CREDIT_LIMIT;
    vi.resetModules();
  });

  afterEach(() => {
    vi.doUnmock("@/lib/auth");
    vi.resetModules();
    __resetAnonCreditsForTests();
    clearEnv();
  });

  it("skips spend checks when getSession returns a user", async () => {
    vi.doMock("@/lib/auth", () => ({
      isAuthConfigured: () => true,
      getAuth: () => ({
        api: {
          getSession: async () => ({ user: { id: "user_1", email: "a@t.run" } }),
        },
      }),
    }));

    const { enforceAnonAiCredit: enforce } = await import("./anon-credits");
    const req = new Request("http://localhost/api/trips/intake-chat", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.1" },
    });
    const result = await enforce(req, "intake-chat");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.authenticated).toBe(true);
      expect(result.identityKey).toBeUndefined();
    }
  });

  it("blocks anonymous callers who already spent the limit", async () => {
    vi.doMock("@/lib/auth", () => ({
      isAuthConfigured: () => true,
      getAuth: () => ({
        api: {
          getSession: async () => null,
        },
      }),
    }));

    const {
      enforceAnonAiCredit: enforce,
      resolveAnonCreditIdentity: resolve,
      __seedAnonCreditForTests: seed,
      ANON_CREDIT_LIMIT_MESSAGE: msg,
      ANON_CREDIT_LIMIT_CODE: code,
    } = await import("./anon-credits");

    const cookie = signGuestIdentity({
      guestId: "22222222-2222-4222-8222-222222222222",
    });
    const req = new Request("http://localhost/api/trips/intake-chat", {
      method: "POST",
      headers: {
        cookie: `travis_guest=${encodeURIComponent(cookie)}`,
        "x-forwarded-for": "198.51.100.9",
      },
    });
    const { identityKey } = resolve(req);
    await seed(identityKey, 40 * MICROCENTS_PER_CENT);

    const result = await enforce(req, "intake-chat");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(402);
      const body = await result.response.json();
      expect(body.code).toBe(code);
      expect(body.message).toBe(msg);
      expect(body.requiresAuth).toBe(true);
    }
  });
});
