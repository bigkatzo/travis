import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { isValidShareCodeFormat } from "@/lib/share-code";
import { isMadridDemoCode, resolveShareLink, TRIP_NOT_FOUND_PATH } from "@/lib/trips/resolve-share";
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

  // Case variants of the trip and demo roots go to the lowercase canonical path.
  const cased = pathname.match(/^\/(t|demo)(\/.*)?$/i);
  if (cased && cased[1] !== cased[1].toLowerCase()) {
    const url = request.nextUrl.clone();
    url.pathname = "/" + cased[1].toLowerCase() + (cased[2] || "");
    return NextResponse.redirect(url, 308);
  }
  const demoCase = pathname.match(/^\/demo\/([^/]+)(\/.*)?$/);
  if (demoCase && demoCase[1] !== demoCase[1].toLowerCase() && demoCase[1].toLowerCase() === "madrid") {
    const url = request.nextUrl.clone();
    url.pathname = "/demo/madrid" + (demoCase[2] || "");
    return NextResponse.redirect(url, 308);
  }

  // Madrid demo companion screens live under /demo/madrid.
  const madridCompanion = pathname.match(/^\/t\/([A-Za-z0-9_-]+)\/(map|keys|wallet|chat)\/?$/);
  if (madridCompanion && isMadridDemoCode(madridCompanion[1])) {
    const url = request.nextUrl.clone();
    url.pathname = "/demo/madrid/" + madridCompanion[2];
    return NextResponse.redirect(url, 308);
  }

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
  matcher: ["/t/:code", "/t/:code/:section", "/T/:path*", "/demo/:path*", "/Demo/:path*"],
};
