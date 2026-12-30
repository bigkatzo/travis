/**
 * Shared cache + rate-limit guards.
 * Prefers Upstash Redis REST when configured; falls back to a bounded in-memory
 * TTL LRU so local/CI/Vercel builds work without secrets.
 */

import { Redis } from "@upstash/redis";

const MEMORY_MAX_ENTRIES = 500;

type MemoryEntry = {
  value: string;
  expiresAt: number;
};

type MemoryStore = {
  entries: Map<string, MemoryEntry>;
};

const globalForCache = globalThis as typeof globalThis & {
  __travisMemoryCache?: MemoryStore;
  __travisUpstash?: Redis | null;
  __travisRateBuckets?: Map<string, number[]>;
};

function getMemoryStore(): MemoryStore {
  if (!globalForCache.__travisMemoryCache) {
    globalForCache.__travisMemoryCache = { entries: new Map() };
  }
  return globalForCache.__travisMemoryCache;
}

function getRateBuckets(): Map<string, number[]> {
  if (!globalForCache.__travisRateBuckets) {
    globalForCache.__travisRateBuckets = new Map();
  }
  return globalForCache.__travisRateBuckets;
}

export type NormalizeCacheKeyOptions = {
  /**
   * When true, do not lowercase parts. Use for case-sensitive provider IDs
   * (Duffel offer IDs, seat-map keys). Search keys should keep the default.
   */
  preserveCase?: boolean;
};

/**
 * Stable cache key: trim, collapse whitespace, drop empties.
 * Lowercases by default. Pass `{ preserveCase: true }` for case-sensitive IDs.
 */
export function normalizeCacheKey(
  parts: Array<string | number | boolean | null | undefined>,
  options: NormalizeCacheKeyOptions = {},
): string {
  return parts
    .map((part) => {
      if (part === null || part === undefined) return "";
      const trimmed = String(part).trim().replace(/\s+/g, " ");
      return options.preserveCase ? trimmed : trimmed.toLowerCase();
    })
    .filter(Boolean)
    .join("|");
}

function getUpstashUrl(): string | null {
  return (
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim() ||
    null
  );
}

function getUpstashToken(): string | null {
  return (
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim() ||
    null
  );
}

export function isUpstashConfigured(): boolean {
  return Boolean(getUpstashUrl() && getUpstashToken());
}

function getUpstash(): Redis | null {
  const url = getUpstashUrl();
  const token = getUpstashToken();
  if (!url || !token) {
    globalForCache.__travisUpstash = null;
    return null;
  }

  const existing = globalForCache.__travisUpstash;
  if (existing) return existing;

  const client = new Redis({ url, token });
  globalForCache.__travisUpstash = client;
  return client;
}

function memoryGet(key: string): string | null {
  const store = getMemoryStore();
  const entry = store.entries.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    store.entries.delete(key);
    return null;
  }
  // Refresh LRU order.
  store.entries.delete(key);
  store.entries.set(key, entry);
  return entry.value;
}

function memorySet(key: string, value: string, ttlSeconds: number): void {
  const store = getMemoryStore();
  if (store.entries.has(key)) store.entries.delete(key);
  store.entries.set(key, {
    value,
    expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
  });

  while (store.entries.size > MEMORY_MAX_ENTRIES) {
    const oldest = store.entries.keys().next().value;
    if (oldest === undefined) break;
    store.entries.delete(oldest);
  }
}

function parseCachedValue<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      // Upstash sometimes returns an already-deserialized plain string
      // (e.g. a Places photo resource name). Treat it as the value.
      return raw as T;
    }
  }
  // Upstash may auto-deserialize JSON objects/arrays/numbers.
  return raw as T;
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getUpstash();
  if (redis) {
    try {
      const raw = await redis.get<string>(key);
      return parseCachedValue<T>(raw);
    } catch (error) {
      console.warn("[travis/cache] Upstash get failed, using memory", error);
    }
  }

  const raw = memoryGet(key);
  if (!raw) return null;
  return parseCachedValue<T>(raw);
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  const serialized = JSON.stringify(value);
  const redis = getUpstash();
  if (redis) {
    try {
      await redis.set(key, serialized, { ex: Math.max(1, ttlSeconds) });
      return;
    } catch (error) {
      console.warn("[travis/cache] Upstash set failed, using memory", error);
    }
  }
  memorySet(key, serialized, ttlSeconds);
}

