/**
 * Shared server-side fetch with AbortController timeouts, bounded 429/supplier
 * retries with jitter, and request-id logging.
 */

export class ProviderHttpError extends Error {
  readonly status: number;
  readonly provider: string;
  readonly body: string;
  readonly requestId: string | null;
  readonly retryAfterMs: number | null;

  constructor(
    provider: string,
    status: number,
    body: string,
    requestId: string | null = null,
    retryAfterMs: number | null = null,
  ) {
    super(`${provider} HTTP ${status}`);
    this.name = "ProviderHttpError";
    this.provider = provider;
    this.status = status;
    this.body = body;
    this.requestId = requestId;
    this.retryAfterMs = retryAfterMs;
  }
}

export type ProviderRetryOptions = {
  /** Total attempts including the initial try. Default 3 when retry is enabled. */
  maxAttempts?: number;
  /** Retry HTTP 429 using ratelimit-reset / retry-after or backoff with jitter. */
  retryOn429?: boolean;
  /** Initial backoff delay in ms when no header hint is present. Default 500. */
  baseDelayMs?: number;
  /** Maximum delay between attempts in ms. Default 8000. */
  maxDelayMs?: number;
  /** Optional check on parsed JSON body (e.g. Nuitee supplier error 4011). */
  shouldRetryBody?: (body: unknown) => boolean;
  /** Retry server errors, network failures and one timeout. Only for searches and reads. */
  retryTransient?: boolean;
};

export type ProviderFetchOptions = {
  provider: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** Timeout in milliseconds per attempt. */
  timeoutMs: number;
  /** Optional bounded retry policy (enable for reads/searches; omit for bookings). */
  retry?: ProviderRetryOptions;
};

export function parseRetryAfterMs(
  headers: Pick<Headers, "get">,
  nowMs = Date.now(),
  maxDelayMs = 8_000,
): number | null {
  const raw = headers.get("retry-after") ?? headers.get("ratelimit-reset");
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) return null;
    // Heuristic: values above 1e9 are Unix epoch seconds; smaller values are delta seconds.
    const deltaMs = num > 1_000_000_000 ? num * 1000 - nowMs : num * 1000;
    return Math.min(maxDelayMs, Math.max(100, Math.round(deltaMs)));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const deltaMs = parsedDate - nowMs;
    return Math.min(maxDelayMs, Math.max(100, Math.round(deltaMs)));
  }
  return null;
}

function backoffWithJitter(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
  const jitter = Math.round(Math.random() * Math.min(400, exp * 0.35));
  return Math.min(maxDelayMs, exp + jitter);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractRequestId(headers: Headers): string | null {
  return (
    headers.get("x-request-id") ??
    headers.get("x-duffel-request-id") ??
    headers.get("x-correlation-id") ??
    null
  );
}

export async function providerFetch<T>(options: ProviderFetchOptions): Promise<T> {
  const retry = options.retry;
  const maxAttempts = retry ? Math.max(1, Math.min(5, retry.maxAttempts ?? 3)) : 1;
  const baseDelayMs = retry?.baseDelayMs ?? 500;
  const maxDelayMs = retry?.maxDelayMs ?? 8_000;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      const response = await fetch(options.url, {
        method: options.method ?? "GET",
        headers: {
          Accept: "application/json",
          ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...options.headers,
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
        cache: "no-store",
      });

      const requestId = extractRequestId(response.headers);
      const retryAfterMs = parseRetryAfterMs(response.headers, Date.now(), maxDelayMs);
      const text = await response.text();

      if (!response.ok) {
        const canRetry429 =
          response.status === 429 && Boolean(retry?.retryOn429) && attempt + 1 < maxAttempts;
        const transient =
          Boolean(retry?.retryTransient) && [408, 500, 502, 503, 504].includes(response.status);
        if ((canRetry429 || transient) && attempt + 1 < maxAttempts) {
          const delay =
            retryAfterMs !== null
              ? Math.min(maxDelayMs, retryAfterMs + Math.round(Math.random() * 250))
              : backoffWithJitter(attempt, baseDelayMs, maxDelayMs);
          console.warn(
            `[travis/provider/${options.provider}] HTTP ${response.status} (attempt ${attempt + 1}/${maxAttempts}, requestId=${requestId ?? "none"}), retrying in ${delay}ms`,
          );
          await sleep(delay);
          continue;
        }
        let detail = "";
        if (options.provider === "duffel") {
          try {
            const errors = (JSON.parse(text) as { errors?: { code?: unknown }[] }).errors;
            const codes = Array.isArray(errors)
              ? errors.map((e) => e?.code).filter((c): c is string => typeof c === "string" && /^[a-z0-9_]{1,80}$/.test(c))
              : [];
            if (codes.length) detail = " code=" + codes.slice(0, 3).join(",");
          } catch {
            // The provider may return a non-JSON error.
          }
        }
        console.warn(
          `[travis/provider/${options.provider}] HTTP ${response.status} (requestId=${requestId ?? "none"})` + detail,
        );
        throw new ProviderHttpError(
          options.provider,
          response.status,
          text.slice(0, 2000),
          requestId,
          retryAfterMs,
        );
      }

      if (!text) return {} as T;
      const parsed = JSON.parse(text) as T;

      if (retry?.shouldRetryBody && attempt + 1 < maxAttempts && retry.shouldRetryBody(parsed)) {
        const delay = backoffWithJitter(attempt, baseDelayMs, maxDelayMs);
        console.warn(
          `[travis/provider/${options.provider}] transient supplier error in body (attempt ${attempt + 1}/${maxAttempts}, requestId=${requestId ?? "none"}), retrying in ${delay}ms`,
        );
        await sleep(delay);
        continue;
      }

      return parsed;
    } catch (error) {
      const aborted = error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
      const network = !(error instanceof ProviderHttpError) && error instanceof TypeError;
      if (
        retry?.retryTransient &&
        attempt + 1 < maxAttempts &&
        (network || (aborted && attempt === 0))
      ) {
        const delay = backoffWithJitter(attempt, baseDelayMs, maxDelayMs);
        clearTimeout(timer);
        console.warn("[travis/provider/" + options.provider + "] " + (aborted ? "timeout" : "network error") +
          " (attempt " + (attempt + 1) + "/" + maxAttempts + "), retrying in " + delay + "ms");
        await sleep(delay);
        continue;
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new ProviderHttpError(
          options.provider,
          504,
          `Timed out after ${options.timeoutMs}ms`,
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new ProviderHttpError(options.provider, 429, "Exceeded retry attempts");
}
