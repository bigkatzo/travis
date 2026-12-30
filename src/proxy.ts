import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { isValidShareCodeFormat } from "@/lib/share-code";
import { resolveShareLink, TRIP_NOT_FOUND_PATH } from "@/lib/trips/resolve-share";
import { findTripByShareCode } from "@/lib/trips/share-lookup";

/**
 * Madrid demo: humans rewrite `/t/<code>` and `/t/<code>/(explore|plan|tab|votes)`
 * to the plan workspace (URL bar stays on the `/t/...` path).
 * Other codes are checked against Postgres here so missing trips get a real
 * HTTP 404 before the page shell streams. Found trips render in App Router.
 * Crawlers: App Router for generateMetadata / OG.
 */
const BOT_UA =
  /bot|crawl|slurp|spider|facebookexternalhit|linkedinbot|twitterbot|whatsapp|telegram|discordbot|preview|embedly|quora|pinterest|redditbot|skypeuripreview|vkshare|w3c_validator|applebot|googlebot|bingbot|yandex|baidu|duckduckbot|chatgpt|gptbot|claude|anthropic|perplexity/i;

const TRIP_SECTIONS = new Set(["explore", "plan", "tab", "votes"]);

function tripNotFound(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = TRIP_NOT_FOUND_PATH;
  url.search = "";
  return NextResponse.rewrite(url, { status: 404 });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(
    /^\/t\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?\/?$/,
  );
  if (!match) {
    const odd = pathname.match(/^\/t\/([^/]+)(?:\/([^/]+))?\/?$/);
    if (odd && (!odd[2] || TRIP_SECTIONS.has(odd[2])) && getDb()) {
      return tripNotFound(request);
    }
    return NextResponse.next();
  }

  const code = match[1];
  const section = match[2] || null;

  // Special App Router files under `/t/[code]/…` (OG image, etc.).
  if (section && !TRIP_SECTIONS.has(section)) {
    return NextResponse.next();
  }

  const db = getDb();
  // Without Postgres, local demo-store trips keep their previous behavior.
  if (!db && !isValidShareCodeFormat(code)) {
    const local = await resolveShareLink(code, async () => null);
    if (local.kind !== "madrid_demo") return NextResponse.next();
  }

  let resolution;
  try {
    resolution = db
      ? await resolveShareLink(code, (raw) => findTripByShareCode(db, raw))
      : await resolveShareLink(code, async (raw) => ({ slug: raw }));
  } catch (error) {
    console.error("[travis/proxy/trip]", error);
    return NextResponse.next();
  }

  if (resolution.kind === "not_found") return tripNotFound(request);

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

  if (resolution.kind === "trip" && db) {
    return NextResponse.next();
  }

  if (resolution.kind === "madrid_demo") {
    const demo = request.nextUrl.clone();
    demo.pathname = section ? `/demo/madrid/${section}` : "/demo/madrid";
    return NextResponse.redirect(demo);
  }

  const url = request.nextUrl.clone();
  url.pathname = "/plan/index.html";
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/t/:code", "/t/:code/:section"],
};