/**
 * Read-through cache. Concurrent callers for the same key still each may miss
 * once; rate limiters on provider clients are the primary stampede guard.
 */
const inFlightCache = new Map<string, Promise<unknown>>();

export async function cacheGetOrSet<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const cached = await cacheGet<T>(key);
  if (cached !== null) return cached;
  const existing = inFlightCache.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const pending = (async () => {
    const value = await fetcher();
    await cacheSet(key, value, ttlSeconds);
    return value;
  })().finally(() => {
    inFlightCache.delete(key);
  });
  inFlightCache.set(key, pending);
  return pending;
}

export type RateLimitOptions = {
  /** Logical bucket name (e.g. "duffel", "nuitee"). */
  name: string;
  /** Max requests allowed inside the window. */
  maxRequests: number;
  /** Sliding window length in milliseconds. */
  windowMs: number;
};

export class RateLimitError extends Error {
  readonly retryAfterMs: number;
  readonly provider: string;

  constructor(provider: string, retryAfterMs: number) {
    super(`Rate limit exceeded for ${provider}`);
    this.name = "RateLimitError";
    this.provider = provider;
    this.retryAfterMs = retryAfterMs;
  }
}

async function withMemoryRateLimit<T>(
  options: RateLimitOptions,
  fn: () => Promise<T>,
): Promise<T> {
  const buckets = getRateBuckets();
  const now = Date.now();
  const windowStart = now - options.windowMs;
  const timestamps = (buckets.get(options.name) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= options.maxRequests) {
    const oldest = timestamps[0] ?? now;
    const retryAfterMs = Math.max(1, oldest + options.windowMs - now);
    throw new RateLimitError(options.name, retryAfterMs);
  }

  timestamps.push(now);
  buckets.set(options.name, timestamps);
  return fn();
}

/**
 * Fixed-window rate limiter.
 * When Upstash is configured, counters live in Redis so all Vercel instances
 * share one quota. Falls back to process-local memory when Redis is unset or
 * errors.
 */
export async function withRateLimit<T>(
  options: RateLimitOptions,
  fn: () => Promise<T>,
): Promise<T> {
  const redis = getUpstash();
  if (redis) {
    const windowId = Math.floor(Date.now() / options.windowMs);
    const key = `ratelimit:${options.name}:${windowId}`;
    try {
      const count = await redis.incr(key);
      if (count === 1) {
        await redis.pexpire(key, options.windowMs);
      }
      if (count > options.maxRequests) {
        const ttl = await redis.pttl(key);
        const retryAfterMs =
          typeof ttl === "number" && ttl > 0
            ? ttl
            : Math.max(1, options.windowMs - (Date.now() % options.windowMs));
        throw new RateLimitError(options.name, retryAfterMs);
      }
      return fn();
    } catch (error) {
      if (error instanceof RateLimitError) throw error;
      console.warn(
        "[travis/cache] Upstash rate limit failed, using memory",
        error,
      );
    }
  }

  return withMemoryRateLimit(options, fn);
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * Duffel offer-request default: 30 req/min (verified live header `30/min`).
 * Override with DUFFEL_RATE_LIMIT_PER_MIN.
 */
export const DUFFEL_RATE_LIMIT: RateLimitOptions = {
  name: "duffel",
  maxRequests: positiveInt(process.env.DUFFEL_RATE_LIMIT_PER_MIN, 30),
  windowMs: 60_000,
};

/** Nuitee sandbox default: 5 requests / second. */
export const NUITEE_RATE_LIMIT: RateLimitOptions = {
  name: "nuitee",
  maxRequests: positiveInt(process.env.NUITEE_RATE_LIMIT_PER_SEC, 5),
  windowMs: 1_000,
};

/** Test helper: clear memory cache + rate buckets. */
export function __resetCacheForTests(): void {
  getMemoryStore().entries.clear();
  getRateBuckets().clear();
  globalForCache.__travisUpstash = null;
}
