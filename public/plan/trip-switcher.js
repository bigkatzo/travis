/**
 * Trip Switcher — quiet Madrid ⌄ control + minimal sheet/popover.
 * Reads trips from travis_demo_v2; navigates to canonical `/t/<shareCode>` workspaces.
 */
import { openJoinCodeModal } from "/plan/join-code.js";

const DEMO_V2_KEY = "travis_demo_v2";
/** Single canonical Madrid plan id — aliases collapsed so the switcher never lists 2 Madrids. */
const MADRID_CANONICAL_ID = "rafa-maia-madrid-2027";
const MADRID_SHARE_CODE = "mad-9k4x7p2q";
const ACTIVE_PLAN_IDS = new Set([
  MADRID_CANONICAL_ID,
  "trip_demo_madrid",
  "madrid-2027",
  "mad-9k4x7p2q",
]);

function canonicalizeShareCodeLocal(raw) {
  const key = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  if (!key) return "";
  if (key === "madr27" || key === "mad9k4x7p2q") return MADRID_SHARE_CODE;
  const dashed = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  const m = dashed.match(
    /^([23456789abcdefghjkmnpqrstuvwxyz]{3})-([23456789abcdefghjkmnpqrstuvwxyz]{8})$/,
  );
  if (m) return `${m[1]}-${m[2]}`;
  if (/^[a-z0-9]+-[a-z0-9]+$/.test(dashed)) return dashed;
  if (key.length === 11) return `${key.slice(0, 3)}-${key.slice(3)}`;
  return key;
}

function workspaceHrefForTrip(t) {
  if (!t) return "/demo/madrid";
  if (ACTIVE_PLAN_IDS.has(t.id) || isMadridStoreTrip(t)) {
    return "/demo/madrid";
  }
  const code = t.shareCode ? canonicalizeShareCodeLocal(t.shareCode) : "";
  if (code) return `/t/${code}`;
  return `/app/trips/${encodeURIComponent(t.id)}`;
}

function resolveActiveTripId() {
  try {
    if (typeof window !== "undefined" && window.__TRAVIS_ACTIVE_TRIP_ID) {
      return String(window.__TRAVIS_ACTIVE_TRIP_ID);
    }
    const q = new URLSearchParams(location.search).get("trip");
    if (q) {
      if (ACTIVE_PLAN_IDS.has(q) || ACTIVE_PLAN_IDS.has(String(q).toLowerCase())) {
        return MADRID_CANONICAL_ID;
      }
      return q;
    }
  } catch {}
  return MADRID_CANONICAL_ID;
}

function navigateTop(href) {
  try {
    if (typeof window.__travisLeaveTrip === "function") window.__travisLeaveTrip();
    else window.__travisTripLoading?.leave();
  } catch {}
  try {
    const target = window.top || window;
    target.location.href = href;
  } catch {
    window.location.href = href;
  }
}

function isMadridStoreTrip(t) {
  if (!t || !t.id) return false;
  if (ACTIVE_PLAN_IDS.has(t.id)) return true;
  if (/madrid/i.test(t.destination || "") && /rafa|maia|wedding/i.test(t.name || "")) return true;
  if (t.shareCode && /mad-?9k4x7p2q|madr27/i.test(String(t.shareCode))) return true;
  return false;
}

/** Dedupe travis_demo_v2 so only one Madrid row survives under the canonical id. */
function dedupeMadridInDemoStore() {
  try {
    const raw = localStorage.getItem(DEMO_V2_KEY);
    if (!raw) return;
    const demo = JSON.parse(raw);
    if (!demo || !Array.isArray(demo.trips)) return;
    const madrid = demo.trips.filter(isMadridStoreTrip);
    if (madrid.length <= 1 && madrid[0]?.id === MADRID_CANONICAL_ID) return;
    if (!madrid.length) return;
    const keeper = madrid.find((t) => t.id === MADRID_CANONICAL_ID) || madrid[0];
    const others = demo.trips.filter((t) => !isMadridStoreTrip(t));
    demo.trips = [...others, { ...keeper, id: MADRID_CANONICAL_ID, shareCode: keeper.shareCode || "mad-9k4x7p2q" }];
    const remap = (rows) =>
      (rows || []).map((r) =>
        r && ACTIVE_PLAN_IDS.has(r.tripId) ? { ...r, tripId: MADRID_CANONICAL_ID } : r,
      );
    demo.members = remap(demo.members);
    demo.invites = remap(demo.invites);
    demo.options = remap(demo.options);
    demo.votes = remap(demo.votes);
    demo.notes = remap(demo.notes);
    demo.expenses = remap(demo.expenses);
    demo.settlements = remap(demo.settlements);
    demo.missions = remap(demo.missions);
    demo.assistantMessages = remap(demo.assistantMessages);
    demo.activity = remap(demo.activity);
    localStorage.setItem(DEMO_V2_KEY, JSON.stringify(demo));
  } catch {}
}
dedupeMadridInDemoStore();

