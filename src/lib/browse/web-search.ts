/**
 * Destination page discovery via Vercel AI Gateway search tools.
 * Falls back to deterministic source URL candidates when Gateway is unavailable.
 * Costs are metered from real Gateway usage only.
 */

import { generateText, gateway } from "ai";
import {
  isAiGatewayConfigured,
  resolveTierModels,
  sanitizeErrorMessage,
} from "@/lib/ai/gateway";
import { meterAiCallCostMicrocents } from "@/lib/ai/metering";
import type { RankedCurationSource } from "@/lib/ai/curation-sources";
import { validateBrowseUrl } from "@/lib/browse/safe-url";

export type WebSearchHit = {
  title: string;
  url: string;
  snippet?: string;
};

export type WebSearchResult = {
  hits: WebSearchHit[];
  costMicrocents: number;
  via: "gateway_deepseek" | "gateway_exa" | "candidates_only" | "none";
  error?: string;
};

function citySlug(city: string): string {
  return city
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Deterministic destination URLs for known editorial sources.
 * Not every URL will load; fetch reports blocked/empty honestly.
 */
export function candidateUrlsForSource(
  source: RankedCurationSource,
  destination: string,
): string[] {
  const city = destination.split(",")[0]?.trim() || destination;
  const slug = citySlug(city);
  const encoded = encodeURIComponent(city);
  const urls: string[] = [];

  switch (source.id) {
    case "eater":
      urls.push(
        `https://www.eater.com/maps/best-${slug}-restaurants`,
        `https://www.eater.com/maps/best-${slug}-restaurants-38`,
        `https://www.eater.com/search?q=${encoded}+restaurants`,
      );
      break;
    case "infatuation":
      urls.push(
        `https://www.theinfatuation.com/${slug}`,
        `https://www.theinfatuation.com/search?q=${encoded}`,
      );
      break;
    case "michelin":
      urls.push(
        `https://guide.michelin.com/en/${slug}/restaurants`,
        `https://guide.michelin.com/en/restaurants/${slug}`,
        `https://guide.michelin.com/en/search?q=${encoded}`,
      );
      break;
    case "worlds_50_best":
      urls.push(
        `https://www.theworlds50best.com/discovery/`,
        `https://www.theworlds50best.com/list/1-50`,
        source.url,
      );
      break;
    case "conde_nast_traveler":
      urls.push(
        `https://www.cntraveler.com/gallery/best-hotels-in-${slug}`,
        `https://www.cntraveler.com/search?q=${encoded}+hotels`,
        source.url,
      );
      break;
    case "monocle":
      urls.push(
        `https://monocle.com/travel/${slug}/`,
        `https://monocle.com/?s=${encoded}`,
        source.url,
      );
      break;
    case "guia_repsol":
      urls.push(
        `https://www.guiarepsol.com/es/buscar/?q=${encoded}`,
        source.url,
      );
      break;
    case "macarfi":
      urls.push(`https://macarfi.com/`, `https://www.macarfi.com/`);
      break;
    case "tapas_magazine":
      urls.push(
        `https://www.tapasmagazine.es/?s=${encoded}`,
        source.url,
      );
      break;
    case "happycow":
      urls.push(
        `https://www.happycow.net/searchmap?q=${encoded}`,
        source.url,
      );
      break;
    case "localized_social_tastemakers":
      // Social needs a real provider; do not invent Instagram scrapes.
      break;
    default:
      if (source.url) urls.push(source.url);
      break;
  }

  // Always keep the catalog homepage as a last resort (except social placeholder).
  if (source.id !== "localized_social_tastemakers" && source.url) {
    urls.push(source.url);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const check = validateBrowseUrl(raw);
    if (!check.ok) continue;
    const key = check.url.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out.slice(0, 4);
}

function parseToolHits(result: {
  steps?: Array<{ toolResults?: unknown[] }>;
  toolResults?: unknown[];
}): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  const seen = new Set<string>();

  const bags: unknown[] = [];
  if (Array.isArray(result.toolResults)) bags.push(...result.toolResults);
  for (const step of result.steps || []) {
    if (Array.isArray(step.toolResults)) bags.push(...step.toolResults);
  }

  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const obj = node as Record<string, unknown>;
    const url =
      (typeof obj.url === "string" && obj.url) ||
      (typeof obj.link === "string" && obj.link) ||
      (typeof obj.href === "string" && obj.href) ||
      undefined;
    const title =
      (typeof obj.title === "string" && obj.title) ||
      (typeof obj.name === "string" && obj.name) ||
      "";
    const snippet =
      (typeof obj.snippet === "string" && obj.snippet) ||
      (typeof obj.description === "string" && obj.description) ||
      (typeof obj.summary === "string" && obj.summary) ||
      undefined;
    if (url && validateBrowseUrl(url).ok) {
      const key = url.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        hits.push({ title: title || url, url, snippet });
      }
    }
    if (obj.output != null) visit(obj.output);
    if (obj.result != null) visit(obj.result);
    if (obj.results != null) visit(obj.results);
    if (obj.data != null) visit(obj.data);
  };

  for (const bag of bags) visit(bag);
  return hits.slice(0, 8);
}

