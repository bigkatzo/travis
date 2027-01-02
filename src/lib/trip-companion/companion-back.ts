import { currentMapTrip, tripForMapBackUrl as mappedTrip } from "./map-back";
import { DEMO_TRIP_CONTEXT, parseTripContext, tripHomePath } from "./trip-nav";

export const COMPANION_ENTRY_KEY = "travis_companion_entry";
export const COMPANION_HISTORY_KEY = "travisCompanionPrevious";
export const COMPANION_FROM_KEY = "travisCompanionFrom";
export const COMPANION_RETURN_KEY = "travis_companion_return";

function tripForMapBackUrl(raw: string | null | undefined, origin: string): string | null {
  const mapped = mappedTrip(raw, origin);
  if (mapped || !raw) return mapped;
  try {
    const url = new URL(raw, origin);
    const path = url.pathname.replace(/\/+$/, "");
    if (url.origin === origin && (path === "/wallet" || path === "/keys") && !url.searchParams.has("trip")) {
      return DEMO_TRIP_CONTEXT;
    }
  } catch {
    // Leave invalid URLs unresolved.
  }
  return null;
}

type Previous = { url: string | null; steps: number };

function sameTrip(a: string | null, b: string | null): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

function companion(raw: string, origin: string): boolean {
  return /^(?:(?:\/t\/[^/]+|\/demo\/madrid)?\/(map|keys|wallet))$/.test(
    new URL(raw, origin).pathname.replace(/\/+$/, ""),
  );
}

/** Return to the nearest trip screen, skipping intermediate companion pages. */
export function companionBackSteps(previous: Array<string | null | undefined>, trip: string | null, origin: string): number {
  if (!trip) return 0;
  for (let i = 0; i < previous.length; i++) {
    const url = previous[i];
    if (!url || !sameTrip(tripForMapBackUrl(url, origin), trip)) return 0;
    if (!companion(url, origin)) return i + 1;
  }
  return 0;
}

function companionCurrentTrip(known: string | null): string | null {
  const path = window.location.pathname.replace(/\/+$/, "");
  const own = tripForMapBackUrl(window.location.href, window.location.origin);
  if (own) return own;
  return currentMapTrip(known) || (path === "/keys" || path === "/wallet" ? parseTripContext(known) || DEMO_TRIP_CONTEXT : null);
}

const FROM_APP_KEY = "travisCompanionFromApp";

function appTripsUrl(raw: unknown, origin: string): string | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const url = new URL(raw, origin);
    return url.origin === origin && url.pathname.replace(/\/+$/, "") === "/app"
      ? url.pathname + url.search + url.hash
      : null;
  } catch {
    return null;
  }
}

function checkedPrevious(raw: unknown, trip: string | null): Previous | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Previous;
  if (typeof p.url !== "string" || !Number.isInteger(p.steps) || p.steps < 1) return null;
  return companionBackSteps([p.url], trip, window.location.origin) === 1 ? p : null;
}

export function rememberCompanionEntry() {
  try {
    const raw = sessionStorage.getItem(COMPANION_ENTRY_KEY);
    if (!raw) return;
    sessionStorage.removeItem(COMPANION_ENTRY_KEY);
    const entry = JSON.parse(raw) as {
      from?: string; to?: string; time?: number; prior?: unknown; mapPrior?: unknown; fromApp?: unknown;
    };
    if (typeof entry.from !== "string" || typeof entry.to !== "string" || typeof entry.time !== "number") return;
    if (Date.now() - entry.time > 30000) return;
    const origin = window.location.origin;
    const trip = companionCurrentTrip(null);
    if (!sameTrip(tripForMapBackUrl(entry.to, origin), trip)) return;
    let previous: Previous = { url: null, steps: 0 };
    if (companionBackSteps([entry.from], trip, origin)) {
      previous = { url: entry.from, steps: 1 };
    } else if (sameTrip(tripForMapBackUrl(entry.from, origin), trip) && companion(entry.from, origin)) {
      const prior = checkedPrevious(entry.prior, trip);
      if (prior) previous = { url: prior.url, steps: prior.steps + 1 };
      else if (typeof entry.mapPrior === "string" && companionBackSteps([entry.mapPrior], trip, origin)) {
        previous = { url: entry.mapPrior, steps: 2 };
      }
    }
    const fromPath = new URL(entry.from, origin).pathname.replace(/\/+$/, "");
    const currentPath = window.location.pathname.replace(/\/+$/, "");
    const immediate =
      sameTrip(tripForMapBackUrl(entry.from, origin), trip) &&
      companion(entry.from, origin) &&
      fromPath.split("/").pop() !== currentPath.split("/").pop()
        ? entry.from
        : null;
    let fromApp: { url: string; steps: number; back: boolean } | null = null;
    const directApp = appTripsUrl(entry.from, origin);
    if (directApp) {
      fromApp = { url: directApp, steps: 1, back: true };
    } else if (immediate && entry.fromApp && typeof entry.fromApp === "object") {
      const priorApp = entry.fromApp as { url?: unknown; steps?: unknown; back?: unknown };
      const url = appTripsUrl(priorApp.url, origin);
      if (url && typeof priorApp.steps === "number" && Number.isInteger(priorApp.steps) && priorApp.steps > 0) {
        fromApp = { url, steps: priorApp.steps + 1, back: priorApp.back === true };
      }
    }
    window.history.replaceState({
      ...window.history.state,
      [COMPANION_HISTORY_KEY]: previous,
      [COMPANION_FROM_KEY]: immediate,
      [FROM_APP_KEY]: fromApp,
    }, "");
  } catch {
    /* The trip overview remains available. */
  }
}

