/**
 * Shared server-side fetch with AbortController timeouts.
 */

export class ProviderHttpError extends Error {
  readonly status: number;
  readonly provider: string;
  readonly body: string;

  constructor(provider: string, status: number, body: string) {
    super(`${provider} HTTP ${status}`);
    this.name = "ProviderHttpError";
    this.provider = provider;
    this.status = status;
    this.body = body;
  }
}

export type ProviderFetchOptions = {
  provider: string;
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** Timeout in milliseconds. */
  timeoutMs: number;
};

export async function providerFetch<T>(options: ProviderFetchOptions): Promise<T> {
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

    const text = await response.text();
    if (!response.ok) {
      throw new ProviderHttpError(options.provider, response.status, text.slice(0, 2000));
    }

    if (!text) return {} as T;
    return JSON.parse(text) as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new ProviderHttpError(options.provider, 504, `Timed out after ${options.timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
