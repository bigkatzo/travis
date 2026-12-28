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

/** Stable cache key: trim, lowercase, collapse whitespace, drop empties. */
export function normalizeCacheKey(parts: Array<string | number | boolean | null | undefined>): string {
  return parts
    .map((part) => {
      if (part === null || part === undefined) return "";
      return String(part).trim().toLowerCase().replace(/\s+/g, " ");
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

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getUpstash();
  if (redis) {
    try {
      const raw = await redis.get<string>(key);
      if (raw === null || raw === undefined) return null;
      if (typeof raw === "string") return JSON.parse(raw) as T;
      // Upstash may auto-deserialize JSON objects.
      return raw as T;
    } catch (error) {
      console.warn("[travis/cache] Upstash get failed, using memory", error);
    }
  }

  const raw = memoryGet(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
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
export async function cacheGetOrSet<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const cached = await cacheGet<T>(key);
  if (cached !== null) return cached;
  const value = await fetcher();
  await cacheSet(key, value, ttlSeconds);
  return value;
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

/**
 * Sliding-window rate limiter (process-local). When Upstash is configured we
 * still use the same in-process window for simplicity; distributed quota can
 * be layered later via Redis counters without changing call sites.
 */
export async function withRateLimit<T>(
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

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/** Duffel default: 60 requests / minute. */
export const DUFFEL_RATE_LIMIT: RateLimitOptions = {
  name: "duffel",
  maxRequests: positiveInt(process.env.DUFFEL_RATE_LIMIT_PER_MIN, 60),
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
