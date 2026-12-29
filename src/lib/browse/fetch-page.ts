/**
 * Safe page fetch with optional Firecrawl. Never pretends a blocked page was read.
 */

import {
  extractHtmlTitle,
  extractNamesFromNextData,
  htmlToReadableText,
} from "@/lib/browse/html-text";
import { assertSafeBrowseUrl } from "@/lib/browse/safe-url";
import type { BrowsePageResult } from "@/lib/browse/types";

export const BROWSE_MAX_BYTES = 1_500_000;
export const BROWSE_FETCH_TIMEOUT_MS = 8_000;

const USER_AGENT =
  "Mozilla/5.0 (compatible; TravisBot/1.0; +https://travis.run; research)";

export function isFirecrawlConfigured(): boolean {
  return Boolean(process.env.FIRECRAWL_API_KEY?.trim());
}

async function readBodyCapped(
  response: Response,
  maxBytes: number,
): Promise<{ text: string; bytes: number; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > maxBytes) {
      return {
        text: text.slice(0, Math.floor(maxBytes / 2)),
        bytes,
        truncated: true,
      };
    }
    return { text, bytes, truncated: false };
  }

  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let truncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      truncated = true;
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      break;
    }
    chunks.push(value);
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return { text: merged.toString("utf8"), bytes, truncated };
}

function blockedStatus(httpStatus: number): boolean {
  return (
    httpStatus === 401 ||
    httpStatus === 403 ||
    httpStatus === 407 ||
    httpStatus === 418 ||
    httpStatus === 429 ||
    httpStatus === 451 ||
    httpStatus === 503
  );
}

async function fetchViaFirecrawl(url: string): Promise<BrowsePageResult | null> {
  const key = process.env.FIRECRAWL_API_KEY?.trim();
  if (!key) return null;
  const started = Date.now();
  try {
    const response = await fetch("https://api.firecrawl.dev/v1/scrape", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        url,
        formats: ["markdown", "html"],
        onlyMainContent: true,
        timeout: Math.floor(BROWSE_FETCH_TIMEOUT_MS / 1000),
      }),
      signal: AbortSignal.timeout(BROWSE_FETCH_TIMEOUT_MS + 2000),
      cache: "no-store",
    });
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      return {
        url,
        status: blockedStatus(response.status) ? "blocked" : "error",
        httpStatus: response.status,
        via: "firecrawl",
        error: `Firecrawl HTTP ${response.status}`,
        latencyMs,
      };
    }
    const json = (await response.json()) as {
      success?: boolean;
      data?: { markdown?: string; html?: string; metadata?: { title?: string } };
      error?: string;
    };
    if (!json.success || !json.data) {
      return {
        url,
        status: "error",
        via: "firecrawl",
        error: json.error || "Firecrawl returned no data",
        latencyMs,
      };
    }
    const markdown = json.data.markdown?.trim() || "";
    const html = json.data.html || "";
    const text =
      markdown ||
      htmlToReadableText(html) ||
      "";
    if (!text) {
      return {
        url,
        status: "empty",
        via: "firecrawl",
        title: json.data.metadata?.title,
        latencyMs,
        error: "Firecrawl returned empty content",
      };
    }
    return {
      url,
      status: "ok",
      via: "firecrawl",
      title: json.data.metadata?.title,
      text: text.slice(0, 60_000),
      bytes: text.length,
      latencyMs,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Firecrawl failed";
    return {
      url,
      status: /timeout|aborted/i.test(message) ? "timeout" : "error",
      via: "firecrawl",
      error: message.slice(0, 200),
      latencyMs: Date.now() - started,
    };
  }
}

/**
 * Fetch a public page. Prefers plain HTML; tries Firecrawl when configured
 * and plain fetch is blocked or empty. Reports blocked honestly.
 */
