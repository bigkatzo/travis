import { NextResponse } from "next/server";
import { RateLimitError } from "@/lib/cache/redis";
import { ProviderHttpError } from "@/lib/providers/http";

const HEADERS = { "Cache-Control": "no-store" };

export function providerOk<T extends Record<string, unknown>>(data: T, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status, headers: HEADERS });
}

export function providerUnavailable(provider: string, error: string) {
  return NextResponse.json(
    { ok: false, provider, error },
    { status: 503, headers: HEADERS },
  );
}

export function providerBadRequest(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 400, headers: HEADERS });
}

export function providerError(provider: string, error: unknown) {
  if (error instanceof RateLimitError) {
    return NextResponse.json(
      {
        ok: false,
        provider,
        error: error.message,
        retryAfterMs: error.retryAfterMs,
      },
      {
        status: 429,
        headers: {
          ...HEADERS,
          "Retry-After": String(Math.ceil(error.retryAfterMs / 1000)),
        },
      },
    );
  }

  if (error instanceof ProviderHttpError) {
    return NextResponse.json(
      {
        ok: false,
        provider,
        error: `${provider} upstream error`,
        status: error.status,
      },
      { status: error.status >= 500 ? 502 : error.status, headers: HEADERS },
    );
  }

  const message = error instanceof Error ? error.message : "Unknown provider error";
  console.error(`[travis/providers/${provider}]`, error);
  return NextResponse.json(
    { ok: false, provider, error: message },
    { status: 500, headers: HEADERS },
  );
}