const CHEVRON = `<svg class="trip-sw-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const CHECK = `<svg class="trip-sw-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>`;
const PLUS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
const KEY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11.5 11.5 7-7M16 5h3v3"/></svg>`;
const GRID = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`;

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatRange(startDate, endDate, fallback) {
  if (!startDate || !endDate) return fallback || "";
  try {
    const fmt = (iso) => {
      const [y, m, d] = iso.split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
    };
    return `${fmt(startDate)} – ${fmt(endDate)}`;
  } catch {
    return fallback || "";
  }
}

function shortLabel(trip) {
  if (trip.shortName) return trip.shortName;
  const dest = String(trip.destination || trip.location || trip.city || trip.name || "Trip");
  return dest.split(",")[0].trim() || "Trip";
}

function madridCover(trip) {
  if (trip?.liveSlug) return trip?.coverUrl || trip?.coverImageUrl || null;
  return (
    trip?.splash?.poster ||
    trip?.coverImageUrl ||
    "/plan/splash/madrid-group.jpg"
  );
}

function readStoreTrips() {
  try {
    const raw = localStorage.getItem(DEMO_V2_KEY);
    if (!raw) return [];
    const demo = JSON.parse(raw);
    if (!demo || !Array.isArray(demo.trips)) return [];
    return demo.trips.filter((t) => t && t.id && t.status !== "archived");
  } catch {
    return [];
  }
}

function buildTripList(activeTrip) {
  const activeId = resolveActiveTripId();
  const madridActive =
    activeId === MADRID_CANONICAL_ID || ACTIVE_PLAN_IDS.has(activeId);

  if (activeTrip?.liveSlug) {
    const href = `/t/${activeTrip.liveSlug}`;
    const current = {
      id: activeTrip.liveSlug,
      shortName: activeTrip.location || activeTrip.name || "Trip",
      title: activeTrip.name || "Trip",
      dates: activeTrip.dateLabel || "Dates TBD",
      cover: activeTrip.coverUrl || null,
      color: "#19C76B",
      plan: true,
      active: true,
      href,
    };
    const others = readStoreTrips()
      .filter((t) => !ACTIVE_PLAN_IDS.has(t.id) && !isMadridStoreTrip(t))
      .filter((t) => t.id !== activeTrip.liveSlug && t.shareCode !== activeTrip.liveSlug)
      .map((t) => ({
        id: t.id,
        shortName: shortLabel(t),
        title: t.name || shortLabel(t),
        dates: formatRange(t.startDate, t.endDate, "Dates TBD"),
        cover: t.coverImageUrl && !String(t.coverImageUrl).includes("og-image") ? t.coverImageUrl : null,
        color: "#65B8F5",
        plan: false,
        active: false,
        href: workspaceHrefForTrip(t),
      }));
    return [current, ...others];
  }

  const madrid = {
    id: MADRID_CANONICAL_ID,
    shortName: activeTrip.location || activeTrip.city || "Madrid",
    title: activeTrip.name || "Rafa & Maia · Madrid",
    dates: activeTrip.dateLabel || "May 2027",
    cover: madridCover(activeTrip),
    color: "#19C76B",
    plan: true,
    active: madridActive,
    href: "/demo/madrid",
  };

  const seen = new Set([MADRID_CANONICAL_ID, ...ACTIVE_PLAN_IDS]);
  const others = [];

  for (const t of readStoreTrips()) {
    if (seen.has(t.id) || isMadridStoreTrip(t)) continue;
    seen.add(t.id);
    others.push({
      id: t.id,
      shortName: shortLabel(t),
      title: t.name || shortLabel(t),
      dates: formatRange(t.startDate, t.endDate, "Dates TBD"),
      cover: t.coverImageUrl && !String(t.coverImageUrl).includes("og-image")
        ? t.coverImageUrl
        : null,
      color: "#65B8F5",
      plan: false,
      active: t.id === activeId,
      href: workspaceHrefForTrip(t),
    });
  }

  return [madrid, ...others];
}

function thumbHtml(trip) {
  if (trip.cover) {
    return `<span class="trip-sw-thumb"><img src="${esc(trip.cover)}" alt="" loading="lazy" /></span>`;
  }
  return `<span class="trip-sw-thumb trip-sw-thumb-tone" style="--trip-sw-tone:${esc(trip.color || "#19C76B")}"><img src="/brand/mascot/expressions/idle.svg" width="28" height="28" alt="" /></span>`;
}

