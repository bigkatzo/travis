export const DEMO_TRIP_CONTEXT = "rafa-maia-madrid-2027";

export type TripSubpage = "/map" | "/keys" | "/wallet" | "/terms" | "/privacy";
export type TripNavEntry =
  | "home" | "explore" | "plan" | "tab" | "votes" | "map" | "keys" | "wallet"
  | "trips" | "invite" | "settings" | "help" | "terms" | "privacy";

const DEMO = /^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/i;

export function parseTripContext(raw: string | null | undefined): string | null {
  const value = (raw || "").trim();
  if (!value || value.length > 100) return null;
  if (DEMO.test(value)) return DEMO_TRIP_CONTEXT;
  return /^[A-Za-z0-9_-]+$/.test(value) ? value : null;
}

export function tripContextFromSearch(search: string): string | null {
  return parseTripContext(new URLSearchParams(search).get("trip"));
}

export function tripHomePath(trip: string): string {
  return trip === DEMO_TRIP_CONTEXT ? "/demo/madrid" : "/t/" + encodeURIComponent(trip);
}

const COMPANION_SUBPAGES = new Set<TripSubpage>(["/map", "/keys", "/wallet"]);

/** Map, Keys and Wallet live under their trip: /t/<code>/map or /demo/madrid/map. */
export function tripSubpagePath(path: TripSubpage, trip: string | null): string {
  if (!trip) return COMPANION_SUBPAGES.has(path) ? "/demo/madrid" + path : path;
  if (COMPANION_SUBPAGES.has(path)) return tripHomePath(trip) + path;
  return path + "?trip=" + encodeURIComponent(trip);
}

/** True for /map, /t/<code>/map and /demo/madrid/map (same for keys and wallet). */
export function isCompanionPath(pathname: string | null | undefined, page: "map" | "keys" | "wallet"): boolean {
  const path = (pathname || "").replace(/\/+$/, "");
  return path === "/" + page || path.endsWith("/" + page);
}

export function tripNavPath(trip: string, entry: TripNavEntry): string {
  const base = tripHomePath(trip);
  switch (entry) {
    case "home": return base;
    case "explore":
    case "plan":
    case "tab":
    case "votes": return base + "/" + entry;
    case "map": return tripSubpagePath("/map", trip);
    case "keys": return tripSubpagePath("/keys", trip);
    case "wallet": return tripSubpagePath("/wallet", trip);
    case "terms": return tripSubpagePath("/terms", trip);
    case "privacy": return tripSubpagePath("/privacy", trip);
    case "trips": return "/app";
    case "invite":
    case "settings":
    case "help": return base + "?tripMenu=" + entry;
  }
}
