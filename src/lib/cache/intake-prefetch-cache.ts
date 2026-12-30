import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { cacheGet, cacheSet, RateLimitError, withRateLimit, type RateLimitOptions } from "@/lib/cache/redis";

export const PREFETCH_TTL_SECONDS = 15 * 60;
const MAX_CONCURRENT_PROVIDER_CALLS = 4;

export type PrefetchCategory = "flights" | "stays";
export type PrefetchContext = {
  id: string;
  mode: "prefetch" | "build";
  /** Full provider results touched during this run, used to build compact summaries. */
  collected: Array<{ category: PrefetchCategory; input: unknown; data: unknown; key: string }>;
  stayGuestNationality?: string;
  hits: number;
  misses: number;
};

const storage = new AsyncLocalStorage<PrefetchContext>();
const g = globalThis as typeof globalThis & {
  __intakePrefetchPending?: Map<string, Promise<unknown>>;
  __intakePrefetchActive?: number;
  __intakePrefetchQueue?: Array<() => void>;
};
const pending = (g.__intakePrefetchPending ??= new Map());
const queue = (g.__intakePrefetchQueue ??= []);
g.__intakePrefetchActive ??= 0;

export function prefetchHash(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex").slice(0, 24);
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value as Record<string, unknown>)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ":" + stable((value as Record<string, unknown>)[k]))
      .join(",") + "}";
  }
  return JSON.stringify(value ?? null);
}