/**
 * Search the web for a curation source + destination via AI Gateway.
 * Uses deepseekSearch (Gateway-billed, no separate DeepSeek key).
 */
export async function searchCurationPages(input: {
  source: RankedCurationSource;
  destination: string;
  maxResults?: number;
}): Promise<WebSearchResult> {
  const query = `${input.source.name} ${input.destination} restaurants hotels guide`;
  const candidates = candidateUrlsForSource(input.source, input.destination);

  if (!isAiGatewayConfigured()) {
    return {
      hits: candidates.map((url) => ({ title: input.source.name, url })),
      costMicrocents: 0,
      via: "candidates_only",
    };
  }

  const model = resolveTierModels("fast")[0]!;
  try {
    const result = await generateText({
      model,
      tools: {
        // Gateway DeepSeek search; cast keeps optional knobs without fighting SDK types.
        deepseek_search: gateway.tools.deepseekSearch({
          ...(input.maxResults
            ? ({ maxResults: input.maxResults } as Record<string, number>)
            : {}),
        } as Parameters<typeof gateway.tools.deepseekSearch>[0]),
      },
      toolChoice: { type: "tool", toolName: "deepseek_search" },
      prompt: `Search for editorial guide pages listing real restaurants, hotels, or activities for this query. Return only useful result pages.\nQuery: ${query}\nPrefer site: ${new URL(input.source.url).hostname}`,
      maxOutputTokens: 200,
      abortSignal: AbortSignal.timeout(20_000),
    });

    const costMicrocents = meterAiCallCostMicrocents({
      usedLlm: true,
      model,
      usage: result.usage,
      providerMetadata: result.providerMetadata,
    });

    const hits = parseToolHits(result as {
      steps?: Array<{ toolResults?: unknown[] }>;
      toolResults?: unknown[];
    });

    // Prefer hits on the source domain, then fill with deterministic candidates.
    const host = (() => {
      try {
        return new URL(input.source.url).hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    })();
    const ranked = [
      ...hits.filter((h) => host && h.url.includes(host)),
      ...hits,
      ...candidates.map((url) => ({ title: input.source.name, url })),
    ];
    const seen = new Set<string>();
    const merged: WebSearchHit[] = [];
    for (const hit of ranked) {
      const key = hit.url.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(hit);
      if (merged.length >= 4) break;
    }

    return {
      hits: merged,
      costMicrocents,
      via: "gateway_deepseek",
    };
  } catch (error) {
    return {
      hits: candidates.map((url) => ({ title: input.source.name, url })),
      costMicrocents: 0,
      via: "candidates_only",
      error: sanitizeErrorMessage(error),
    };
  }
}

/** Social browse is only attempted when a real provider is configured. */
export function socialBrowseCapability(): {
  capable: boolean;
  note: string;
} {
  const apify = Boolean(process.env.APIFY_API_TOKEN?.trim());
  const supadata = Boolean(process.env.SUPADATA_API_KEY?.trim());
  if (apify || supadata) {
    return {
      capable: true,
      note: apify
        ? "Apify configured for social ingestion."
        : "Supadata configured for social ingestion.",
    };
  }
  return {
    capable: false,
    note:
      "TikTok / Instagram need Apify or Supadata (or another social provider). Plain Instagram.com fetches are not used; they do not return creator lists.",
  };
}
