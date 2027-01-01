import { DEMO_TRIP_CONTEXT, parseTripContext, tripContextFromSearch, tripHomePath } from "./trip-nav";

export const MAP_ENTRY_KEY = "travis_map_entry";
export const MAP_HISTORY_KEY = "travisMapPrevious";

/** Resolve the trip from the current map URL, then from its embedding trip page. */
export function currentMapTrip(knownTrip: string | null = null): string | null {
  const own = tripForMapLocation(window.location.href, window.location.origin);
  if (own) return own;
  try {
    let parent: Window = window;
    while (parent !== parent.parent) {
      parent = parent.parent;
      const host = parent as Window & {
        __travisTripNavigation?: { context: () => string | null };
      };
      const trip = parseTripContext(host.__travisTripNavigation?.context()) ||
        tripForMapLocation(parent.location.href, window.location.origin);
      if (trip) return trip;
    }
  } catch {
    /* Cross-origin parent. */
  }
  const known = parseTripContext(knownTrip);
  if (known) return known;
  // A bare map page displays the Madrid demo.
  if (window.location.pathname.replace(/\/+$/, "") === "/map") return DEMO_TRIP_CONTEXT;
  return null;
}

export function tripForMapLocation(raw: string, origin: string): string | null {
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return null;
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const match = path.match(/^\/t\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if (match) return tripContextFromSearch(url.search) || parseTripContext(match[1]);
    if (path === "/demo" || path === "/demo/madrid" || path.startsWith("/demo/madrid/")) return DEMO_TRIP_CONTEXT;
    return tripContextFromSearch(url.search);
  } catch {
    return null;
  }
}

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

export type MapBackTarget = { steps: number; url: string };

export function previousMapTarget(trip: string | null): MapBackTarget {
  const fallback = { steps: 0, url: mapBackFallback(trip) };
  const origin = window.location.origin;
  try {
    const nav = (window as Window & { navigation?: Nav }).navigation;
    if (nav?.currentEntry) {
      const entries = nav.entries();
      const previous: Array<string | null> = [];
      for (let i = nav.currentEntry.index - 1; i >= 0; i--) previous.push(entries[i]?.url ?? null);
      const steps = mapBackSteps(previous, trip, origin);
      if (steps) return { steps, url: new URL(previous[steps - 1]!, origin).href };
      // The navigation entries describe the actual history. Do not guess another step.
      if (previous.length) return fallback;
    }
    const saved = window.history.state?.[MAP_HISTORY_KEY];
    const candidates = [
      typeof saved === "string" ? saved : null,
      window.document.referrer || null,
    ];
    for (const previous of candidates) {
      if (!previous) continue;
      const steps = mapBackSteps([previous], trip, origin);
      if (steps) {
        // Follow the saved screen directly when the referrer is not the immediately previous history entry.
        return {
          steps: previous === saved && window.history.length > 1 ? steps : 0,
          url: new URL(previous, origin).href,
        };
      }
    }
  } catch {
    /* Use the trip overview. */
  }
  return fallback;
}

export function previousMapNavigation(trip: string | null): number {
  return previousMapTarget(trip).steps;
}
