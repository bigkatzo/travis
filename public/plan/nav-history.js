/**
 * In-app history for Travis trip workspace.
 * pushState/popstate so iOS Safari swipe-back and browser Back step through
 * views, Explore subs, and overlays before leaving the trip.
 */

import { isItemParam } from "/plan/item-links.js";

export const TRIP_SECTIONS = ["explore", "plan", "tab", "votes"];
export const EXPLORE_SUBS = ["flights", "stays", "activities"];

const NAV_TO_SECTION = {
  home: null,
  explore: "explore",
  plan: "plan",
  tab: "tab",
  results: "votes",
};

const SECTION_TO_NAV = {
  explore: "explore",
  plan: "plan",
  tab: "tab",
  votes: "results",
};

/** @type {{ applying: boolean, overlayStack: string[], listeners: Set<Function>, started: boolean }} */
const internal = {
  applying: false,
  overlayStack: [],
  listeners: new Set(),
  started: false,
  reuseNext: false,
};

function sameOriginTop() {
  try {
    if (window.top && window.top !== window && window.top.location.origin === location.origin) {
      return window.top;
    }
  } catch {
    /* cross-origin */
  }
  return window;
}

export function historyWindow() {
  return sameOriginTop();
}

export function workspacePathname() {
  try {
    return historyWindow().location.pathname;
  } catch {
    return location.pathname;
  }
}

export function workspaceSearch() {
  try {
    return historyWindow().location.search || "";
  } catch {
    return location.search || "";
  }
}

/**
 * Resolve the URL base for this trip shell: `/t/<code>` or `/plan`.
 * Prefers the top window when the plan app is embedded.
 */
export function tripShellBase(canonicalizeCode) {
  const path = (workspacePathname() || "/").replace(/\/+$/, "") || "/";
  if (/^\/demo\/madrid(?:\/|$)/.test(path)) return "/demo/madrid";
  const trip = path.match(/^\/t\/([A-Za-z0-9_-]+)/i);
  if (trip?.[1]) {
    const raw = trip[1];
    const code = typeof canonicalizeCode === "function" ? canonicalizeCode(raw) || raw : raw;
    return `/t/${code}`;
  }
  if (path === "/plan" || path === "/plan/index.html" || path.startsWith("/plan/")) {
    // Embed under a parent `/t/<code>` should keep writing parent paths.
    try {
      const topPath = historyWindow().location.pathname.replace(/\/+$/, "") || "/";
      const topTrip = topPath.match(/^\/t\/([A-Za-z0-9_-]+)/i);
      if (topTrip?.[1] && historyWindow() !== window) {
        const raw = topTrip[1];
        const code = typeof canonicalizeCode === "function" ? canonicalizeCode(raw) || raw : raw;
        return `/t/${code}`;
      }
    } catch {
      /* ignore */
    }
    return "/plan";
  }
  return "/plan";
}

export function parseWorkspaceLocation(canonicalizeCode) {
  const path = (workspacePathname() || "/").replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(workspaceSearch());
  let section = null;
  let base = "/plan";

  const trip = path.match(/^\/t\/([A-Za-z0-9_-]+)(?:\/(explore|plan|tab|votes))?$/i);
  if (trip) {
    const raw = trip[1];
    const code = typeof canonicalizeCode === "function" ? canonicalizeCode(raw) || raw : raw;
    base = `/t/${code}`;
    section = trip[2] ? trip[2].toLowerCase() : null;
  } else if (/^\/demo\/madrid(?:\/(explore|plan|tab|votes))?$/i.test(path)) {
    base = "/demo/madrid";
    const d = path.match(/^\/demo\/madrid\/(explore|plan|tab|votes)$/i);
    section = d ? d[1].toLowerCase() : null;
  } else {
    const plan = path.match(/^\/plan(?:\/(explore|plan|tab|votes))?$/i);
    if (plan) {
      base = "/plan";
      section = plan[1] ? plan[1].toLowerCase() : null;
    } else if (path === "/plan/index.html") {
      base = tripShellBase(canonicalizeCode);
      const tab = params.get("tab");
      if (tab === "votes") section = "votes";
      else if (tab && TRIP_SECTIONS.includes(tab)) section = tab;
    }
  }

  let nav = "home";
  if (section && SECTION_TO_NAV[section]) nav = SECTION_TO_NAV[section];
  else {
    const tab = params.get("tab");
    if (tab === "votes") nav = "results";
    else if (tab && ["home", "explore", "plan", "tab", "results"].includes(tab)) nav = tab;
  }

  let exploreTab = params.get("sub") || params.get("explore") || null;
  if (exploreTab === "food") exploreTab = "activities";
  if (!EXPLORE_SUBS.includes(exploreTab)) exploreTab = null;

  return { base, section, nav, exploreTab, params };
}

