import { NextResponse, type NextRequest } from "next/server";
import { isValidShareCodeFormat } from "@/lib/share-code";

/**
 * Humans: rewrite `/t/<code>` and `/t/<code>/(explore|plan|tab|votes)` → plan workspace
 * (URL bar stays on the `/t/...` path). Crawlers: App Router for generateMetadata / OG.
 * Invalid codes or unknown sections fall through to App Router → branded not-found.
 */
const BOT_UA =
  /bot|crawl|slurp|spider|facebookexternalhit|linkedinbot|twitterbot|whatsapp|telegram|discordbot|preview|embedly|quora|pinterest|redditbot|skypeuripreview|vkshare|w3c_validator|applebot|googlebot|bingbot|yandex|baidu|duckduckbot|chatgpt|gptbot|claude|anthropic|perplexity/i;

const TRIP_SECTIONS = new Set(["explore", "plan", "tab", "votes"]);

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(
    /^\/t\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?\/?$/,
  );
  if (!match) return NextResponse.next();

  const code = match[1];
  const section = match[2] || null;

  // Special App Router files under `/t/[code]/…` (OG image, etc.).
  if (section && !TRIP_SECTIONS.has(section)) {
    return NextResponse.next();
  }

  if (!isValidShareCodeFormat(code)) {
    return NextResponse.next();
  }

  const ua = request.headers.get("user-agent") || "";
  if (BOT_UA.test(ua)) {
    // Bots: serve the invite App Router page (strip section for metadata).
    if (section) {
      const url = request.nextUrl.clone();
      url.pathname = `/t/${code}`;
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = "/plan/index.html";
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/t/:code", "/t/:code/:section"],
};