function panelHtml(trips) {
  const rows = trips
    .map((t) => {
      const check = t.active ? `<span class="trip-sw-check-wrap" aria-hidden="true">${CHECK}</span>` : "";
      return `<button type="button" class="trip-sw-row${t.active ? " is-active" : ""}" data-trip-id="${esc(t.id)}" data-trip-plan="${t.plan ? "1" : "0"}" ${t.href ? `data-trip-href="${esc(t.href)}"` : ""} aria-current="${t.active ? "true" : "false"}">
        ${thumbHtml(t)}
        <span class="trip-sw-row-text">
          <span class="trip-sw-row-title">${esc(t.title)}</span>
          <span class="trip-sw-row-dates">${esc(t.dates)}</span>
        </span>
        ${check}
      </button>`;
    })
    .join("");

  return `
    <div class="sheet-grab trip-sw-grab" aria-hidden="true"></div>
    <div class="trip-sw-list" role="listbox" aria-label="Your trips">${rows}</div>
    <div class="trip-sw-actions">
      <a class="trip-sw-action" href="/app/create?new=1" target="_top">${PLUS}<span>New trip</span></a>
      <button type="button" class="trip-sw-action" data-trip-sw-join>${KEY}<span>Join with code</span></button>
      <a class="trip-sw-action" href="/app" target="_top">${GRID}<span>All trips</span></a>
    </div>`;
}