export async function fetchBrowsePage(
  rawUrl: string,
  options: { preferFirecrawl?: boolean; deadlineAt?: number } = {},
): Promise<BrowsePageResult & { nextDataNames?: string[] }> {
  const started = Date.now();
  const safe = await assertSafeBrowseUrl(rawUrl);
  if (!safe.ok) {
    return {
      url: rawUrl,
      status: "unsafe_url",
      via: "none",
      error: safe.reason,
      latencyMs: Date.now() - started,
    };
  }

  const url = safe.url.toString();
  const remainingMs = options.deadlineAt
    ? Math.max(0, options.deadlineAt - Date.now())
    : BROWSE_FETCH_TIMEOUT_MS;
  if (remainingMs < 300) {
    return {
      url,
      status: "timeout",
      via: "none",
      error: "browse budget exhausted",
      latencyMs: Date.now() - started,
    };
  }
  const timeoutMs = Math.min(BROWSE_FETCH_TIMEOUT_MS, remainingMs);

  if (options.preferFirecrawl && isFirecrawlConfigured()) {
    const viaFc = await fetchViaFirecrawl(url);
    if (viaFc && viaFc.status === "ok") return viaFc;
  }

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.8",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

    const finalUrl = response.url || url;
    // Re-check redirect target for SSRF.
    if (finalUrl !== url) {
      const redirectSafe = await assertSafeBrowseUrl(finalUrl);
      if (!redirectSafe.ok) {
        return {
          url,
          finalUrl,
          status: "unsafe_url",
          via: "plain_fetch",
          error: redirectSafe.reason,
          latencyMs: Date.now() - started,
        };
      }
    }

    if (!response.ok) {
      const base: BrowsePageResult = {
        url,
        finalUrl,
        status: blockedStatus(response.status) ? "blocked" : "error",
        httpStatus: response.status,
        via: "plain_fetch",
        error: `HTTP ${response.status}`,
        latencyMs: Date.now() - started,
      };
      if (isFirecrawlConfigured() && base.status === "blocked") {
        const viaFc = await fetchViaFirecrawl(url);
        if (viaFc) return viaFc;
      }
      return base;
    }

    const contentType = response.headers.get("content-type") || "";
    if (
      contentType &&
      !/text\/html|application\/xhtml|text\/plain|application\/json/i.test(
        contentType,
      )
    ) {
      return {
        url,
        finalUrl,
        status: "unsupported",
        httpStatus: response.status,
        via: "plain_fetch",
        error: `unsupported content-type: ${contentType}`,
        latencyMs: Date.now() - started,
      };
    }

    const body = await readBodyCapped(response, BROWSE_MAX_BYTES);
    // Prefer truncated HTML over failing the page; large guides still have
    // usable venue lists in the first chunk / __NEXT_DATA__.
    const nextDataNames = extractNamesFromNextData(body.text);
    const text = htmlToReadableText(body.text);
    const title = extractHtmlTitle(body.text);
    if (
      body.truncated &&
      body.bytes > BROWSE_MAX_BYTES &&
      !text &&
      !nextDataNames.length
    ) {
      return {
        url,
        finalUrl,
        status: "too_large",
        httpStatus: response.status,
        via: "plain_fetch",
        bytes: body.bytes,
        error: `response exceeded ${BROWSE_MAX_BYTES} bytes`,
        latencyMs: Date.now() - started,
      };
    }

    if (!text && !nextDataNames.length) {
      if (isFirecrawlConfigured()) {
        const viaFc = await fetchViaFirecrawl(url);
        if (viaFc && viaFc.status === "ok") return viaFc;
      }
      return {
        url,
        finalUrl,
        status: "empty",
        httpStatus: response.status,
        via: "plain_fetch",
        title,
        bytes: body.bytes,
        error: "no readable text extracted",
        latencyMs: Date.now() - started,
      };
    }

    // Stash nextData names in text header so extractors see them without a second channel.
    const enriched =
      nextDataNames.length > 0
        ? `VENUES:\n${nextDataNames.map((n) => `- ${n}`).join("\n")}\n\n${text}`
        : text;

    return {
      url,
      finalUrl,
      status: "ok",
      httpStatus: response.status,
      via: "plain_fetch",
      title,
      text: enriched.slice(0, 60_000),
      bytes: body.bytes,
      latencyMs: Date.now() - started,
      nextDataNames,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "fetch failed";
    const status = /timeout|aborted/i.test(message) ? "timeout" : "error";
    if (isFirecrawlConfigured()) {
      const viaFc = await fetchViaFirecrawl(url);
      if (viaFc && viaFc.status === "ok") return viaFc;
    }
    return {
      url,
      status,
      via: "plain_fetch",
      error: message.slice(0, 200),
      latencyMs: Date.now() - started,
    };
  }
}