export function markCompanionReturn(trip: string) {
  try {
    sessionStorage.setItem(COMPANION_RETURN_KEY, JSON.stringify({ trip, time: Date.now() }));
  } catch {
    /* Navigation still works when storage is disabled. */
  }
}

export function returnFromCompanion(known: string | null) {
  const trip = companionCurrentTrip(known);
  if (!trip) return;
  const origin = window.location.origin;
  let target: Previous = { url: tripHomePath(trip), steps: 0 };
  try {
    const nav = (window as Window & {
      navigation?: {
        currentEntry: { index: number } | null;
        entries: () => Array<{ url: string | null }>;
      };
    }).navigation;
    let decided = false;
    if (nav?.currentEntry) {
      const entries = nav.entries();
      const previous: Array<string | null> = [];
      for (let i = nav.currentEntry.index - 1; i >= 0; i--) previous.push(entries[i]?.url ?? null);
      if (previous.length) {
        decided = true;
        const steps = companionBackSteps(previous, trip, origin);
        if (steps) target = { url: previous[steps - 1]!, steps };
      }
    }
    if (!decided) {
      const saved = checkedPrevious(window.history.state?.[COMPANION_HISTORY_KEY], trip);
      if (saved && window.history.length > 1) target = saved;
      else if (!window.history.state?.[COMPANION_HISTORY_KEY]) {
        const referrer = document.referrer;
        if (companionBackSteps([referrer], trip, origin)) target = { url: referrer, steps: 0 };
      }
    }
  } catch {
    /* Use the trip overview. */
  }
  let top: Window = window;
  try {
    if (window.top && window.top.location.origin === origin) top = window.top;
  } catch {
    /* Cross-origin parent. */
  }
  try {
    let immediate: string | null = null;
    let steps = 0;
    const nav = (window as Window & {
      navigation?: {
        currentEntry: { index: number } | null;
        entries: () => Array<{ url: string | null }>;
      };
    }).navigation;
    if (nav?.currentEntry && nav.currentEntry.index > 0) {
      immediate = nav.entries()[nav.currentEntry.index - 1]?.url ?? null;
      steps = 1;
    } else {
      const saved = window.history.state?.[COMPANION_FROM_KEY];
      if (typeof saved === "string") {
        immediate = saved;
        steps = window.history.length > 1 ? 1 : 0;
      }
    }
    if (
      immediate &&
      sameTrip(tripForMapBackUrl(immediate, origin), trip) &&
      companion(immediate, origin) &&
      new URL(immediate, origin).pathname.replace(/\/+$/, "").split("/").pop() !==
        window.location.pathname.replace(/\/+$/, "").split("/").pop()
    ) {
      if (steps && top === window) window.history.go(-steps);
      else top.location.replace(immediate);
      return;
    }
  } catch {
    /* Use the previously resolved trip destination. */
  }
  try {
    if (!target.steps) {
      const saved = window.history.state?.[FROM_APP_KEY];
      const url = appTripsUrl(saved?.url, origin);
      if (url) {
        if (saved.back && Number.isInteger(saved.steps) && saved.steps > 0 && saved.steps < window.history.length && top === window) {
          window.history.go(-saved.steps);
        } else {
          top.location.replace(url);
        }
        return;
      }
      if (!window.history.state?.[COMPANION_HISTORY_KEY]) {
        const referrerApp = appTripsUrl(document.referrer, origin);
        if (referrerApp) {
          top.location.replace(referrerApp);
          return;
        }
      }
    }
  } catch {
    /* Use the trip overview. */
  }
  markCompanionReturn(trip);
  if (target.steps && top === window) window.history.go(-target.steps);
  else top.location.replace(target.url || tripHomePath(trip));
}

type CompanionHost = {
  frame: HTMLIFrameElement;
  close: () => void;
  navigate: (url: string) => boolean;
};

export function returnWithinCompanionOverlay(): boolean {
  try {
    const trip = companionCurrentTrip(null);
    const nav = (window as Window & {
      navigation?: {
        currentEntry: { index: number } | null;
        entries: () => Array<{ url: string | null }>;
      };
    }).navigation;
    let previous: unknown = window.history.state?.[COMPANION_FROM_KEY];
    if (nav?.currentEntry) {
      previous = nav.currentEntry.index > 0 ? nav.entries()[nav.currentEntry.index - 1]?.url : null;
    }
    if (
      typeof previous === "string" &&
      sameTrip(tripForMapBackUrl(previous, window.location.origin), trip) &&
      /\/(keys|wallet)\/?$/.test(new URL(previous, window.location.origin).pathname)
    ) {
      window.history.back();
      return true;
    }
  } catch {
    /* Close the overlay and return to the trip. */
  }
  return false;
}

export function companionOverlayHost(): CompanionHost | null {
  try {
    const host = (window.parent as Window & { __travisCompanionOverlay?: CompanionHost }).__travisCompanionOverlay;
    if (window.parent !== window && host && host.frame === window.frameElement) return host;
  } catch {
    /* Cross-origin parent. */
  }
  return null;
}