export function createTripSwitcherController(activeTrip, opts = {}) {
  let closing = false;
  let trips = buildTripList(activeTrip);
  let anchorEl = null;
  const onSelectActive =
    typeof opts?.onSelectActive === "function" ? opts.onSelectActive : null;

  function displayedTrip() {
    const current = trips.find((t) => t.active);
    if (current) return current;
    const id = resolveActiveTripId();
    if (id !== MADRID_CANONICAL_ID && !ACTIVE_PLAN_IDS.has(id)) {
      return { shortName: activeTrip?.name && activeTrip.name !== "Your trip" ? (activeTrip.location || activeTrip.name) : "Trip", cover: activeTrip?.coverUrl || null };
    }
    return trips[0] || { shortName: "Madrid" };
  }

  function shortName() {
    return shortLabel(displayedTrip());
  }

  function syncDocumentTitle(label) {
    const name = String(label || shortName() || "Trip").trim() || "Trip";
    try {
      document.title = `${name} · Travis`;
    } catch {}
  }

  function syncTriggers() {
    const label = shortName();
    document.querySelectorAll("[data-trip-sw-label]").forEach((el) => {
      el.textContent = label;
    });
    document.querySelectorAll("[data-trip-sw-trigger]").forEach((el) => {
      el.setAttribute("aria-label", label);
      el.setAttribute("title", label);
    });
    syncDocumentTitle(label);
    const railThumb = document.getElementById("tripSwRailThumb");
    const active = displayedTrip();
    if (railThumb && active) {
      if (active.cover) {
        railThumb.innerHTML = `<img src="${esc(active.cover)}" alt="" />`;
        railThumb.classList.remove("is-travis");
      } else {
        railThumb.innerHTML = `<img src="/brand/mascot/expressions/idle.svg" alt="" />`;
        railThumb.classList.add("is-travis");
      }
    }
  }

  function isDesktop() {
    return window.matchMedia("(min-width: 1024px)").matches;
  }

  function positionPopover() {
    const panel = document.getElementById("tripSwPanel");
    const bd = document.getElementById("tripSwBackdrop");
    if (!panel || !bd || !isDesktop()) {
      if (panel) {
        panel.style.top = "";
        panel.style.left = "";
        panel.style.right = "";
        panel.style.bottom = "";
        panel.style.width = "";
        panel.style.maxHeight = "";
      }
      return;
    }
    const anchor = anchorEl || document.getElementById("tripSwRailBtn");
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const width = 320;
    const left = Math.min(
      Math.max(12, r.left),
      window.innerWidth - width - 12,
    );
    const top = Math.min(r.bottom + 10, window.innerHeight - 24);
    panel.style.width = `${width}px`;
    panel.style.left = `${left}px`;
    panel.style.top = `${Math.max(12, top)}px`;
    panel.style.right = "auto";
    panel.style.bottom = "auto";
    panel.style.maxHeight = `${Math.max(240, window.innerHeight - top - 16)}px`;
  }

  function render() {
    trips = buildTripList(activeTrip);
    const panel = document.getElementById("tripSwPanel");
    if (panel) panel.innerHTML = panelHtml(trips);
    syncTriggers();
    bindPanel();
  }

  function bindPanel() {
    const panel = document.getElementById("tripSwPanel");
    if (!panel) return;
    panel.querySelectorAll("[data-trip-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const href = btn.getAttribute("data-trip-href");
        const isActive =
          btn.getAttribute("aria-current") === "true" ||
          btn.classList.contains("is-active");
        // Already on this trip: close the switcher and jump to Summary
        // (same destination as the header Travis mark — scroll to top).
        // Run after close finishes so overlay scroll-lock restore cannot
        // re-apply the pre-sheet scrollY on top of Summary.
        if (isActive) {
          close(() => {
            if (onSelectActive) onSelectActive();
          });
          return;
        }
        if (href) {
          const tripId = btn.getAttribute("data-trip-id");
          const next = trips.find((t) => t.id === tripId);
          if (next?.shortName) syncDocumentTitle(next.shortName);
          // Different trip → canonical workspace URL (lands on Summary).
          navigateTop(href);
          return;
        }
        close();
      });
    });
    panel.querySelectorAll("[data-trip-sw-join]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Close switcher first so join modal is never nested.
        close();
        window.setTimeout(() => openJoinCodeModal(), 180);
      });
    });
  }

  function open(fromEl) {
    const bd = document.getElementById("tripSwBackdrop");
    const panel = document.getElementById("tripSwPanel");
    if (!bd || !panel || closing) return;
    anchorEl = fromEl || null;
    render();
    bd.classList.remove("hidden");
    bd.setAttribute("aria-hidden", "false");
    bd.classList.toggle("is-desktop-pop", isDesktop());
    document.querySelectorAll("[data-trip-sw-trigger]").forEach((el) => {
      el.setAttribute("aria-expanded", "true");
    });
    positionPopover();
    const M = window.Motion;
    const anim = M?.animate;
    if (!M || !anim) return;
    if (isDesktop()) {
      anim(bd, { backgroundColor: ["rgba(0,0,0,0)", "rgba(0,0,0,0.28)"] }, { duration: 0.18 });
      anim(panel, { opacity: [0, 1], y: [-6, 0], scale: [0.98, 1] }, { duration: 0.2, ease: [0.22, 1, 0.36, 1] });
    } else {
      anim(bd, { backgroundColor: ["rgba(0,0,0,0)", "rgba(0,0,0,0.45)"] }, { duration: 0.22 });
      anim(panel, { y: ["100%", "0%"] }, { duration: 0.28, ease: [0.22, 1, 0.36, 1] });
    }
  }

  function close(after) {
    const bd = document.getElementById("tripSwBackdrop");
    const panel = document.getElementById("tripSwPanel");
    if (!bd || bd.classList.contains("hidden") || closing) {
      if (typeof after === "function") after();
      return;
    }
    const done = () => {
      closing = false;
      bd.classList.add("hidden");
      bd.setAttribute("aria-hidden", "true");
      bd.classList.remove("is-desktop-pop");
      if (panel) {
        panel.style.transform = "";
        panel.style.opacity = "";
        panel.style.top = "";
        panel.style.left = "";
        panel.style.right = "";
        panel.style.bottom = "";
        panel.style.width = "";
        panel.style.maxHeight = "";
      }
      document.querySelectorAll("[data-trip-sw-trigger]").forEach((el) => {
        el.setAttribute("aria-expanded", "false");
      });
      anchorEl = null;
      if (typeof after === "function") {
        // Two frames past unlock so restored scrollY settles before Summary scroll.
        requestAnimationFrame(() => requestAnimationFrame(after));
      }
    };
    const M = window.Motion;
    const anim = M?.animate;
    if (!M || !anim) return done();
    closing = true;
    anim(bd, { backgroundColor: "rgba(0,0,0,0)" }, { duration: 0.2 });
    const a = isDesktop()
      ? anim(panel, { opacity: 0, y: -4, scale: 0.98 }, { duration: 0.16 })
      : anim(panel, { y: "100%" }, { duration: 0.22, ease: [0.4, 0, 1, 1] });
    if (a?.finished) a.finished.then(done).catch(done);
    else done();
  }

  function isOpen() {
    const bd = document.getElementById("tripSwBackdrop");
    return !!(bd && !bd.classList.contains("hidden"));
  }

  function enableDrag() {
    const panel = document.getElementById("tripSwPanel");
    const bd = document.getElementById("tripSwBackdrop");
    if (!panel || !bd) return;
    let startY = null;
    let dy = 0;
    let lastY = 0;
    let lastT = 0;
    let vy = 0;
    const setY = (y) => {
      panel.style.transform = y ? `translateY(${y}px)` : "";
      const p = Math.min(1, Math.max(0, y / Math.max(240, panel.offsetHeight)));
      bd.style.backgroundColor = `rgba(0,0,0,${(0.45 * (1 - p)).toFixed(3)})`;
    };
    panel.addEventListener(
      "touchstart",
      (e) => {
        if (isDesktop() || closing) return;
        const onGrab = e.target.closest(".sheet-grab, .trip-sw-grab");
        if (panel.scrollTop > 0 && !onGrab) {
          startY = null;
          return;
        }
        startY = e.touches[0].clientY;
        lastY = startY;
        lastT = e.timeStamp;
        vy = 0;
        dy = 0;
      },
      { passive: true },
    );
    panel.addEventListener(
      "touchmove",
      (e) => {
        if (startY == null) return;
        dy = Math.max(0, e.touches[0].clientY - startY);
        const t = e.timeStamp;
        vy = (e.touches[0].clientY - lastY) / Math.max(1, t - lastT);
        lastY = e.touches[0].clientY;
        lastT = t;
        setY(dy);
        if (dy > 8 && e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
    panel.addEventListener("touchend", () => {
      if (startY == null) return;
      startY = null;
      if (dy > 100 || vy > 0.65) close();
      else {
        setY(0);
        bd.style.backgroundColor = "";
      }
      dy = 0;
    });
  }

  function triggerHtml({ rail = false } = {}) {
    if (rail) {
      return `<button type="button" class="trip-sw-rail" id="tripSwRailBtn" data-trip-sw-trigger aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(shortName())}" title="${esc(shortName())}">
        <span class="trip-sw-rail-thumb is-travis" id="tripSwRailThumb"><img src="/brand/mascot/expressions/idle.svg" alt="" /></span>
        <span class="trip-sw-rail-meta">
          <span class="trip-sw-rail-name" data-trip-sw-label>${esc(shortName())}</span>
          ${CHEVRON}
        </span>
      </button>`;
    }
    return `<button type="button" class="trip-sw-pill" id="tripSwPill" data-trip-sw-trigger aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(shortName())}">
      <span data-trip-sw-label>${esc(shortName())}</span>
      ${CHEVRON}
    </button>`;
  }

  return {
    open,
    close,
    isOpen,
    enableDrag,
    syncTriggers,
    render,
    shortName,
    triggerHtml,
    CHEVRON,
  };
}
