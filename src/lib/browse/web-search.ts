/**
 * Destination page discovery via Vercel AI Gateway search tools.
 * Falls back to deterministic on-domain destination URLs when Gateway is unavailable.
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
  /** Host this hit actually came from (for honest citation). */
  host: string;
};

export type WebSearchResult = {
  hits: WebSearchHit[];
  costMicrocents: number;
  via: "gateway_deepseek" | "candidates_only" | "none";
  error?: string;
};

export function citySlug(city: string): string {
  return city
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function sourceHost(source: RankedCurationSource): string {
  return hostOf(source.url);
}

/** True when URL/title/snippet clearly mentions the destination city. */
export function pageMentionsDestination(
  hit: { url: string; title?: string; snippet?: string },
  destination: string,
): boolean {
  const city = (destination.split(",")[0]?.trim() || destination).toLowerCase();
  if (!city) return false;
  const slug = citySlug(city);
  const compact = city.replace(/\s+/g, "");
  const hay = `${hit.url} ${hit.title || ""} ${hit.snippet || ""}`.toLowerCase();
  return (
    hay.includes(city) ||
    hay.includes(slug) ||
    (compact.length > 3 && hay.includes(compact))
  );
}

/** Reject bare homepages and global rank lists with no destination in the URL. */
export function isDestinationGuidePage(
  url: string,
  destination: string,
  title?: string,
  snippet?: string,
): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  const city = (destination.split(",")[0]?.trim() || destination).toLowerCase();
  const slug = citySlug(city);
  const urlHay = `${parsed.pathname} ${parsed.search}`.toLowerCase();
  const urlHasCity =
    Boolean(city) &&
    (urlHay.includes(slug) ||
      urlHay.includes(city) ||
      urlHay.includes(city.replace(/\s+/g, "")));

  // Global World's 50 Best list pages are not city guides.
  if (/theworlds50best\.com/i.test(parsed.hostname)) {
    if (/\/list\/1-50|\/list\/51-100/i.test(path)) return false;
  }
  // Bare domain roots are never destination pages.
  if (path === "/" || path === "") return false;
  // City-vs-city / comparison listicles are not destination venue guides.
  if (/\/versus[-/]|-versus-|\/vs[-/]|-vs-/i.test(path)) return false;
  // Commercial booking subdomains are not editorial guides.
  if (/^activities\./i.test(parsed.hostname)) return false;
  // National ceremony / awards pages without the city in the URL are out.
  if (/michelin\.com/i.test(parsed.hostname) && !urlHasCity) return false;
  // Time Out / Conde Nast / Monocle / Eater / Infatuation: city must appear in URL.
  if (!urlHasCity) return false;
  // Title/snippet can reinforce, but URL city is required.
  return (
    pageMentionsDestination({ url, title, snippet }, destination) || urlHasCity
  );
}

/** True when hit host is the editorial apex (www OK), not a booking subdomain. */
export function isSourceEditorialHost(
  hitHost: string,
  sourceHostName: string,
): boolean {
  const h = hitHost.replace(/^www\./, "").toLowerCase();
  const s = sourceHostName.replace(/^www\./, "").toLowerCase();
  if (!h || !s) return false;
  return h === s;
}

function toHit(url: string, title: string, snippet?: string): WebSearchHit | null {
  const check = validateBrowseUrl(url);
  if (!check.ok) return null;
  const finalUrl = check.url.toString();
  return {
    title: title || finalUrl,
    url: finalUrl,
    snippet,
    host: hostOf(finalUrl),
  };
}

/**
 * Deterministic destination URLs for known editorial sources.
 * Only destination-specific paths; never bare homepages or global lists.
 */
