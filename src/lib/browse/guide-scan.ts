/**
 * Scan a pasted guide URL for live trips.
 * Returns only places actually found, or an honest failure.
 */

import { extractPlacesFromPage } from "@/lib/browse/extract-places";
import { fetchPageWithFallback } from "@/lib/browse/research";
import { validateBrowseUrl } from "@/lib/browse/safe-url";
import { socialBrowseCapability } from "@/lib/browse/web-search";
import type { GuideScanResult } from "@/lib/browse/types";

function badgeFromUrl(url: string): string {
  const u = url.toLowerCase();
  if (/instagram\.com|instagr\.am/.test(u)) {
    const handle = u.match(/instagram\.com\/(?:p\/|reel\/|tv\/)?@?([a-z0-9._]+)/i);
    if (handle?.[1] && !/^(p|reel|tv|stories)$/i.test(handle[1])) {
      return `IG · @${handle[1]}`;
    }
    return "IG guide";
  }
  if (/tiktok\.com/.test(u)) {
    const h = u.match(/tiktok\.com\/@([^/?#]+)/i);
    return h ? `TikTok · @${h[1]}` : "TikTok guide";
  }
  if (/eater\.com/.test(u)) return "Blog · Eater";
  if (/timeout\.com/.test(u)) return "Blog · Time Out";
  if (/theinfatuation\.com/.test(u)) return "Blog · Infatuation";
  if (/michelin\.com/.test(u)) return "Michelin";
  if (/guiarepsol\.com|macarfi\.com/.test(u)) return "Local guide";
  if (/maps\.app\.goo\.gl|google\.[^/]+\/maps/.test(u)) return "Maps list";
  if (/cntraveler\.com|monocle\.com/.test(u)) return "Stay guide";
  return "From guide";
}

function isSocialUrl(url: string): boolean {
  return /instagram\.com|instagr\.am|tiktok\.com/i.test(url);
}

/**
 * Scan one public URL and return places found on that page.
 */
export async function scanGuideUrl(input: {
  url: string;
  destination?: string;
  target?: "activities" | "stays" | "food";
}): Promise<GuideScanResult> {
  const started = Date.now();
  const raw = String(input.url || "").trim();
  const check = validateBrowseUrl(raw);
  if (!check.ok) {
    return {
      ok: false,
      sourceUrl: raw,
      badge: "From guide",
      places: [],
      error: `Cannot scan that URL (${check.reason}).`,
      costMicrocents: 0,
      latencyMs: Date.now() - started,
    };
  }

  const sourceUrl = check.url.toString();
  const badge = badgeFromUrl(sourceUrl);

  if (isSocialUrl(sourceUrl)) {
    const social = socialBrowseCapability();
    return {
      ok: false,
      sourceUrl,
      badge,
      places: [],
      error: social.note,
      costMicrocents: 0,
      latencyMs: Date.now() - started,
    };
  }

  const { page, costMicrocents: fetchCost } = await fetchPageWithFallback(sourceUrl);
  if (page.status !== "ok") {
    const reason =
      page.status === "blocked"
        ? "That page blocked the fetch."
        : page.status === "too_large"
          ? "That page is too large to scan."
          : page.status === "unsafe_url"
            ? "That URL is not allowed."
            : page.status === "timeout"
              ? "Timed out reading that page."
              : page.error || "Could not read that page.";
    return {
      ok: false,
      sourceUrl,
      badge,
      places: [],
      page,
      error: reason,
      costMicrocents: fetchCost,
      latencyMs: Date.now() - started,
    };
  }

  const categories =
    input.target === "stays"
      ? ["design_hotels"]
      : input.target === "food"
        ? ["fine_dining", "street_food"]
        : ["insider_gems", "fine_dining"];

  const extracted = await extractPlacesFromPage({
    page,
    sourceId: "guide_import",
    sourceName: badge,
    sourceCategories: categories,
    destination: input.destination || "",
    useLlm: true,
  });

  let places = extracted.places;
  if (input.target === "stays") {
    places = places.filter((p) => p.kind === "stay" || p.kind === "unknown");
  } else if (input.target === "food") {
    places = places.filter((p) => p.kind === "food" || p.kind === "unknown");
  }

  if (!places.length) {
    return {
      ok: false,
      sourceUrl,
      badge,
      places: [],
      page,
      error:
        "Travis read the page but could not find clear place names. Try a public list page or paste the names.",
      costMicrocents: extracted.costMicrocents + fetchCost,
      latencyMs: Date.now() - started,
    };
  }

  return {
    ok: true,
    sourceUrl,
    badge,
    places,
    page,
    costMicrocents: extracted.costMicrocents + fetchCost,
    latencyMs: Date.now() - started,
  };
}
