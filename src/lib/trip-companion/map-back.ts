import { DEMO_TRIP_CONTEXT, parseTripContext, tripContextFromSearch, tripHomePath } from "./trip-nav";

export const MAP_ENTRY_KEY = "travis_map_entry";
export const MAP_HISTORY_KEY = "travisMapPrevious";

export function mapBackFallback(trip: string | null): string {
  return trip ? tripHomePath(trip) : "/app";
}

export function tripForMapBackUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return null;
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path === "/demo" || path === "/demo/madrid" || path.startsWith("/demo/madrid/")) {
      return DEMO_TRIP_CONTEXT;
    }
    const trip = path.match(/^\/t\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if (trip) return parseTripContext(trip[1]);
    if (["/map", "/keys", "/wallet", "/terms", "/privacy", "/plan", "/plan/index.html"].includes(path) || path.startsWith("/plan/")) {
      return tripContextFromSearch(url.search);
    }
    return null;
  } catch {
    return null;
  }
}

/** Steps back to the previous screen in this trip, or 0 to use the fallback. */
export function mapBackSteps(previousUrls: Array<string | null | undefined>, trip: string | null, origin: string): number {
  if (!trip) return 0;
  for (let i = 0; i < previousUrls.length; i++) {
    const previous = previousUrls[i];
    if (tripForMapBackUrl(previous, origin) !== trip) return 0;
    if (!/(^|\/)map$/.test(new URL(previous!, origin).pathname.replace(/\/+$/, ""))) return i + 1;
  }
  return 0;
}

type NavEntry = { url: string | null; index: number };
type Nav = { currentEntry: NavEntry | null; entries: () => NavEntry[] };

export function previousMapNavigation(trip: string | null): number {
  const nav = (window as Window & { navigation?: Nav }).navigation;
  if (nav?.currentEntry) {
    const entries = nav.entries();
    const previous: Array<string | null> = [];
    for (let i = nav.currentEntry.index - 1; i >= 0; i--) previous.push(entries[i]?.url ?? null);
    return mapBackSteps(previous, trip, window.location.origin);
  }
  let previous: string | null = null;
  try {
    const saved = window.history.state?.[MAP_HISTORY_KEY];
    if (typeof saved === "string") previous = saved;
    else if (window.document.referrer) previous = window.document.referrer;
  } catch {
    /* Use the fallback. */
  }
  if (window.history.length <= 1) return 0;
  const steps = mapBackSteps([previous], trip, window.location.origin);
  return steps;
}