export function hrefForNav(nav, { exploreTab, canonicalizeCode, keepParams } = {}) {
  const base = tripShellBase(canonicalizeCode);
  const section = NAV_TO_SECTION[nav] ?? null;
  let path = section ? `${base}/${section}` : base;

  const params = new URLSearchParams();
  const src = keepParams || new URLSearchParams(workspaceSearch());
  // Drop legacy tab/explore markers; path + sub own navigation now.
  for (const [k, v] of src.entries()) {
    if (k === "tab" || k === "explore" || k === "sub" || k === "plan" || isItemParam(k)) continue;
    // Embeds keep ?trip= on /plan/index.html only; path-based /t and /plan omit it.
    if (k === "trip" && base !== "/plan/index.html") continue;
    params.set(k, v);
  }
  if (nav === "explore" && exploreTab && EXPLORE_SUBS.includes(exploreTab) && exploreTab !== "flights") {
    params.set("sub", exploreTab);
  } else if (nav === "explore" && exploreTab && EXPLORE_SUBS.includes(exploreTab)) {
    // Always record non-default transitions; flights may omit sub for a clean URL.
  }

  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

function travisState(extra = {}) {
  return {
    travis: {
      v: 1,
      ...extra,
    },
  };
}

export function isApplyingHistory() {
  return internal.applying;
}

export function onHistoryChange(fn) {
  internal.listeners.add(fn);
  return () => internal.listeners.delete(fn);
}

function emit(detail) {
  for (const fn of internal.listeners) {
    try {
      fn(detail);
    } catch {
      /* listener errors must not break popstate */
    }
  }
}

/**
 * Push or replace the workspace URL for the current view.
 * Skips duplicate consecutive entries when the href is unchanged.
 */
export function syncViewHistory({
  nav,
  exploreTab,
  mode = "push",
  canonicalizeCode,
} = {}) {
  if (internal.applying || mode === "none") return;
  const win = historyWindow();
  const href = hrefForNav(nav, { exploreTab, canonicalizeCode });
  const cur = `${win.location.pathname}${win.location.search}`;
  const previous = win.history.state?.travis || {};
  const votesFromOverview = nav === "results" && (
    cur === href || mode === "replace"
      ? previous.nav === "results" && !!previous.votesFromOverview
      : previous.nav === "home"
  );
  const votesHistory = votesFromOverview ? { votesFromOverview: true } : {};
  if (cur === href) {
    // Refresh state on the current entry (e.g. clear overlay marker).
    try {
      win.history.replaceState(
        travisState({ nav, exploreTab: exploreTab || null, overlay: null, ...votesHistory }),
        "",
        href,
      );
    } catch {
      /* ignore */
    }
    return;
  }
  const state = travisState({ nav, exploreTab: exploreTab || null, overlay: null, ...votesHistory });
  try {
    if (mode === "replace") win.history.replaceState(state, "", href);
    else if (takeReuse()) win.history.replaceState(state, "", href);
    else win.history.pushState(state, "", href);
  } catch {
    /* ignore */
  }
}

/** Push a same-URL history entry so Back closes this overlay first. */
export function pushOverlayHistory(overlayId, { nav, exploreTab, canonicalizeCode, href: wantHref, extra } = {}) {
  if (internal.applying || !overlayId) return;
  const win = historyWindow();
  // Keep the visible path; only the history state marks the overlay.
  // Map, Keys and Wallet pass their own trip URL so the entry is addressable.
  const href = wantHref || `${win.location.pathname}${win.location.search}${win.location.hash}`;
  const cur = win.history.state?.travis || {};
  internal.overlayStack.push(overlayId);
  const write = takeReuse() ? "replaceState" : "pushState";
  try {
    win.history[write](
      travisState({
        nav: nav ?? cur.nav ?? null,
        exploreTab: exploreTab ?? cur.exploreTab ?? null,
        overlay: overlayId,
        ...(extra || {}),
        ...(cur.votesFromOverview ? { votesFromOverview: true } : {}),
      }),
      "",
      href,
    );
  } catch {
    internal.overlayStack.pop();
  }
}

/**
 * Close via UI (X / backdrop). If this overlay owns the top history entry,
 * go back so the stack stays tidy; popstate performs the real close.
 * Returns true when history.back() was issued (caller should wait for popstate).
 */
export function dismissOverlayViaHistory(overlayId) {
  if (internal.applying || !overlayId) return false;
  const win = historyWindow();
  const top = internal.overlayStack[internal.overlayStack.length - 1];
  const stateOverlay = win.history.state?.travis?.overlay;
  if (top === overlayId || stateOverlay === overlayId) {
    try {
      win.history.back();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** Drop overlay id from the stack after a real close (UI or popstate). */
export function noteOverlayClosed(overlayId) {
  const idx = internal.overlayStack.lastIndexOf(overlayId);
  if (idx >= 0) internal.overlayStack.splice(idx, 1);
}

export function overlayStackTop() {
  return internal.overlayStack[internal.overlayStack.length - 1] || null;
}

export function installNavHistory() {
  if (internal.started) return;
  internal.started = true;
  const win = historyWindow();

  // Seed the landing entry so Forward works after the first in-app push.
  try {
    const cur = win.history.state?.travis;
    if (!cur) {
      const parsed = parseWorkspaceLocation();
      win.history.replaceState(
        travisState({
          nav: parsed.nav,
          exploreTab: parsed.exploreTab,
          overlay: null,
        }),
        "",
        `${win.location.pathname}${win.location.search}${win.location.hash}`,
      );
    }
  } catch {
    /* ignore */
  }

  win.addEventListener("popstate", (event) => {
    internal.applying = true;
    try {
      const travis = event.state?.travis || null;
      // Keep overlay stack aligned with the restored entry.
      const want = travis?.overlay || null;
      while (internal.overlayStack.length && internal.overlayStack[internal.overlayStack.length - 1] !== want) {
        internal.overlayStack.pop();
      }
      emit({ type: "popstate", travis, event });
    } finally {
      // Defer clearing so sync handlers that run synchronously stay gated.
      queueMicrotask(() => {
        internal.applying = false;
      });
    }
  });
}

/** Current trip-shell URL (top window when embedded). */
function takeReuse() {
  const reuse = internal.reuseNext;
  internal.reuseNext = false;
  return reuse;
}

/**
 * The current entry belongs to a transient menu that is navigating onward.
 * The next push replaces it, so Back from the destination skips the menu and
 * no duplicate entry of the same URL is left behind.
 */
export function reuseCurrentEntryOnNextPush() {
  if (internal.applying) return;
  internal.reuseNext = true;
  setTimeout(() => {
    internal.reuseNext = false;
  }, 1500);
}

export function currentHistoryHref() {
  const win = historyWindow();
  return `${win.location.pathname}${win.location.search}${win.location.hash}`;
}

export function currentOverlayId() {
  try {
    return historyWindow().history.state?.travis?.overlay || null;
  } catch {
    return null;
  }
}

/**
 * The current entry is a transient overlay that is navigating onward (menu item).
 * Drop the overlay marker in place so Back from the destination skips the menu.
 */
export function clearOverlayMarker(overlayId) {
  if (internal.applying) return false;
  const win = historyWindow();
  const cur = win.history.state?.travis;
  if (!cur || cur.overlay !== overlayId) return false;
  noteOverlayClosed(overlayId);
  try {
    win.history.replaceState({ ...win.history.state, travis: { ...cur, overlay: null } }, "", currentHistoryHref());
    return true;
  } catch {
    return false;
  }
}

/** Rewrite the current entry's URL in place (e.g. a direct companion load becomes the trip). */
export function replaceCurrentHref(href, overlayId = null) {
  const win = historyWindow();
  const cur = win.history.state?.travis || {};
  try {
    win.history.replaceState(
      travisState({ ...cur, overlay: overlayId }),
      "",
      href,
    );
  } catch {
    /* ignore */
  }
}
