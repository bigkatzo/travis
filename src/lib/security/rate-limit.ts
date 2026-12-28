/**
 * Per-IP inbound API rate limits.
 * Prefers Upstash Redis REST (UPSTASH_* or Vercel KV_REST_API_*); falls back to
 * a process-local fixed window when Redis is unset or errors (local/CI).
 */
import { Redis } from "@upstash/redis";

export type RateLimitBucket = {
  /** Logical bucket name, e.g. "api:ai-chat". */
  name: string;
  /** Max requests allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  /** Epoch ms when the current window resets. */
  resetAt: number;
  retryAfterSec: number;
};

/** Generous limits for real users; tight enough to stop quota draining. */
export const RATE_LIMITS = {
  aiChat: { name: "api:ai-chat", limit: 30, windowMs: 60_000 } satisfies RateLimitBucket,
  planFromChat: {
    name: "api:plan-from-chat",
    limit: 20,
    windowMs: 60_000,
  } satisfies RateLimitBucket,
  intakeChat: {
    name: "api:intake-chat",
    limit: 30,
    windowMs: 60_000,
  } satisfies RateLimitBucket,
  providers: {
    name: "api:providers",
    limit: 15,
    windowMs: 60_000,
  } satisfies RateLimitBucket,
} as const;

const MEMORY_MAX_KEYS = 2_000;

type MemoryCounter = {
  count: number;
  resetAt: number;
};

const globalForLimit = globalThis as typeof globalThis & {
  __travisIpRateLimit?: Map<string, MemoryCounter>;
  __travisRateLimitRedis?: Redis | null;
};

function getMemoryStore(): Map<string, MemoryCounter> {
  if (!globalForLimit.__travisIpRateLimit) {
    globalForLimit.__travisIpRateLimit = new Map();
  }
  return globalForLimit.__travisIpRateLimit;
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

function getRedis(): Redis | null {
  const url = getUpstashUrl();
  const token = getUpstashToken();
  if (!url || !token) {
    globalForLimit.__travisRateLimitRedis = null;
    return null;
  }
  if (globalForLimit.__travisRateLimitRedis) {
    return globalForLimit.__travisRateLimitRedis;
  }
  const client = new Redis({ url, token });
  globalForLimit.__travisRateLimitRedis = client;
  return client;
}

/** Best-effort client IP from reverse-proxy headers, then socket remote. */
export function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
  const cf = request.headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf.slice(0, 128);
  return "unknown";
}

function memoryCheck(key: string, bucket: RateLimitBucket): RateLimitResult {
  const store = getMemoryStore();
  const now = Date.now();
  let entry = store.get(key);

  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + bucket.windowMs };
  }

  entry.count += 1;
  store.set(key, entry);

  while (store.size > MEMORY_MAX_KEYS) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }

  const success = entry.count <= bucket.limit;
  const remaining = Math.max(0, bucket.limit - entry.count);
  const retryAfterSec = success
    ? 0
    : Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

  return {
    success,
    limit: bucket.limit,
    remaining,
    resetAt: entry.resetAt,
    retryAfterSec,
  };
}

async function redisCheck(
  redis: Redis,
  key: string,
  bucket: RateLimitBucket,
): Promise<RateLimitResult> {
  const windowId = Math.floor(Date.now() / bucket.windowMs);
  const redisKey = `iprl:${bucket.name}:${key}:${windowId}`;
  const count = await redis.incr(redisKey);
  if (count === 1) {
    await redis.pexpire(redisKey, bucket.windowMs);
  }

  let ttl = await redis.pttl(redisKey);
  if (typeof ttl !== "number" || ttl < 0) {
    ttl = Math.max(1, bucket.windowMs - (Date.now() % bucket.windowMs));
  }

  const resetAt = Date.now() + ttl;
  const success = count <= bucket.limit;
  const remaining = Math.max(0, bucket.limit - count);
  const retryAfterSec = success ? 0 : Math.max(1, Math.ceil(ttl / 1000));

  return {
    success,
    limit: bucket.limit,
    remaining,
    resetAt,
    retryAfterSec,
  };
}

/**
 * Fixed-window per-IP check. Always increments the counter (call before work).
 */
export async function checkIpRateLimit(
  ip: string,
  bucket: RateLimitBucket,
): Promise<RateLimitResult> {
  const identity = (ip || "unknown").trim() || "unknown";
  const redis = getRedis();
  if (redis) {
    try {
      return await redisCheck(redis, identity, bucket);
    } catch (error) {
      console.warn("[travis/rate-limit] Upstash failed, using memory", error);
    }
  }
  return memoryCheck(identity, bucket);
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  };
  if (!result.success && result.retryAfterSec > 0) {
    headers["Retry-After"] = String(result.retryAfterSec);
  }
  return headers;
}

/** Standard 429 JSON body used by inbound API guards. */
export function rateLimitExceededResponse(result: RateLimitResult): Response {
  return Response.json(
    {
      ok: false,
      error: "Too many requests. Please try again shortly.",
      code: "rate_limit_exceeded",
      retryAfterSec: result.retryAfterSec,
    },
    {
      status: 429,
      headers: {
        "Cache-Control": "no-store",
        ...rateLimitHeaders(result),
      },
    },
  );
}

/**
 * Enforce a bucket against the request IP.
 * Returns a 429 Response when limited, otherwise null (caller continues).
 */
export async function enforceIpRateLimit(
  request: Request,
  bucket: RateLimitBucket,
): Promise<Response | null> {
  const result = await checkIpRateLimit(clientIpFromRequest(request), bucket);
  if (result.success) return null;
  return rateLimitExceededResponse(result);
}

/** Test helper: clear memory counters + Redis client cache. */
export function __resetIpRateLimitForTests(): void {
  getMemoryStore().clear();
  globalForLimit.__travisRateLimitRedis = null;
}
