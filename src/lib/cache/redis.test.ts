import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetCacheForTests,
  cacheGet,
  cacheGetOrSet,
  cacheSet,
  normalizeCacheKey,
  RateLimitError,
  withRateLimit,
} from "./redis";

describe("normalizeCacheKey", () => {
  it("normalizes case, whitespace, and drops empties", () => {
    expect(normalizeCacheKey([" Duffel ", "  NYC  ", "", null, "JFK"])).toBe(
      "duffel|nyc|jfk",
    );
  });

  it("stringifies numbers and booleans", () => {
    expect(normalizeCacheKey(["stays", 2, true])).toBe("stays|2|true");
  });
});

describe("memory cache fallback", () => {
  beforeEach(() => {
    __resetCacheForTests();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  afterEach(() => {
    __resetCacheForTests();
    vi.useRealTimers();
  });

  it("sets and gets JSON values", async () => {
    await cacheSet("k1", { hello: "world" }, 60);
    await expect(cacheGet<{ hello: string }>("k1")).resolves.toEqual({
      hello: "world",
    });
  });

  it("expires after TTL", async () => {
    vi.useFakeTimers();
    await cacheSet("ttl", { n: 1 }, 2);
    await expect(cacheGet("ttl")).resolves.toEqual({ n: 1 });
    vi.advanceTimersByTime(2100);
    await expect(cacheGet("ttl")).resolves.toBeNull();
  });

  it("cacheGetOrSet fetches once then returns cached", async () => {
    const fetcher = vi.fn(async () => ({ value: 42 }));
    const first = await cacheGetOrSet("once", 60, fetcher);
    const second = await cacheGetOrSet("once", 60, fetcher);
    expect(first).toEqual({ value: 42 });
    expect(second).toEqual({ value: 42 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("withRateLimit", () => {
  beforeEach(() => {
    __resetCacheForTests();
  });

  it("allows up to maxRequests then throws", async () => {
    const opts = { name: "test-limiter", maxRequests: 2, windowMs: 1000 };
    await withRateLimit(opts, async () => "a");
    await withRateLimit(opts, async () => "b");
    await expect(withRateLimit(opts, async () => "c")).rejects.toBeInstanceOf(
      RateLimitError,
    );
  });
});
