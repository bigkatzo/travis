/**
 * Extract Travis trip codes / /t/<slug> links from WhatsApp text.
 * Zero long em dashes.
 */

import { canonicalizeShareCode } from "@/lib/share-code";

/** Match travis.run/t/<slug>, localhost/t/<slug>, or bare slug like mad-9k4x7p2q. */
const LINK_RE =
  /(?:https?:\/\/)?(?:(?:www\.)?travis\.run|localhost(?::\d+)?|[a-z0-9.-]+\.vercel\.app)\/t\/([a-z0-9]+(?:-[a-z0-9]+)?)/i;

const BARE_SLUG_RE = /\b([a-z]{2,5}-[a-z0-9]{6,12})\b/i;

export type ExtractedTripLink = {
  slug: string;
  /** How the slug was found. */
  source: "url" | "bare_code";
};

/**
 * Pull a trip slug from a message that links or pastes a trip code.
 */
export function extractTripSlugFromText(text: string): ExtractedTripLink | null {
  const raw = String(text || "").trim();
  if (!raw) return null;

  const link = raw.match(LINK_RE);
  if (link?.[1]) {
    const slug = canonicalizeShareCode(link[1]) || link[1].toLowerCase();
    return { slug, source: "url" };
  }

  // Explicit "trip code mad-9k4x7p2q" / "link mad-…" / bare code alone.
  const bare = raw.match(BARE_SLUG_RE);
  if (bare?.[1]) {
    const slug = canonicalizeShareCode(bare[1]) || bare[1].toLowerCase();
    return { slug, source: "bare_code" };
  }

  return null;
}

/** Build absolute trip URL. */
export function tripUrl(origin: string, slug: string, query?: string): string {
  const base = origin.replace(/\/$/, "");
  const q = query ? (query.startsWith("?") ? query : `?${query}`) : "";
  return `${base}/t/${slug}${q}`;
}

export function votesUrl(origin: string, slug: string): string {
  return tripUrl(origin, slug, "tab=votes");
}
