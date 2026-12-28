import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  __resetIpRateLimitForTests,
  checkIpRateLimit,
  clientIpFromRequest,
  enforceIpRateLimit,
  RATE_LIMITS,
  rateLimitExceededResponse,
  rateLimitHeaders,
} from "./rate-limit";

function clearRedisEnv() {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
}

describe("clientIpFromRequest", () => {
  it("prefers the first X-Forwarded-For hop", () => {
    const req = new Request("https://travis.run/api/ai/chat", {
      headers: {
        "x-forwarded-for": "203.0.113.9, 10.0.0.1",
        "x-real-ip": "198.51.100.1",
      },
    });
    expect(clientIpFromRequest(req)).toBe("203.0.113.9");
  });

  it("falls back to x-real-ip then unknown", () => {
    expect(
      clientIpFromRequest(
        new Request("https://travis.run/api", {
          headers: { "x-real-ip": "198.51.100.2" },
        }),
      ),
    ).toBe("198.51.100.2");
    expect(clientIpFromRequest(new Request("https://travis.run/api"))).toBe(
      "unknown",
    );
  });
});

describe("memory IP rate limit", () => {
  beforeEach(() => {
    __resetIpRateLimitForTests();
    clearRedisEnv();
  });

  afterEach(() => {
    __resetIpRateLimitForTests();
    clearRedisEnv();
  });

  it("allows traffic under the limit and tracks remaining", async () => {
    const bucket = { name: "test:under", limit: 3, windowMs: 60_000 };
    const first = await checkIpRateLimit("1.1.1.1", bucket);
    expect(first.success).toBe(true);
    expect(first.remaining).toBe(2);
    expect(first.limit).toBe(3);

    const second = await checkIpRateLimit("1.1.1.1", bucket);
    expect(second.success).toBe(true);
    expect(second.remaining).toBe(1);
  });

  it("isolates counters per IP", async () => {
    const bucket = { name: "test:iso", limit: 1, windowMs: 60_000 };
    expect((await checkIpRateLimit("10.0.0.1", bucket)).success).toBe(true);
    expect((await checkIpRateLimit("10.0.0.1", bucket)).success).toBe(false);
    expect((await checkIpRateLimit("10.0.0.2", bucket)).success).toBe(true);
  });

  it("returns 429 with Retry-After and X-RateLimit-* headers", async () => {
    const bucket = { name: "test:429", limit: 1, windowMs: 60_000 };
    await checkIpRateLimit("9.9.9.9", bucket);
    const blocked = await checkIpRateLimit("9.9.9.9", bucket);
    expect(blocked.success).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);

    const headers = rateLimitHeaders(blocked);
    expect(headers["Retry-After"]).toBe(String(blocked.retryAfterSec));
    expect(headers["X-RateLimit-Limit"]).toBe("1");
    expect(headers["X-RateLimit-Remaining"]).toBe("0");
    expect(headers["X-RateLimit-Reset"]).toMatch(/^\d+$/);

    const res = rateLimitExceededResponse(blocked);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(String(blocked.retryAfterSec));
    expect(res.headers.get("X-RateLimit-Limit")).toBe("1");
    const body = (await res.json()) as { ok: boolean; code: string };
    expect(body.ok).toBe(false);
    expect(body.code).toBe("rate_limit_exceeded");
  });

  it("enforceIpRateLimit returns null then a 429 Response", async () => {
    const bucket = { name: "test:enforce", limit: 1, windowMs: 60_000 };
    const req = new Request("https://travis.run/api/ai/chat", {
      headers: { "x-forwarded-for": "203.0.113.50" },
    });
    expect(await enforceIpRateLimit(req, bucket)).toBeNull();
    const limited = await enforceIpRateLimit(req, bucket);
    expect(limited).not.toBeNull();
    expect(limited!.status).toBe(429);
    expect(limited!.headers.get("Retry-After")).toBeTruthy();
  });

  it("exports production bucket defaults in the expected range", () => {
    expect(RATE_LIMITS.aiChat.limit).toBeGreaterThanOrEqual(20);
    expect(RATE_LIMITS.aiChat.limit).toBeLessThanOrEqual(30);
    expect(RATE_LIMITS.planFromChat.limit).toBeGreaterThanOrEqual(15);
    expect(RATE_LIMITS.intakeChat.limit).toBeGreaterThanOrEqual(20);
    expect(RATE_LIMITS.providers.limit).toBe(15);
    expect(RATE_LIMITS.providers.windowMs).toBe(60_000);
  });
});