export function validPrefetchId(id: unknown): id is string {
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export function currentPrefetchContext(): PrefetchContext | undefined {
  return storage.getStore();
}

export async function withPrefetchContext<T>(
  id: string,
  mode: PrefetchContext["mode"],
  run: (context: PrefetchContext) => Promise<T>,
): Promise<T> {
  const context: PrefetchContext = { id, mode, collected: [], hits: 0, misses: 0 };
  return storage.run(context, () => run(context));
}

type Stored<T> = {
  expiresAt: number;
  data?: T;
  gzip?: string;
};

export async function readPrefetch<T>(key: string): Promise<T | null> {
  try {
    const stored = await cacheGet<Stored<T>>(key);
    if (!stored || stored.expiresAt <= Date.now()) return null;
    if (stored.gzip) return JSON.parse(gunzipSync(Buffer.from(stored.gzip, "base64")).toString("utf8")) as T;
    return stored.data ?? null;
  } catch (error) {
    console.warn("[travis/intake-prefetch] cache read failed", error instanceof Error ? error.message : "unknown");
    return null;
  }
}

export async function writePrefetch<T>(key: string, data: T, ttlSeconds: number = PREFETCH_TTL_SECONDS): Promise<void> {
  const ttl = Math.max(30, Math.round(ttlSeconds || PREFETCH_TTL_SECONDS));
  try {
    const json = JSON.stringify(data);
    const stored: Stored<T> = { expiresAt: Date.now() + ttl * 1000 };
    if (Buffer.byteLength(json) > 100_000) stored.gzip = gzipSync(json).toString("base64");
    else stored.data = data;
    await cacheSet(key, stored, ttl);
  } catch (error) {
    console.warn("[travis/intake-prefetch] cache write failed", error instanceof Error ? error.message : "unknown");
  }
}

async function limited<T>(run: () => Promise<T>): Promise<T> {
  if ((g.__intakePrefetchActive || 0) >= MAX_CONCURRENT_PROVIDER_CALLS) {
    await new Promise<void>((resolve) => queue.push(resolve));
  } else {
    g.__intakePrefetchActive = (g.__intakePrefetchActive || 0) + 1;
  }
  try {
    return await run();
  } finally {
    const next = queue.shift();
    if (next) next();
    else g.__intakePrefetchActive = Math.max(0, (g.__intakePrefetchActive || 0) - 1);
  }
}

function expiredFlights(data: unknown): boolean {
  const lists: unknown[] = Array.isArray(data)
    ? [data]
    : data && typeof data === "object"
      ? [
          (data as { singleTickets?: unknown[] }).singleTickets || [],
          ...((data as { splitBySlice?: unknown[][] }).splitBySlice || []),
        ]
      : [];
  const offers = lists.flat() as Array<{ expiresAt?: string | null }>;
  if (!offers.length) return false;
  return offers.every((o) => o && o.expiresAt && Date.parse(o.expiresAt) <= Date.now());
}

export function prefetchResultKey(id: string, category: PrefetchCategory, kind: string, input: unknown): string {
  return "intake-prefetch:" + id + ":" + category + ":" + kind + ":" + prefetchHash(normalizeProviderInput(input));
}

/** Store and reuse the complete provider response for one intake session. */
export async function prefetchSearch<T>(
  category: PrefetchCategory,
  kind: string,
  input: unknown,
  fetch: (paged: boolean) => Promise<T>,
): Promise<T> {
  const context = storage.getStore();
  if (!context) return fetch(false);
  const key = prefetchResultKey(context.id, category, kind, input);
  let promise = pending.get(key) as Promise<T> | undefined;
  if (promise) {
    context.hits += 1;
    logProvider(context, category, kind, "deduped");
  } else {
    const cached = await cacheEntry<T>(key);
    if (cached && !(category === "flights" && expiredFlights(cached.data))) {
      context.hits += 1;
      logProvider(context, category, kind, "cache-hit");
      context.collected.push({ category, input, data: cached.data, key });
      return cached.data;
    }
    promise = pending.get(key) as Promise<T> | undefined;
    if (!promise) {
      context.misses += 1;
      logProvider(context, category, kind, "fired");
      promise = limited(async () => {
        const data = await fetch(true);
        await writePrefetch(key, { data });
        return data;
      }).finally(() => pending.delete(key));
      pending.set(key, promise);
    } else {
      context.hits += 1;
    }
  }
  const data = await promise;
  context.collected.push({ category, input, data, key });
  return data;
}

/** Casing, accents, spacing, list order and duplicates do not make a different provider request. */
function normalizeProviderInput(value: unknown): unknown {
  if (typeof value === "string") return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  if (Array.isArray(value)) {
    const items = value.map(normalizeProviderInput);
    return [...new Set(items.map((x) => JSON.stringify(x)))].sort().map((x) => JSON.parse(x) as unknown);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (v !== undefined) out[k] = normalizeProviderInput(v);
    return out;
  }
  return value ?? null;
}

function logProvider(context: PrefetchContext, category: string, kind: string, decision: "fired" | "cache-hit" | "deduped") {
  console.info("[travis/query-gate] provider " + category + " " + kind + " " + context.id + " " + (decision === "fired" ? "fired" : "skipped: cache-hit") + (decision === "deduped" ? " (identical request in flight)" : ""));
}

async function cacheEntry<T>(key: string): Promise<{ data: T } | null> {
  return readPrefetch<{ data: T }>(key);
}

/** Wait briefly-independent: share one background job between identical turns. */
export function dedupePrefetchJob<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = pending.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = run().finally(() => pending.delete(key));
  pending.set(key, promise);
  return promise;
}

export function hasPrefetchJob(key: string): boolean {
  return pending.has(key);
}

/** Wait for the existing provider quota during intake prefetch instead of dropping a search. */
export async function withPrefetchRateLimit<T>(options: RateLimitOptions, fn: () => Promise<T>, retry = true): Promise<T> {
  if (!retry || !storage.getStore()) return withRateLimit(options, fn);
  const started = Date.now();
  for (;;) {
    try {
      return await withRateLimit(options, fn);
    } catch (error) {
      if (!(error instanceof RateLimitError)) throw error;
      const wait = Math.max(10, error.retryAfterMs) + 10;
      if (Date.now() - started + wait > 65_000) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