export function candidateUrlsForSource(
  source: RankedCurationSource,
  destination: string,
  opts?: { focus?: "hotels" | "food" | "activities" | "mixed"; country?: string },
): string[] {
  const city = destination.split(",")[0]?.trim() || destination;
  const slug = citySlug(city);
  const encoded = encodeURIComponent(city);
  const countrySlug = opts?.country
    ? citySlug(
        opts.country.length === 2
          ? ({ ES: "spain", FR: "france", IT: "italy", PT: "portugal", MX: "mexico", US: "usa", GB: "england" } as Record<string, string>)[
              opts.country.toUpperCase()
            ] || opts.country
          : opts.country,
      )
    : "";
  const focus = opts?.focus || "mixed";
  const urls: string[] = [];

  switch (source.id) {
    case "eater":
      urls.push(
        `https://www.eater.com/maps/best-${slug}-restaurants`,
        `https://www.eater.com/maps/best-${slug}-restaurants-38`,
      );
      break;
    case "infatuation":
      urls.push(`https://www.theinfatuation.com/${slug}`);
      break;
    case "michelin":
      urls.push(
        `https://guide.michelin.com/en/${slug}/restaurants`,
        `https://guide.michelin.com/en/restaurants/${slug}`,
      );
      break;
    case "worlds_50_best":
      // Discovery search for the city only; never the global 1-50 list.
      urls.push(
        `https://www.theworlds50best.com/discovery/establishments?q=${encoded}`,
      );
      break;
    case "conde_nast_traveler":
      if (focus === "hotels" || focus === "mixed") {
        urls.push(
          `https://www.cntraveler.com/gallery/the-best-hotels-in-${slug}`,
          `https://www.cntraveler.com/gallery/best-hotels-in-${slug}`,
        );
      }
      if (focus === "activities" || focus === "mixed") {
        urls.push(
          `https://www.cntraveler.com/story/best-things-to-do-in-${slug}`,
        );
      }
      break;
    case "monocle":
      urls.push(`https://monocle.com/travel/${slug}/`);
      break;
    case "timeout":
      if (focus === "hotels") {
        urls.push(`https://www.timeout.com/${slug}/hotels`);
      } else {
        urls.push(
          `https://www.timeout.com/${slug}`,
          `https://www.timeout.com/${slug}/things-to-do`,
        );
      }
      break;
    case "lonely_planet":
      if (countrySlug) {
        urls.push(
          `https://www.lonelyplanet.com/destinations/${countrySlug}/${slug}`,
        );
      }
      urls.push(`https://www.lonelyplanet.com/destinations/${slug}`);
      break;
    case "guia_repsol":
      urls.push(`https://www.guiarepsol.com/es/buscar/?q=${encoded}`);
      break;
    case "macarfi":
      // No reliable city path; rely on Gateway search only.
      break;
    case "tapas_magazine":
      urls.push(`https://www.tapasmagazine.es/?s=${encoded}`);
      break;
    case "happycow":
      urls.push(`https://www.happycow.net/europe/spain/${slug}/`);
      break;
    case "localized_social_tastemakers":
      break;
    default:
      break;
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const hit = toHit(raw, source.name);
    if (!hit) continue;
    if (!isDestinationGuidePage(hit.url, destination)) continue;
    if (seen.has(hit.url)) continue;
    seen.add(hit.url);
    out.push(hit.url);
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
    if (url) {
      const hit = toHit(url, title, snippet);
      if (hit && !seen.has(hit.url.toLowerCase())) {
        seen.add(hit.url.toLowerCase());
        hits.push(hit);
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

function buildSearchQuery(input: {
  source: RankedCurationSource;
  destination: string;
  focus?: "hotels" | "food" | "activities" | "mixed";
  profileHints?: string[];
}): string {
  const focus =
    input.focus === "hotels"
      ? "hotels stays"
      : input.focus === "activities"
        ? "things to do attractions museums"
        : input.focus === "food"
          ? "restaurants bars food guide"
          : "restaurants hotels things to do guide";
  const hints = (input.profileHints || []).filter(Boolean).slice(0, 4).join(" ");
  return `${input.source.name} ${input.destination} ${focus}${hints ? ` ${hints}` : ""}`.trim();
}

/**
 * Search for curation pages for a source + destination via AI Gateway.
 * Only keeps hits on the source domain that mention the destination.
 * Off-domain hits are dropped (caller can browse other sources separately).
 */
export async function searchCurationPages(input: {
  source: RankedCurationSource;
  destination: string;
  maxResults?: number;
  focus?: "hotels" | "food" | "activities" | "mixed";
  profileHints?: string[];
  country?: string;
  /** Absolute deadline; search aborts when passed. */
  deadlineAt?: number;
}): Promise<WebSearchResult> {
  const candidates = candidateUrlsForSource(input.source, input.destination, {
    focus: input.focus,
    country: input.country,
  })
    .map((url) => toHit(url, input.source.name)!)
    .filter(Boolean);

  const remainingMs = input.deadlineAt
    ? Math.max(0, input.deadlineAt - Date.now())
    : 12_000;
  if (remainingMs < 400) {
    return {
      hits: candidates.slice(0, input.maxResults ?? 3),
      costMicrocents: 0,
      via: "candidates_only",
      error: "skipped: browse budget exhausted before search",
    };
  }

  // Prefer known destination URLs. Gateway search is only for sources without
  // reliable candidates (cheaper, fewer bad commercial/comparison hits).
  if (candidates.length > 0 || !isAiGatewayConfigured()) {
    return {
      hits: candidates.slice(0, input.maxResults ?? 3),
      costMicrocents: 0,
      via: "candidates_only",
    };
  }

  const host = sourceHost(input.source);
  const query = buildSearchQuery(input);
  const model = resolveTierModels("fast")[0]!;
  try {
    const result = await generateText({
      model,
      tools: {
        deepseek_search: gateway.tools.deepseekSearch({
          ...(input.maxResults
            ? ({ maxResults: input.maxResults } as Record<string, number>)
            : {}),
        } as Parameters<typeof gateway.tools.deepseekSearch>[0]),
      },
      toolChoice: { type: "tool", toolName: "deepseek_search" },
      prompt: [
        "Search for editorial guide pages that list real venues for this destination.",
        "Prefer pages on the named source domain.",
        "Skip homepages, booking subdomains, and global ranking lists.",
        `Query: ${query}`,
        host ? `Prefer site: ${host}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      maxOutputTokens: 200,
      abortSignal: AbortSignal.timeout(Math.min(12_000, remainingMs)),
    });

    const costMicrocents = meterAiCallCostMicrocents({
      usedLlm: true,
      model,
      usage: result.usage,
      providerMetadata: result.providerMetadata,
    });

    const rawHits = parseToolHits(
      result as {
        steps?: Array<{ toolResults?: unknown[] }>;
        toolResults?: unknown[];
      },
    );

    // Only editorial apex host + destination-relevant hits count for this source.
    const onDomain = rawHits.filter((h) => {
      if (host && !isSourceEditorialHost(h.host, host)) return false;
      return isDestinationGuidePage(
        h.url,
        input.destination,
        h.title,
        h.snippet,
      );
    });

    return {
      hits: onDomain.slice(0, input.maxResults ?? 3),
      costMicrocents,
      via: "gateway_deepseek",
    };
  } catch (error) {
    return {
      hits: [],
      costMicrocents: 0,
      via: "none",
      error: sanitizeErrorMessage(error),
    };
  }
}

/** Social browse is not supported in this build. */
export function socialBrowseCapability(): {
  capable: boolean;
  note: string;
} {
  return {
    capable: false,
    note:
      "TikTok / Instagram browsing is not supported. Travis does not scrape social feeds.",
  };
}
