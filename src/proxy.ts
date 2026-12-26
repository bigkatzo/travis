import { NextResponse, type NextRequest } from "next/server";

/**
 * Humans: rewrite `/t/<code>` → plan workspace (URL bar stays `/t/<code>`).
 * Crawlers: App Router page for generateMetadata / opengraph-image.
 */
const BOT_UA =
  /bot|crawl|slurp|spider|facebookexternalhit|linkedinbot|twitterbot|whatsapp|telegram|discordbot|preview|embedly|quora|pinterest|redditbot|skypeuripreview|vkshare|w3c_validator|applebot|googlebot|bingbot|yandex|baidu|duckduckbot|chatgpt|gptbot|claude|anthropic|perplexity/i;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(/^\/t\/([A-Za-z0-9_-]+)\/?$/);
  if (!match) return NextResponse.next();

  const ua = request.headers.get("user-agent") || "";
  if (BOT_UA.test(ua)) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = "/plan/index.html";
  return NextResponse.rewrite(url);
}

export const config = {
  // Single segment only — does not match `/t/:code/opengraph-image`.
  matcher: ["/t/:code"],
};
