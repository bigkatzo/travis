window.__travisAppArrived = true;
var FLIGHT_MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
import { PROFILES, DATE_WINDOWS, FLIGHTS as BASE_FLIGHTS, STAYS as BASE_STAYS, PACKAGES, DEMO_EXPENSES, VENUE, ATTRACTIONS, RECOMMENDATIONS, COUPLE_ROUTES, EXPLORE_ACTIVITIES, WEDDING_EVENTS, TRIP_DAYS, ACTIVITY_SLOTS, TRIP, PHOTOS } from "/plan/data.js";
import {
  loadGuideImports,
  saveGuideImports,
  isGuideImportIntent,
  detectGuideTarget,
  scanGuideInput,
  extractUrls,
  suggestBadgeFromSource,
  guideBadgeForItem,
  isGuideSourced,
} from "/plan/guide-import.js";
import { selectDateView, stayMatchesDateView, calendarDayState } from "/plan/trip-dates.js";
import { computeFlightBadges } from "/plan/flight-badges.js";
import { isGenericInterest, cleanTripLabel, tripSourceLabel, tripTheme, liveActivityCategory, themeCategoryOrder, LIVE_ACTIVITY_SECTIONS, STAY_TYPE_LABELS } from "/plan/trip-categories.js";
/** Mutable catalogs: Madrid demo keeps BASE_*; live Postgres trips replace these. */
let FLIGHTS = BASE_FLIGHTS.slice();
/** Live stay catalog: seed stays + guide imports (mutated via syncGuideStays). */
let STAYS = BASE_STAYS.slice();
/** Live Explore payload from GET /api/trips/[slug] (null for Madrid demo). */
let LIVE_EXPLORE = null;
import {
  CURRENCY_CATALOG,
  MAX_CURRENCY_OPTIONS,
  POPULAR_CURRENCIES,
  smartDefaultCurrencies,
  currencyButtonHtml,
  detectLocalCurrency,
  currencyForTripDestination,
} from "/plan/currencies.js";
import {
  loadCalendarStore,
  saveCalendarStore,
  entriesForDate,
  findEntryBySource,
  findEntryById,
  entriesAtSlot,
  findSlotDuplicate,
  catalogItems,
  resolveCatalogItem,
  computeAdaptiveDays,
  dayRole,
  shiftIso,
  normalizeIsoDate,
  parseLooseDate,
  uniqueSortedIsos,
  defaultScheduleSlot,
  nextId,
  timeRangeLabel,
  scheduleBadgeLabel,
  dayMeta,
  hourOptions,
  DEFAULT_DURATION_MIN,
  entryStartsInHour,
  isHourCovered,
  entryHourSpan,
  minutesToTime,
  timelineHourLabel,
  isExtendedTimelineHour,
  resolveDayTimelineWindow,
  crossesMidnight,
  endTimeFor,
  durationMinutesBetween,
  parseDurationToMinutes,
  normalizeClockLabel,
  parseTimeToMinutes,
} from "/plan/calendar.js";
import {
  getBodyScrollLockCount,
  installOverlayScrollLockObserver,
  isScrollLockRestoring,
  positionLockedBodyOn,
} from "/plan/scroll-lock.js";
import { installPullToRefresh } from "/plan/pull-to-refresh.js";
import {
  liveProfilesFromMembers,
  buildExploreIdMap,
  liveVotesToUi,
  ledgerEntriesToTabExpenses,
  tabExpenseToLedgerBody,
  tabVoidLedgerBody,
  createVisiblePoller,
  buildLiveSplashConfig,
  needsLiveCover,
  splashConfigLeaksMadridDemo,
} from "/plan/live-trip.js";
import { createShareTripController } from "/plan/share.js";
import { createTripSwitcherController } from "/plan/trip-switcher.js";
import { closeJoinCodeModal, isJoinCodeOpen } from "/plan/join-code.js";
import {
  travisSelectHtml,
  mountAllTravisSelects,
  closeAllTravisSelects,
  destroyTravisSelectsIn,
} from "/plan/travis-select.js";
import {
  majorToMinor,
  minorToMajor,
  computeExpenseShares as computeExpenseSharesPure,
  convertMinor,
  convertSharesToBase,
  simplifyDebts,
  computeBalances,
} from "/plan/tab-math.js";
import {
  clearOverlayMarker,
  currentHistoryHref,
  currentOverlayId,
  dismissOverlayViaHistory,
  historyWindow,
  replaceCurrentHref,
  reuseCurrentEntryOnNextPush,
  installNavHistory,
  isApplyingHistory,
  noteOverlayClosed,
  onHistoryChange,
  parseWorkspaceLocation,
  pushOverlayHistory,
  syncViewHistory,
  tripShellBase,
  workspacePathname,
} from "/plan/nav-history.js";
import { parseItemLink, parseItemValue, isItemParam, itemValue } from "/plan/item-links.js";

const initialItemLink = (() => {
  try { return parseItemLink(historyWindow().location.search) || parseItemLink(location.search); }
  catch { return null; }
})();

/* ------------------------------------------------------------------
   Motion libraries (vendored in /vendor so the static deploy is self-contained)
   - Motion 15 (motiondivision/motion): springs for picker, tabs, sheets, presses
   - anime.js 5 (juliangarnier/anime): SVG stroke drawing for vote confirmation
   - Ola (franciscop/ola): smooth number interpolation for prices / currency
------------------------------------------------------------------- */

/* ------------------------------------------------------------------
   Lightweight session image decode cache
   Keeps a small Map of decoded Image() handles so iOS Safari does not
   flash/re-decode when scrolling back or switching Summary ↔ Explore.
------------------------------------------------------------------- */
const DECODED_IMAGE_CACHE = new Map();
const DECODED_IMAGE_CACHE_MAX = 48;

function warmImageDecode(url) {
  const src = String(url || "").trim();
  if (!src) return null;
  if (DECODED_IMAGE_CACHE.has(src)) {
    // Refresh LRU order
    const hit = DECODED_IMAGE_CACHE.get(src);
    DECODED_IMAGE_CACHE.delete(src);
    DECODED_IMAGE_CACHE.set(src, hit);
    return hit;
  }
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  if (typeof img.decode === "function") img.decode().catch(() => {});
  DECODED_IMAGE_CACHE.set(src, img);
  while (DECODED_IMAGE_CACHE.size > DECODED_IMAGE_CACHE_MAX) {
    const oldest = DECODED_IMAGE_CACHE.keys().next().value;
    DECODED_IMAGE_CACHE.delete(oldest);
  }
  return img;
}

function warmPlanImageUrls(urls) {
  for (const u of urls || []) warmImageDecode(u);
}

function collectWarmImageUrlsFromDom(root = document) {
  const urls = [];
  root.querySelectorAll(
    ".home-hero-img, .home-pick-img, .home-person-av img, .pick-card-photo, .card-photo-wrap img, .gal-slide img, .rank-thumb img, .f-logo, .mpc img",
  ).forEach((el) => {
    const s = el.getAttribute("src");
    if (s) urls.push(s);
  });
  return urls;
}

function warmVisiblePlanImages() {
  const urls = new Set(collectWarmImageUrlsFromDom());
  // Trip mood photos reused across Summary / Explore / Votes — same URL strings hit HTTP + decode cache.
  try {
    if (typeof PHOTOS === "object" && PHOTOS && !usesLiveTripData()) {
      for (const k of ["granVia", "plazaMayor", "sol", "palacio", "retiro", "alcala", "malasana", "centro", "dining"]) {
        if (PHOTOS[k]) urls.add(PHOTOS[k]);
      }
    }
    if (Array.isArray(STAYS)) {
      for (const st of STAYS.slice(0, 8)) {
        if (st?.photo) urls.add(st.photo);
        if (st?.photos?.[0]) urls.add(st.photos[0]);
      }
    }
  } catch {}
  warmPlanImageUrls(urls);
}

/* ================= Plan: calendar, activities, map, picks ================= */
const GUIDE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/></svg>';
const RING_SVG = '<svg viewBox="0 0 24 24" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="14" r="6"/><path d="m9 4 3 4 3-4"/></svg>';
const WEDDING_BADGE = '<span class="pick-badge wedding on-photo">' + RING_SVG + 'Group pick</span>';
const WEDDING_BADGE_INLINE = '<span class="pick-badge wedding">' + RING_SVG + 'Group pick</span>';

function isOfficial(item) { return isGuideSourced(item); }
function guidePickBadge(label) {
  return '<span class="pick-badge guide">' + GUIDE_SVG + esc(label || "From guide") + "</span>";
}
function linStars(n) {
  if (!n) return "";
  const label = n === 3 ? "worth the flight" : n === 2 ? "worth a detour" : "worth a stop";
  return '<span class="lin-stars" title="Lin Stars: ' + n + ' · ' + label + '" aria-label="' + n + ' Lin Stars, ' + label + '">' + "★".repeat(n) + '<span class="off">' + "★".repeat(3 - n) + "</span></span>";
}
const linLabel = n => n === 3 ? "worth the flight" : n === 2 ? "worth a detour" : n === 1 ? "worth a stop" : "";
const findPick = id => RECOMMENDATIONS.find(r => r.id === id) || COUPLE_ROUTES.find(r => r.id === id) || null;
const pickName = it => it ? (it.name || it.title) : "";

function formatRangeChipLabel(arrive, depart, nights) {
  const a = normalizeIsoDate(arrive);
  const b = normalizeIsoDate(depart);
  if (!a || !b) return "Custom dates";
  const aDay = Number(a.slice(8, 10));
  const bDay = Number(b.slice(8, 10));
  const aMon = monthLabel(a);
  const bMon = monthLabel(b);
  const n = nights != null ? nights : nightsBetweenIso(a, b);
  const range =
    aMon === bMon
      ? `${aDay} – ${bDay} ${aMon}`
      : `${aDay} ${aMon} – ${bDay} ${bMon}`;
  if (!n) return range;
  return `${range} · ${n} night${n === 1 ? "" : "s"}`;
}

function customDateWindow() {
  const arrive = normalizeIsoDate(state.customArrive);
  const depart = normalizeIsoDate(state.customDepart);
  if (!arrive || !depart) return null;
  const a = arrive <= depart ? arrive : depart;
  const b = arrive <= depart ? depart : arrive;
  const nights = nightsBetweenIso(a, b);
  return {
    key: "custom",
    label: formatRangeChipLabel(a, b, nights),
    nights: nights || 1,
    arrive: a,
    depart: b,
    custom: true,
  };
}

function selectedWindow() {
  if (state.dates === "custom") {
    return customDateWindow() || DATE_WINDOWS[0];
  }
  return DATE_WINDOWS.find(w => w.key === state.dates) || DATE_WINDOWS[0];
}

function hasActiveDateFilter() {
  return state.dates !== "all";
}

/**
 * Single source of truth for Explore date context across Flights, Stays, and Activities.
 * Always returns a safe nights count (≥1) so stay math never yields NaN.
 */
function liveDefaultNights() {
  const trip = LIVE_EXPLORE?.trip;
  const matrix = trip?.metadata?.plan?.dates?.matrix || [];
  const anchor = matrix.find(d => d.isAnchor) || matrix[0];
  const actual = trip?.startDate && trip?.endDate ? nightsBetweenIso(trip.startDate, trip.endDate) : 0;
  if (actual > 0) return actual;
  if (anchor) {
    const n = Number(anchor.nights) || nightsBetweenIso(anchor.depart, anchor.return);
    if (n > 0) return n;
  }
  const win = (DATE_WINDOWS || []).find(d => d.key === "all" && Number(d.nights) > 0);
  return win?.nights || (STAYS || []).find(s => Number(s.nights) > 0)?.nights || 1;
}
function exploreDateWindow() {
  const fallbackNights = live.enabled ? liveDefaultNights() : 7;
  if (state.dates === "custom") {
    const custom = customDateWindow();
    if (custom) {
      return {
        key: "custom",
        all: false,
        custom: true,
        arrive: custom.arrive,
        depart: custom.depart,
        nights: Math.max(1, Number(custom.nights) || 1),
        label: custom.label,
      };
    }
    return { key: "all", all: true, custom: false, arrive: null, depart: null, nights: fallbackNights, label: "All dates" };
  }
  if (!state.dates || state.dates === "all") {
    return { key: "all", all: true, custom: false, arrive: null, depart: null, nights: fallbackNights, label: "All dates" };
  }
  const w = DATE_WINDOWS.find(d => d.key === state.dates);
  if (!w || w.key === "all" || !w.arrive || !w.depart) {
    return { key: "all", all: true, custom: false, arrive: null, depart: null, nights: fallbackNights, label: "All dates" };
  }
  const nights = Math.max(1, (live.enabled ? nightsBetweenIso(w.arrive, w.depart) : 0) || Number(w.nights) || nightsBetweenIso(w.arrive, w.depart) || fallbackNights);
  return {
    key: w.key,
    all: false,
    custom: false,
    arrive: w.arrive,
    depart: w.depart,
    nights,
    label: w.label,
  };
}

function formatStayWindowShort(w = exploreDateWindow()) {
  if (w.all || !w.arrive || !w.depart) {
    return `${w.nights} night${w.nights === 1 ? "" : "s"}`;
  }
  const aDay = Number(w.arrive.slice(8, 10));
  const bDay = Number(w.depart.slice(8, 10));
  const aMon = monthLabel(w.arrive);
  const bMon = monthLabel(w.depart);
  const range = aMon === bMon ? `${aDay} → ${bDay} ${aMon}` : `${aDay} ${aMon} → ${bDay} ${bMon}`;
  return `${range} · ${w.nights} night${w.nights === 1 ? "" : "s"}`;
}

function safePerPerson(totalUsd, nights = null) {
  if (totalUsd == null || !Number.isFinite(Number(totalUsd))) return null;
  const liveMeta = usesLiveTripData() ? LIVE_EXPLORE?.trip?.metadata : null;
  const plannedPeople = Number(liveMeta?.plan?.party?.travelers || liveMeta?.travelerCount || 0);
  const people = Math.max(1, groupSize(), Number.isFinite(plannedPeople) ? plannedPeople : 0);
  const pp = Number(totalUsd) / people;
  if (!Number.isFinite(pp)) return null;
  if (nights != null) {
    const n = Math.max(1, Number(nights) || 1);
    const ppn = pp / n;
    return Number.isFinite(ppn) ? { pp, ppn, nights: n } : { pp, ppn: null, nights: n };
  }
  return { pp, ppn: null, nights: null };
}

function datesFlexNoteHtml(message, resetId) {
  return `<div class="dates-flex-note" id="${esc(resetId)}"><span>${message}</span><button type="button" data-reset-explore-dates>Show all dates</button></div>`;
}

function wireDatesFlexNote(root) {
  root?.querySelectorAll("[data-reset-explore-dates]").forEach(btn => {
    btn.addEventListener("click", () => clearExploreDateFilter());
  });
}

function activityDateIso(item) {
  return normalizeIsoDate(item?.date) || null;
}

function isoInExploreWindow(iso, w = exploreDateWindow()) {
  if (!iso || w.all || !w.arrive || !w.depart) return true;
  return iso >= w.arrive && iso <= w.depart;
}

/** Partition Explore activities by the shared date window. Flexible (undated) always stay visible. */
function partitionActivitiesByDates(items) {
  const list = Array.isArray(items) ? items : [];
  const w = exploreDateWindow();
  if (w.all) {
    return { inWindow: list, flexible: [], outside: [], visible: list, window: w };
  }
  const inWindow = [];
  const flexible = [];
  const outside = [];
  for (const item of list) {
    const d = activityDateIso(item);
    if (!d) flexible.push(item);
    else if (isoInExploreWindow(d, w)) inWindow.push(item);
    else outside.push(item);
  }
  return { inWindow, flexible, outside, visible: [...inWindow, ...flexible], window: w };
}

/** Rank demo flight windows against a custom arrive/depart for flexible matching. */
function scoreWindowOverlap(window, arrive, depart) {
  if (!window?.arrive || !window?.depart) return -1;
  if (window.arrive === arrive && window.depart === depart) return 1000;
  const overlapStart = window.arrive > arrive ? window.arrive : arrive;
  const overlapEnd = window.depart < depart ? window.depart : depart;
  if (overlapStart > overlapEnd) {
    // No overlap — prefer closest by nights + midpoint distance
    const wN = nightsBetweenIso(window.arrive, window.depart);
    const cN = nightsBetweenIso(arrive, depart);
    const midW = new Date(window.arrive + "T12:00:00Z").getTime() + (wN * 86400000) / 2;
    const midC = new Date(arrive + "T12:00:00Z").getTime() + (cN * 86400000) / 2;
    const dayDist = Math.abs(midW - midC) / 86400000;
    return Math.max(0, 40 - dayDist * 4 - Math.abs(wN - cN) * 3);
  }
  const overlapNights = nightsBetweenIso(overlapStart, overlapEnd);
  const customNights = Math.max(1, nightsBetweenIso(arrive, depart));
  return 200 + (overlapNights / customNights) * 80 - Math.abs(nightsBetweenIso(window.arrive, window.depart) - customNights);
}

/** Locked or leading flight outbound/return as ISO arrive/depart. */
function flightTripRange() {
  const lead = leadingCalendarFlight();
  if (!lead?.flight) return null;
  const d = typeof flightDatesIso === "function" ? flightDatesIso(lead.flight) : null;
  if (!d?.out || !d?.ret) return null;
  const arrive = d.out <= d.ret ? d.out : d.ret;
  const depart = d.out <= d.ret ? d.ret : d.out;
  return { arrive, depart, flight: lead.flight, locked: Boolean(lead.locked) };
}

function windowTripRange() {
  const w = selectedWindow();
  if (!w.arrive) {
    const dates = TRIP_DAYS.map(d => d.date);
    return { arrive: dates[0], depart: dates[dates.length - 1], all: true };
  }
  return { arrive: w.arrive, depart: w.depart, all: false };
}

/**
 * Core trip window for Plan calendar.
 * Priority: manual Plan override → locked/leading flight → Explore date window.
 */
function tripRange() {
  const manualArrive = normalizeIsoDate(state.planArrive);
  const manualDepart = normalizeIsoDate(state.planDepart);
  if (state.planDatesManual && manualArrive && manualDepart) {
    const arrive = manualArrive <= manualDepart ? manualArrive : manualDepart;
    const depart = manualArrive <= manualDepart ? manualDepart : manualArrive;
    return { arrive, depart, all: false, source: "manual" };
  }

  const liveTrip = LIVE_EXPLORE?.trip;
  if (liveTrip?.startDate && liveTrip?.endDate) {
    return { arrive: liveTrip.startDate, depart: liveTrip.endDate, all: false, source: "trip" };
  }

  const flt = flightTripRange();
  if (flt) {
    return { arrive: flt.arrive, depart: flt.depart, all: false, source: "flight" };
  }

  const w = windowTripRange();
  return { ...w, source: "window" };
}

function flightDatesMismatch() {
  const flt = flightTripRange();
  if (!flt) return null;
  const range = tripRange();
  if (range.arrive === flt.arrive && range.depart === flt.depart) return null;
  return flt;
}

function nightsBetweenIso(arrive, depart) {
  const a = normalizeIsoDate(arrive);
  const b = normalizeIsoDate(depart);
  if (!a || !b) return 0;
  const start = new Date(a + "T12:00:00Z");
  const end = new Date(b + "T12:00:00Z");
  return Math.max(0, Math.round((end - start) / 86400000));
}

function gapLabelBetween(prevIso, nextIso) {
  const gap = nightsBetweenIso(prevIso, nextIso) - 1;
  if (gap <= 0) return "";
  if (gap === 1) return "1 day later";
  if (gap === 7) return "1 week later";
  if (gap % 7 === 0) return (gap / 7) + " weeks later";
  return gap + " days later";
}

function setPlanTripRange(arrive, depart, { manual = true, silent } = {}) {
  const a = normalizeIsoDate(arrive);
  const b = normalizeIsoDate(depart);
  if (!a || !b) {
    if (!silent) showToast("Pick valid dates");
    return false;
  }
  state.planArrive = a <= b ? a : b;
  state.planDepart = a <= b ? b : a;
  state.planDatesManual = !!manual;
  saveUiState();
  if (!silent) showToast("Trip dates updated", "check");
  renderAll();
  return true;
}

function syncPlanDatesToFlight() {
  const flt = flightTripRange();
  if (!flt) {
    showToast("No flight dates to sync");
    return false;
  }
  state.planArrive = flt.arrive;
  state.planDepart = flt.depart;
  state.planDatesManual = false;
  saveUiState();
  showToast("Synced to flight dates", "check");
  renderAll();
  return true;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthLabel(iso) {
  const m = Number(String(iso).slice(5, 7));
  return MONTH_SHORT[m - 1] || "";
}

/* ---------- Calendar (adaptive day-by-day + hourly, Activity ↔ Calendar sync) ---------- */
function persistCalendar() {
  saveCalendarStore({
    entries: state.calEntries || [],
    customActivities: state.customActivities || [],
    extraDates: state.extraDates || [],
    seedMarks: state.calSeedMarks || [],
  });
}

const DEMO_DINNER_POLL_MARK = "sat-dinner-poll-v1";
const DEMO_DINNER_SLOT = { date: "2027-05-29", start: "20:30", durationMin: 90 };

function ensureDemoDinnerPollSeed() {
  if (live.enabled || embeddedLiveSlug()) return;
  const marks = new Set(state.calSeedMarks || []);
  if (marks.has(DEMO_DINNER_POLL_MARK)) return;

  const seedA = {
    id: "cal-seed-sat-dinner-senor",
    date: DEMO_DINNER_SLOT.date,
    start: DEMO_DINNER_SLOT.start,
    durationMin: DEMO_DINNER_SLOT.durationMin,
    title: "El Señor Martín",
    place: "Salesas",
    notes: "Seafood, cooked simply.",
    category: "food",
    sourceId: "rec-mr-el-senor-martin",
    locked: false,
  };
  const seedB = {
    id: "cal-seed-sat-dinner-charrua",
    date: DEMO_DINNER_SLOT.date,
    start: DEMO_DINNER_SLOT.start,
    durationMin: DEMO_DINNER_SLOT.durationMin,
    title: "Charrúa",
    place: "Salesas",
    notes: "Uruguayan, and all about the grill.",
    category: "food",
    sourceId: "rec-mr-charrua",
    locked: false,
  };

  // One-time demo polish: place both dinners in the free Saturday evening slot.
  const dropIds = new Set([seedA.id, seedB.id, seedA.sourceId, seedB.sourceId]);
  const list = (state.calEntries || []).filter(e =>
    e && !dropIds.has(e.id) && !dropIds.has(e.sourceId)
  );
  list.push(seedA, seedB);
  state.calEntries = list;
  state.calSeedMarks = [...marks, DEMO_DINNER_POLL_MARK];
  persistCalendar();
}

function hydrateCalendar() {
  const store = loadCalendarStore();
  state.calEntries = store.entries;
  state.customActivities = store.customActivities;
  state.extraDates = store.extraDates || [];
  state.calSeedMarks = store.seedMarks || [];
  if (!state.calDay) state.calDay = null;
  ensureDemoDinnerPollSeed();
}

function leadingCalendarFlight() {
  // Prefer captain/auto lock, else honest rankOptions lead (ties → no single leader).
  const locks = state.locks || (typeof loadLocks === "function" ? loadLocks() : {});
  for (const f of FLIGHTS) {
    if (locks[f.id]) return { flight: f, locked: true };
  }
  const cands = FLIGHTS.map(f => ({ id: f.id, f, priceUsd: f.ppUsd, t: getTally(f.id) }));
  const pick = typeof rankOptions === "function" ? rankOptions(cands) : null;
  if (pick?.status === "lead" && pick.leaders[0]) {
    const win = pick.leaders[0];
    autoLockUncontested(win.id, win.t);
    return { flight: win.f, locked: getItemLock(win.id) };
  }
  return null; // tie or empty — don't silently pick cheapest
}

function leadingCalendarStay() {
  const locks = state.locks || (typeof loadLocks === "function" ? loadLocks() : {});
  const nights = typeof getSelectedNights === "function" ? getSelectedNights() : 7;
  for (const s of STAYS) {
    if (locks[s.id]) return { stay: s, locked: true };
  }
  const cands = STAYS.map(s => {
    const tot = getStayCostForNights(s, nights);
    return { id: s.id, s, priceUsd: tot != null ? tot / groupSize() : null, t: getTally(s.id) };
  });
  const pick = typeof rankOptions === "function" ? rankOptions(cands) : null;
  if (pick?.status === "lead" && pick.leaders[0]) {
    const win = pick.leaders[0];
    autoLockUncontested(win.id, win.t);
    return { stay: win.s, locked: getItemLock(win.id) };
  }
  return null;
}

function travelAnchorEntries() {
  const { arrive, depart } = tripRange();
  const out = [];
  const leadFlt = leadingCalendarFlight();
  if (leadFlt?.flight) {
    const f = leadFlt.flight;
    const dates = typeof flightDatesIso === "function" ? flightDatesIso(f) : null;
    const outDate = (cityItinerary().length && customFlightLegs(f)?.[0]?.date) || dates?.out || arrive;
    const customLegs = customFlightLegs(f);
    const retDate = customLegs ? null : dates?.ret || depart;
    const outStart = normalizeClockLabel(f.outDep, "10:00");
    const retStart = normalizeClockLabel(f.retDep, "18:00");
    const outDur = parseDurationToMinutes(f.outDur, 180);
    const retDur = parseDurationToMinutes(f.retDur, 180);
    const tag = leadFlt.locked ? "Locked" : "Top vote";
    const fltLocked = Boolean(leadFlt.locked);
    if (outDate) {
      const outEnd = f.outArr ? normalizeClockLabel(f.outArr, endTimeFor({ start: outStart, durationMin: outDur })) : endTimeFor({ start: outStart, durationMin: outDur });
      const outDuration = f.outArr ? durationMinutesBetween(outStart, outEnd, outDur) : outDur;
      out.push({
        id: "sys-flight-out-" + f.id,
        date: outDate,
        start: outStart,
        end: outEnd,
        durationMin: outDuration,
        title: (customLegs ? customLegs[0].plain || customLegs[0].label : "Outbound") + " · " + (f.airline || "Flight"),
        place: customLegs ? `${customLegs[0].from} → ${customLegs[0].to}` : `${activeFlightRoute().origin} → ${activeFlightRoute().dest}`,
        notes: [f.outDep && f.outArr ? f.outDep + "-" + f.outArr : "", tag].filter(Boolean).join(" · "),
        category: "travel",
        sourceId: "sys-flight-out-" + f.id,
        locked: fltLocked,
        kind: "flight-out",
      });
    }
    for (const [i, l] of (customLegs || []).slice(1).entries()) {
      if (!l.date) continue;
      const start = normalizeClockLabel(l.dep, "10:00");
      const dur = parseDurationToMinutes(l.dur, 180);
      const end = l.arr ? normalizeClockLabel(l.arr, endTimeFor({ start, durationMin: dur })) : endTimeFor({ start, durationMin: dur });
      out.push({
        id: `sys-flight-leg${i + 2}-${f.id}`,
        date: l.date,
        start,
        end,
        durationMin: l.arr ? durationMinutesBetween(start, end, dur) : dur,
        title: (l.plain || l.label) + " · " + (f.airline || "Flight"),
        place: `${l.from} → ${l.to}`,
        notes: [l.dep && l.arr ? l.dep + "-" + l.arr : "", tag].filter(Boolean).join(" · "),
        category: "travel",
        sourceId: `sys-flight-leg${i + 2}-${f.id}`,
        locked: fltLocked,
        kind: "flight-out",
      });
    }
    if (retDate) {
      const retEnd = f.retArr ? normalizeClockLabel(f.retArr, endTimeFor({ start: retStart, durationMin: retDur })) : endTimeFor({ start: retStart, durationMin: retDur });
      const retDuration = f.retArr ? durationMinutesBetween(retStart, retEnd, retDur) : retDur;
      out.push({
        id: "sys-flight-ret-" + f.id,
        date: retDate,
        start: retStart,
        end: retEnd,
        durationMin: retDuration,
        title: "Return · " + (f.airline || "Flight"),
        place: `${activeFlightRoute().dest} → ${activeFlightRoute().origin}`,
        notes: [f.retDep && f.retArr ? f.retDep + "-" + f.retArr : "", f.retDateNote || "", tag].filter(Boolean).join(" · "),
        category: "travel",
        sourceId: "sys-flight-ret-" + f.id,
        locked: fltLocked,
        kind: "flight-ret",
      });
    }
  }

  const stops = cityItinerary();
  for (const c of stops) {
    const pool = STAYS.filter(s => s.cityStop?.index === c.index);
    const locks = state.locks || {};
    const locked = pool.find(s => locks[s.id]);
    const ranked = pool.map(s => ({ s, t: getTally(s.id) })).filter(x => x.t.yesPpl > 0).sort((a, b) => b.t.score - a.t.score)[0];
    const s = locked || ranked?.s;
    const name = s ? s.name : c.city;
    const tag = locked ? "Locked" : s ? "Top vote" : "Pick a stay";
    out.push({ id: `sys-city-in-${c.index}`, date: c.checkIn, start: "15:00", durationMin: 60, title: `Check-in · ${name}`, place: c.city, notes: `${nightsLabel(c.nights)} · ${tag}`, category: "stay", sourceId: `sys-city-in-${c.index}`, locked: Boolean(locked), kind: "stay-in" });
    out.push({ id: `sys-city-out-${c.index}`, date: c.checkOut, start: "11:00", durationMin: 60, title: `Check-out · ${name}`, place: c.city, notes: tag, category: "stay", sourceId: `sys-city-out-${c.index}`, locked: Boolean(locked), kind: "stay-out" });
  }
  const leadStay = stops.length ? null : leadingCalendarStay();
  if (leadStay?.stay) {
    const s = leadStay.stay;
    const flt = leadingCalendarFlight()?.flight;
    const dates = flt && typeof flightDatesIso === "function" ? flightDatesIso(flt) : null;
    const checkIn = dates?.out || arrive;
    const checkOut = dates?.ret || depart;
    const tag = leadStay.locked ? "Locked" : "Top vote";
    const stayLocked = Boolean(leadStay.locked);
    if (checkIn) {
      out.push({
        id: "sys-stay-in-" + s.id,
        date: checkIn,
        start: "15:00",
        durationMin: 60,
        title: "Check-in · " + (s.name || "Stay"),
        place: s.area || (live.enabled ? TRIP.city || "" : "Madrid"),
        notes: tag,
        category: "stay",
        sourceId: "sys-stay-in-" + s.id,
        locked: stayLocked,
        kind: "stay-in",
      });
    }
    if (checkOut && checkOut !== checkIn) {
      out.push({
        id: "sys-stay-out-" + s.id,
        date: checkOut,
        start: "11:00",
        durationMin: 60,
        title: "Check-out · " + (s.name || "Stay"),
        place: s.area || (live.enabled ? TRIP.city || "" : "Madrid"),
        notes: tag,
        category: "stay",
        sourceId: "sys-stay-out-" + s.id,
        locked: stayLocked,
        kind: "stay-out",
      });
    }
  }
  return out;
}

function calendarSystemEntries() {
  return travelAnchorEntries();
}

function calEntriesForDate(date) {
  return entriesForDate(state.calEntries, date, calendarSystemEntries());
}

function tripDaysVisible() {
  const { arrive, depart, all } = tripRange();
  const system = calendarSystemEntries();
  const entryDates = [
    ...(state.calEntries || []).map(e => e.date),
    ...system.map(e => e.date),
    ...(WEDDING_EVENTS || []).map(e => e.date),
  ];
  return computeAdaptiveDays({
    coreArrive: arrive,
    coreDepart: depart,
    all,
    anchorDates: system.map(e => e.date),
    entryDates,
    extraDates: state.extraDates || [],
  });
}

function coreTripBounds() {
  const { arrive, depart } = tripRange();
  return { arrive, depart };
}

function isRemovableExtraDay(date) {
  const iso = normalizeIsoDate(date);
  if (!iso) return false;
  if (!(state.extraDates || []).includes(iso)) return false;
  if ((state.calEntries || []).some(e => e.date === iso)) return false;
  const { arrive, depart, all } = tripRange();
  if (!all && iso >= arrive && iso <= depart) return false;
  const still = computeAdaptiveDays({
    coreArrive: arrive,
    coreDepart: depart,
    all,
    anchorDates: calendarSystemEntries().map(e => e.date),
    entryDates: [
      ...(state.calEntries || []).map(e => e.date),
      ...(WEDDING_EVENTS || []).map(e => e.date),
    ],
    extraDates: (state.extraDates || []).filter(d => d !== iso),
  });
  return !still.some(d => d.date === iso);
}

function isDateAlreadyOnCalendar(iso) {
  const date = normalizeIsoDate(iso);
  if (!date) return false;
  return tripDaysVisible().some(d => d.date === date);
}

function addExtraCalendarDate(iso, { silent } = {}) {
  const date = normalizeIsoDate(iso);
  if (!date) {
    if (!silent) showToast("Pick a valid date");
    return null;
  }
  if (isDateAlreadyOnCalendar(date)) {
    if (!silent) showToast("Already on calendar");
    return date;
  }
  const { arrive, depart, all } = tripRange();
  const inCore = !all && arrive && depart && date >= arrive && date <= depart;
  if (inCore) {
    // Core days are already visible; no extraDates entry needed.
    if (!silent) showToast("Already on calendar");
    return date;
  }
  const list = uniqueSortedIsos([...(state.extraDates || []), date]);
  state.extraDates = list;
  persistCalendar();
  if (!silent) showToast("Day added", "check");
  renderAll();
  return date;
}

function removeExtraCalendarDate(iso) {
  const date = normalizeIsoDate(iso);
  if (!date || !isRemovableExtraDay(date)) {
    showToast("That day is still needed by the trip");
    return false;
  }
  state.extraDates = (state.extraDates || []).filter(d => d !== date);
  persistCalendar();
  if (state.calDay === date) state.calDay = null;
  showToast("Day removed", "check");
  renderAll();
  return true;
}

function moveExtraCalendarDate(fromIso, toIso, { silent } = {}) {
  const from = normalizeIsoDate(fromIso);
  const to = normalizeIsoDate(toIso);
  if (!from || !to) {
    if (!silent) showToast("Pick a valid date");
    return null;
  }
  if (from === to) return from;

  const extras = uniqueSortedIsos(
    [...(state.extraDates || []).filter(d => d !== from), to],
  );
  state.extraDates = extras;
  state.calEntries = (state.calEntries || []).map(e => {
    if (!e || e.locked || e.date !== from) return e;
    if (String(e.id || "").startsWith("sys-") || String(e.id || "").startsWith("ev-")) return e;
    return { ...e, date: to };
  });
  if (state.calDay === from) state.calDay = to;
  persistCalendar();
  saveUiState();
  if (!silent) showToast("Date updated", "check");
  renderAll();
  return to;
}

function addAdjacentPreTripDay() {
  const { arrive } = coreTripBounds();
  const days = tripDaysVisible();
  const first = days[0]?.date || arrive;
  const next = shiftIso(first, -1);
  return addExtraCalendarDate(next);
}

function addAdjacentPostTripDay() {
  const { depart } = coreTripBounds();
  const days = tripDaysVisible();
  const last = days[days.length - 1]?.date || depart;
  const next = shiftIso(last, 1);
  return addExtraCalendarDate(next);
}

function suggestedPreTripDate() {
  const { arrive } = coreTripBounds();
  return shiftIso(arrive, -1) || (usesLiveTripData() ? "" : "2027-05-23");
}

function suggestedPostTripDate() {
  const { depart } = coreTripBounds();
  return shiftIso(depart, 1) || (usesLiveTripData() ? "" : "2027-06-03");
}

/**
 * Compact in-app date sheet for adding/changing days or editing trip range.
 * No window.prompt, no nested modals.
 */
function openCalendarDateSheet(opts = {}) {
  const mode = opts.mode || "add"; // add | edit | range
  const kind = opts.kind || "pre"; // pre | post (for add defaults)
  const fromDate = normalizeIsoDate(opts.fromDate);
  const { arrive, depart } = tripRange();

  let title = "Add a day";
  let sub = "Pick any date, or use a quick shortcut.";
  let defaultDate = kind === "post" ? suggestedPostTripDate() : suggestedPreTripDate();
  if (mode === "edit") {
    title = "Change date";
    sub = fromDate ? "Move " + dayMeta(fromDate).label + " to another day." : "Pick a new date.";
    defaultDate = fromDate || defaultDate;
  } else if (mode === "range") {
    title = "Trip dates";
    sub = "Adjust the main trip window. Events on days that still exist stay put.";
  } else if (kind === "post") {
    title = "Add post-trip day";
  } else if (kind === "pre") {
    title = "Add pre-trip day";
  }

  const quickBefore = suggestedPreTripDate();
  const quickAfter = suggestedPostTripDate();
  const minDate = "2027-04-01";
  const maxDate = "2027-07-31";

  const content = document.getElementById("sheetContent");
  if (!content) return;
  content.classList.remove("pick-sheet");
  document.getElementById("sheetBackdrop")?.classList.remove("pick-open");
  destroyPickModalMap();
  pickSheetState = null;
  openSheetStayId = null;

  if (mode === "range") {
    content.innerHTML =
      '<div class="sheet-grab"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">' + esc(title) + "</div>" +
        '<div class="sheet-sub">' + esc(sub) + "</div></div>" +
        '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
      '<div class="cal-sheet-section">' +
        '<div class="cal-sheet-grid">' +
          '<label class="cal-field"><span>Arrive</span>' +
            '<input class="cal-input" type="date" data-range-arrive value="' + esc(arrive || (usesLiveTripData() ? "" : "2027-05-24")) + '" min="' + minDate + '" max="' + maxDate + '" />' +
          "</label>" +
          '<label class="cal-field"><span>Depart</span>' +
            '<input class="cal-input" type="date" data-range-depart value="' + esc(depart || (usesLiveTripData() ? "" : "2027-06-02")) + '" min="' + minDate + '" max="' + maxDate + '" />' +
          "</label>" +
        "</div>" +
      "</div>" +
      '<div class="cal-sheet-actions stacked">' +
        '<button type="button" class="propose-submit" data-range-save>Save dates</button>' +
        (flightTripRange()
          ? '<button type="button" class="propose-cancel" data-range-sync-flight>Use flight dates</button>'
          : "") +
        '<button type="button" class="propose-cancel" data-close-sheet>Cancel</button>' +
      "</div>";

    content.querySelector("[data-range-save]")?.addEventListener("click", () => {
      const a = content.querySelector("[data-range-arrive]")?.value;
      const b = content.querySelector("[data-range-depart]")?.value;
      if (setPlanTripRange(a, b, { manual: true })) closeSheet();
    });
    content.querySelector("[data-range-sync-flight]")?.addEventListener("click", () => {
      if (syncPlanDatesToFlight()) closeSheet();
    });
    content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
    showSheet();
    return;
  }

  const quickRow =
    '<div class="cal-date-quick">' +
      '<button type="button" class="cal-chip" data-quick-date="' + esc(quickBefore) + '">Day before trip</button>' +
      '<button type="button" class="cal-chip" data-quick-date="' + esc(quickAfter) + '">Day after trip</button>' +
    "</div>";

  content.innerHTML =
    '<div class="sheet-grab"></div>' +
    '<div class="sheet-head"><div><div class="sheet-title">' + esc(title) + "</div>" +
      '<div class="sheet-sub">' + esc(sub) + "</div></div>" +
      '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
    '<div class="cal-sheet-section">' +
      '<div class="cal-sheet-label">Quick</div>' +
      quickRow +
    "</div>" +
    '<div class="cal-sheet-section">' +
      '<div class="cal-sheet-label">Date</div>' +
      '<label class="cal-field cal-field-full"><span class="sr-only">Date</span>' +
        '<input class="cal-input cal-date-input" type="date" data-pick-date value="' + esc(defaultDate) + '" min="' + minDate + '" max="' + maxDate + '" />' +
      "</label>" +
    "</div>" +
    '<div class="cal-sheet-actions stacked">' +
      '<button type="button" class="propose-submit" data-pick-confirm>' +
        (mode === "edit" ? "Update date" : "Add day") +
      "</button>" +
      '<button type="button" class="propose-cancel" data-close-sheet>Cancel</button>' +
    "</div>";

  const dateInput = content.querySelector("[data-pick-date]");
  const setActiveQuick = (iso) => {
    content.querySelectorAll("[data-quick-date]").forEach(b => {
      b.classList.toggle("active", b.dataset.quickDate === iso);
    });
  };
  setActiveQuick(defaultDate);

  content.querySelectorAll("[data-quick-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      const iso = btn.dataset.quickDate;
      if (dateInput) dateInput.value = iso;
      setActiveQuick(iso);
    });
  });
  dateInput?.addEventListener("change", () => setActiveQuick(dateInput.value));

  content.querySelector("[data-pick-confirm]")?.addEventListener("click", () => {
    const iso = normalizeIsoDate(dateInput?.value);
    if (!iso) {
      showToast("Pick a valid date");
      return;
    }
    if (mode === "edit" && fromDate) {
      if (moveExtraCalendarDate(fromDate, iso)) closeSheet();
      return;
    }
    if (addExtraCalendarDate(iso)) closeSheet();
  });
  content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  showSheet();
}

/** Client helper used by Travis chat + calendar UI for pre/post dates and custom items. */
function travisAddToAdaptiveCalendar({ date, title, start, notes, place, category, ensureDay, entryId }) {
  const iso = normalizeIsoDate(date) || parseLooseDate(date);
  if (!iso) return { ok: false, error: "Could not read that date" };
  const { arrive, depart } = coreTripBounds();
  const role = dayRole(iso, arrive, depart);
  if (ensureDay !== false && (role === "pre" || role === "post")) {
    addExtraCalendarDate(iso, { silent: true });
  }
  if (title) {
    const when = {
      date: iso,
      start: normalizeClockLabel(start, category === "food" ? "20:00" : "19:00"),
      durationMin: category === "food" ? 90 : DEFAULT_DURATION_MIN,
    };
    const made = createActivityAndSchedule({
      title: String(title).trim(),
      place: place || "",
      notes: notes || "",
      category: category || "Activity",
      ...when,
      entryId,
    });
    return { ok: true, date: iso, role, entryTitle: String(title).trim(), entryId: made?.entry?.id || null };
  }
  addExtraCalendarDate(iso, { silent: true });
  renderAll();
  return { ok: true, date: iso, role };
}

function openCalDay(date) {
  const next = date || null;
  if (next !== state.calDay) {
    state.calExpandEarly = false;
    state.calExpandLate = false;
  }
  state.calDay = next;
  if (state.nav !== "plan") setNav("plan");
  if (state.planTab !== "calendar") setPlanTab("calendar");
  else renderCalendar();
  saveUiState();
}

function closeCalDay() {
  state.calDay = null;
  state.calExpandEarly = false;
  state.calExpandLate = false;
  renderCalendar();
  saveUiState();
}

function upsertCalEntry(entry) {
  const list = [...(state.calEntries || [])].filter(e => e.id !== entry.id);
  if (entry.sourceId) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].sourceId === entry.sourceId) list.splice(i, 1);
    }
  }
  list.push(entry);
  state.calEntries = list;
  persistCalendar();
}

function removeCalEntry(id) {
  const entry = findEntryById(state.calEntries, id);
  if (!entry || entry.locked) {
    showToast(entry?.locked ? (usesLiveTripData() && currentTripTheme() !== "wedding" ? "Locked events stay on the calendar" : "Wedding events stay on the calendar") : "Not found");
    return;
  }
  state.calEntries = (state.calEntries || []).filter(e => e.id !== id);
  persistCalendar();
  showToast("Removed from Plan", "check");
  renderAll();
}

function scheduleSourceOnCalendar({ sourceId, title, place, notes, category, date, start, end, durationMin, entryId }) {
  const dup = findSlotDuplicate(state.calEntries, { sourceId, date, start, title });
  if (dup) {
    showToast("Already proposed for this slot");
    renderAll();
    return dup;
  }
  const existing = sourceId ? findEntryBySource(state.calEntries, sourceId) : null;
  const peers = entriesAtSlot(state.calEntries, date, start).filter(e => !existing || e.id !== existing.id);
  const startClock = normalizeClockLabel(start, "14:00");
  let dur = Number(durationMin) || 0;
  let endClock = end ? normalizeClockLabel(end, "") : "";
  if (endClock) {
    dur = durationMinutesBetween(startClock, endClock, dur || DEFAULT_DURATION_MIN);
  } else {
    dur = dur || DEFAULT_DURATION_MIN;
    endClock = endTimeFor({ start: startClock, durationMin: dur });
  }
  const entry = {
    id: existing?.id || entryId || nextId("cal"),
    date,
    start: startClock,
    end: endClock,
    durationMin: dur,
    title,
    place: place || "",
    notes: notes || "",
    category: category || "activity",
    sourceId: sourceId || null,
    locked: false,
  };
  upsertCalEntry(entry);
  showToast(peers.length ? "Proposed as alternative" : "Added to calendar", "check");
  renderAll();
  return entry;
}

function createActivityAndSchedule({ title, date, start, end, durationMin, place, notes, category, entryId }) {
  const actId = nextId("xp-custom");
  const activity = {
    id: actId,
    name: title,
    area: place || "",
    tag: category || "Activity",
    note: notes || "",
    category: category || "Activity",
    couple: false,
  };
  state.customActivities = [activity, ...(state.customActivities || [])].slice(0, 100);
  const entry = scheduleSourceOnCalendar({
    sourceId: actId,
    title,
    place,
    notes,
    category: "activity",
    date,
    start,
    end,
    durationMin,
    entryId,
  });
  persistCalendar();
  return { activity, entry };
}

function allExploreActivities() {
  const imported = ((state.guideImports && state.guideImports.activities) || []).map(a => ({
    ...a,
    section: a.section || "entertainment",
    fromGuide: true,
  }));
  return [
    ...imported,
    ...(EXPLORE_ACTIVITIES || []),
    ...(state.customActivities || []),
  ];
}

function calPreviewClass(entry) {
  if (entry.category === "travel" || entry.kind === "flight-out" || entry.kind === "flight-ret") return "travel";
  if (entry.category === "stay" || entry.kind === "stay-in" || entry.kind === "stay-out") return "stay";
  if (entry.locked || entry.category === "wedding") return "wedding";
  return "";
}

function calBlockClass(entry) {
  if (entry.category === "travel" || entry.kind === "flight-out" || entry.kind === "flight-ret") return "travel";
  if (entry.category === "stay" || entry.kind === "stay-in" || entry.kind === "stay-out") return "stay";
  if (entry.locked || entry.category === "wedding") return "wedding";
  return "user";
}

function calIsSystemEntry(entry) {
  return !!(entry && (
    entry.locked
    || entry.category === "wedding"
    || entry.category === "travel"
    || entry.category === "stay"
    || String(entry.id || "").startsWith("ev-")
    || String(entry.id || "").startsWith("sys-")
  ));
}

function calVoteId(entry) {
  return entry?.sourceId || entry?.id || "";
}

function calSlotKindLabel(entries) {
  const cats = new Set((entries || []).map(e => e.category || "activity"));
  if (cats.size === 1 && cats.has("food")) return "Dinner";
  if (cats.has("food") && cats.size > 1) return "Plans";
  if (cats.size === 1 && cats.has("activity")) return "Activity";
  return "Plans";
}

const CAL_ICON_PLANE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5L3 8c-.2.5 0 1 .4 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 2.7 5.6c.3.5.8.7 1.3.4l1.3-.7c.4-.2.6-.6.5-1.1z"/></svg>';
const CAL_ICON_BED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M2 14h20"/><path d="M4 10V6a2 2 0 0 1 2-2h3v6"/><path d="M2 20h20"/></svg>';
const CAL_ICON_RING = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="14" r="6"/><path d="m9 4 3 4 3-4"/></svg>';
const CAL_ICON_FORK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h0a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>';
const CAL_ICON_LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const CAL_ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const CAL_ICON_CHEV_LEFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

function calCategoryIcon(entry) {
  if (entry.category === "travel" || entry.kind === "flight-out" || entry.kind === "flight-ret") return CAL_ICON_PLANE;
  if (entry.category === "stay" || entry.kind === "stay-in" || entry.kind === "stay-out") return CAL_ICON_BED;
  if (entry.category === "wedding" || entry.locked) return usesLiveTripData() && currentTripTheme() !== "wedding" ? CAL_ICON_LOCK : CAL_ICON_RING;
  if (entry.category === "food") return CAL_ICON_FORK;
  return CAL_ICON_FORK;
}

function calOptionMeta(entry) {
  const catalog = entry.sourceId
    ? (resolveCatalogItem(entry.sourceId, state.customActivities)
      || resolveExplorePick(entry.sourceId)
      || RECOMMENDATIONS.find(r => r.id === entry.sourceId)
      || null)
    : null;
  const area = entry.place || catalog?.area || "";
  const tag = catalog?.tag || (entry.category === "food" ? "Restaurant" : "Activity");
  let spend = "";
  if (catalog && typeof pickDetailMeta === "function") {
    try {
      const meta = pickDetailMeta(catalog);
      if (meta?.priceUsd > 0) spend = "~" + moneyText(meta.priceUsd);
    } catch { /* pickDetailMeta may not be ready during early boot */ }
  }
  const line = [area, spend || tag].filter(Boolean).join(" · ");
  const photo = catalog ? pickPhotoForItem(catalog) : usesLiveTripData() ? tripFallbackPhoto() : (entry.category === "food" ? (PHOTOS.dining || "") : (PHOTOS.centro || ""));
  const realPhoto = catalog ? (pickPhotoForItem(catalog) || "") : "";
  return { line, photo, realPhoto, catalog };
}

function calSlotLeadState(entries) {
  const cands = (entries || []).map(e => {
    const id = calVoteId(e);
    return { id, entry: e, t: getTally(id), priceUsd: null };
  });
  return rankOptions(cands);
}

function calBlockMedia(entry, meta) {
  const photo = meta?.realPhoto || "";
  if (photo) {
    return '<img class="cal-block-thumb" src="' + esc(photo) + '" alt="" loading="lazy" decoding="async" />';
  }
  return '<div class="cal-block-icon" aria-hidden="true">' + calCategoryIcon(entry) + "</div>";
}

function calBlockSubline(entry, meta) {
  const place = entry.place || meta?.catalog?.area || "";
  return [timeRangeLabel(entry), place].filter(Boolean).join(" · ");
}

function renderCalEventCard(entry, opts = {}) {
  const meta = calOptionMeta(entry);
  const sub = calBlockSubline(entry, meta);
  const showLock = entry.category === "wedding" || (entry.locked && entry.category !== "travel" && entry.category !== "stay");
  const lockIcon = entry.category === "wedding" && (!usesLiveTripData() || currentTripTheme() === "wedding" || /wedding|ceremony|boda/i.test(entry.title || "")) ? CAL_ICON_RING : CAL_ICON_LOCK;
  const span = Number(opts.span) > 1 ? Number(opts.span) : 0;
  const plus1d = crossesMidnight(entry);
  const cls = "cal-block " + calBlockClass(entry) + (span ? " is-span" : "") + (plus1d ? " is-plus1d" : "");
  const style = span ? ' style="--cal-span:' + span + '"' : "";
  return (
    '<button type="button" class="' + cls + '" data-cal-entry="' + esc(entry.id) + '"'
      + (entry.locked ? ' data-cal-locked="1"' : "") + style + ">"
      + calBlockMedia(entry, meta)
      + '<div class="cal-block-main">'
        + '<div class="cal-block-title">' + esc(entry.title) + "</div>"
        + (sub ? '<div class="cal-block-sub">' + esc(sub) + "</div>" : "")
      + "</div>"
      + (plus1d ? '<span class="cal-plus1d" title="Continues past midnight" aria-label="Continues past midnight">+1d</span>' : "")
      + (showLock ? '<span class="cal-block-lock" aria-label="Locked">' + lockIcon + "</span>" : "")
    + "</button>"
  );
}

function renderCalLockedBlock(e) {
  const span = Math.max(1, entryHourSpan(e).endHour - entryHourSpan(e).startHour);
  return renderCalEventCard(e, { span });
}

function renderCalSingleOption(entry) {
  return (
    '<div class="cal-slot-solo" data-slot-solo="' + esc(entry.id) + '">' +
      '<div class="cal-slot-solo-row">' +
        renderCalEventCard(entry) +
        '<button type="button" class="cal-propose-alt compact" data-propose-alt-date="' + esc(entry.date) + '" data-propose-alt-start="' + esc(entry.start) + '" aria-label="Propose alternative">+</button>' +
      "</div>" +
      '<button type="button" class="cal-solo-remove" data-cal-remove="' + esc(entry.id) + '" aria-label="Remove ' + esc(entry.title) + ' from slot">Remove</button>' +
    "</div>"
  );
}

function renderCalSlotPoll(entries) {
  if (!entries.length) return "";
  if (entries.length === 1) return renderCalSingleOption(entries[0]);

  const start = entries[0].start;
  const kind = calSlotKindLabel(entries);
  const lead = calSlotLeadState(entries);
  const leadIds = new Set((lead.leaders || []).map(l => l.id));
  const header =
    '<div class="cal-poll-head">' +
      '<div class="cal-poll-head-main">' +
        '<span class="cal-poll-time">' + esc(start) + "</span>" +
        '<span class="cal-poll-dot" aria-hidden="true">·</span>' +
        '<span>' + esc(kind) + "</span>" +
      "</div>" +
      '<button type="button" class="cal-propose-alt compact" data-propose-alt-date="' + esc(entries[0].date) + '" data-propose-alt-start="' + esc(start) + '" aria-label="Propose alternative">+</button>' +
    "</div>";

  const cards = entries.map(entry => {
    const voteId = calVoteId(entry);
    const meta = calOptionMeta(entry);
    const myVote = state.profileId && voteId ? state.votes[state.profileId]?.[voteId]?.vote : null;
    const t = voteId ? getTally(voteId) : { yesPpl: 0, maybePpl: 0, noPpl: 0, details: [] };
    const score = actScore(t);
    const isLeading = lead.status === "lead" && leadIds.has(voteId);
    const leadMark = isLeading
      ? '<span class="cal-poll-lead" aria-label="Leading">' + CAL_ICON_CHECK + "</span>"
      : "";
    const avsHtml = voterAvatars(voteId, "cal-avs") + noVoterAvatars(voteId);
    return (
      '<article class="cal-poll-option' + (isLeading ? " is-top" : "") + '" data-cal-poll-opt="' + esc(entry.id) + '">' +
        '<button type="button" class="cal-poll-remove" data-cal-remove="' + esc(entry.id) + '" data-stop-prop aria-label="Remove ' + esc(entry.title) + ' from slot">×</button>' +
        '<div class="cal-poll-hit" role="button" tabindex="0" data-cal-entry="' + esc(entry.id) + '">' +
          (meta.photo
            ? '<img class="cal-poll-thumb" src="' + esc(meta.photo) + '" alt="" loading="lazy" decoding="async" />'
            : '<div class="cal-poll-thumb placeholder" aria-hidden="true"></div>') +
          '<div class="cal-poll-body">' +
            '<div class="cal-poll-title-row">' +
              '<div class="cal-poll-title">' + esc(entry.title) + "</div>" +
              leadMark +
            "</div>" +
            (meta.line ? '<div class="cal-poll-meta">' + esc(meta.line) + "</div>" : "") +
          "</div>" +
        "</div>" +
        (avsHtml ? '<div class="cal-poll-avs" data-stop-prop>' + avsHtml + "</div>" : "") +
        '<div class="cal-poll-foot" data-stop-prop>' +
          voteButtons(voteId, myVote, "data-calvote") +
          (score ? '<div class="cal-poll-foot-meta"><span class="cal-poll-score">' + esc(score) + "</span></div>" : "") +
        "</div>" +
      "</article>"
    );
  }).join("");

  return '<div class="cal-slot-poll" role="group" aria-label="' + esc(start + " " + kind + " options") + '">' + header + cards + "</div>";
}

function groupHourEntries(starting) {
  const locked = [];
  const byStart = new Map();
  for (const e of starting) {
    if (calIsSystemEntry(e)) {
      locked.push(e);
      continue;
    }
    const key = e.start || "";
    if (!byStart.has(key)) byStart.set(key, []);
    byStart.get(key).push(e);
  }
  const groups = [...byStart.entries()]
    .sort((a, b) => (parseTimeToMinutes(a[0]) ?? 0) - (parseTimeToMinutes(b[0]) ?? 0))
    .map(([, list]) => list);
  return { locked, groups };
}

function calPreviewVoterAvs(entries) {
  const seen = new Set();
  const liked = [];
  for (const e of entries || []) {
    const voteId = calVoteId(e);
    if (!voteId) continue;
    for (const p of PROFILES) {
      const v = state.votes[p.id]?.[voteId]?.vote;
      if ((v === "yes" || v === "maybe") && !seen.has(p.id)) {
        seen.add(p.id);
        liked.push({ p, v });
      }
    }
  }
  if (!liked.length) return "";
  liked.sort((a, b) => (a.v === "maybe") - (b.v === "maybe"));
  return '<span class="cal-preview-avs" aria-hidden="true">' +
    liked.slice(0, 5).map(({ p, v }) =>
      '<span class="cal-preview-av' + (v === "maybe" ? " maybe" : "") + '">' +
        (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="" loading="lazy" />' : esc(p.initials)) +
      "</span>"
    ).join("") +
  "</span>";
}

function renderCalPreviewRow(opts) {
  const { time, title, photo, avatars, cls } = opts;
  return (
    '<div class="cal-preview' + (cls ? " " + cls : "") + '">' +
      '<span class="cal-preview-t">' + esc(time) + "</span>" +
      '<span class="cal-preview-n">' + (title ? esc(title) : "") + "</span>" +
      (avatars || "") +
      (photo
        ? '<img class="cal-preview-thumb" src="' + esc(photo) + '" alt="" loading="lazy" decoding="async" />'
        : "") +
    "</div>"
  );
}

function renderCalendar() {
  const el = document.getElementById("plan-calendar");
  if (!el) return;
  const days = tripDaysVisible();
  const w = selectedWindow();
  const { arrive, depart, all } = tripRange();

  if (state.calDay && !days.some(d => d.date === state.calDay)) {
    state.calDay = null;
  }

  if (state.calDay) {
    el.innerHTML = renderCalDayView(state.calDay, days);
    wireCalDayView(el, days);
    return;
  }

  const cardChunks = [];
  days.forEach((day, idx) => {
    if (idx > 0) {
      const gap = gapLabelBetween(days[idx - 1].date, day.date);
      if (gap) {
        cardChunks.push(
          '<div class="cal-day-gap" role="separator" aria-label="' + esc(gap) + '">' +
            "<span>" + esc(gap) + "</span>" +
          "</div>",
        );
      }
    }

    const meta = dayMeta(day.date);
    const items = calEntriesForDate(day.date);
    const role = day.role || dayRole(day.date, arrive, depart);
    const isArrival = !all && day.date === arrive;
    const isDeparture = !all && day.date === depart;
    const previewRows = [];
    const seenStarts = new Set();
    let previewSlots = 0;
    for (const e of items) {
      if (previewSlots >= 3) break;
      const isSys = calIsSystemEntry(e);
      if (!isSys && e.start && seenStarts.has(e.start)) continue;

      if (!isSys && e.start && !seenStarts.has(e.start)) {
        const peers = items.filter(x =>
          x.start === e.start && !calIsSystemEntry(x)
        );
        if (peers.length > 1) {
          seenStarts.add(e.start);
          const lead = calSlotLeadState(peers);
          const leadEntry = lead.status === "lead" && lead.leaders?.[0]?.entry
            ? lead.leaders[0].entry
            : null;
          const kind = calSlotKindLabel(peers);
          const title = leadEntry ? leadEntry.title : kind;
          const photo = leadEntry
            ? (calOptionMeta(leadEntry).realPhoto || "")
            : (calOptionMeta(peers[0]).realPhoto || "");
          previewRows.push(renderCalPreviewRow({
            time: e.start,
            title,
            photo,
            avatars: calPreviewVoterAvs(peers),
          }));
          previewSlots += 1;
          continue;
        }
        seenStarts.add(e.start);
      }

      const metaE = calOptionMeta(e);
      previewRows.push(renderCalPreviewRow({
        time: timeRangeLabel(e),
        title: e.title,
        photo: metaE.realPhoto || "",
        cls: calPreviewClass(e),
      }));
      previewSlots += 1;
    }
    const previews = previewRows.join("");
    const more = items.length > 3 && previewSlots >= 3
      ? '<div class="cal-preview-more">+' + Math.max(0, items.length - previewSlots) + " more</div>"
      : "";
    let tag = "";
    if (role === "pre") tag = '<span class="tag pre">Pre-trip</span>';
    else if (role === "post") tag = '<span class="tag post">Post-trip</span>';
    else if (isArrival) tag = '<span class="tag">Arrive</span>';
    else if (isDeparture) tag = '<span class="tag">Depart</span>';
    const removable = isRemovableExtraDay(day.date);
    const changeable = removable || (state.extraDates || []).includes(day.date);
    cardChunks.push(
      '<div class="cal-day-card-wrap' + (role !== "core" ? " is-" + role : "") + '">' +
        '<button type="button" class="cal-day-card" data-open-day="' + esc(day.date) + '" aria-label="' + esc(meta.label) + (items.length ? ", " + items.length + " items" : ", open") + '">' +
          '<div class="cal-day-card-left">' +
            '<div class="dw">' + esc(meta.dow) + "</div>" +
            '<div class="dn">' + meta.day + "</div>" +
            '<div class="dm">' + esc(meta.month) + "</div>" +
            tag +
          "</div>" +
          '<div class="cal-day-card-body">' +
            '<div class="cal-previews">' + previews + more + "</div>" +
          "</div>" +
          '<div class="cal-day-card-trail">' +
            '<span class="cal-day-card-go" aria-hidden="true">›</span>' +
          "</div>" +
        "</button>" +
        ((removable || changeable)
          ? '<div class="cal-day-actions">' +
              (changeable
                ? '<button type="button" class="cal-day-remove" data-change-day="' + esc(day.date) + '">Change date</button>'
                : "") +
              (removable
                ? '<button type="button" class="cal-day-remove" data-remove-day="' + esc(day.date) + '" aria-label="Remove ' + esc(meta.label) + '">Remove day</button>'
                : "") +
            "</div>"
          : "") +
      "</div>",
    );
  });
  const cards = cardChunks.join("");

  const mismatch = flightDatesMismatch();
  const rangeSource = tripRange().source;
  const rangeLabel = arrive && depart
    ? dayMeta(arrive).shortBadge + " – " + dayMeta(depart).shortBadge
    : (w.label || "Trip dates");
  const sourceHint = rangeSource === "flight"
    ? "From flight"
    : rangeSource === "manual"
      ? "Custom"
    : rangeSource === "trip"
      ? "Trip dates"
      : (all ? "All dates" : "Window");

  const rangeBar =
    '<div class="cal-range-bar">' +
      '<button type="button" class="cal-range-edit" data-edit-trip-range aria-label="Edit trip dates">' +
        '<span class="cal-range-kicker">' + esc(sourceHint) + "</span>" +
        '<span class="cal-range-dates">' + esc(rangeLabel) + "</span>" +
        '<span class="cal-range-action">Edit</span>' +
      "</button>" +
      (mismatch
        ? '<button type="button" class="cal-sync-pill" data-sync-flight-dates>Sync to flight dates</button>'
        : "") +
    "</div>";

  const preCtrl =
    '<div class="cal-edge-ctrl pre">' +
      '<button type="button" class="cal-edge-btn" data-add-pre-day>+ Pre-trip day</button>' +
    "</div>";
  const postCtrl =
    '<div class="cal-edge-ctrl post">' +
      '<button type="button" class="cal-edge-btn" data-add-post-day>+ Post-trip day</button>' +
    "</div>";

  const status = typeof tripCountdownStatus === "function" ? tripCountdownStatus() : { label: "Upcoming", phase: "upcoming" };
  const preCount = days.filter(d => d.role === "pre").length;
  const postCount = days.filter(d => d.role === "post").length;
  const nights = nightsBetweenIso(arrive, depart);
  const side =
    '<aside class="plan-side-card" aria-label="Trip dates">' +
      "<h3>Dates</h3>" +
      '<p class="plan-side-sub">' + esc(status.label) + "</p>" +
      '<div class="plan-side-dates">' +
        "<div><span>Trip</span><strong>" + esc(rangeLabel) + "</strong></div>" +
        "<div><span>Source</span><strong>" + esc(sourceHint) + "</strong></div>" +
        (nights ? "<div><span>Nights</span><strong>" + nights + "</strong></div>" : "") +
        (preCount ? "<div><span>Pre-trip</span><strong>" + preCount + "</strong></div>" : "") +
        (postCount ? "<div><span>Post-trip</span><strong>" + postCount + "</strong></div>" : "") +
      "</div>" +
      '<div class="plan-side-actions">' +
        '<button type="button" class="cal-side-btn" data-edit-trip-range>Edit dates</button>' +
        (mismatch
          ? '<button type="button" class="cal-side-btn primary" data-sync-flight-dates>Sync to flight</button>'
          : "") +
      "</div>" +
    "</aside>";

  el.innerHTML =
    '<div class="plan-desktop">' +
      '<div class="plan-desktop-main">' +
        rangeBar +
        preCtrl +
        '<div class="cal-day-list">' + cards + "</div>" +
        postCtrl +
      "</div>" +
      side +
    "</div>";

  el.querySelectorAll("[data-open-day]").forEach(btn => {
    btn.addEventListener("click", () => openCalDay(btn.dataset.openDay));
  });
  el.querySelectorAll("[data-remove-day]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      removeExtraCalendarDate(btn.dataset.removeDay);
    });
  });
  el.querySelectorAll("[data-change-day]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      openCalendarDateSheet({ mode: "edit", fromDate: btn.dataset.changeDay });
    });
  });
  el.querySelectorAll("[data-add-pre-day]").forEach(btn => {
    btn.addEventListener("click", () => openCalendarDateSheet({ mode: "add", kind: "pre" }));
  });
  el.querySelectorAll("[data-add-post-day]").forEach(btn => {
    btn.addEventListener("click", () => openCalendarDateSheet({ mode: "add", kind: "post" }));
  });
  el.querySelectorAll("[data-edit-trip-range]").forEach(btn => {
    btn.addEventListener("click", () => openCalendarDateSheet({ mode: "range" }));
  });
  el.querySelectorAll("[data-sync-flight-dates]").forEach(btn => {
    btn.addEventListener("click", () => syncPlanDatesToFlight());
  });
}

function renderCalDayTimeline(date, items) {
  const win = resolveDayTimelineWindow(items, {
    expandEarly: !!state.calExpandEarly,
    expandLate: !!state.calExpandLate,
  });
  const rows = [];

  if (win.showEarlyStrip) {
    rows.push(
      '<button type="button" class="cal-band-strip early" data-cal-toggle-band="early" aria-expanded="false">' +
        '<span class="cal-band-kicker">Early</span>' +
        '<span class="cal-band-range">00:00-08:00</span>' +
      "</button>"
    );
  } else if (win.earlyExpanded && !win.hasEarly) {
    rows.push(
      '<button type="button" class="cal-band-strip early is-open" data-cal-toggle-band="early" aria-expanded="true">' +
        '<span class="cal-band-kicker">Early</span>' +
        '<span class="cal-band-range">Hide</span>' +
      "</button>"
    );
  }

  for (let h = win.start; h <= win.end; h++) {
    const label = timelineHourLabel(h);
    const extended = isExtendedTimelineHour(h);
    const starting = items.filter(e => entryStartsInHour(e, h));
    const coveredOnly = !starting.length && items.some(e => isHourCovered(e, h));

    let body = "";
    let rowClass = "cal-hour-row" + (extended ? " is-next-day" : "");
    if (starting.length) {
      const { locked, groups } = groupHourEntries(starting);
      body = locked.map(renderCalLockedBlock).join("") + groups.map(renderCalSlotPoll).join("");
      rowClass += " has-content";
    } else if (coveredOnly) {
      // Hour covered by a spanning anchor above: keep the hairline + label, no add CTA.
      rowClass += " is-continued";
      body = '<div class="cal-slot-cont" aria-hidden="true"></div>';
    } else {
      rowClass += " is-empty";
      body =
        '<button type="button" class="cal-tl-empty" data-add-at="' + esc(date) + '" data-hour="' + esc(label) + '" aria-label="Add at ' + esc(label) + '">' +
          '<span class="cal-tl-empty-plus" aria-hidden="true">+</span>' +
        "</button>";
    }

    rows.push(
      '<div class="' + rowClass + '">' +
        '<div class="cal-hour-label">' +
          esc(label) +
          (extended ? '<span class="cal-hour-plus1d">+1d</span>' : "") +
        "</div>" +
        '<div class="cal-hour-body">' + body + "</div>" +
      "</div>"
    );
  }

  if (win.showLateStrip) {
    rows.push(
      '<button type="button" class="cal-band-strip late" data-cal-toggle-band="late" aria-expanded="false">' +
        '<span class="cal-band-kicker">Late</span>' +
        '<span class="cal-band-range">23:00+</span>' +
      "</button>"
    );
  } else if (win.lateExpanded && !win.hasLate) {
    rows.push(
      '<button type="button" class="cal-band-strip late is-open" data-cal-toggle-band="late" aria-expanded="true">' +
        '<span class="cal-band-kicker">Late</span>' +
        '<span class="cal-band-range">Hide</span>' +
      "</button>"
    );
  }

  return '<div class="cal-timeline">' + rows.join("") + "</div>";
}

function renderCalDayStrip(date, days) {
  const { arrive, depart } = tripRange();
  return (
    '<div class="cal-day-strip" role="tablist" aria-label="Trip days">' +
      days.map(d => {
        const meta = dayMeta(d.date);
        const role = d.role || dayRole(d.date, arrive, depart);
        const selected = d.date === date;
        const hasPlans = calEntriesForDate(d.date).length > 0;
        return (
          '<button type="button" role="tab" class="cal-strip-day'
            + (selected ? " is-selected" : "")
            + (role !== "core" ? " is-" + role : "")
            + (hasPlans ? " has-plans" : "")
            + '" data-cal-jump-day="' + esc(d.date) + '"'
            + ' aria-selected="' + (selected ? "true" : "false") + '"'
            + ' aria-label="' + esc(meta.label) + '">' +
            '<span class="cal-strip-dow">' + esc(meta.letter || meta.dow.charAt(0)) + "</span>" +
            '<span class="cal-strip-num">' + meta.day + "</span>" +
            '<span class="cal-strip-dot" aria-hidden="true"></span>' +
          "</button>"
        );
      }).join("") +
    "</div>"
  );
}

function renderCalDayView(date, days) {
  const items = calEntriesForDate(date);
  const removable = isRemovableExtraDay(date);
  const changeable = removable || (state.extraDates || []).includes(date);
  const dayActions = (removable || changeable)
    ? '<div class="cal-day-remove-row">' +
        (changeable
          ? '<button type="button" class="cal-day-remove quiet" data-change-day="' + esc(date) + '">Change date</button>'
          : "") +
        (removable
          ? '<button type="button" class="cal-day-remove quiet" data-remove-day="' + esc(date) + '">Remove day</button>'
          : "") +
      "</div>"
    : "";

  return (
    '<div class="cal-day-view">' +
      '<div class="cal-day-sticky">' +
        '<button type="button" class="cal-back-chev" data-cal-back aria-label="Days">' + CAL_ICON_CHEV_LEFT + "</button>" +
        renderCalDayStrip(date, days) +
        '<button type="button" class="cal-add-fab" data-add-at="' + esc(date) + '" data-hour="14:00" aria-label="Add activity">+</button>' +
      "</div>" +
      dayActions +
      renderCalDayTimeline(date, items) +
    "</div>"
  );
}

function wireCalDayView(el, days) {
  el.querySelector("[data-cal-back]")?.addEventListener("click", closeCalDay);
  el.querySelectorAll("[data-cal-jump-day]").forEach(btn => {
    btn.addEventListener("click", () => openCalDay(btn.dataset.calJumpDay));
  });
  el.querySelectorAll("[data-cal-toggle-band]").forEach(btn => {
    btn.addEventListener("click", () => {
      const band = btn.dataset.calToggleBand;
      // Keep the toggle under the finger — Early expands above and would otherwise jump the page.
      const anchorTop = btn.getBoundingClientRect().top;
      if (band === "early") state.calExpandEarly = !state.calExpandEarly;
      if (band === "late") state.calExpandLate = !state.calExpandLate;
      renderCalendar();
      requestAnimationFrame(() => {
        const again = document.querySelector(`[data-cal-toggle-band="${band}"]`);
        if (!again) return;
        const delta = again.getBoundingClientRect().top - anchorTop;
        if (Math.abs(delta) > 1) window.scrollBy(0, delta);
      });
    });
  });
  el.querySelectorAll("[data-add-at]").forEach(btn => {
    btn.addEventListener("click", () => openAddActivitySheet({ date: btn.dataset.addAt, start: btn.dataset.hour || "14:00" }));
  });
  el.querySelectorAll("[data-propose-alt-date]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      openAddActivitySheet({
        date: btn.dataset.proposeAltDate,
        start: btn.dataset.proposeAltStart || "20:30",
      });
    });
  });
  el.querySelectorAll("[data-cal-remove]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      removeCalEntry(btn.dataset.calRemove);
      if (state.calDay) renderCalendar();
    });
  });
  el.querySelectorAll("[data-cal-entry]").forEach(btn => {
    const open = () => openCalEntrySheet(btn.dataset.calEntry);
    btn.addEventListener("click", open);
    btn.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  });
  el.querySelectorAll("[data-remove-day]").forEach(btn => {
    btn.addEventListener("click", () => removeExtraCalendarDate(btn.dataset.removeDay));
  });
  el.querySelectorAll("[data-change-day]").forEach(btn => {
    btn.addEventListener("click", () => openCalendarDateSheet({ mode: "edit", fromDate: btn.dataset.changeDay }));
  });
  wireVotes(el, "data-calvote");

  const strip = el.querySelector(".cal-day-strip");
  const selected = strip?.querySelector(".cal-strip-day.is-selected");
  if (strip && selected) {
    try {
      selected.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" });
    } catch {
      selected.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }
}

function calClockSelectOptions(...preserve) {
  const opts = hourOptions(0, 23, 30);
  for (const raw of preserve) {
    const clock = normalizeClockLabel(raw, "");
    if (clock && parseTimeToMinutes(clock) != null && !opts.includes(clock)) opts.push(clock);
  }
  opts.sort();
  return opts.map((h) => ({ value: h, label: h }));
}

function calWhenFieldsHtml({ start, end, durationMin }) {
  const startVal = normalizeClockLabel(start || "14:00", "14:00");
  const durVal = Number(durationMin) || DEFAULT_DURATION_MIN;
  const endVal = end
    ? normalizeClockLabel(end, endTimeFor({ start: startVal, durationMin: durVal }))
    : endTimeFor({ start: startVal, durationMin: durVal });
  const clockOpts = calClockSelectOptions(startVal, endVal);
  const startSelect = travisSelectHtml({
    variant: "field",
    align: "start",
    ariaLabel: "Start time",
    value: startVal,
    options: clockOpts,
    attrs: { "data-cal-start": "" },
  });
  const endSelect = travisSelectHtml({
    variant: "field",
    align: "start",
    ariaLabel: "End time",
    value: endVal,
    options: clockOpts,
    attrs: { "data-cal-end": "" },
  });
  return (
    '<div class="cal-sheet-grid">' +
      '<label class="cal-field"><span>Start</span>' + startSelect + "</label>" +
      '<label class="cal-field"><span>End</span>' + endSelect + "</label>" +
    "</div>" +
    '<p class="cal-when-hint">End earlier than start means overnight (+1d).</p>'
  );
}

function readCalWhenFields(scope) {
  const root = scope || document;
  const start = normalizeClockLabel(root.querySelector("[data-cal-start]")?.value || "14:00", "14:00");
  const endRaw = root.querySelector("[data-cal-end]")?.value || "";
  const end = normalizeClockLabel(endRaw, endTimeFor({ start, durationMin: DEFAULT_DURATION_MIN }));
  const durationMin = durationMinutesBetween(start, end, DEFAULT_DURATION_MIN);
  return { start, end, durationMin };
}

function mountCalWhenFields(scope) {
  mountAllTravisSelects(scope || document);
}

function openAddToCalendarSheet(item) {
  const days = tripDaysVisible();
  const existing = findEntryBySource(state.calEntries, item.id);
  const def = existing
    ? { date: existing.date, start: existing.start, durationMin: existing.durationMin }
    : defaultScheduleSlot(days, item.kind === "food" ? "20:00" : "14:00");
  const dayChips = days.map(d => {
    const m = dayMeta(d.date);
    return '<button type="button" class="cal-chip' + (d.date === def.date ? " active" : "") + '" data-cal-date="' + esc(d.date) + '">' + esc(m.shortBadge) + "</button>";
  }).join("");

  const content = document.getElementById("sheetContent");
  content.classList.remove("pick-sheet");
  document.getElementById("sheetBackdrop")?.classList.remove("pick-open");
  destroyPickModalMap();
  pickSheetState = null;
  openSheetStayId = null;
  destroyTravisSelectsIn(content);
  content.innerHTML =
    '<div class="sheet-grab"></div>' +
    '<div class="sheet-head"><div><div class="sheet-title">Add to calendar</div>' +
      '<div class="sheet-sub">' + esc(item.name) + (item.area ? " · " + esc(item.area) : "") + "</div></div>" +
      '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
    '<div class="cal-sheet-section"><div class="cal-sheet-label">Day</div><div class="cal-chip-row" data-date-chips>' + dayChips + "</div></div>" +
    calWhenFieldsHtml({
      start: def.start,
      end: def.end,
      durationMin: def.durationMin || DEFAULT_DURATION_MIN,
    }) +
    '<div class="cal-sheet-actions">' +
      '<button type="button" class="propose-submit" data-cal-save-source>Save to calendar</button>' +
      (existing ? '<button type="button" class="propose-cancel" data-cal-remove-source>Remove</button>' : "") +
      '<button type="button" class="propose-cancel" data-close-sheet>Cancel</button>' +
    "</div>";
  mountCalWhenFields(content);

  let pickedDate = def.date;
  content.querySelectorAll("[data-cal-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      pickedDate = btn.dataset.calDate;
      content.querySelectorAll("[data-cal-date]").forEach(b => b.classList.toggle("active", b.dataset.calDate === pickedDate));
    });
  });
  content.querySelector("[data-cal-save-source]")?.addEventListener("click", () => {
    const when = readCalWhenFields(content);
    scheduleSourceOnCalendar({
      sourceId: item.id,
      title: item.name,
      place: item.area || "",
      notes: item.note || "",
      category: item.kind === "food" ? "food" : "activity",
      date: pickedDate,
      start: when.start,
      end: when.end,
      durationMin: when.durationMin,
    });
    closeSheet();
  });
  content.querySelector("[data-cal-remove-source]")?.addEventListener("click", () => {
    if (existing) removeCalEntry(existing.id);
    closeSheet();
  });
  content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  showSheet();
}

function openAddActivitySheet({ date, start }) {
  const days = tripDaysVisible();
  const catalog = catalogItems(state.customActivities);
  const dayChips = days.map(d => {
    const m = dayMeta(d.date);
    return '<button type="button" class="cal-chip' + (d.date === date ? " active" : "") + '" data-cal-date="' + esc(d.date) + '">' + esc(m.shortBadge) + "</button>";
  }).join("");
  const pickList = catalog.all.slice(0, 40).map(it => {
    const scheduled = findEntryBySource(state.calEntries, it.id);
    return (
      '<button type="button" class="cal-pick-row" data-pick-item="' + esc(it.id) + '">' +
        '<div><div class="cal-pick-name">' + esc(it.name) + "</div>" +
        '<div class="cal-pick-meta">' + esc([it.area, it.tag].filter(Boolean).join(" · ")) + "</div></div>" +
        (scheduled ? '<span class="cal-sched-badge tiny">' + esc(scheduleBadgeLabel(scheduled)) + "</span>" : '<span class="cal-pick-add">Add</span>') +
      "</button>"
    );
  }).join("");

  const content = document.getElementById("sheetContent");
  openSheetStayId = null;
  destroyTravisSelectsIn(content);
  content.innerHTML =
    '<div class="sheet-grab"></div>' +
    '<div class="sheet-head"><div><div class="sheet-title">Add activity</div></div>' +
      '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
    '<div class="cal-mode-tabs" role="tablist">' +
      '<button type="button" class="cal-mode-tab active" data-cal-mode="pick">Pick existing</button>' +
      '<button type="button" class="cal-mode-tab" data-cal-mode="create">Create new</button>' +
    "</div>" +
    '<div class="cal-sheet-section"><div class="cal-sheet-label">When</div><div class="cal-chip-row" data-date-chips>' + dayChips + "</div></div>" +
    calWhenFieldsHtml({ start, durationMin: DEFAULT_DURATION_MIN }) +
    '<div data-cal-panel="pick" class="cal-pick-panel">' +
      '<div class="cal-pick-list">' + (pickList || '<div class="empty">No activities yet.</div>') + "</div>" +
    "</div>" +
    '<div data-cal-panel="create" class="cal-create-panel hidden">' +
      '<label class="cal-field"><span>Title</span><input class="cal-input" data-cal-title type="text" maxlength="80" placeholder="' + (usesLiveTripData() ? "e.g. Dinner together" : "e.g. Mercado de San Miguel tapas") + '" autocomplete="off" /></label>' +
      '<div class="cal-sheet-grid">' +
        '<label class="cal-field"><span>Location</span><input class="cal-input" data-cal-place type="text" maxlength="60" placeholder="Optional" autocomplete="off" /></label>' +
        '<label class="cal-field"><span>Category</span><input class="cal-input" data-cal-cat type="text" maxlength="40" placeholder="Activity" autocomplete="off" /></label>' +
      "</div>" +
      '<label class="cal-field"><span>Notes</span><input class="cal-input" data-cal-notes type="text" maxlength="160" placeholder="Optional" autocomplete="off" /></label>' +
      '<div class="cal-sheet-actions"><button type="button" class="propose-submit" data-cal-create>Save &amp; schedule</button></div>' +
    "</div>" +
    '<div class="cal-sheet-actions"><button type="button" class="propose-cancel" data-close-sheet>Cancel</button></div>';
  mountCalWhenFields(content);

  let pickedDate = date;
  const syncWhen = () => {
    const when = readCalWhenFields(content);
    return { date: pickedDate, ...when };
  };

  content.querySelectorAll("[data-cal-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      pickedDate = btn.dataset.calDate;
      content.querySelectorAll("[data-cal-date]").forEach(b => b.classList.toggle("active", b.dataset.calDate === pickedDate));
    });
  });
  content.querySelectorAll("[data-cal-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.calMode;
      content.querySelectorAll("[data-cal-mode]").forEach(b => b.classList.toggle("active", b.dataset.calMode === mode));
      content.querySelectorAll("[data-cal-panel]").forEach(p => p.classList.toggle("hidden", p.dataset.calPanel !== mode));
    });
  });
  content.querySelectorAll("[data-pick-item]").forEach(btn => {
    btn.addEventListener("click", () => {
      const item = catalog.all.find(i => i.id === btn.dataset.pickItem);
      if (!item) return;
      const when = syncWhen();
      scheduleSourceOnCalendar({
        sourceId: item.id,
        title: item.name,
        place: item.area || "",
        notes: item.note || "",
        category: item.kind === "food" ? "food" : "activity",
        ...when,
      });
      closeSheet();
      openCalDay(when.date);
    });
  });
  content.querySelector("[data-cal-create]")?.addEventListener("click", () => {
    const title = String(content.querySelector("[data-cal-title]")?.value || "").trim();
    if (!title) {
      showToast("Add a title first");
      content.querySelector("[data-cal-title]")?.focus();
      return;
    }
    const when = syncWhen();
    createActivityAndSchedule({
      title,
      place: String(content.querySelector("[data-cal-place]")?.value || "").trim(),
      notes: String(content.querySelector("[data-cal-notes]")?.value || "").trim(),
      category: String(content.querySelector("[data-cal-cat]")?.value || "").trim() || "Activity",
      ...when,
    });
    closeSheet();
    openCalDay(when.date);
  });
  content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  showSheet();
}

function openCalEntrySheet(entryId) {
  const entry = findEntryById(state.calEntries, entryId, calendarSystemEntries());
  if (!entry) return;
  const days = tripDaysVisible();
  const meta = dayMeta(entry.date);
  const content = document.getElementById("sheetContent");
  openSheetStayId = null;

  if (entry.locked) {
    const anchorHint = entry.category === "travel"
      ? "Flight block from the leading / locked pick. Voting a different flight adapts this day."
      : entry.category === "stay"
        ? "Stay check-in / check-out from the leading / locked pick."
        : usesLiveTripData() && currentTripTheme() !== "wedding" ? "Trip anchor. Always on the calendar." : "Wedding / trip anchor. Always on the calendar.";
    content.innerHTML =
      '<div class="sheet-grab"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">' + esc(entry.title) + "</div>" +
        '<div class="sheet-sub">' + esc(meta.label) + " · " + esc(timeRangeLabel(entry)) + "</div></div>" +
        '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
      (entry.place ? '<div class="sheet-sec"><h4>Place</h4><p class="muted">' + esc(entry.place) + "</p></div>" : "") +
      (entry.notes ? '<div class="sheet-sec"><h4>Notes</h4><p class="muted">' + esc(entry.notes) + "</p></div>" : "") +
      '<div class="sheet-sec"><p class="muted">' + esc(anchorHint) + "</p></div>" +
      '<div class="cal-sheet-actions"><button type="button" class="propose-cancel" data-close-sheet>Close</button></div>';
    content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
    showSheet();
    return;
  }

  const dayChips = days.map(d => {
    const m = dayMeta(d.date);
    return '<button type="button" class="cal-chip' + (d.date === entry.date ? " active" : "") + '" data-cal-date="' + esc(d.date) + '">' + esc(m.shortBadge) + "</button>";
  }).join("");

  destroyTravisSelectsIn(content);
  content.innerHTML =
    '<div class="sheet-grab"></div>' +
    '<div class="sheet-head"><div><div class="sheet-title">' + esc(entry.title) + "</div></div>" +
      '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
    '<div class="cal-sheet-section"><div class="cal-sheet-label">Day</div><div class="cal-chip-row">' + dayChips + "</div></div>" +
    calWhenFieldsHtml({
      start: entry.start,
      end: entry.end,
      durationMin: entry.durationMin || DEFAULT_DURATION_MIN,
    }) +
    '<div class="cal-sheet-actions">' +
      '<button type="button" class="propose-submit" data-cal-save-entry>Save changes</button>' +
      '<button type="button" class="propose-cancel danger" data-cal-remove-entry>Remove from Plan</button>' +
      '<button type="button" class="propose-cancel" data-close-sheet>Cancel</button>' +
    "</div>";
  mountCalWhenFields(content);

  let pickedDate = entry.date;
  content.querySelectorAll("[data-cal-date]").forEach(btn => {
    btn.addEventListener("click", () => {
      pickedDate = btn.dataset.calDate;
      content.querySelectorAll("[data-cal-date]").forEach(b => b.classList.toggle("active", b.dataset.calDate === pickedDate));
    });
  });
  content.querySelector("[data-cal-save-entry]")?.addEventListener("click", () => {
    const when = readCalWhenFields(content);
    upsertCalEntry({
      ...entry,
      date: pickedDate,
      start: when.start,
      end: when.end,
      durationMin: when.durationMin,
    });
    showToast("Updated", "check");
    closeSheet();
    openCalDay(pickedDate);
  });
  content.querySelector("[data-cal-remove-entry]")?.addEventListener("click", () => {
    removeCalEntry(entry.id);
    closeSheet();
    renderCalendar();
  });
  content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  showSheet();
}

function openScheduledBadgeMenu(sourceId) {
  const entry = findEntryBySource(state.calEntries, sourceId);
  if (!entry) return;
  const content = document.getElementById("sheetContent");
  openSheetStayId = null;
  content.innerHTML =
    '<div class="sheet-grab"></div>' +
    '<div class="sheet-head"><div><div class="sheet-title">' + esc(entry.title) + "</div>" +
      '<div class="sheet-sub">Scheduled · ' + esc(scheduleBadgeLabel(entry)) + "</div></div>" +
      '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
    '<div class="cal-sheet-actions stacked">' +
      '<button type="button" class="sheet-nav-row" data-cal-jump><span>Open day schedule</span><span class="nav-chev" aria-hidden="true">›</span></button>' +
      '<button type="button" class="propose-cancel" data-cal-resched>Reschedule</button>' +
      '<button type="button" class="propose-cancel danger" data-cal-unschedule>Remove from Plan</button>' +
    "</div>";
  content.querySelector("[data-cal-jump]")?.addEventListener("click", () => {
    closeSheet();
    openCalDay(entry.date);
  });
  content.querySelector("[data-cal-resched]")?.addEventListener("click", () => {
    closeSheet();
    const item = resolveCatalogItem(sourceId, state.customActivities) || {
      id: sourceId,
      name: entry.title,
      area: entry.place,
      note: entry.notes,
      kind: entry.category === "food" ? "food" : "activity",
    };
    openAddToCalendarSheet(item);
  });
  content.querySelector("[data-cal-unschedule]")?.addEventListener("click", () => {
    removeCalEntry(entry.id);
    closeSheet();
  });
  content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  showSheet();
}

/* ---------- Activities ---------- */
function slotVisible(slot) {
  const { arrive, depart, all } = tripRange();
  if (all) return true;
  if (slot.id === "arrival") return live.enabled ? (!slot.date || slot.date === arrive) : arrive < "2027-05-27";
  if (slot.id === "departure") return true;
  if (!slot.date) return true;
  return slot.date >= arrive && slot.date <= depart;
}
function actScore(t) {
  const parts = [];
  if (t.yesPpl) parts.push(t.yesPpl + " yes");
  if (t.maybePpl) parts.push(t.maybePpl + " maybe");
  if (t.noPpl) parts.push(t.noPpl + " no");
  return parts.length ? parts.join(" · ") + " (of " + groupSize() + ")" : "";
}
const SLOT_TIME_PRESETS = {
  "arrival": ["Afternoon", "18:00", "20:00", "Evening"],
  "thu-evening": ["17:30", "18:00", "19:00", "19:30"],
  "fri-day": ["10:00", "11:30", "13:00", "15:00"],
  "fri-late": ["17:00", "18:00", "19:00"],
  "sat": ["10:30", "13:00", "17:00", "21:00"],
  "sun-day": ["10:30", "12:30", "14:30"],
  "departure": ["09:30", "11:00", "Afternoon"]
};

function getSlotItems(slot) {
  // Canonical vote IDs: catalog options vote as themselves (rec-*/route-*/xp-*).
  // Slot is scheduling metadata only. User proposals keep a stable prop- id.
  const builtIn = slot.options.map(optId => {
    const it = findPick(optId);
    if (!it) return null;
    const isRoute = optId.startsWith("route-");
    return {
      id: optId,
      slotId: slot.id,
      optId,
      name: pickName(it),
      meta: isRoute ? "Route · Guide" : [it.area, it.tag].filter(Boolean).join(" · "),
      note: isRoute ? it.note : [it.note, it.order].filter(Boolean).join(" "),
      official: isOfficial(it),
      linStars: it.linStars || 0,
      proposedBy: null
    };
  }).filter(Boolean);

  const userProps = (state.proposals || [])
    .filter(p => p.slotId === slot.id)
    .map(p => ({
      id: p.id,
      slotId: slot.id,
      optId: p.id,
      name: p.name,
      meta: [p.area, "Group idea"].filter(Boolean).join(" · "),
      note: p.note || "",
      official: false,
      linStars: 0,
      proposedBy: p.by || ""
    }));

  return [...userProps, ...builtIn];
}

function smallAvHtml(p, cls) {
  if (!p) return "";
  return '<span class="' + cls + '" style="background:' + p.color + '">' +
    (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="" loading="lazy" />' : esc(p.initials)) +
    '</span>';
}

function renderTimeChips(t, itemId, allowEdit) {
  const myEntry = state.profileId ? state.votes[state.profileId]?.[itemId] : null;
  const myYes = myEntry?.vote === "yes";
  const myTime = myEntry?.proposedTime || "";
  const chips = (t.times || []).map(x =>
    '<span class="time-chip" title="' + esc(x.p.label + " proposed " + x.time) + '">' +
      smallAvHtml(x.p, "time-chip-av") +
      '<span>' + esc(x.time) + '</span>' +
    '</span>'
  ).join("");
  const editBtn = (allowEdit && myYes && state.timePromptId !== itemId)
    ? '<button class="time-edit-btn" type="button" data-open-time="' + esc(itemId) + '">' + (myTime ? 'Edit time · ' + esc(myTime) : '+ Propose time') + '</button>'
    : "";
  if (!chips && !editBtn) return "";
  return '<div class="time-chips" data-stop-prop>' + chips + editBtn + '</div>';
}

function renderTimePrompt(itemId, slotId) {
  if (state.timePromptId !== itemId || !state.profileId) return "";
  const cur = state.votes[state.profileId]?.[itemId]?.proposedTime || "";
  const presets = SLOT_TIME_PRESETS[slotId] || ["11:00", "14:00", "18:00", "20:00"];
  return '<div class="time-prompt" data-stop-prop data-time-box="' + esc(itemId) + '">' +
    '<div class="time-prompt-head">Propose a time?</div>' +
    '<div class="time-presets">' + presets.map(t =>
      '<button type="button" class="time-preset ' + (cur === t ? "active" : "") + '" data-time-preset="' + esc(itemId) + '" data-tval="' + esc(t) + '">' + esc(t) + '</button>'
    ).join("") + '</div>' +
    '<div class="time-prompt-row">' +
      '<input class="propose-input" type="text" maxlength="40" placeholder="Or type a time (e.g. 18:30)" value="' + esc(cur) + '" data-time-input="' + esc(itemId) + '" />' +
      '<button type="button" class="propose-submit" data-time-save="' + esc(itemId) + '">Save</button>' +
      '<button type="button" class="propose-cancel" data-time-skip="' + esc(itemId) + '">Skip</button>' +
    '</div>' +
  '</div>';
}

function renderProposeForm(slot) {
  if (state.proposeSlotId !== slot.id) return "";
  return '<form class="propose-form" data-propose-form="' + esc(slot.id) + '">' +
    '<div class="propose-form-title">Propose an activity for ' + esc(slot.label) + '</div>' +
    '<div class="ios-group">' +
      '<div class="ios-row"><input class="propose-input" name="name" type="text" maxlength="80" required placeholder="' + (usesLiveTripData() ? "Activity or place" : "Activity or place (e.g. Tapas at Mercado de San Miguel)") + '" /></div>' +
      '<div class="ios-row"><input class="propose-input" name="area" type="text" maxlength="48" placeholder="Neighborhood / area (optional)" /></div>' +
      '<div class="ios-row"><input class="propose-input" name="time" type="text" maxlength="40" placeholder="Suggested time (optional, e.g. 18:30)" /></div>' +
      '<div class="ios-row"><input class="propose-input" name="note" type="text" maxlength="200" placeholder="Short note (optional)" /></div>' +
    '</div>' +
    '<div class="propose-actions">' +
      '<button type="submit" class="propose-submit" disabled>Add &amp; vote Yes</button>' +
      '<button type="button" class="propose-cancel" data-propose-cancel>Cancel</button>' +
    '</div>' +
  '</form>';
}

function renderActivities() {
  const el = document.getElementById("plan-activities");
  const slots = ACTIVITY_SLOTS.filter(slotVisible);

  let totalVotedActs = 0;
  const slotData = slots.map(slot => {
    let items = getSlotItems(slot).map(item => ({ item, t: getTally(item.id) }));
    const votedCount = items.filter(x => x.t.details.length > 0).length;
    totalVotedActs += votedCount;
    if (state.actVotedOnly) items = items.filter(x => x.t.details.length > 0);
    if (state.actMostVoted) {
      items.sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.t.noPpl - b.t.noPpl || b.t.details.length - a.t.details.length);
    }
    const topScore = items.reduce((m, x) => Math.max(m, x.t.details.length ? x.t.score : -99), -99);
    return { slot, items, topScore, hasVotes: votedCount > 0 };
  });

  const shownSlots = state.actVotedOnly
    ? slotData.filter(s => s.items.length > 0 || state.proposeSlotId === s.slot.id)
    : slotData;

  if (state.actMostVoted) {
    shownSlots.sort((a, b) => Number(b.hasVotes) - Number(a.hasVotes) || b.topScore - a.topScore);
  }

  const totalShown = shownSlots.reduce((sum, s) => sum + s.items.length, 0);
  const filterBar =
    '<div class="filter-row act-filter-row">' +
      '<div class="pill-group">' +
        '<button class="cat-pill pill-accent ' + (state.actMostVoted ? "active" : "") + '" type="button" data-act-most aria-pressed="' + state.actMostVoted + '">Most voted</button>' +
        '<button class="cat-pill pill-accent ' + (state.actVotedOnly ? "active" : "") + '" type="button" data-act-voted aria-pressed="' + state.actVotedOnly + '">Voted only' + (totalVotedActs ? '<span class="pill-cnt">· ' + totalVotedActs + '</span>' : '') + '</button>' +
      '</div>' +
      '<div class="sort-wrap"><span class="count-label">' + totalShown + ' option' + (totalShown === 1 ? "" : "s") + '</span></div>' +
    '</div>';

  const body = shownSlots.length ? shownSlots.map(({ slot, items }) => {
    const cards = items.map(({ item, t }) => {
      const id = item.id;
      const myVote = state.profileId ? state.votes[state.profileId]?.[id]?.vote : null;
      const proposer = item.proposedBy ? getProfile(item.proposedBy) : null;
      const avs = voterAvatars(id, "act-avs");
      const noAvs = noVoterAvatars(id);
      return '<div class="act-card ' + (item.official ? "official" : "") + '">' +
        (item.official ? '<div class="act-badges">' + guidePickBadge(guideBadgeForItem(item) || "From guide") + (item.linStars ? linStars(item.linStars) : "") + "</div>" : "") +
        (proposer ? '<div class="act-by">' + smallAvHtml(proposer, "act-by-av") + 'Proposed by ' + esc(proposer.label) + '</div>' : (item.proposedBy ? '<div class="act-by">Proposed by ' + esc(item.proposedBy) + '</div>' : '')) +
        '<div class="act-top"><div><div class="act-name">' + esc(item.name) + '</div><div class="act-meta">' + esc(item.meta) + "</div></div>" +
        (item.official ? '<span class="status-dot official" aria-label="Host pick"></span>' : "") +
        "</div>" +
        (item.note ? '<div class="act-note">' + esc(item.note) + "</div>" : "") +
        ((avs || noAvs) ? '<div class="act-avs-row" style="gap:8px;align-items:center">' + avs + noAvs + '</div>' : "") +
        renderTimeChips(t, id, true) +
        '<div class="act-votes">' + voteButtons(id, myVote, "data-avote") + '<div class="act-score">' + esc(actScore(t)) + "</div></div>" +
        renderTimePrompt(id, slot.id) +
      "</div>";
    }).join("");
    const isOpen = state.proposeSlotId === slot.id;
    return '<div class="act-slot" id="slot-' + slot.id + '">' +
      '<div class="act-slot-head"><div><h3>' + esc(slot.label) + '</h3><div class="when">' + esc(slot.when) + '</div></div>' +
      '<button type="button" class="propose-open-btn ' + (isOpen ? "open" : "") + '" data-propose-slot="' + esc(slot.id) + '">' + (isOpen ? "Close" : "+ Propose activity") + '</button></div>' +
      renderProposeForm(slot) +
      '<div class="act-list">' + cards + "</div></div>";
  }).join("") : '<div class="empty">No voted activities yet.<br><button type="button" class="empty-btn" data-act-reset>Show all activities</button></div>';

  el.innerHTML = filterBar + body;

  el.querySelector("[data-act-most]")?.addEventListener("click", () => { state.actMostVoted = !state.actMostVoted; renderActivities(); });
  el.querySelector("[data-act-voted]")?.addEventListener("click", () => { state.actVotedOnly = !state.actVotedOnly; renderActivities(); });
  el.querySelector("[data-act-reset]")?.addEventListener("click", () => { state.actVotedOnly = false; renderActivities(); });

  el.querySelectorAll("[data-propose-slot]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (!state.profileId) { showPicker(); showToast("Pick your profile first"); return; }
      const sid = btn.dataset.proposeSlot;
      state.proposeSlotId = state.proposeSlotId === sid ? null : sid;
      renderActivities();
      if (state.proposeSlotId) el.querySelector(`[data-propose-form="${sid}"] input[name="name"]`)?.focus();
    });
  });
  el.querySelectorAll("[data-propose-cancel]").forEach(btn => {
    btn.addEventListener("click", () => { state.proposeSlotId = null; renderActivities(); });
  });
  el.querySelectorAll("[data-propose-form]").forEach(form => {
    const nameInput = form.querySelector('input[name="name"]');
    const submitBtn = form.querySelector(".propose-submit");
    const syncSubmit = () => {
      const ok = Boolean(String(nameInput?.value || "").trim());
      if (submitBtn) submitBtn.disabled = !ok;
    };
    nameInput?.addEventListener("input", syncSubmit);
    syncSubmit();
    form.addEventListener("submit", e => {
      e.preventDefault();
      const sid = form.dataset.proposeForm;
      const fd = new FormData(form);
      const name = String(fd.get("name") || "").trim();
      if (!name) return;
      proposeActivity(sid, {
        name,
        area: String(fd.get("area") || "").trim(),
        proposedTime: String(fd.get("time") || "").trim(),
        note: String(fd.get("note") || "").trim()
      });
    });
  });

  wireTimeControls(el);
  wireVotes(el, "data-avote");
}

/* ---------- Picks ---------- */
const REC_FILTERS = [["all", "All"], ["guides", "From guides"], ["eat", "Eat"], ["drink", "Drink & coffee"], ["routes", "Things to do"]];
function recMatches(r, f) {
  if (f === "all") return true;
  if (f === "guides" || f === "couple") return isGuideSourced(r);
  if (f === "eat") return r.kind === "eat";
  if (f === "drink") return r.kind === "drink" || r.kind === "coffee" || r.kind === "bar";
  return false;
}
function curatorLinks(r) {
  if (usesLiveTripData()) {
    return (r.curators || []).filter(c => c.url).map(c => {
      const labels = [tripSourceLabel(c.name), tripSourceLabel(c.label)].filter(Boolean);
      return '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc([...new Set(labels)].join(" · ")) + " ↗</a>";
    }).join("");
  }
  return (r.curators || [])
    .filter(c => c.url && !(r.couple && /^(Hosts|Maia)/i.test(c.name || "")))
    .map(c =>
      '<a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.name) + (c.label && !/^Hosts/.test(c.name) ? " · " + esc(c.label) : "") + " ↗</a>")
    .join("");
}
function recCard(r) {
  const official = isGuideSourced(r);
  const links = curatorLinks(r);
  const note = [r.note, r.order].filter(Boolean).join(" ");
  const gBadge = official ? guidePickBadge(guideBadgeForItem(r) || "From guide") : "";
  return '<article class="rec-card ' + (official ? "official" : "") + '">' +
    '<div class="rec-badges">' + gBadge + (official && r.linStars ? linStars(r.linStars) : "") + (official && r.num ? '<span class="rec-num">#' + r.num + "</span>" : "") + "</div>" +
    '<div class="rec-name"><span>' + esc(r.name) + "</span></div>" +
    '<div class="rec-meta">' + esc([r.area, r.tag, official && r.linStars ? linLabel(r.linStars) : ""].filter(Boolean).join(" · ")) + "</div>" +
    (note ? '<div class="rec-note">' + esc(note) + "</div>" : "") +
    (links ? '<div class="rec-src">' + links + "</div>" : "") +
    "</article>";
}
function routeCard(rt, i) {
  return '<article class="rec-card route-card official"><div class="rec-badges">' + guidePickBadge("From guide") + '<span class="rec-num">' + (i + 1) + "</span></div>" +
    '<div class="rec-name"><span>' + esc(rt.title) + "</span></div>" + (rt.note ? '<div class="rec-note">' + esc(rt.note) + "</div>" : "") + "</article>";
}
function renderPicks() {
  const el = document.getElementById("plan-picks");
  const f = state.recFilter === "couple" ? "guides" : state.recFilter;
  const pills = '<div class="pill-group" id="recPills" style="margin-bottom:6px">' + REC_FILTERS.map(([k, l]) => '<button class="cat-pill ' + (f === k ? "active" : "") + '" data-recf="' + k + '" type="button">' + esc(l) + "</button>").join("") + "</div>";
  let body = "";
  if (f === "routes") {
    body = '<div class="rec-grid">' + COUPLE_ROUTES.map(routeCard).join("") + "</div>";
  } else {
    const guideRecs = allFoodAndGuideRecs().filter(r => isGuideSourced(r) && recMatches(r, f === "guides" ? "all" : f)).sort((a, b) => (a.num || 99) - (b.num || 99));
    const others = allFoodAndGuideRecs().filter(r => !isGuideSourced(r) && recMatches(r, f));
    if (guideRecs.length) body += '<div class="rec-group">From guides</div><div class="rec-grid">' + guideRecs.map(recCard).join("") + "</div>";
    if (f === "all" || f === "guides") body += '<div class="rec-group">Routes to try</div><div class="rec-grid">' + COUPLE_ROUTES.map(routeCard).join("") + "</div>";
    if (others.length && f !== "guides") body += '<div class="rec-group">More picks</div><div class="rec-grid">' + others.map(recCard).join("") + "</div>";
  }
  el.innerHTML = pills + body;
  el.querySelectorAll("[data-recf]").forEach(b => b.addEventListener("click", () => { state.recFilter = b.dataset.recf; renderPicks(); }));
}

/* ---------- Map (Airbnb-style: price pills, preview cards, search as the map moves) ---------- */
import { buildLiveMapData } from "/plan/live-map-data.js";
let leafletLoading = null, tripMap = null, mapGroups = {}, mapSig = "";
let stayMarkers = {}, groupMarkers = [], selectedStayId = null, programmaticMove = false, mapReady = false;
let previewIds = [], suppressCardScroll = false, regroupTimer = null;
const CITY_BOUNDS = [[40.404, -3.724], [40.453, -3.676]];
const CITY_CENTER = [40.4245, -3.7005];

/** Live trips: center on this trip's own stays or destination, never the Madrid demo center. */
function liveMapCenter() {
  if (!live.enabled) return null;
  const pts = (STAYS || []).filter(s => s && s.lat != null && s.lng != null);
  if (pts.length) {
    const lat = pts.reduce((a, s) => a + Number(s.lat), 0) / pts.length;
    const lng = pts.reduce((a, s) => a + Number(s.lng), 0) / pts.length;
    return [lat, lng];
  }
  const plan = LIVE_EXPLORE?.trip?.metadata?.plan;
  const c = [plan?.tripCenter, plan?.destination?.nuitee, plan?.destination?.duffel].find(x => x && x.latitude != null && x.longitude != null);
  if (c) return [Number(c.latitude), Number(c.longitude)];
  return null;
}

/** Places the Home live map shows for this trip. */
window.__travisMapPlaces = function () {
  if (workspaceLeft || (isBootingLiveTrip() && !LIVE_EXPLORE)) return { places: [], center: null };
  const result = buildLiveMapData({
    profiles: PROFILES,
    live: live.enabled, explore: LIVE_EXPLORE, trip: TRIP, state, venue: VENUE,
    stays: STAYS, flights: FLIGHTS, activities: allExploreActivities(),
    recommendations: RECOMMENDATIONS, attractions: ATTRACTIONS, events: WEDDING_EVENTS,
    fx: safeMapFx(),
    money: moneyText, tally: getTally, nights: getSelectedNights,
    stayCost: getStayCostForNights, groupSize, flightRoute: activeFlightRoute,
    resolve: id => resolveCatalogItem(id, state.customActivities) || resolveExplorePick(id) || RECOMMENDATIONS.find(r => r.id === id),
  });
  return {
    ...result,
    title: (TRIP && TRIP.name) || (live.enabled ? "Your trip" : "Rafa & Maia · Madrid"),
    subtitle: (TRIP && TRIP.dateLabel) || "",
  };
};
function safeMapFx() { try { return FX; } catch { return {}; } }

const defaultZoom = () => 14;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
let sharedMaps = null, sharedMapsPromise = null;
function loadSharedMaps() {
  if (!sharedMapsPromise) {
    sharedMapsPromise = import("/plan/shared-map.js").then(m => { sharedMaps = m; return m; })
      .catch(e => { sharedMapsPromise = null; throw e; });
  }
  return sharedMapsPromise;
}
function loadLeaflet() {
  if (!leafletLoading) {
    leafletLoading = loadSharedMaps().then(m => m.loadLeafletMap())
      .catch(e => { leafletLoading = null; throw e; });
    void loadSharedMaps().then(m => m.loadMapToken()).catch(() => {});
  }
  return leafletLoading;
}
function bubbleIcon(L, st, nights, selected) {
  const total = getStayCostForNights(st, nights);
  // Use fmt() so header currency taps can rewrite pins via rollPrices (same as listing cards).
  const text = st.weddingHotel ? "★ Group pick" : (total != null ? fmt(total / groupSize()) : "Group rate");
  const cls = "pbubble" + (st.weddingHotel ? " wedding" : "") + (selected ? " selected" : "");
  return L.divIcon({ className: "pbubble-wrap", html: '<div class="' + cls + '" data-stay="' + esc(st.id) + '">' + text + "</div>", iconSize: null });
}
function plainIcon(L, cls, text, size) {
  const icon = cls === "venue" ? "anchors" : cls === "sight" ? "activities" : "food";
  const svg = sharedMaps ? sharedMaps.mapIconSvg(icon) : (text || "");
  return L.divIcon({ className: "", html: '<div class="pin ' + cls + '">' + svg + "</div>", iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2 - 4] });
}
function areaShort(stay) { return String(stay.hood || stay.area || "").split(" · ")[0]; }
const stayById = id => STAYS.find(s => s.id === id);

function stayPassesFilters(st) {
  if (state.stayCat === "confirmed" && !st.confirmed) return false;
  if (state.stayCat === "guides") return !!(st.fromGuide || st.guideBadge);
  if (state.stayCat !== "all" && state.stayCat !== "confirmed" && st.category !== state.stayCat) return false;
  if (state.stayVotedOnly && getTally(st.id).details.length === 0) return false;
  return stayInSelectedAreas(st);
}
function stayInMapBounds(st) {
  if (!state.mapArea || !tripMap || st.lat == null) return true;
  return tripMap.getBounds().contains([st.lat, st.lng]);
}

const MAP_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2Z"/><path d="M9 4v14M15 6v14"/></svg>';
const LIST_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>';

function renderMapShell() {
  const el = document.getElementById("staysMap");
  if (document.getElementById("tripMap")) return;
  el.innerHTML =
    '<div class="map-areas" id="mapAreaChips" role="group" aria-label="Areas"></div>' +
    '<div class="map-legend compact">' +
    '<button type="button" data-layer="picks"><i class="lg-pick"></i>Picks <small><b class="lg-gold"></b>Guides</small></button>' +
    '<button type="button" data-layer="sights"><i class="lg-sight"></i>Sights</button>' +
    '<button type="button" id="mapVenueBtn"><i class="lg-venue"></i>Meetup spot</button></div>' +
    '<div class="map-box"><div id="tripMap"></div>' +
    '<div class="map-preview" id="mapPreview" hidden><div class="map-preview-track" id="mapPreviewTrack"></div></div></div>' +
    '<div class="map-area-foot" id="mapAreaFoot"></div>';
  el.querySelectorAll("[data-layer]").forEach(b => b.addEventListener("click", () => {
    const k = b.dataset.layer;
    state.mapLayers[k] = !state.mapLayers[k];
    syncLayerButtons();
    applyMapLayers();
  }));
  document.getElementById("mapAreaChips").addEventListener("click", e => {
    const b = e.target.closest("[data-hood]");
    if (!b) return;
    toggleArea(b.dataset.hood);
    state.mapArea = false;
    closePreview();
    renderAreaPills();
    refreshMapData(false);
    fitSelectedAreas(true);
    renderStaysListOnly();
  });
  const track = document.getElementById("mapPreviewTrack");
  track.addEventListener("click", e => {
    const vb = e.target.closest("[data-vote]");
    if (vb) { const [id, v] = vb.dataset.vote.split(":"); castVote(id, v); return; }
    if (e.target.closest("[data-listing-link]")) { e.stopPropagation(); return; }
    const open = e.target.closest("[data-open-stay]");
    if (open) { openStaySheet(open.dataset.openStay); return; }
    const close = e.target.closest("[data-close-preview]");
    if (close) closePreview();
  });
  let scrollTimer = null;
  track.addEventListener("scroll", () => {
    if (suppressCardScroll) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const cards = [...track.children];
      if (!cards.length) return;
      const mid = track.scrollLeft + track.clientWidth / 2;
      let best = 0, bd = Infinity;
      cards.forEach((c, i) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = i; } });
      const id = previewIds[best];
      if (id && id !== selectedStayId) selectStay(id, { pan: true, scrollCard: false });
    }, 120);
  }, { passive: true });
  document.getElementById("mapAreaFoot").addEventListener("click", e => {
    if (e.target.closest("[data-show-list]")) setStaysView("list");
  });
}
function syncLayerButtons() {
  document.querySelectorAll("#staysMap [data-layer]").forEach(b => b.classList.toggle("off", !state.mapLayers[b.dataset.layer]));
}
function applyMapLayers() {
  if (!tripMap) return;
  for (const k of Object.keys(mapGroups)) {
    if (state.mapLayers[k]) { if (!tripMap.hasLayer(mapGroups[k])) mapGroups[k].addTo(tripMap); }
    else if (tripMap.hasLayer(mapGroups[k])) tripMap.removeLayer(mapGroups[k]);
  }
}
function renderMapChips() {
  const chips = document.getElementById("mapAreaChips");
  if (chips) chips.innerHTML = areaPillHtml(STAYS.filter(s => state.stayCat === "all" || (state.stayCat === "confirmed" ? s.confirmed : state.stayCat === "guides" ? (s.fromGuide || s.guideBadge) : s.category === state.stayCat)));
  renderMapFoot();
}
function visibleStayCount() {
  return STAYS.filter(s => stayPassesFilters(s) && stayInMapBounds(s)).length;
}
function renderMapFoot() {
  const foot = document.getElementById("mapAreaFoot");
  if (!foot) return;
  const n = visibleStayCount();
  const names = tripAreaGroups().filter(g => areaSelected(g.key)).map(g => g.label).join(", ");
  foot.innerHTML = '<span>' + n + " stay" + (n === 1 ? "" : "s") + (state.mapArea ? " in this map area" : "") + (names ? " · " + esc(names) : "") + '</span><a href="#" data-show-list>Show list ›</a>';
}
function fitProgrammatic(fn) {
  programmaticMove = true;
  fn();
  setTimeout(() => { programmaticMove = false; }, 900);
}
function fitSelectedAreas(animate) {
  if (!tripMap) return;
  fitProgrammatic(() => {
    const el = tripMap.getContainer();
    const fit = pts => sharedMaps.fitMapPoints(tripMap, pts.map(p => [Number(p[0]), Number(p[1])]), el, !!animate && !reducedMotion, 14);
    const validStay = st => st && st.lat != null && st.lng != null && Number.isFinite(Number(st.lat)) && Number.isFinite(Number(st.lng));
    if (!state.areas.length) {
      if (live.enabled) {
        const livePts = STAYS.filter(validStay).map(st => ({ lat: Number(st.lat), lng: Number(st.lng) }));
        const data = window.__travisMapPlaces?.();
        const center = liveMapCenter();
        if (livePts.length) { fit(sharedMaps.tripViewPoints({ places: livePts, cities: data?.cities || [], center, city: null })); return; }
        const centerFallback = data?.center || center;
        if (centerFallback) { fit([centerFallback]); return; }
        if (data?.cities?.some(c => c.lat != null)) { fit(sharedMaps.tripViewPoints({ ...data, city: null })); return; }
        tripMap.setView([20, 0], 2, { animate: false });
        return;
      }
      const demoPts = STAYS.filter(validStay).map(st => ({ lat: Number(st.lat), lng: Number(st.lng) }));
      if (demoPts.length) { fit(sharedMaps.tripViewPoints({ places: demoPts, cities: [], center: CITY_CENTER, city: null })); return; }
      fit([CITY_CENTER]);
      return;
    }
    const pts = STAYS.filter(st => validStay(st) && stayInSelectedAreas(st)).map(st => [st.lat, st.lng]);
    if (pts.length) fit(pts);
    else if (live.enabled) {
      const center = liveMapCenter();
      if (center) fit([center]); else tripMap.setView([20, 0], 2, { animate: false });
    } else tripMap.fitBounds(CITY_BOUNDS, { padding: [28, 28], animate: !!animate && !reducedMotion, maxZoom: 14 });
  });
}

/* Price pills: show every price; only pills that would overlap are grouped into "price +N". */
function regroupStays() {
  if (!tripMap || !window.L || !mapGroups.stays) return;
  const L = window.L;
  const layer = mapGroups.stays;
  for (const g of groupMarkers) layer.removeLayer(g);
  groupMarkers = [];
  const nights = getSelectedNights();
  const items = Object.entries(stayMarkers).map(([id, m]) => {
    if (!layer.hasLayer(m)) layer.addLayer(m);
    return { id, m, st: stayById(id) };
  });
  const pts = items.map(it => ({ ...it, pt: tripMap.latLngToLayerPoint(it.m.getLatLng()), el: it.m.getElement() }));
  for (const it of pts) {
    const b = it.el ? it.el.querySelector(".pbubble") : null;
    it.w = b ? b.offsetWidth : 50; it.h = b ? b.offsetHeight : 24;
  }
  const overlaps = (a, b) => Math.abs(a.pt.x - b.pt.x) < (a.w + b.w) / 2 + 3 && Math.abs(a.pt.y - b.pt.y) < (a.h + b.h) / 2 + 3;
  // Greedy seed grouping: a pill joins a group only if it overlaps that group's own pill,
  // so chains of near-neighbours don't collapse into one giant "+45" group.
  const size = tripMap.getSize();
  const inView = it => it.pt.x > -40 && it.pt.y > -30 && it.pt.x < size.x + 40 && it.pt.y < size.y + 30;
  const order = pts.slice().sort((a, b) => (b.st.weddingHotel ? 1 : 0) - (a.st.weddingHotel ? 1 : 0) || (b.id === selectedStayId ? 1 : 0) - (a.id === selectedStayId ? 1 : 0) || (inView(b) ? 1 : 0) - (inView(a) ? 1 : 0));
  const seeds = [];
  const groups = {};
  for (const it of order) {
    const hit = seeds.find(sd => overlaps(sd, it));
    if (hit) groups[seeds.indexOf(hit)].push(it);
    else { seeds.push(it); groups[seeds.length - 1] = [it]; }
  }
  for (const g of Object.values(groups)) {
    if (g.length < 2) continue;
    // keep group picks and the selected stay as their own pills
    const pinned = g.filter(it => it.st.weddingHotel || it.id === selectedStayId);
    let members = g.filter(it => !pinned.includes(it));
    if (members.length < 2) continue;
    for (const it of members) layer.removeLayer(it.m);
    const priced = members.map(it => getStayCostForNights(it.st, nights)).filter(v => v != null);
    const min = priced.length ? Math.min(...priced) / groupSize() : null;
    const lat = members.reduce((a, it) => a + it.m.getLatLng().lat, 0) / members.length;
    const lng = members.reduce((a, it) => a + it.m.getLatLng().lng, 0) / members.length;
    const gm = L.marker([lat, lng], { icon: L.divIcon({ className: "pbubble-wrap", html: '<div class="pbubble group">' + (min != null ? fmt(min) : "") + '<span class="grp-n">+' + (members.length - (min != null ? 1 : 0)) + "</span></div>", iconSize: null }), zIndexOffset: 50 });
    gm.on("click", () => {
      const bounds = L.latLngBounds(members.map(it => it.m.getLatLng()));
      if (tripMap.getZoom() >= 18 || bounds.getNorthEast().equals(bounds.getSouthWest())) {
        showGroupPreview(members.map(it => it.id));
      } else sharedMaps.fitMapPoints(tripMap, members.map(it => [it.m.getLatLng().lat, it.m.getLatLng().lng]), tripMap.getContainer(), !reducedMotion, 18);
    });
    layer.addLayer(gm);
    groupMarkers.push(gm);
  }
  updateSelectedStyles();
  sharedMaps?.layoutExistingMap(tripMap);
}
function scheduleRegroup() { clearTimeout(regroupTimer); regroupTimer = setTimeout(regroupStays, 40); }
function updateSelectedStyles() {
  document.querySelectorAll("#tripMap .pbubble[data-stay]").forEach(el => el.classList.toggle("selected", el.dataset.stay === selectedStayId));
}
/** Rebuild stay price-pill icons for the active currency without refitting the map. */
function refreshStayMarkerPrices() {
  if (!tripMap || !window.L || !Object.keys(stayMarkers).length) return;
  const L = window.L;
  const nights = getSelectedNights();
  for (const [id, m] of Object.entries(stayMarkers)) {
    const st = stayById(id);
    if (!st) continue;
    m.setIcon(bubbleIcon(L, st, nights, id === selectedStayId));
  }
  // Sync regroup so group pills are in the DOM with .amt before rollPrices runs.
  clearTimeout(regroupTimer);
  regroupStays();
  mapSig = mapSignature();
}

function refreshMapData(refit) {
  if (!tripMap || !window.L) return;
  const L = window.L;
  const nights = getSelectedNights();
  for (const k of Object.keys(mapGroups)) tripMap.removeLayer(mapGroups[k]);
  mapGroups = { stays: L.layerGroup(), picks: L.layerGroup(), sights: L.layerGroup() };
  stayMarkers = {}; groupMarkers = [];
  for (const st of STAYS) {
    if (st.lat == null || st.lng == null || !stayPassesFilters(st) || !liveStayInSelectedDates(st)) continue;
    const m = L.marker([st.lat, st.lng], { icon: bubbleIcon(L, st, nights, st.id === selectedStayId), zIndexOffset: st.weddingHotel ? 800 : 100, riseOnHover: true, title: st.name, keyboard: false });
    m.on("click", () => selectStay(st.id, { pan: false, scrollCard: true }));
    mapGroups.stays.addLayer(m);
    stayMarkers[st.id] = m;
  }
  const coupleMarkers = [];
  for (const r of RECOMMENDATIONS) {
    if (r.lat == null || r.lng == null) continue;
    const m = L.marker([r.lat, r.lng], { icon: plainIcon(L, r.couple ? "pick" : "curator", "", r.couple ? 13 : 10), zIndexOffset: r.couple ? 20 : 10, title: r.name, opacity: 0.9 });
    const src = (r.curators || []).filter(c => !(r.couple && /^(Hosts|Maia)/i.test(c.name || ""))).map(c => esc(c.name)).join(", ");
    m.bindPopup((isGuideSourced(r) ? '<div class="mp-badges">' + guidePickBadge(guideBadgeForItem(r) || "From guide") + (r.linStars ? " " + linStars(r.linStars) : "") + "</div>" : "") +
      '<div class="mp-title">' + esc(r.name) + '</div><div class="mp-sub">' + esc([r.area, r.tag].filter(Boolean).join(" · ")) + (src ? " · " + src : "") + "</div>",
      { maxWidth: 220, minWidth: 140, autoPanPadding: [18, 18] });
    if (r.couple) coupleMarkers.push(m); else mapGroups.picks.addLayer(m);
  }
  for (const m of coupleMarkers) m.addTo(mapGroups.picks);
  for (const a of ATTRACTIONS) {
    L.marker([a.lat, a.lng], { icon: plainIcon(L, "sight", "", 10), title: a.name }).bindPopup('<div class="mp-title">' + esc(a.name) + "</div>", { maxWidth: 200 }).addTo(mapGroups.sights);
  }
  applyMapLayers();
  renderMapChips();
  scheduleRegroup();
  mapSig = mapSignature();
  if (selectedStayId && !stayMarkers[selectedStayId]) closePreview();
  else if (selectedStayId) renderPreviewCards();
  if (refit) fitSelectedAreas(true);
}
function mapSignature() { return [state.dates, getSelectedNights(), state.currency, state.areas.join(","), state.stayCat, state.stayVotedOnly].join("|"); }


/* ---------- photo galleries + listing links ---------- */
function stayPhotos(st) {
  if (usesLiveTripData()) {
    const own = (Array.isArray(st.photos) && st.photos.length ? st.photos : [st.photo]).map(tripItemPhoto).filter(Boolean);
    return own.length ? own : [tripFallbackPhoto()];
  }
  const list = Array.isArray(st.photos) ? st.photos.filter(Boolean) : [];
  if (st.photo && !list.length) list.unshift(st.photo);
  return list.length ? list : [st.photo].filter(Boolean);
}
function listingUrl(st) { return st.listingUrl || st.source || ""; }
function listingSiteName(url) {
  if (/airbnb\./.test(url)) return "Airbnb";
  if (/booking\.com/.test(url)) return "Booking.com";
  if (/trivago\./.test(url)) return "trivago";
  if (/vio\.com/.test(url)) return "Vio.com";
  return "the hotel site";
}
function listingBtn(st, cls) {
  const url = listingUrl(st);
  if (!url) return "";
  return '<a class="listing-btn ' + (cls || "") + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-listing-link aria-label="View listing on ' + esc(listingSiteName(url)) + ' (opens in a new tab)">View listing <span aria-hidden="true">↗</span></a>';
}
function galleryHtml(st, variant, opts = {}) {
  const photos = stayPhotos(st);
  const n = photos.length;
  const fallback = st.photo || "";
  const eagerFirst = !!opts.eager || variant === "sheet" || variant === "mpc";
  return '<div class="gal gal-' + variant + '" data-gal>' +
    '<div class="gal-track" data-gal-track>' +
    photos.map((u, i) => '<div class="gal-slide"><img src="' + esc(u) + '" alt="' + esc(st.name) + ' photo ' + (i + 1) + '" loading="' + (i === 0 && eagerFirst ? "eager" : "lazy") + '" draggable="false"' + (fallback && fallback !== u ? ' data-fallback="' + esc(fallback) + '"' : "") + ' /></div>').join("") +
    "</div>" +
    (n > 1 ? '<button type="button" class="gal-arrow gal-prev" data-gal-prev aria-label="Previous photo">‹</button><button type="button" class="gal-arrow gal-next" data-gal-next aria-label="Next photo">›</button>' +
      '<div class="gal-dots" aria-hidden="true">' + photos.map((_, i) => '<span class="' + (i === 0 ? "on" : "") + '"></span>').join("") + "</div>" +
      '<div class="gal-count">1 / ' + n + "</div>" : "") +
    "</div>";
}
function galIndex(track) { return track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0; }
function galUpdate(gal) {
  const track = gal.querySelector("[data-gal-track]");
  const i = galIndex(track);
  gal.querySelectorAll(".gal-dots span").forEach((d, k) => d.classList.toggle("on", k === i));
  const c = gal.querySelector(".gal-count");
  if (c) c.textContent = (i + 1) + " / " + track.children.length;
  const prev = gal.querySelector("[data-gal-prev]"), next = gal.querySelector("[data-gal-next]");
  if (prev) prev.disabled = i <= 0;
  if (next) next.disabled = i >= track.children.length - 1;
}
function wireGalleries(root) {
  if (!root) return;
  root.querySelectorAll("[data-gal]").forEach(gal => {
    if (gal.dataset.wired) return;
    gal.dataset.wired = "1";
    const track = gal.querySelector("[data-gal-track]");
    let raf = 0;
    track.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; galUpdate(gal); }); }, { passive: true });
    track.querySelectorAll("img").forEach(img => {
      img.addEventListener("error", () => {
        const fb = img.dataset.fallback;
        if (fb && img.getAttribute("src") !== fb) { img.removeAttribute("data-fallback"); img.src = fb; }
        else img.closest(".gal-slide").classList.add("gal-broken");
      });
    });
    // Card and map-preview thumbnails don't page photos; a sideways swipe there slides the option deck instead.
    let sx = 0, sy = 0, moved = false;
    gal.addEventListener("pointerdown", e => { sx = e.clientX; sy = e.clientY; moved = false; });
    gal.addEventListener("pointermove", e => { if (Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) moved = true; });
    gal.addEventListener("click", e => {
      const arrow = e.target.closest("[data-gal-prev],[data-gal-next]");
      if (arrow) {
        e.preventDefault(); e.stopPropagation();
        const dir = arrow.hasAttribute("data-gal-next") ? 1 : -1;
        track.scrollTo({ left: (galIndex(track) + dir) * track.clientWidth, behavior: "smooth" });
        return;
      }
      if (moved) { e.stopPropagation(); moved = false; }
    });
    galUpdate(gal);
  });
}

/* ---------- preview cards ---------- */
function previewCardHtml(st) {
  const nights = getSelectedNights();
  const total = getStayCostForNights(st, nights);
  const myVote = state.profileId ? state.votes[state.profileId]?.[st.id]?.vote : null;
  const rating = String(st.rating || "").split("/")[0];
  return '<article class="mpc" data-card="' + esc(st.id) + '">' +
    '<button class="mpc-close" type="button" data-close-preview aria-label="Close">' + ICON.x + "</button>" +
    '<div class="mpc-main" data-open-stay="' + esc(st.id) + '">' +
    galleryHtml(st, "mpc") +
    '<div class="mpc-body">' +
    (st.weddingHotel ? '<div class="mpc-badge">' + WEDDING_BADGE_INLINE + "</div>" : "") +
    '<div class="mpc-name">' + esc(st.name) + "</div>" +
    '<div class="mpc-sub">' + esc(st.area) + (rating ? " · ★ " + esc(rating) : "") + "</div>" +
    '<div class="mpc-price">' + (total != null ? fmt(total / groupSize()) + ' <span>per person · ' + nights + " night" + (nights === 1 ? "" : "s") + "</span>" : '<span class="mpc-req">' + GROUP_RATE + "</span>") + "</div>" +
    "</div></div>" +
    (voterAvatars(st.id, "mpc-avs") ? '<div class="mpc-avs-row">' + voterAvatars(st.id, "mpc-avs") + '</div>' : "") +
    '<div class="mpc-votes">' + voteButtons(st.id, myVote, "data-vote") + listingBtn(st, "listing-btn-sm") + "</div></article>";
}
function renderPreviewCards() {
  const box = document.getElementById("mapPreview");
  const track = document.getElementById("mapPreviewTrack");
  if (!box || !previewIds.length) return;
  track.innerHTML = previewIds.map(id => previewCardHtml(stayById(id))).join("");
  wireGalleries(track);
  box.hidden = false;
  scrollCardIntoView(selectedStayId);
}
function scrollCardIntoView(id) {
  const track = document.getElementById("mapPreviewTrack");
  const card = track && track.querySelector('[data-card="' + CSS.escape(id) + '"]');
  if (!card) return;
  suppressCardScroll = true;
  track.scrollTo({ left: card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2, behavior: "auto" });
  setTimeout(() => { suppressCardScroll = false; }, 250);
}
function nearbyOrder(id) {
  const st = stayById(id);
  const pool = Object.keys(stayMarkers).filter(k => k !== id).map(stayById);
  const d = s => Math.hypot((s.lat - st.lat) * 111, (s.lng - st.lng) * 85);
  pool.sort((a, b) => d(a) - d(b));
  return [id, ...pool.slice(0, 11).map(s => s.id)];
}
function selectStay(id, { pan = false, scrollCard = true } = {}) {
  if (!stayMarkers[id]) return;
  const changed = id !== selectedStayId;
  selectedStayId = id;
  if (changed || !previewIds.includes(id)) previewIds = nearbyOrder(id);
  if (tripMap) tripMap.closePopup();
  renderPreviewCards();
  if (!scrollCard) scrollCardIntoView(id);
  regroupStays();
  if (pan && tripMap) {
    const m = stayMarkers[id];
    if (!tripMap.getBounds().pad(-0.15).contains(m.getLatLng())) fitProgrammatic(() => tripMap.panTo(m.getLatLng()));
  }
}
function showGroupPreview(ids) {
  if (!ids.length) return;
  previewIds = ids.slice();
  selectedStayId = ids[0];
  renderPreviewCards();
  regroupStays();
}
function closePreview() {
  selectedStayId = null;
  previewIds = [];
  const box = document.getElementById("mapPreview");
  if (box) box.hidden = true;
  updateSelectedStyles();
  scheduleRegroup();
}

function onMapMoved() {
  scheduleRegroup();
  if (programmaticMove || !mapReady) return;
  if (!state.mapArea) state.mapArea = true;
  renderMapFoot();
  renderStaysListOnly();
}
let tripMapOpening = null;
function renderMap() {
  renderMapShell();
  syncLayerButtons();
  if (tripMapOpening) return tripMapOpening;
  const el = document.getElementById("tripMap");
  if (!el) return;
  tripMapOpening = loadSharedMaps().then(async m => {
    await m.whenMapVisible(el);
    const L = await loadLeaflet();
    openTripMap(L);
  }).catch(() => {
    if (el.isConnected && !tripMap) el.setAttribute("aria-label", "Can't connect to the map");
  }).finally(() => {
    tripMapOpening = null;
    const current = document.getElementById("tripMap");
    if (!el.isConnected && current && !tripMap) renderMap();
  });
  return tripMapOpening;
}
function openTripMap(L) {
  if (tripMap) {
    setTimeout(() => {
      if (!tripMap) return;
      tripMap.invalidateSize({ pan: false });
      if (mapSignature() !== mapSig) refreshMapData(false);
      else { renderMapChips(); scheduleRegroup(); if (selectedStayId) renderPreviewCards(); }
      if (mapFocusAreas) { mapFocusAreas = false; state.mapArea = false; fitSelectedAreas(false); }
    }, 60);
    return;
  }
    if (!document.getElementById("tripMap")) return;
    tripMap = L.map("tripMap", {
      maxZoom: 19,
      scrollWheelZoom: false,
      zoomControl: false,
      dragging: true,
      touchZoom: true,
      tap: true,
    });
    L.control.zoom({ position: "topright" }).addTo(tripMap);
    tripMap.setView(liveMapCenter() || (live.enabled ? [20, 0] : CITY_CENTER), live.enabled && !liveMapCenter() ? 2 : defaultZoom());
    if (!live.enabled) L.marker([VENUE.lat, VENUE.lng], { icon: plainIcon(L, "venue", "★", 30), zIndexOffset: 900, title: VENUE.name })
      .bindPopup('<div class="mp-title">' + esc(VENUE.name) + '</div><div class="mp-sub">Group meetup</div>', { maxWidth: 200 }).addTo(tripMap);
    sharedMaps.attachBasemap(L, tripMap);
    tripMap.on("click", () => closePreview());
    tripMap.on("moveend zoomend", onMapMoved);
    sharedMaps.watchMapResize(tripMap, () => { fitSelectedAreas(false); scheduleRegroup(); });
    refreshMapData(false);
    setTimeout(() => {
      tripMap.invalidateSize();
      fitSelectedAreas(false);
      mapFocusAreas = false;
      scheduleRegroup();
      setTimeout(() => { mapReady = true; }, 300);
    }, 60);
    const vb = document.getElementById("mapVenueBtn");
    if (vb) vb.addEventListener("click", () => {
      const on = vb.classList.toggle("showing");
      vb.classList.toggle("active-view", on);
      fitProgrammatic(() => {
        if (!on) { fitSelectedAreas(true); return; }
        const mapData = window.__travisMapPlaces?.() || { places: [], center: null };
        const anchors = mapData.places.filter(p => p.layer === "anchors").map(p => [p.lat, p.lng]);
        const cities = (mapData.cities || []).filter(c => c.lat != null && c.lng != null).map(c => [c.lat, c.lng]);
        const pts = anchors.length ? [...anchors, ...cities] : cities.length ? cities : mapData.places.map(p => [p.lat, p.lng]);
        if (!pts.length && mapData.center) pts.push(mapData.center);
        if (pts.length) sharedMaps.fitMapPoints(tripMap, pts.map(p => [Number(p[0]), Number(p[1])]), tripMap.getContainer(), false, 14);
        else { vb.classList.remove("showing", "active-view"); }
      });
    });
}

/* ---------- List / Map toggle ---------- */
let mapFocusAreas = false;
function isDesktopLayout() {
  try { return window.matchMedia("(min-width: 1024px)").matches; } catch { return false; }
}
function setStaysView(mode) {
  state.staysView = mode === "map" ? "map" : "list";
  const mapOn = state.staysView === "map";
  const split = mapOn && isDesktopLayout();
  document.getElementById("staysMap").classList.toggle("hidden", !mapOn);
  document.getElementById("staysGrid").classList.toggle("hidden", mapOn && !split);
  document.getElementById("stayDeck").classList.toggle("map-hidden", mapOn);
  document.getElementById("explore-stays")?.classList.toggle("map-mode", mapOn);
  const fab = document.getElementById("staysViewFab");
  if (fab) fab.innerHTML = mapOn ? LIST_SVG + "List" : MAP_SVG + "Map";
  if (mapOn) {
    if (!split) {
      const pad = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad")) || 148;
      const top = (document.getElementById("explore-stays") || document.getElementById("view-explore")).getBoundingClientRect().top + window.scrollY - pad - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: "auto" });
    }
    renderStays();
    renderMap();
  } else renderStays();
}

function setPlanTab(tab) {
  if (!PLAN_TABS.includes(tab)) tab = "calendar";
  state.planTab = tab;
  document.querySelectorAll("#planTabs .plan-tab").forEach(b => {
    const on = b.dataset.plan === tab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on);
  });
  PLAN_TABS.forEach(t => { const p = document.getElementById("plan-" + t); if (p) p.classList.toggle("hidden", t !== tab); });
  renderPlan();
}
function renderPlan() {
  // P2: Plan is just the Calendar. Explore owns discovery; Activities/Picks tabs removed.
  state.planTab = "calendar";
  renderCalendar();
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const M = (!reducedMotion && window.Motion) ? window.Motion : null;
let A = null;
if (!reducedMotion) {
  import("/plan/vendor/anime-5.1.0.esm.min.js").then(m => { A = m; }).catch(() => {});
}
const Ola = window.Ola || null;

const SPRING = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 };
const SPRING_SOFT = { type: "spring", stiffness: 260, damping: 30 };

function anim(targets, keyframes, options) {
  if (!M) return null;
  try { return M.animate(targets, keyframes, options); } catch { return null; }
}

const FX = { date: "2026-12-24" };
for (const [code, meta] of Object.entries(CURRENCY_CATALOG)) {
  FX[code] = { rate: meta.rate, symbol: meta.symbol, name: meta.name };
}

const LEGACY_PROFILE_IDS = {};
const renameLegacyProfile = id => LEGACY_PROFILE_IDS[id] || id;
function migrateLegacyVotes(votes) {
  if (!votes || typeof votes !== "object") return votes;
  for (const [oldId, newId] of Object.entries(LEGACY_PROFILE_IDS)) {
    if (votes[oldId]) {
      votes[newId] = { ...votes[oldId], ...(votes[newId] || {}) };
      delete votes[oldId];
    }
  }
  const dupFrom = "stay-4br-flat";
  const dupTo = "stay-api-spacious-and-bright-apartment-in-plaza-m";
  for (const person of Object.keys(votes)) {
    const items = votes[person];
    if (!items || typeof items !== "object") continue;
    if (items[dupFrom]) {
      if (!items[dupTo]) items[dupTo] = items[dupFrom];
      delete items[dupFrom];
    }
    // Remap legacy slot-prefixed activity vote IDs → canonical option IDs.
    // act-<slot>-<optId> (catalog) → <optId>; act-<slot>-prop-… → prop-…
    for (const key of Object.keys(items)) {
      const m = /^act-[^-]+-(.+)$/.exec(key);
      if (!m) continue;
      const canon = m[1];
      if (!items[canon]) items[canon] = items[key];
      delete items[key];
    }
  }
  return votes;
}


const UI_KEY = "travis_ui_state";
/** Persisted UI prefs. `nav` is omitted so load/refresh always opens Summary. */
const UI_FIELDS = ["dates", "datesOpen", "customArrive", "customDepart", "tier", "pkgSort", "fltStops", "fltSort", "fltVotedOnly", "stayCat", "staySort", "stayVotedOnly", "actMostVoted", "actVotedOnly", "areas", "planTab", "recFilter", "staysView", "resTab", "resSort", "resVotedOnly", "resNoVeto", "feedFilter", "exploreTab", "actSection", "foodFilter", "calDay", "planArrive", "planDepart", "planDatesManual"];
/** Last non-Summary tab for Travis icon toggle-back. */
let homeReturnNav = "explore";
// Live trips add their own categories below; the Madrid demo keeps the original five.
const DEMO_ACTIVITY_SECTIONS = ["all", "food", "culture", "entertainment", "outdoors", "business"];
const ACTIVITY_SECTIONS = [...DEMO_ACTIVITY_SECTIONS, ...Object.keys(LIVE_ACTIVITY_SECTIONS).filter(k => !DEMO_ACTIVITY_SECTIONS.includes(k))];
const ACTIVITY_SECTION_META = {
  all: { label: "All", plural: "experiences", icon: "grid" },
  food: { label: "Food", plural: "Food & drink", icon: "food" },
  culture: { label: "Culture", plural: "Culture", icon: "culture" },
  entertainment: { label: "Entertainment", plural: "Entertainment", icon: "entertainment" },
  outdoors: { label: "Outdoors", plural: "Outdoors", icon: "outdoors" },
  business: { label: "Business", plural: "Business", icon: "business" },
  ...Object.fromEntries(Object.entries(LIVE_ACTIVITY_SECTIONS)
    .filter(([k]) => !DEMO_ACTIVITY_SECTIONS.includes(k))
    .map(([k, label]) => [k, { label, plural: label, icon: k === "slopes" || k === "beaches" || k === "water" ? "outdoors" : "entertainment" }])),
};
const ACTIVITY_SECTION_BY_TAG = {
  Museum: "culture",
  Landmark: "culture",
  Culture: "culture",
  Views: "entertainment",
  Walk: "entertainment",
  Neighborhood: "entertainment",
  Park: "outdoors",
  Sunset: "outdoors",
  "Day trip": "outdoors",
  Shopping: "business",
};
function isFoodKind(kind) {
  return kind === "eat" || kind === "drink" || kind === "coffee" || kind === "bar" || kind === "food";
}
function activitySectionOf(item) {
  if (!item) return "entertainment";
  if (usesLiveTripData()) {
    if (item.liveTripItem && item.section && LIVE_ACTIVITY_SECTIONS[item.section]) return item.section;
    return liveActivityCategory(item, currentTripTheme());
  }
  if (item.section && ACTIVITY_SECTIONS.includes(item.section)) return item.section;
  if (isFoodKind(item.kind)) return "food";
  return ACTIVITY_SECTION_BY_TAG[item.tag] || "entertainment";
}
function liveAllActivityItems() {
  const seen = new Set();
  return [...allExploreActivities(), ...allFoodItems()].filter(item => {
    if (!item || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
function liveSectionItems(section, filterDates = true) {
  const food = section === "food" ? exploreFoodItems() : allFoodItems();
  const pool = section === "all"
    ? [...allExploreActivities(), ...allFoodItems()]
    : [...allExploreActivities(), ...food];
  const seen = new Set();
  const items = pool.filter(item => {
    if (!item || seen.has(item.id)) return false;
    seen.add(item.id);
    if (section !== "all" && activitySectionOf(item) !== section) return false;
    if (section === "food" && !isFoodKind(item.kind) && !foodMatches(item, state.foodFilter)) {
      // Activities stored as food-like places still belong here unless a subfilter is active.
      if (state.foodFilter && state.foodFilter !== "all") return false;
    }
    return true;
  });
  return filterDates ? partitionActivitiesByDates(items).visible : items;
}
function liveActivitySections() {
  return ["all", ...themeCategoryOrder(currentTripTheme())].filter((id, i) => {
    if (id === "all") return liveSectionItems("all").length > 0;
    return liveSectionItems(id).length > 0;
  });
}
function normalizeLiveActivitySection() {
  if (!live.enabled) return;
  if (state.actSection && state.actSection !== "all" && !liveActivitySections().includes(state.actSection)) state.actSection = "all";
}
function activitySectionCount(section) {
  if (live.enabled) return liveSectionItems(section).length;
  if (section === "food") return exploreFoodItems().length;
  if (section === "all") {
    const acts = partitionActivitiesByDates(allExploreActivities()).visible;
    return acts.length + allFoodItems().length;
  }
  const acts = partitionActivitiesByDates(
    allExploreActivities().filter(a => activitySectionOf(a) === section)
  ).visible;
  return acts.length;
}
function itemsForActivitySection(section) {
  if (live.enabled) return liveSectionItems(section);
  if (section === "food") return exploreFoodItems();
  if (section === "all") {
    const acts = partitionActivitiesByDates(allExploreActivities()).visible;
    return [...acts, ...allFoodItems()];
  }
  return partitionActivitiesByDates(
    allExploreActivities().filter(a => activitySectionOf(a) === section)
  ).visible;
}
function activityOutsideCount(section = "all") {
  if (live.enabled) return partitionActivitiesByDates(liveSectionItems(section, false)).outside.length;
  if (section === "food") return 0;
  const pool = section === "all"
    ? allExploreActivities()
    : allExploreActivities().filter(a => activitySectionOf(a) === section);
  return partitionActivitiesByDates(pool).outside.length;
}
function readUiState() {
  try {
    let rawText = localStorage.getItem(tripStorageKey("ui_state"));
    if (rawText == null && boundStorageTripId === MADRID_CANONICAL_TRIP_ID) {
      rawText = localStorage.getItem(UI_KEY);
    }
    const raw = JSON.parse(rawText || "null");
    return raw && typeof raw === "object" ? raw : {};
  } catch { return {}; }
}
function saveUiState() {
  if (typeof workspaceLeft !== "undefined" && workspaceLeft) return;
  try {
    const out = {};
    for (const k of UI_FIELDS) out[k] = state[k];
    if (live.enabled) out.dates = "d0";
    localStorage.setItem(tripStorageKey("ui_state"), JSON.stringify(out));
  } catch {}
}
function applySavedUiState() {
  const saved = readUiState();
  const params = new URLSearchParams(location.search);
  for (const k of UI_FIELDS) {
    if (!(k in saved)) continue;
    if (k === "planTab" && params.get("plan")) continue;
    if (k === "exploreTab" && params.get("explore")) continue;
    if (k === "areas") {
      if (Array.isArray(saved.areas)) state.areas = saved.areas.filter(a => typeof a === "string").slice(0, 20);
      continue;
    }
    if (k === "datesOpen") {
      state.datesOpen = saved.datesOpen !== false;
      continue;
    }
    if (k === "customArrive" || k === "customDepart") {
      state[k] = normalizeIsoDate(saved[k]) || null;
      continue;
    }
    if (k === "planArrive" || k === "planDepart") {
      state[k] = normalizeIsoDate(saved[k]) || null;
      continue;
    }
    if (k === "planDatesManual") {
      state.planDatesManual = !!saved.planDatesManual;
      continue;
    }
    state[k] = saved[k];
  }
  migrateLegacyNav();
  const exploreParam = params.get("explore") || params.get("sub") || exploreTabFromWorkspaceLocation();
  if (exploreParam === "food") {
    state.exploreTab = "activities";
    state.actSection = "food";
  } else if (EXPLORE_TABS.includes(exploreParam)) {
    state.exploreTab = exploreParam;
  }
  // Path section wins; else legacy ?tab=; else Summary on bare `/t/<code>` or `/plan`.
  const pathNav = navFromWorkspaceLocation();
  const tabParam = params.get("tab");
  if (pathNav && pathNav !== "home") state.nav = pathNav;
  else if (tabParam === "votes") state.nav = "results";
  else if (tabParam && VIEWS.includes(tabParam)) state.nav = tabParam;
  else state.nav = "home";
  if (!VIEWS.includes(state.nav)) state.nav = "home";
  if (!EXPLORE_TABS.includes(state.exploreTab)) state.exploreTab = "flights";
  if (!ACTIVITY_SECTIONS.includes(state.actSection)) state.actSection = "all";
  if (state.dates === "custom" && !customDateWindow()) state.dates = "all";
  if (state.dates !== "all" && state.dates !== "custom" && !DATE_WINDOWS.some(w => w.key === state.dates)) {
    state.dates = "all";
  }
}
function migrateLegacyNav() {
  if (state.nav === "flights") { state.nav = "explore"; state.exploreTab = "flights"; }
  else if (state.nav === "stays" || state.nav === "packages") { state.nav = "explore"; state.exploreTab = "stays"; }
  else if (state.nav === "food") { state.nav = "explore"; state.exploreTab = "activities"; state.actSection = "food"; }
  if (state.exploreTab === "food") {
    state.exploreTab = "activities";
    if (!ACTIVITY_SECTIONS.includes(state.actSection) || state.actSection === "all") state.actSection = "food";
  }
}
function syncFilterControls() {
  document.querySelectorAll("#stayCatPills [data-scat]").forEach(b => b.classList.toggle("active", b.dataset.scat === state.stayCat));
  document.querySelectorAll("#stopPills [data-stops]").forEach(b => b.classList.toggle("active", b.dataset.stops === state.fltStops));
  document.querySelectorAll("#tierPills .cat-pill").forEach(b => b.classList.toggle("active", b.dataset.tier === state.tier));
  document.querySelectorAll("#resTabPills .cat-pill").forEach(b => b.classList.toggle("active", b.dataset.rtab === state.resTab));
  document.querySelectorAll("#planTabs .plan-tab").forEach(b => b.classList.toggle("active", b.dataset.plan === state.planTab));
  const staySort = document.getElementById("staySort");
  if (staySort) staySort.value = state.staySort;
  const resSort = document.getElementById("resSort");
  if (resSort) resSort.value = state.resSort;
  const fltSort = document.getElementById("fltSort");
  if (fltSort && state.fltSort) fltSort.value = state.fltSort;
}


/** ONE Madrid trip id everywhere. Aliases migrate here (fixes "2 Madrid projects"). */
const MADRID_CANONICAL_TRIP_ID = "rafa-maia-madrid-2027";
const MADRID_SHARE_CODE = "mad-9k4x7p2q";
const MADRID_TRIP_ID_ALIASES = new Set([
  "rafa-maia-madrid-2027",
  "trip_demo_madrid",
  "madrid-2027",
  "mad-9k4x7p2q",
  "madr27",
  "MADR27",
]);
const DEMO_V2_KEY = "travis_demo_v2";

function canonicalizeMadridTripId(raw) {
  const id = String(raw || "").trim();
  if (!id) return MADRID_CANONICAL_TRIP_ID;
  if (MADRID_TRIP_ID_ALIASES.has(id) || MADRID_TRIP_ID_ALIASES.has(id.toLowerCase())) {
    return MADRID_CANONICAL_TRIP_ID;
  }
  const compact = id.toLowerCase().replace(/[\s_-]+/g, "");
  if (compact === "mad9k4x7p2q" || compact === "madr27") return MADRID_CANONICAL_TRIP_ID;
  return id;
}

function shareCodeMatchKeyLocal(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "")
    .replace(/[oil]/g, (ch) => (ch === "o" ? "q" : "j"));
}

function canonicalizeShareCodeLocal(raw) {
  const key = shareCodeMatchKeyLocal(raw);
  if (!key) return "";
  if (key === "madr27" || key === "mad9k4x7p2q") return MADRID_SHARE_CODE;
  const slug = String(raw || "").trim().toLowerCase();
  if (MADRID_TRIP_ID_ALIASES.has(slug)) return MADRID_SHARE_CODE;
  // Non-hash Postgres slugs keep their exact form.
  if (/^[a-z0-9]+-[a-z0-9]+$/.test(slug) && !/^[23456789abcdefghjkmnpqrstuvwxyz]{3}-[23456789abcdefghjkmnpqrstuvwxyz]{8}$/.test(slug)) {
    return slug;
  }
  const dashed = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
  const m = dashed.match(
    /^([23456789abcdefghjkmnpqrstuvwxyz]{3})-([23456789abcdefghjkmnpqrstuvwxyz]{8})$/,
  );
  if (m) return `${m[1]}-${m[2]}`;
  if (key.length === 11) return `${key.slice(0, 3)}-${key.slice(3)}`;
  return key;
}

function readDemoTrips() {
  try {
    const raw = localStorage.getItem(DEMO_V2_KEY);
    if (!raw) return [];
    const demo = JSON.parse(raw);
    return Array.isArray(demo?.trips) ? demo.trips : [];
  } catch {
    return [];
  }
}

/** Resolve a legacy `?trip=` value (internal id or share code) → canonical share code. */
function resolveShareCodeFromTripParam(raw) {
  const value = String(raw || "").trim();
  if (!value) return MADRID_SHARE_CODE;
  const asMadrid = canonicalizeMadridTripId(value);
  if (asMadrid === MADRID_CANONICAL_TRIP_ID) return MADRID_SHARE_CODE;

  const trips = readDemoTrips();
  const byId = trips.find((t) => t && (t.id === value || t.id === asMadrid));
  if (byId?.shareCode) return canonicalizeShareCodeLocal(byId.shareCode);

  const needle = shareCodeMatchKeyLocal(value);
  if (needle) {
    const byCode = trips.find(
      (t) => t?.shareCode && shareCodeMatchKeyLocal(t.shareCode) === needle,
    );
    if (byCode?.shareCode) return canonicalizeShareCodeLocal(byCode.shareCode);
  }

  const asCode = canonicalizeShareCodeLocal(value);
  if (
    asCode &&
    /^[23456789abcdefghjkmnpqrstuvwxyz]{3}-[23456789abcdefghjkmnpqrstuvwxyz]{8}$/.test(asCode)
  ) {
    return asCode;
  }
  return null;
}

/**
 * Legacy bookmarks: `/plan?trip=<idOrCode>` → `/t/<code>`.
 * Bare `/plan` stays (Madrid demo). Skip `/plan/index.html` embeds.
 */
function redirectLegacyPlanQueryToSharePath() {
  try {
    const path = location.pathname.replace(/\/+$/, "") || "/";
    if (path !== "/plan") return;
    const params = new URLSearchParams(location.search);
    const tripQ = params.get("trip");
    if (!tripQ) return;
    const code = resolveShareCodeFromTripParam(tripQ);
    if (!code) return;
    const next = new URL(`/t/${code}`, location.origin);
    const tab = params.get("tab");
    // Prefer path sections over legacy ?tab= when we already know the mapping.
    if (tab === "votes") next.pathname = `/t/${code}/votes`;
    else if (tab === "explore" || tab === "plan" || tab === "tab") next.pathname = `/t/${code}/${tab}`;
    else if (tab) next.searchParams.set("tab", tab);
    const explore = params.get("explore") || params.get("sub");
    if (explore && (tab === "explore" || !tab)) {
      next.pathname = `/t/${code}/explore`;
      if (explore !== "flights") next.searchParams.set("sub", explore === "food" ? "activities" : explore);
    }
    const linkedItem = parseItemLink(params);
    if (linkedItem) next.searchParams.set("item", itemValue(linkedItem.kind, linkedItem.id));
    next.hash = location.hash;
    location.replace(next.pathname + next.search + next.hash);
  } catch {}
}
redirectLegacyPlanQueryToSharePath();

/** Active trip id from `/t/<code>` path (optional section) or legacy `?trip=`. */
function activeTripIdFromPath() {
  try {
    const m = workspacePathname().match(/^\/t\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?$/i);
    if (!m?.[1]) return null;
    const code = canonicalizeShareCodeLocal(m[1]);
    if (!code) return null;
    if (shareCodeMatchKeyLocal(code) === shareCodeMatchKeyLocal(MADRID_SHARE_CODE)) {
      return MADRID_CANONICAL_TRIP_ID;
    }
    const trips = readDemoTrips();
    const needle = shareCodeMatchKeyLocal(code);
    const hit = trips.find(
      (t) => t?.shareCode && shareCodeMatchKeyLocal(t.shareCode) === needle,
    );
    if (hit?.id) return hit.id;
    // Live Postgres trip: use share code as the workspace id until hydrate sets TRIP.id.
    return code;
  } catch {
    return null;
  }
}

function activeTripId() {
  try {
    const embedded = embeddedLiveSlug();
    if (embedded) return embedded;
    const fromPath = activeTripIdFromPath();
    if (fromPath) return canonicalizeMadridTripId(fromPath);
    const q = new URLSearchParams(location.search).get("trip");
    if (q) {
      const asMadrid = canonicalizeMadridTripId(q);
      if (asMadrid === MADRID_CANONICAL_TRIP_ID) return MADRID_CANONICAL_TRIP_ID;
      // Share code in ?trip= → resolve to internal id when possible.
      const code = canonicalizeShareCodeLocal(q);
      if (code && code !== q) {
        const trips = readDemoTrips();
        const needle = shareCodeMatchKeyLocal(code);
        const hit = trips.find(
          (t) => t?.shareCode && shareCodeMatchKeyLocal(t.shareCode) === needle,
        );
        if (hit?.id) return hit.id;
      }
      return asMadrid;
    }
  } catch {}
  return canonicalizeMadridTripId((typeof TRIP !== "undefined" && TRIP.id) || MADRID_CANONICAL_TRIP_ID);
}

function activeShareCode() {
  try {
    const fromPath = workspacePathname().match(/^\/t\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?$/i);
    if (fromPath?.[1]) {
      const code = canonicalizeShareCodeLocal(fromPath[1]);
      if (code) return code;
    }
  } catch {}
  const id = activeTripId();
  if (id === MADRID_CANONICAL_TRIP_ID) return MADRID_SHARE_CODE;
  const trips = readDemoTrips();
  const hit = trips.find((t) => t && t.id === id);
  if (hit?.shareCode) return canonicalizeShareCodeLocal(hit.shareCode);
  return MADRID_SHARE_CODE;
}

function isMadridDemoShareCode(code) {
  return shareCodeMatchKeyLocal(code) === shareCodeMatchKeyLocal(MADRID_SHARE_CODE);
}

/* ---------------- live Postgres trip (votes + Tab) ---------------- */
const live = {
  enabled: false,
  slug: "",
  tripId: "",
  memberId: null,
  idMap: buildExploreIdMap(null),
  votesSig: "",
  ledgerSig: "",
  membersSig: "",
  notificationsSig: "",
  serverNotifications: [],
  unreadServerCount: 0,
  pendingWrites: 0,
  writeSeq: 0,
  poller: null,
  localVotes: {},
};

function liveApi(path) {
  return `/api/trips/${encodeURIComponent(live.slug)}/${path}`;
}

function syncLiveMembers(members) {
  const next = liveProfilesFromMembers(members);
  if (Array.isArray(live.crew)) {
    const order = new Map(live.crew.map((g, i) => [g.memberId, i]));
    for (const p of next) {
      const g = live.crew.find(entry => entry.memberId === p.id);
      if (!g) continue;
      if (g.placeholder && p.label === g.name && g.shortLabel) {
        p.label = g.shortLabel;
        p.initials = g.shortLabel;
      }
      if (p.tag !== "Captain") {
        p.tag = g.ageGroup === "child" ? "Child" + (g.age !== undefined ? ", " + g.age : "")
          : g.ageGroup === "infant" ? "Infant"
          : g.claimStatus === "open" ? "Invited" : p.tag;
      }
      if (g.rooming) p.roomType = g.rooming === "solo" ? "solo" : "shared";
    }
    next.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
  }
  const sig = JSON.stringify(next);
  if (sig === live.membersSig) return false;
  live.membersSig = sig;
  PROFILES.length = 0;
  PROFILES.push(...next);
  return true;
}

// A traveler photo was turned into an avatar: refresh members in place.
window.addEventListener("travis:crew-avatar", async () => {
  if (!live.enabled || !live.slug) return;
  try {
    const r = await fetch(liveApi("votes"), { cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) return;
    if (applyLiveVotes(j)) {
      try { renderAll(); } catch { /* ok */ }
      try { updateProfileBtn(); } catch { /* ok */ }
    }
  } catch { /* keep current avatars */ }
});

function bindLiveViewer(memberId) {
  if (!memberId || !getProfile(memberId)) return;
  live.memberId = memberId;
  if (state.profileId !== memberId) {
    state.profileId = memberId;
    state.myContact = loadLocalMyContact(memberId);
  }
  updateProfileBtn();
}

function applyLiveVotes(j) {
  if (!j?.ok || !j.votes) return false;
  const membersChanged = Array.isArray(j.members) && syncLiveMembers(j.members);
  bindLiveViewer(j.memberId);
  const sig = JSON.stringify(j.votes);
  state.votesLoadOk = true;
  if (sig === live.votesSig && !membersChanged) return false;
  live.votesSig = sig;
  state.votes = mergeLocalLiveVotes(liveVotesToUi(j.votes, live.idMap));
  try { localStorage.setItem(tripStorageKey("votes_cache"), JSON.stringify(state.votes)); } catch {}
  return true;
}

function applyLiveLedger(j) {
  if (!j?.ok || !Array.isArray(j.entries)) return false;
  const sig = JSON.stringify(j.entries.map((e) => e.id));
  if (sig === live.ledgerSig) return false;
  live.ledgerSig = sig;
  tabExpenses = ledgerEntriesToTabExpenses(j.entries, live.tripId);
  return true;
}

/** Items without an explore_items row (local ideas) keep their votes on this device. */
function mergeLocalLiveVotes(votes) {
  for (const [memberId, ballot] of Object.entries(live.localVotes || {})) {
    votes[memberId] = { ...(ballot || {}), ...(votes[memberId] || {}) };
  }
  return votes;
}

function saveLocalLiveVote(itemId, entry) {
  const memberId = live.memberId;
  if (!memberId) return;
  const ballot = (live.localVotes[memberId] ||= {});
  if (entry) ballot[itemId] = entry;
  else delete ballot[itemId];
  try { localStorage.setItem(tripStorageKey("local_votes"), JSON.stringify(live.localVotes)); } catch {}
}

async function liveGet(path, signal) {
  const slug = live.slug;
  // A hung background poll must not hold the poller (or the connection pool) open.
  const timeout = tripFetchSignal(10000);
  let combined = signal;
  try {
    if (timeout && signal && typeof AbortSignal.any === "function") combined = AbortSignal.any([signal, timeout]);
    else if (timeout && signal && typeof AbortController === "function") {
      // Older Safari has no AbortSignal.any: forward both aborts by hand.
      const merged = new AbortController();
      const stop = () => merged.abort();
      if (signal.aborted || timeout.aborted) stop();
      else {
        signal.addEventListener("abort", stop, { once: true });
        timeout.addEventListener("abort", stop, { once: true });
      }
      combined = merged.signal;
    } else if (timeout && !signal) combined = timeout;
  } catch {}
  const r = await fetch(liveApi(path), { cache: "no-store", signal: combined });
  const json = await (r.ok ? r.json().catch(() => null) : null);
  if (workspaceLeft || slug !== live.slug) return null;
  if (workspaceTripIsStale()) {
    workspaceMissedRefresh = true;
    return null;
  }
  return json;
}

function applyLiveNotifications(j) {
  if (!j?.ok || !Array.isArray(j.notifications)) return false;
  const sig = JSON.stringify(j.notifications.map((n) => [n.id, n.unread]));
  if (sig === live.notificationsSig) return false;
  live.notificationsSig = sig;
  live.serverNotifications = j.notifications;
  live.unreadServerCount = Number(j.unreadCount) || 0;
  return true;
}

async function refreshLiveTrip(signal) {
  if (!live.enabled || live.pendingWrites) return;
  const seq = live.writeSeq;
  const [votes, ledger, notifications] = await Promise.all([
    liveGet("votes", signal).catch(() => null),
    liveGet("ledger", signal).catch(() => null),
    liveGet("notifications", signal).catch(() => null),
  ]);
  if (signal?.aborted || live.pendingWrites || seq !== live.writeSeq) return;
  const focused = document.activeElement;
  if (signal && focused && /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName) && !focused.closest("#sheetContent")) return;
  const votesChanged = applyLiveVotes(votes);
  const ledgerChanged = applyLiveLedger(ledger);
  const notiChanged = applyLiveNotifications(notifications);
  if (votesChanged || ledgerChanged) withPreservedScroll(() => renderAll());
  else if (notiChanged) {
    renderActivityFeed();
    updateBellBadge();
  }
}

async function postLiveVote(body) {
  // Proposals, notes, and final picks have no Postgres table yet; keep them on this device.
  if (body.action) {
    if (body.action === "note") {
      for (const n of state.notes[body.itemId] || []) delete n.pending;
    }
    if (body.action === "propose") saveLocalLiveVote(body.id, state.votes[body.voter]?.[body.id]);
    return { ok: true, votes: state.votes, notes: state.notes, proposals: state.proposals, round2: state.round2 };
  }
  const exploreItemId = live.idMap.toDb.get(String(body.itemId || ""));
  if (!exploreItemId) {
    saveLocalLiveVote(body.itemId, state.votes[body.voter]?.[body.itemId] || null);
    return { ok: true, votes: state.votes };
  }
  live.pendingWrites += 1;
  live.writeSeq += 1;
  try {
    const r = await fetch(liveApi("votes"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ exploreItemId, value: body.vote || null, note: body.comment || "" }),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.ok) {
      const err = new Error(j?.error || "Save failed (" + r.status + ")");
      err.status = r.status;
      throw err;
    }
    live.votesSig = JSON.stringify(j.votes);
    return { ok: true, votes: mergeLocalLiveVotes(liveVotesToUi(j.votes, live.idMap)) };
  } finally {
    live.pendingWrites -= 1;
  }
}

async function postLiveLedger(body) {
  const r = await fetch(liveApi("ledger"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.ok) throw new Error(j?.error || "Could not save Tab entry");
  if (!workspaceLeft) applyLiveLedger(j);
  return j;
}

async function writeLiveLedger(bodies) {
  live.pendingWrites += 1;
  live.writeSeq += 1;
  try {
    for (const body of bodies) await postLiveLedger(body);
  } catch (err) {
    showToast(err?.message || "Could not save Tab entry");
    live.ledgerSig = "";
  } finally {
    live.pendingWrites -= 1;
  }
  renderAll();
  void refreshLiveTrip();
}

/** Pick up the generated trip cover once background generation finishes. */
let liveCoverTriggeredSlug = "";
let liveCoverPending = false;
let liveCoverSeenGenerating = "";
function applyLiveCover(url) {
  const secure = typeof url === "string" && !/madrid-wedding-cover|madrid-group/i.test(url) ? url : "";
  TRIP.coverUrl = secure;
  TRIP.splash = buildLiveSplashConfig({
    name: TRIP.name,
    location: TRIP.location,
    dateLabel: TRIP.dateLabel,
    coverUrl: secure,
  });
  applyTripChrome();
  document.querySelectorAll("img.home-hero-img").forEach((img) => {
    if (secure) {
      img.src = secure;
      img.style.display = "";
    } else {
      img.removeAttribute("src");
      img.style.display = "none";
    }
  });
}
function watchLiveCover(trip, attempt = 0) {
  if (workspaceLeft) return;
  if (trip?.slug && live.slug && !sameWorkspaceTrip(trip.slug, live.slug)) return;
  if (!live.enabled || !live.slug) {
    liveCoverPending = false;
    return;
  }
  const slug = live.slug;
  const meta = trip?.metadata || {};
  const status = meta.coverStatus || meta.cover_status || "";
  if (status === "generating" && liveCoverTriggeredSlug === slug) liveCoverSeenGenerating = slug;
  const existing = meta.coverImageUrl || meta.cover_image_url || "";
  if (!needsLiveCover(meta)) {
    liveCoverPending = false;
    if (attempt > 0 && existing) applyLiveCover(existing);
    return;
  }
  if (attempt === 0) {
    const started = Date.parse(meta.coverStartedAt || "");
    const stale = !Number.isFinite(started) || Date.now() - started >= 3 * 60_000;
    const inProgress = (status === "queued" || status === "generating") && !stale;
    const viewer = LIVE_EXPLORE?.viewer;
    const canGenerate = viewer?.role === "captain";
    const destination = String(trip?.destination || "").trim();
    liveCoverPending = true;
    if (!inProgress && (!canGenerate || !destination)) {
      liveCoverPending = false;
      return;
    }
    if (!inProgress && liveCoverTriggeredSlug !== slug) {
      liveCoverTriggeredSlug = slug;
      fetch("/api/trips/" + encodeURIComponent(slug) + "/generate-cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ async: true }),
      }).then((res) => {
        if (!res.ok && live.slug === slug) liveCoverPending = false;
      }).catch(() => {
        if (live.slug === slug) liveCoverPending = false;
      });
    }
  } else if (
    (status === "failed" || status === "ready" || !status) &&
    // The async request may not have replaced the previous state yet.
    (liveCoverTriggeredSlug !== slug || attempt >= 5 || (status === "failed" && liveCoverSeenGenerating === slug))
  ) {
    liveCoverPending = false;
    return;
  }
  // Poll quickly while the opening splash can still show the image.
  if (attempt >= 40) {
    liveCoverPending = false;
    return;
  }
  const delay = attempt < 15 ? 1000 : 4000;
  setTimeout(async () => {
    if (live.slug !== slug) return;
    try {
      const res = await fetch("/api/trips/" + encodeURIComponent(slug), { cache: "no-store" });
      const json = res.ok ? await res.json() : null;
      if (live.slug !== slug) return;
      watchLiveCover(json?.trip || trip, attempt + 1);
    } catch {
      if (live.slug === slug) watchLiveCover(trip, attempt + 1);
    }
  }, delay);
}

function startLiveTrip() {
  if (!live.enabled || live.poller) return;
  watchLiveCover(LIVE_EXPLORE?.trip);
  live.poller = createVisiblePoller({ intervalMs: 5000, run: refreshLiveTrip });
  window.addEventListener("pagehide", (e) => {
    if (!e.persisted) live.poller?.stop();
  });
}

// Each workspace document belongs to one trip, even if its parent navigates elsewhere.
let workspaceOwnerCode = "";
let workspaceLeft = false;
let workspaceHydrationSeq = 0;
let workspaceAppliedSeq = 0;
let workspaceMissedRefresh = false;

function workspaceOwner() {
  if (!workspaceOwnerCode) workspaceOwnerCode = embeddedLiveSlug() || activeShareCode() || "";
  return workspaceOwnerCode;
}

function sameWorkspaceTrip(a, b) {
  if (!a || !b) return false;
  const key = (value) => {
    const id = canonicalizeMadridTripId(value);
    return shareCodeMatchKeyLocal(id === MADRID_CANONICAL_TRIP_ID ? MADRID_SHARE_CODE : id);
  };
  return key(a) === key(b);
}

function workspaceAddressCode() {
  try {
    const path = workspacePathname() || "";
    const trip = path.match(/^\/t\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?$/i);
    if (trip) return trip[1];
    if (/^\/demo\/madrid(?:\/|$)/i.test(path)) return MADRID_SHARE_CODE;
    if (window.top === window) return activeShareCode() || "";
  } catch {}
  return "";
}

/** True when the visible address belongs to a different trip than this document. */
let workspaceSawOwnAddress = false;
function workspaceTripIsStale() {
  if (workspaceLeft) return true;
  const owner = workspaceOwner();
  const address = workspaceAddressCode();
  if (!owner || !address) return false;
  if (sameWorkspaceTrip(owner, address) || (live.slug && sameWorkspaceTrip(live.slug, address))) {
    workspaceSawOwnAddress = true;
    return false;
  }
  // A prefetched frame can start loading before the parent address reaches its trip.
  return window.top === window ? true : workspaceSawOwnAddress;
}

function leaveWorkspaceTrip() {
  if (workspaceLeft) return;
  saveUiState();
  workspaceLeft = true;
  window.__travisTripLoading?.leave();
  FLIGHTS = [];
  STAYS = [];
  for (const list of [ACTIVITY_SLOTS, COUPLE_ROUTES, ATTRACTIONS, RECOMMENDATIONS, EXPLORE_ACTIVITIES, WEDDING_EVENTS]) {
    list.length = 0;
  }
  TRIP.coverUrl = "";
  TRIP.splash = buildLiveSplashConfig({ loading: true });
  applyTripChrome();
  const home = document.getElementById("homeSummary");
  home?.replaceChildren();
  const map = document.getElementById("homeMapFrame");
  map?.removeAttribute("src");
  const overlay = document.getElementById("homeMapOverlay");
  if (overlay) {
    overlay.hidden = true;
    overlay.classList.add("hidden");
  }
}

window.__travisLeaveTrip = leaveWorkspaceTrip;

/** Restore this document if Back brings it out of the browser cache. */
window.addEventListener("pageshow", (event) => {
  if (!event.persisted || !workspaceLeft) return;
  // Start clean rather than revealing a workspace whose trip data was cleared.
  location.reload();
});

/**
 * For any real Postgres trip (not Madrid demo), load ranked Explore from
 * GET /api/trips/[slug]. Madrid keeps static data.js unchanged.
 */
function tripFetchSignal(ms) {
  try {
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      return AbortSignal.timeout(ms);
    }
    if (typeof AbortController === "function") {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    }
  } catch {}
  return undefined;
}

async function hydrateLiveExplore() {
  if (workspaceLeft) return null;
  const code = workspaceOwner();
  const requestSeq = ++workspaceHydrationSeq;
  if (!code || isMadridDemoShareCode(code)) {
    LIVE_EXPLORE = null;
    FLIGHTS = BASE_FLIGHTS.slice();
    STAYS = BASE_STAYS.slice();
    return null;
  }

  try {
    const res = await fetch(`/api/trips/${encodeURIComponent(code)}`, {
      cache: "no-store",
      signal: tripFetchSignal(12000),
    });
    const json = await res.json().catch(() => null);
    if (workspaceLeft || requestSeq < workspaceAppliedSeq) return null;
    if (json?.trip) {
      const matches =
        (!json.trip.slug && !json.trip.id) ||
        sameWorkspaceTrip(json.trip.slug, code) ||
        String(json.trip.id || "") === code;
      if (!matches) return null;
    }
    // Do not paint a response into a document whose visitor has opened another trip.
    if (workspaceTripIsStale()) {
      workspaceMissedRefresh = true;
      return null;
    }
    workspaceAppliedSeq = requestSeq;
    if (!res.ok || !json?.ok || json.demo) {
      LIVE_EXPLORE = null;
      return null;
    }

    LIVE_EXPLORE = json;
    const liveFlights = Array.isArray(json.flights) ? json.flights : [];
    const liveStays = Array.isArray(json.stays) ? json.stays : [];
    FLIGHTS = liveFlights.length ? liveFlights : [];
    STAYS = liveStays.length ? liveStays : [];

    live.enabled = true;
    STAYS = STAYS.map(st => st ? { ...st, categoryLabel: liveStayCategoryLabel(st) } : st);
    live.slug = json.trip?.slug || code;
    live.tripId = json.trip?.id || "";
    live.idMap = buildExploreIdMap(json);
    window.__TRAVIS_TRIP_SHARE_CODE = live.slug;
    live.crew = json.trip?.metadata?.crewProfiles && Array.isArray(json.trip.metadata.guestRoster)
      ? json.trip.metadata.guestRoster : null;
    syncLiveMembers(json.members);
    state.profileId = null;
    try { live.localVotes = JSON.parse(readTripCache("local_votes") || "{}") || {}; } catch { live.localVotes = {}; }
    state.votes = mergeLocalLiveVotes({});
    state.activity = [];
    state.presence = {};
    tabExpenses = [];
    bindLiveViewer(json.viewer?.memberId);
    updateProfileBtn();
    document.getElementById("pickerOverlay")?.classList.add("hidden");
    applyLiveCatalog(json);

    if (json.trip) {
      const t = json.trip;
      TRIP.id = t.id || TRIP.id;
      TRIP.shareCode = t.slug || code;
      TRIP.liveSlug = live.slug;
      TRIP.name = t.title || TRIP.name;
      TRIP.location = (t.destination || "").split(",")[0].trim() || TRIP.name;
      TRIP.city = TRIP.location;
      const itinerary = t.metadata?.plan?.cityItinerary;
      if (Array.isArray(itinerary) && itinerary.length >= 2) TRIP.location = itinerary.map(c => c.city).join(" · ");
      TRIP.country = (t.destination || "").split(",").slice(1).join(",").trim();
      const planMeta = t.metadata?.plan || {};
      TRIP.countryCode = planMeta?.destination?.countryCode || "";
      TRIP.originCountryCode = planMeta?.origin?.countryCode || t.metadata?.originCountryCode || "";
      TRIP.currencies = Array.isArray(t.metadata?.currencies) ? t.metadata.currencies : null;
      TRIP.currency = t.currency || TRIP.currency;
      state.currencyOptions = defaultCurrencyOptions();
      if (!state.currencyOptions.includes(state.currency)) {
        state.currency = state.currencyOptions[0] || "USD";
      }
      TRIP.coverUrl =
        t.metadata?.coverStatus === "ready" && t.metadata?.coverImageUrl
          ? t.metadata.coverImageUrl
          : (t.metadata?.coverImageUrl || "");
      if (/madrid-wedding-cover|madrid-group/i.test(TRIP.coverUrl)) TRIP.coverUrl = "";
      TRIP.dateLabel = "Dates TBD";
      if (t.startDate && t.endDate) {
        rebuildLiveDateWindows(t.startDate, t.endDate);
        const fmt = (iso) => {
          const [y, m, d] = String(iso).split("-").map(Number);
          const dt = new Date(Date.UTC(y, m - 1, d));
          return dt.toLocaleDateString("en-US", {
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          });
        };
        TRIP.dateLabel = `${fmt(t.startDate)}`;
      }
      TRIP.inviteEyebrow = [TRIP.location, TRIP.dateLabel].filter(Boolean).join(" · ");
      // Replace Madrid seed splash entirely — never merge Rafa & Maia leftovers.
      TRIP.splash = buildLiveSplashConfig({
        name: TRIP.name,
        location: TRIP.location,
        dateLabel: TRIP.dateLabel,
        coverUrl: TRIP.coverUrl,
      });
    }

    try {
      // The saved trip dates are the source of truth; discard the old viewing-only selection.
      sessionStorage.removeItem("travis:intake-date-view:" + live.slug);
    } catch { /* local view storage unavailable */ }
    applyTripChrome();
    try { renderDateStrip(); } catch { /* strip may not be mounted yet */ }
    startAutoFlightRecovery();
    return json;
  } catch {
    if (workspaceLeft || requestSeq < workspaceAppliedSeq) return null;
    if (live.enabled) return LIVE_EXPLORE;
    LIVE_EXPLORE = null;
    return null;
  }
}

/** Swap the Madrid demo catalog for this trip's food and activity explore items. */
function usesLiveTripData() {
  try {
    return Boolean(live.enabled || isBootingLiveTrip());
  } catch {
    return false;
  }
}
function currentTripTheme() {
  return tripTheme(LIVE_EXPLORE?.trip);
}
function isDemoTripImage(url) {
  const s = String(url || "");
  return Object.values(PHOTOS).includes(s) || /madrid-wedding-cover|madrid-group/i.test(s);
}
function tripFallbackPhoto() {
  const meta = LIVE_EXPLORE?.trip?.metadata || {};
  const candidates = [TRIP.coverUrl, meta.coverImageUrl, TRIP.splash?.poster, meta.splashImageUrl];
  const own = candidates.find(u => typeof u === "string" && u && !isDemoTripImage(u) && !/\/images\/trips\/destination-/i.test(u));
  return own || DARK_TRIP_PLACEHOLDER;
}
const DARK_TRIP_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='800' height='500'%3E%3Crect width='800' height='500' fill='%230b2b22'/%3E%3C/svg%3E";
function tripItemPhoto(photo) {
  if (!photo) return "";
  return usesLiveTripData() && isDemoTripImage(photo) ? "" : photo;
}
function liveInterestIsGeneric(title) {
  const t = LIVE_EXPLORE?.trip;
  const a = t?.metadata?.plan?.activities || {};
  return isGenericInterest(title, { destination: t?.destination || "", interests: a.interests || [] }) || isVagueWishPhrase(title);
}
function liveStayCategoryLabel(stay) {
  if (!stay) return "";
  const supplied = stay.categoryLabel && String(stay.categoryLabel).trim();
  if (supplied && supplied !== "undefined" && supplied !== "null") return cleanTripLabel(supplied);
  const key = String(stay.category || "").toLowerCase();
  return STAY_TYPE_LABELS[key] || cleanTripLabel(key) || "Stay";
}
function liveTripAnchor(stay) {
  const trip = LIVE_EXPLORE?.trip;
  const anchors = trip?.metadata?.plan?.stays?.anchors;
  if (Array.isArray(anchors)) {
    const a = anchors.find(x => x && Number.isFinite(Number(x.latitude)) && Number.isFinite(Number(x.longitude)) && x.latitude != null && x.longitude != null);
    if (a) return { name: a.label || "venue", lat: Number(a.latitude), lng: Number(a.longitude) };
  }
  for (const item of LIVE_EXPLORE?.exploreItems || []) {
    const m = item.metadata || {};
    const loc = item.location || {};
    if ((m.kind === "anchor" || m.locked) && typeof loc.lat === "number" && typeof loc.lng === "number") {
      return { name: item.title || "venue", lat: loc.lat, lng: loc.lng };
    }
  }
  return null;
}
function liveVenueDistance(stay) {
  const a = liveTripAnchor(stay);
  if (!a) return "";
  if (stay.vinuelas) return String(stay.vinuelas) + " to " + a.name;
  if (typeof stay.lat !== "number" || typeof stay.lng !== "number") return "";
  const rad = v => v * Math.PI / 180;
  const h = Math.sin(rad(a.lat - stay.lat) / 2) ** 2 + Math.cos(rad(stay.lat)) * Math.cos(rad(a.lat)) * Math.sin(rad(a.lng - stay.lng) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
  return (km < 1 ? Math.round(km * 1000) + " m" : (km < 10 ? km.toFixed(1) : Math.round(km)) + " km") + " to " + a.name;
}
function liveAreaName(stay) {
  return String(stay?.neighborhood || stay?.hood || stay?.area || "").split(",")[0].trim();
}
function liveAreaKey(name) {
  return "area-" + String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}
function tripAreaGroups() {
  if (!live.enabled) return AREA_GROUPS;
  const groups = new Map();
  for (const st of STAYS || []) {
    const name = liveAreaName(st);
    const key = name ? liveAreaKey(name) : "other";
    if (!groups.has(key)) groups.set(key, { key, label: name || "Other areas", hoods: name ? [name] : null, center: null, zoom: 14 });
  }
  // One area across every stay gives the traveler nothing to filter.
  return groups.size > 1 ? [...groups.values()] : [];
}
function syncLiveStayTypePills() {
  if (!live.enabled) return;
  const host = document.getElementById("stayCatPills");
  if (!host) return;
  const stops = cityItinerary();
  const base = (STAYS || []).filter(s => !stops.length || !s.cityStop || s.cityStop.index === stayCityIdx);
  const counts = new Map();
  for (const s of base) {
    const key = String(s.category || "other");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const choices = [["all", "All"]];
  if (base.some(s => s.fromGuide || s.guideBadge)) choices.push(["guides", "From guides"]);
  for (const [key] of counts) choices.push([key, STAY_TYPE_LABELS[key] || cleanTripLabel(key) || "Other stays"]);
  if (base.some(s => s.confirmed)) choices.push(["confirmed", "Confirmed"]);
  if (!choices.some(([key]) => key === state.stayCat)) state.stayCat = "all";
  const signature = JSON.stringify(choices);
  if (host.dataset.liveTypes !== signature) {
    host.querySelectorAll("[data-scat]").forEach(b => b.remove());
    const anchor = document.getElementById("stayMostVotedBtn");
    for (const [key, label] of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cat-pill";
      b.dataset.scat = key;
      b.textContent = label;
      b.addEventListener("click", () => {
        state.stayCat = key;
        host.querySelectorAll("[data-scat]").forEach(x => x.classList.toggle("active", x === b));
        renderStays();
        if (state.staysView === "map") { refreshMapData(false); renderMapChips(); }
      });
      host.insertBefore(b, anchor && anchor.parentNode === host && (key === "all" || key === "guides") ? anchor : null);
    }
    host.dataset.liveTypes = signature;
  }
  host.querySelectorAll("[data-scat]").forEach(b => b.classList.toggle("active", b.dataset.scat === state.stayCat));
}

function applyLiveCatalog(json) {
  const place = String(json.trip?.destination || "").split(",")[0].trim();
  const metaTrip = json.trip?.metadata || {};
  const rows = (category) => (json.exploreItems || [])
    .filter((item) => {
      if (item.category !== category) return false;
      const meta = item.metadata || {};
      // Anchors / wish seeds hydrate the Plan calendar, not Explore shortlists.
      if (meta.locked || meta.kind === "anchor" || meta.kind === "wish") return false;
      if (category === "activity" || category === "food") {
        const loc = item.location || {};
        const synthetic = String(item.externalId || "").startsWith("friend:") || (meta.pin?.types || []).includes("friend_recommendation");
        const noCoords = loc.lat == null || loc.lng == null;
        if ((noCoords || synthetic) && liveInterestIsGeneric(item.title)) return false;
      }
      return true;
    })
    .map((item) => {
      const meta = item.metadata || {};
      const ui = meta.ui || {};
      const pin = meta.pin || {};
      const loc = item.location || {};
      const rawTier = ui.discoveryTier || pin.discoveryTier || meta.discoveryTier || null;
      const rawCue = ui.editorialCue || pin.editorialCue || meta.editorialCue || "";
      const source = pin.source || meta.source || item.provider || "curated";
      const claimedFriend = Boolean(ui.friendPick || rawTier === "friend_pick" || source === "friend_rec");
      const addedByFriend = Boolean(meta.addedByMemberId || ui.addedByMemberId || pin.addedByMemberId || meta.recommendedBy || ui.recommendedBy);
      const planActivities = metaTrip.plan?.activities || {};
      const explicitFriends = (planActivities.interests || [])
        .map(s => String(s).match(/^friend pick:\s*(.+)$/i)?.[1]?.trim())
        .filter(Boolean);
      const namedFriends = [...(planActivities.userRecommendations || []), ...explicitFriends];
      const planSourceIs = (names) => names.some(n => String(n).trim().toLowerCase() === String(item.title || "").trim().toLowerCase()
        || String(item.externalId || "").toLowerCase() === "friend:" + String(n).trim().toLowerCase().replace(/\s+/g, "-"));
      const resolvedFriend = claimedFriend && rawCue && namedFriends.some(n =>
        !isGenericInterest(n, { destination: json.trip?.destination || "" }) &&
        String(rawCue).toLowerCase() === ("friend pick: " + String(n)).toLowerCase());
      const friendPick = meta.kind !== "wish" && (
        (addedByFriend && claimedFriend) ||
        (claimedFriend && !liveInterestIsGeneric(item.title) && (resolvedFriend || planSourceIs(namedFriends)))
      );
      const discoveryTier = rawTier === "friend_pick" && !friendPick ? null : rawTier;
      const guideSourceUrl = ui.guideSourceUrl || ui.sourceUrl || pin.sourceUrl || "";
      const importedGuide = ["guide", "guide_import"].includes(String(source)) || Boolean(meta.guideImport);
      const fromGuide = importedGuide || Boolean((ui.fromGuide || ui.curatedFromBrowse) && guideSourceUrl);
      const guideBadge = fromGuide
        ? cleanTripLabel(ui.guideBadge || (pin.curatedFromBrowse && rawCue) || "From guide")
        : "";
      const unresolved = String(item.externalId || "").startsWith("friend:") && (item.location?.lat == null);
      const bookingUrl = unresolved ? "" : (ui.bookingUrl || pin.bookingUrl || meta.bookingUrl || "");
      const bookingChannel = bookingUrl ? (ui.bookingChannel || pin.bookingChannel || meta.bookingChannel || "") : "";
      const genericCue = /^(friend pick\b|friend_pick|trip interest|dining shortlist|wish list|agenda|google_places|engine|curated)/i.test(String(rawCue));
      const editorialCue = genericCue
        ? (fromGuide ? "From guide" : (ui.note || meta.note || meta.description || ""))
        : (rawCue.includes("_") ? tripSourceLabel(rawCue) : rawCue);
      const why = editorialCue || ui.note || meta.note || meta.description || "";
      const types = Array.isArray(pin.types) ? pin.types : Array.isArray(ui.types) ? ui.types : Array.isArray(meta.types) ? meta.types : [];
      const section = liveActivityCategory({
        name: item.title, types, kind: category === "food" ? "eat" : "",
        tag: ui.tag || meta.tag || "",
      }, tripTheme(json.trip));
      const rawTag = ui.tag || meta.tag || "";
      const tag = rawTag && !/^friend[ _]pick$/i.test(rawTag) ? tripSourceLabel(rawTag) : (LIVE_ACTIVITY_SECTIONS[section] || "Activity");
      const sourceLabel = friendPick ? "Friend pick" : fromGuide ? "From guide" : claimedFriend ? "Your pick" : tripSourceLabel(source || "travis");
      const tierLabel = discoveryTier === "iconic" ? "Iconic" : discoveryTier === "insider" ? "Local pick" : "";
      const curators = [{
        name: sourceLabel,
        label: friendPick || fromGuide ? "" : (tierLabel !== sourceLabel ? tierLabel : ""),
        url: guideSourceUrl || bookingUrl || "",
      }];
      return {
        id: item.id,
        name: item.title,
        area: loc.area || loc.city || ui.area || ui.cityStop?.city || place,
        cityStop: ui.cityStop || meta.cityStop || null,
        tag,
        types,
        section,
        liveTripItem: true,
        address: loc.address || pin.address || "",
        rating: ui.rating ?? pin.rating ?? meta.rating ?? null,
        photo: ui.photo || meta.photo || meta.imageUrl || pin.photo || "",
        note: why,
        order: "",
        couple: false,
        discoveryTier,
        editorialCue,
        source,
        friend_pick: friendPick,
        fromGuide,
        guideBadge,
        guideSourceUrl,
        bookingUrl,
        bookingChannel,
        maps: pin.handoff?.mapsUrl || ui.mapsUrl || meta.mapsUrl || ("https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([item.title, loc.address || item.location?.city || "", json.trip?.destination || ""].filter(Boolean).join(" "))),
        curators,
        ...(typeof loc.lat === "number" && typeof loc.lng === "number" ? { lat: loc.lat, lng: loc.lng } : {}),
      };
    });
  // Clear Explore lists only. Never wipe locked Plan anchors / wish seeds from WEDDING_EVENTS
  // until we rehydrate them from this trip's itinerary metadata.
  for (const list of [ACTIVITY_SLOTS, COUPLE_ROUTES, ATTRACTIONS, RECOMMENDATIONS, EXPLORE_ACTIVITIES]) {
    list.length = 0;
  }
  RECOMMENDATIONS.push(...rows("food").map((r) => ({ ...r, kind: "eat" })));
  EXPLORE_ACTIVITIES.push(...rows("activity"));

  // Locked anchors + wish list from create seed (or explore_items metadata).
  hydrateLiveAnchorsAndWishes(json, place);

  // Keep locked calendar entries; drop demo dinner seeds only.
  const kept = (state.calEntries || []).filter((e) => {
    if (!e) return false;
    if (e.locked || e.category === "wedding") return true;
    return !String(e.id || "").startsWith("cal-seed-");
  });
  if (kept.length !== (state.calEntries || []).length) {
    state.calEntries = kept;
    persistCalendar();
  }
}

/** Plan entries Travis added from chat are saved on the trip, so every member sees them. */
function mergeChatPlanEntries(list) {
  if (!Array.isArray(list) || !list.length) return;
  let changed = false;
  for (const e of list) {
    if (!e || !e.id || !e.date || !e.title) continue;
    if ((state.calEntries || []).some(x => String(x.id) === String(e.id))) continue;
    if (findSlotDuplicate(state.calEntries, { sourceId: null, date: e.date, start: e.start, title: e.title })) continue;
    const start = normalizeClockLabel(e.start, e.category === "food" ? "20:00" : "19:00");
    const durationMin = e.category === "food" ? 90 : DEFAULT_DURATION_MIN;
    state.calEntries.push({
      id: String(e.id), date: e.date, start, end: endTimeFor({ start, durationMin }), durationMin,
      title: String(e.title), place: e.place || "", notes: "Added from chat", category: e.category === "food" ? "food" : "Activity",
      sourceId: null, locked: false,
    });
    changed = true;
  }
  if (changed) persistCalendar();
}

/** Vague interest phrases are preferences, not places, so they stay off Explore. */
function isVagueWishPhrase(title) {
  const t = String(title || "").trim().toLowerCase();
  if (!t) return true;
  if (/\blike\b/.test(t)) return true;
  const generic = /^(nightlife|food|foodie|art|culture|museums?|art museums?|shopping|beach|beaches|nature|history|music|bars?|restaurants?|tapas|local food|street food|sightseeing|adventure|relaxing|party|parties|clubs?|cafes?|markets?)$/;
  if (generic.test(t)) return true;
  // Descriptive phrases joined by "and" with no proper noun, e.g. "tapas bars and street life".
  const words = String(title || "").trim().split(/\s+/);
  const hasProperNoun = words.slice(1).some((w) => /^[A-ZÀ-Þ]/.test(w));
  if (/\band\b/.test(t) && !hasProperNoun) return true;
  return false;
}

/** Populate WEDDING_EVENTS (locked chips) + wish-list agenda from live trip metadata. */
function hydrateLiveAnchorsAndWishes(json, place) {
  const meta = json.trip?.metadata || {};
  mergeChatPlanEntries(meta.chatPlanEntries);
  const slots = Array.isArray(meta.itinerarySlots) ? meta.itinerarySlots : [];
  const fromExplore = (json.exploreItems || [])
    .filter((item) => {
      const m = item.metadata || {};
      return m.locked || m.kind === "anchor" || m.kind === "wish";
    })
    .map((item) => {
      const m = item.metadata || {};
      const ui = m.ui || m.itinerary || {};
      return {
        id: ui.id || item.externalId || item.id,
        title: item.title,
        dayDate: ui.dayDate || (item.location && item.location.dayDate) || undefined,
        time: ui.time || undefined,
        location: ui.location || (item.location && item.location.label) || undefined,
        locked: Boolean(m.locked || m.kind === "anchor"),
        kind: m.kind === "wish" ? "wish" : "anchor",
        slotLabel: ui.slotLabel || (m.kind === "wish" ? "Wish list" : "Anchor"),
        notes: ui.notes || m.notes || "",
        status: m.status || undefined,
      };
    });
  const combined = [...slots, ...fromExplore];
  const seen = new Set();
  const unique = [];
  for (const s of combined) {
    const key = String(s.id || s.title || "").toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(s);
  }

  WEDDING_EVENTS.length = 0;
  for (const s of unique.filter((x) => x.locked || x.kind === "anchor")) {
    WEDDING_EVENTS.push({
      id: s.id || ("ev-" + String(s.title || "anchor").toLowerCase().replace(/\s+/g, "-")),
      date: s.dayDate || s.date || "",
      title: s.title,
      start: s.time || "12:00",
      end: null,
      place: s.location || place || "",
      note: s.notes || "Locked anchor",
      locked: true,
    });
  }

  // Wish-list ideas stay visible on the Explore activities agenda, unless they are
  // vague interest phrases ("Nightlife", "Tapas bars and street life") rather than places.
  for (const s of unique.filter((x) => x.kind === "wish" && !x.locked && x.status !== "dropped" && !liveInterestIsGeneric(x.title))) {
    EXPLORE_ACTIVITIES.push({
      id: s.id || ("wish-" + String(s.title || "idea").toLowerCase().replace(/\s+/g, "-")),
      name: s.title,
      area: place || "",
      tag: "Wish list",
      liveTripItem: true,
      photo: "",
      note: s.notes || "On your wish list",
      section: liveActivityCategory({ name: s.title }, tripTheme(json.trip)),
      couple: false,
      discoveryTier: null,
      editorialCue: "wish list",
      source: "wish_list",
      friend_pick: false,
      curators: [{ name: "Wish list", label: "agenda", url: "" }],
    });
  }
}

/** The /t/<code> page passes the resolved Postgres slug into the embed. */
function embeddedLiveSlug() {
  try {
    const q = new URLSearchParams(location.search);
    return q.get("live") === "1" ? q.get("trip") || "" : "";
  } catch {
    return "";
  }
}

function liveCoverUrl(cover, destination) {
  if (typeof cover === "string" && cover && !/og-image|travis-body|\.svg$/.test(cover)) return cover;
  const dest = String(destination || "");
  if (/madrid|toledo|viñuelas|vinuelas/i.test(dest)) return "/images/trips/destination-madrid.jpg";
  if (/tulum|cancun|cancún|mexico|cabo|riviera maya|playa del carmen|cozumel|lisbon|lisboa|portugal|ibiza|mallorca|rio|brazil|brasil/i.test(dest)) {
    return "/images/trips/destination-coast.jpg";
  }
  if (/tokyo|japan|kyoto|reykjav|iceland|bali|bangkok/i.test(dest)) return "/images/trips/destination-garden.jpg";
  if (/spain|barcelona|seville|granada/i.test(dest)) return "/images/trips/destination-madrid.jpg";
  // No photo for this destination: use a neutral dark background, never another city.
  return DARK_TRIP_PLACEHOLDER;
}

/** True when this boot is a real Postgres trip (not the Madrid wedding demo). */
function isBootingLiveTrip() {
  const embedded = embeddedLiveSlug();
  if (embedded) return !isMadridDemoShareCode(embedded);
  const code = activeShareCode();
  return Boolean(code && !isMadridDemoShareCode(code));
}

/**
 * Wipe Rafa & Maia / Madrid seed chrome before hydrate finishes so a Rio (etc.)
 * trip never flashes the wedding splash while /api/trips loads.
 */
function activeFlightRoute() {
  if (live.enabled) {
    const plan = LIVE_EXPLORE?.trip?.metadata?.plan;
    const firstFlight = (FLIGHTS || []).find(f => Array.isArray(f.legs) && f.legs.length);
    const codeOf = v => typeof v === "string" ? v : (v?.iataCode || v?.iata_code || "");
    const origin = codeOf(firstFlight?.legs[0]?.from) || plan?.origin?.duffel?.iataCode || "";
    const dest = codeOf(firstFlight?.legs[0]?.to) || plan?.destination?.duffel?.iataCode || "";
    return { origin: origin || "Origin", dest: dest || "Dest" };
  }
  return { origin: "TLV", dest: "MAD" };
}
/* ---------------- multi-city trips ---------------- */
let stayCityIdx = 0;
let actCityIdx = -1;
function cityItinerary() {
  const list = live.enabled ? LIVE_EXPLORE?.trip?.metadata?.plan?.cityItinerary : null;
  return Array.isArray(list) && list.length >= 2 ? list : [];
}
function cityLegPlan() {
  const legs = LIVE_EXPLORE?.trip?.metadata?.plan?.flightLegs;
  return cityItinerary().length && Array.isArray(legs) ? legs : [];
}
function shortIso(iso) {
  const d = new Date(String(iso || "") + "T12:00:00Z");
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function cityRange(c) { return `${shortIso(c.checkIn)} – ${shortIso(c.checkOut)}`; }
function nightsLabel(n) { return `${n} night${n === 1 ? "" : "s"}`; }
function cityTagHtml(item) {
  const c = item?.cityStop;
  if (!c || !cityItinerary().length) return "";
  return `<span class="city-tag city-c${c.index % 5}">${esc(c.city)}</span>`;
}
function cityBarHtml(kind, active, withAll) {
  const stops = cityItinerary();
  if (!stops.length) return "";
  const all = withAll ? `<button type="button" class="cat-pill ${active < 0 ? "active" : ""}" data-city-pick="${kind}:-1">All cities</button>` : "";
  return `<div class="city-bar" role="group" aria-label="Cities">${all}${stops.map(c =>
    `<button type="button" class="cat-pill ${active === c.index ? "active" : ""}" data-city-pick="${kind}:${c.index}"><i class="city-dot city-c${c.index % 5}"></i>${esc(c.city)} <span class="pill-cnt">${nightsLabel(c.nights)}</span></button>`).join("")}</div>`;
}
function mountCityBar(panelId, kind, active, withAll, extra = "") {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  let host = panel.querySelector(":scope > .city-host");
  if (!cityItinerary().length) { host?.remove(); return; }
  if (!host) { host = document.createElement("div"); host.className = "city-host"; panel.prepend(host); }
  host.innerHTML = cityBarHtml(kind, active, withAll) + extra;
  host.querySelectorAll("[data-city-pick]").forEach(b => b.addEventListener("click", () => {
    const [k, i] = b.dataset.cityPick.split(":");
    if (k === "stay") { stayCityIdx = Number(i); renderStays(); }
    else { actCityIdx = Number(i); renderExploreActivities(); }
  }));
}
function homeRouteHtml() {
  const stops = cityItinerary();
  if (!stops.length) return "";
  const legs = cityLegPlan();
  const total = stops.reduce((n, c) => n + c.nights, 0);
  return `<div class="home-section-label">Route · ${stops.length} cities · ${nightsLabel(total)}${legs.length ? ` · ${legs.length} flights` : ""}</div>
  <div class="route-list">${stops.map(c => {
    const stays = STAYS.filter(s => s.cityStop?.index === c.index).length;
    const picks = [...RECOMMENDATIONS, ...allExploreActivities()].filter(x => x.cityStop?.index === c.index).length;
    return `<button type="button" class="route-stop" data-route-city="${c.index}">
      <span class="route-num city-c${c.index % 5}">${c.index + 1}</span>
      <span class="route-copy"><strong>${esc(c.city)}</strong><span>${esc(cityRange(c))} · ${nightsLabel(c.nights)}</span></span>
      <span class="route-meta">${stays} stay${stays === 1 ? "" : "s"}<br>${picks} pick${picks === 1 ? "" : "s"}</span>
    </button>`;
  }).join("")}</div>`;
}
function flightPlanHtml() {
  const legs = cityLegPlan();
  if (!legs.length) return "";
  return `<div class="route-legs"><div class="route-legs-title">${legs.length} flights</div>${legs.map((l, i) =>
    `<div class="route-leg"><span class="route-leg-n">${i + 1}</span><span class="route-leg-r">${esc(l.origin)} → ${esc(l.destination)}</span><span class="route-leg-d">${esc(shortIso(l.date))}</span></div>`).join("")}</div>`;
}

/** Legs to render for live one-way and multi-city offers; null keeps the round-trip layout. */
function customFlightLegs(f) {
  const legs = Array.isArray(f?.legs) ? f.legs : [];
  if (!legs.length) return null;
  if (legs.length === 1) return [{ ...legs[0], label: "One way", dir: "out" }];
  if (f.flightType !== "multi_city" && f.flightType !== "open_jaw") return null;
  const roundTrip = legs.length === 2 && legs[1].from === legs[0].to && legs[1].to === legs[0].from;
  if (roundTrip) return null;
  const planned = cityLegPlan();
  return legs.map((l, i) => {
    const p = planned.length === legs.length ? planned[i] : null;
    const label = p ? `${i + 1}/${legs.length} · ${esc(p.origin)} to ${esc(p.destination)}${l.date ? ` · ${shortIso(l.date)}` : ""}` : `Flight ${i + 1}`;
    return { ...l, label, plain: p ? `${p.origin} to ${p.destination}` : `Flight ${i + 1}`, dir: "out" };
  });
}
function flightRouteLabel(f) {
  const custom = customFlightLegs(f);
  if (!custom) return `${activeFlightRoute().origin} ⇄ ${activeFlightRoute().dest}`;
  const stops = [custom[0].from];
  for (const l of custom) {
    if (stops[stops.length - 1] !== l.from) stops.push(l.from);
    stops.push(l.to);
  }
  return stops.join(" → ");
}
function primeLiveTripSplashFromBoot() {
  if (!isBootingLiveTrip()) return;
  const code = embeddedLiveSlug() || activeShareCode();
  let name = "Your trip";
  let location = "";
  let dateLabel = "";
  let coverUrl = "";
  try {
    const trips = readDemoTrips();
    const needle = shareCodeMatchKeyLocal(code);
    const hit = trips.find(
      (t) =>
        t &&
        ((t.shareCode && shareCodeMatchKeyLocal(t.shareCode) === needle) ||
          t.id === code ||
          t.slug === code),
    );
    if (hit) {
      location = String(hit.destination || "")
        .split(",")[0]
        .trim();
      name = hit.name || location || "Your trip";
      if (hit.startDate && hit.endDate) {
        dateLabel = `${hit.startDate} – ${hit.endDate}`;
      }
      coverUrl = hit.coverImageUrl && !/madrid-group|destination-coast|og-image/i.test(hit.coverImageUrl) ? hit.coverImageUrl : "";
    }
  } catch { /* keep neutral travis splash */ }

  // Clear Madrid demo seed inventory immediately so a live trip never flashes or leaks demo items.
  FLIGHTS = [];
  STAYS = [];
  for (const list of [ACTIVITY_SLOTS, COUPLE_ROUTES, ATTRACTIONS, RECOMMENDATIONS, EXPLORE_ACTIVITIES, WEDDING_EVENTS]) {
    list.length = 0;
  }
  // Drop Madrid seed identity until hydrate fills real trip fields.
  TRIP.id = code;
  TRIP.shareCode = code;
  TRIP.name = name;
  TRIP.location = location || "Trip";
  TRIP.city = TRIP.location;
  TRIP.dateLabel = dateLabel || "Dates TBD";
  TRIP.coverUrl = coverUrl;
  TRIP.inviteEyebrow = [TRIP.location, TRIP.dateLabel].filter(Boolean).join(" · ");
  TRIP.splash = buildLiveSplashConfig({
    name,
    location,
    dateLabel: TRIP.dateLabel,
    coverUrl,
    loading: true,
  });
  applyTripChrome();
}

/** Rebuild Explore date chips from the live trip's actual date options. */
function liveDateShift(iso, days) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function shortDateRange(a, b) {
  const start = normalizeIsoDate(a), end = normalizeIsoDate(b);
  if (!start || !end) return "Custom dates";
  const first = monthLabel(start) + " " + Number(start.slice(8, 10));
  if (start.slice(0, 7) === end.slice(0, 7)) return first + " – " + Number(end.slice(8, 10));
  return first + " – " + monthLabel(end) + " " + Number(end.slice(8, 10));
}

function liveAlternativeFlightDates(f) {
  const key = String(f?.dateKey || "");
  if (!key.startsWith("alt-") || f.flightLeg) return null;
  const depart = normalizeIsoDate(key.slice(4));
  if (!depart) return null;
  const nights = Number(f.nights);
  let ret = nights > 0 ? liveDateShift(depart, nights) : null;
  if (!ret && Array.isArray(f.legs) && f.legs.length > 1) ret = normalizeIsoDate(f.legs[f.legs.length - 1]?.date);
  return ret && ret > depart ? { depart, return: ret } : null;
}

let liveDateViewInitialized = false;
let hydratedDateAnchor = "";
function liveDateSystem() {
  return LIVE_EXPLORE?.dateView?.state || LIVE_EXPLORE?.trip?.metadata?.plan?.dates?.system || LIVE_EXPLORE?.trip?.metadata?.tripDateState || null;
}
function liveDatesLocked() {
  const d = liveDateSystem();
  return Boolean(live.enabled && (LIVE_EXPLORE?.dateView?.locked || (d?.lockedByBooking && !d?.unlockedByCaptain)));
}
function liveDateTravelers() {
  const meta = LIVE_EXPLORE?.trip?.metadata || {};
  return Number(meta.plan?.party?.travelers || meta.travelerCount || LIVE_EXPLORE?.trip?.travelers || 0);
}
function liveStayInSelectedDates(stay) {
  if (!live.enabled || state.dates === "all") return true;
  const w = state.dates === "custom"
    ? customDateWindow()
    : DATE_WINDOWS.find(d => d.key === (state.dates === "anchor" ? "d0" : state.dates));
  if (!w) return true;
  const base = DATE_WINDOWS.find(d => d.key === "d0");
  const anchor = base ? { ...base, cities: LIVE_EXPLORE?.trip?.metadata?.plan?.cityItinerary || [] } : null;
  return stayMatchesDateView(stay, w, anchor);
}

function liveFlightMatchesWindow(f, w) {
  if (!f || !w) return false;
  if (f.datePair?.depart && f.datePair?.return) return f.datePair.depart === w.arrive && f.datePair.return === w.depart;
  const shift = f.flightLeg?.shiftDays ?? f.shiftDays;
  const anchor = DATE_WINDOWS.find(d => d.key === "d0");
  if (typeof shift === "number" && anchor?.arrive) {
    return liveDateShift(anchor.arrive, shift) === w.arrive;
  }
  const key = String(f.dateKey || "");
  if (key === w.key || (w.key === "d0" && key === "anchor")) return true;
  const alt = liveAlternativeFlightDates(f);
  if (alt && alt.depart === w.arrive && alt.return === w.depart) return true;
  // Older anchor flights were saved without any date key.
  return !key && w.key === "d0";
}

function rebuildLiveDateWindows(startDate, endDate) {
  const arrive = normalizeIsoDate(startDate);
  const depart = normalizeIsoDate(endDate);
  if (!arrive || !depart) return false;
  const nights = Math.max(1, nightsBetweenIso(arrive, depart) || 1);
  const windows = [{ key: "all", label: "All dates", nights }];
  const add = (key, a, b) => {
    const start = normalizeIsoDate(a), end = normalizeIsoDate(b);
    if (!start || !end || end <= start) return;
    if (windows.some(w => w.key !== "all" && w.arrive === start && w.depart === end)) return;
    let unique = String(key || "alt-" + start);
    if (windows.some(w => w.key === unique) || unique === "all" || unique === "custom") unique = "alt-" + start + "-" + end;
    const n = nightsBetweenIso(start, end);
    windows.push({
      key: unique,
      label: shortDateRange(start, end) + (n !== nights ? " · " + n + " night" + (n === 1 ? "" : "s") : ""),
      short: true,
      nights: n,
      arrive: start,
      depart: end,
    });
  };
  add("d0", arrive, depart);
  const system = liveDateSystem();
  const canonical = system?.anchor && system.anchor.depart === arrive && system.anchor.return === depart;
  if (canonical) {
    if (!liveDatesLocked() && (system.mode !== "strict" || system.unlockedByCaptain)) {
      const today = todayISODate();
      const floor = system.floor && system.floor > today ? system.floor : today;
      for (const c of [...(system.candidates || []), ...(system.customPicks || [])]) {
        add(c.id, c.depart, c.return);
        const w = DATE_WINDOWS.length && windows.find(x => x.arrive === c.depart && x.depart === c.return);
        if (w && c.addedBy) w.addedBy = c.addedBy;
        if (w && w !== windows[1] && c.depart < floor) w.unavailable = true;
      }
    }
    const visible = windows.filter((w, i) => {
      if (!liveDatesLocked() && !(system.mode === "strict" && !system.unlockedByCaptain)) {
        // Proposed past or too-early dates are not shown as alternatives.
        return !(i > 1 && w.unavailable);
      }
      return i <= 1;
    });
    DATE_WINDOWS.length = 0;
    DATE_WINDOWS.push(...visible);
    syncLiveDateSelection(arrive, depart);
    return true;
  }
  const saved = [
    ...(Array.isArray(LIVE_EXPLORE?.trip?.metadata?.plan?.dates?.matrix) ? LIVE_EXPLORE.trip.metadata.plan.dates.matrix : []),
    ...(Array.isArray(LIVE_EXPLORE?.dateMatrix) ? LIVE_EXPLORE.dateMatrix : []),
  ];
  for (const d of saved) {
    if (d && !d.isAnchor) add(d.id || d.datePairId, d.depart, d.return);
  }
  for (const f of FLIGHTS || []) {
    const alt = liveAlternativeFlightDates(f);
    if (alt) add(f.dateKey, alt.depart, alt.return);
  }
  // Older trips without saved date options keep the existing nearby choices, without prices.
  if (!saved.length && windows.length === 2) {
    add("d-1", liveDateShift(arrive, -1), liveDateShift(depart, -1));
    add("d+1", liveDateShift(arrive, 1), liveDateShift(depart, 1));
  }
  DATE_WINDOWS.length = 0;
  DATE_WINDOWS.push(...windows);
  syncLiveDateSelection(arrive, depart);
  return true;
}

function syncLiveDateSelection(arrive, depart) {
  const anchor = String(LIVE_EXPLORE?.trip?.id || "") + "|" + arrive + "|" + depart;
  const system = liveDateSystem();
  const fixed = liveDatesLocked() || (system?.mode === "strict" && !system.unlockedByCaptain);
  if (!liveDateViewInitialized || anchor !== hydratedDateAnchor || LIVE_EXPLORE?.viewer?.role === "captain" || fixed) {
    state.dates = "d0";
    datePreviewRange = null;
  } else {
    addDatePreviewWindow();
    if (!DATE_WINDOWS.some(w => w.key === state.dates && w.key !== "all")) state.dates = "d0";
  }
  hydratedDateAnchor = anchor;
  liveDateViewInitialized = true;
}

function plainDateMoney(amount, currency) {
  const symbol = FX[currency]?.symbol || currency + " ";
  return symbol + Math.round(amount).toLocaleString("en-US");
}

function liveDatePriceData(extraWindows = []) {
  const trip = LIVE_EXPLORE?.trip;
  const meta = trip?.metadata || {};
  const rows = Array.isArray(LIVE_EXPLORE?.dateMatrix) ? LIVE_EXPLORE.dateMatrix : [];
  const valid = v => typeof v === "number" && Number.isFinite(v) && v > 0;
  const target = String(trip?.currency || meta.plan?.currency || state.currency || "USD").toUpperCase();
  const planCurrency = String(meta.plan?.currency || trip?.currency || target).toUpperCase();
  const convert = (amount, from = planCurrency) => {
    const source = String(from || planCurrency).toUpperCase();
    if (!valid(amount)) return null;
    if (source === target) return amount;
    if (!FX[target] || !FX[source]?.rate) return null;
    return amount / FX[source].rate * FX[target].rate;
  };
  const flightCurrencies = [...new Set((FLIGHTS || []).map(f => String(f.currency || planCurrency).toUpperCase()))];
  const stayCurrencies = [...new Set((STAYS || []).map(s => String(s.currency || planCurrency).toUpperCase()))];
  const flightCurrency = flightCurrencies.length === 1 ? flightCurrencies[0] : planCurrency;
  const stayCurrency = stayCurrencies.length === 1 ? stayCurrencies[0] : planCurrency;

  const values = new Map();
  const base = DATE_WINDOWS.find(w => w.key === "d0");
  const anchor = base ? { ...base, cities: meta.plan?.cityItinerary || [] } : null;
  for (const w of [...DATE_WINDOWS, ...extraWindows]) {
    if (w.key === "all") continue;
    const row = rows.find(r => r && normalizeIsoDate(r.depart) === w.arrive && normalizeIsoDate(r.return) === w.depart);
    let flight = row ? convert(row.flightTotal, row.flightCurrency || flightCurrency) : null;
    let stay = row ? convert(row.stayTotal, row.stayCurrency || stayCurrency) : null;
    const flights = (FLIGHTS || []).filter(f => liveFlightMatchesWindow(f, w));
    if (flight == null) {
      const prices = flights.filter(f => !f.flightLeg)
        .map(f => convert(f.groupAmount ?? f.groupUsd, f.currency || planCurrency)).filter(valid);
      const legs = new Map();
      for (const f of flights.filter(f => f.flightLeg)) {
        const p = convert(f.groupAmount ?? f.groupUsd, f.currency || planCurrency);
        if (valid(p)) legs.set(f.flightLeg.index, Math.min(legs.get(f.flightLeg.index) ?? Infinity, p));
      }
      const expected = flights.find(f => f.flightLeg)?.flightLeg?.count || 0;
      if (expected && legs.size === expected) prices.push([...legs.values()].reduce((a, b) => a + b, 0));
      if (prices.length) flight = Math.min(...prices);
    }
    if (stay == null) {
      const stays = (STAYS || []).filter(s => !s.priceOnRequest && stayMatchesDateView(s, w, anchor));
      const price = s => convert(s.priceUsd, s.currency || planCurrency);
      if (!anchor?.cities?.length) {
        const prices = stays.filter(s => !s.cityStop && Number(s.nights || w.nights) === w.nights).map(price).filter(valid);
        if (prices.length) stay = Math.min(...prices);
      } else {
        const parts = anchor.cities.map(c => {
          const prices = stays.filter(s => s.cityStop?.index === c.index).map(price).filter(valid);
          return prices.length ? Math.min(...prices) : null;
        });
        if (parts.length && parts.every(valid)) stay = parts.reduce((a, b) => a + b, 0);
      }
    }
    const total = flight != null && stay != null ? flight + stay : null;
    values.set(w.key, { trip: total, flight, stay });
  }
  return { values, target };
}

function dateDeltaLabel(delta, currency) {
  if (delta == null || delta === 0) return "";
  return delta < 0 ? "save " + plainDateMoney(-delta, currency) : "+" + plainDateMoney(delta, currency);
}

function liveDateComparisons() {
  const { values, target } = liveDatePriceData();
  const result = new Map();
  const people = liveDateTravelers();
  const base = values.get("d0");
  if (!(people > 0) || !base) return result;
  const positive = v => typeof v === "number" && Number.isFinite(v) && v > 0;
  for (const w of DATE_WINDOWS) {
    if (w.key === "all" || w.key === "d0") continue;
    const value = values.get(w.key);
    if (!value) continue;
    const basis = ["trip", "flight"].find(k => positive(base[k]) && positive(value[k]))
      || (positive(base.stay) && positive(value.stay) && !positive(base.flight) ? "stay" : null);
    if (!basis) continue;
    const delta = Math.round((value[basis] - base[basis]) / people);
    result.set(w.key, {
      basis,
      delta,
      label: dateDeltaLabel(delta, target),
      title: plainDateMoney(value[basis] / people, target) + " per person" +
        (basis === "trip" ? " for flights and stay" : basis === "flight" ? " for flights" : " for stay"),
    });
  }
  return result;
}

function rankBadgeHtml(item) {
  const badges = Array.isArray(item?.rankBadges)
    ? item.rankBadges
    : (item?.freeCancel ? ["Free Cancel"] : []);
  if (!badges.length) return "";
  return `<div class="rank-badges">${badges
    .map((b) => `<span class="rank-badge${b === "Free Cancel" ? " free-cancel" : ""}">${esc(b)}</span>`)
    .join("")}</div>`;
}

let renderedFlightBadges = new Map();

function computeVisibleFlightBadges(flights) {
  const rates = {};
  for (const [code, fx] of Object.entries(FX)) {
    if (fx && typeof fx.rate === "number" && fx.rate > 0) rates[code] = fx.rate;
  }
  return computeFlightBadges(flights, {
    // The current visible list already contains only the inventory being shown.
    includeTestInventory: true,
    rates,
    dateKey: f => {
      const w = DATE_WINDOWS.find(window => window.key !== "all" && liveFlightMatchesWindow(f, window));
      if (w) return w.arrive + "/" + w.depart;
      if (f.datePair?.depart && f.datePair?.return) return f.datePair.depart + "/" + f.datePair.return;
      const shift = f.flightLeg?.shiftDays ?? f.shiftDays;
      if (typeof shift === "number") return "shift:" + shift;
      const key = String(f.dateKey || "");
      return !key || key === "anchor" || key === "d0" ? "d0" : key;
    },
  });
}

function navFromWorkspaceLocation() {
  const parsed = parseWorkspaceLocation(canonicalizeShareCodeLocal);
  return parsed.nav || "home";
}

function exploreTabFromWorkspaceLocation() {
  const parsed = parseWorkspaceLocation(canonicalizeShareCodeLocal);
  return parsed.exploreTab;
}

function pushTripViewHistory(mode = "push") {
  if (isApplyingHistory()) return;
  syncViewHistory({
    nav: state.nav,
    exploreTab: state.exploreTab,
    mode,
    canonicalizeCode: canonicalizeShareCodeLocal,
  });
}

function pushTripOverlay(overlayId) {
  if (isApplyingHistory()) return;
  pushOverlayHistory(overlayId, {
    nav: state.nav,
    exploreTab: state.exploreTab,
    canonicalizeCode: canonicalizeShareCodeLocal,
  });
}

/** Push a Map / Keys / Wallet screen entry with that screen's own trip URL. */
function pushTripScreenOverlay(overlayId, section, extra) {
  if (isApplyingHistory()) return;
  const base = tripShellBase(canonicalizeShareCodeLocal);
  pushOverlayHistory(overlayId, {
    nav: state.nav,
    exploreTab: state.exploreTab,
    canonicalizeCode: canonicalizeShareCodeLocal,
    href: `${base}/${section}`,
    extra,
  });
}

function tripScreenSectionFromHref(href) {
  try {
    const path = new URL(href, location.href).pathname.replace(/\/+$/, "");
    const m = path.match(/\/(map|keys|wallet)$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function closeTripOverlay(overlayId, closeImpl) {
  if (isApplyingHistory()) {
    noteOverlayClosed(overlayId);
    closeImpl();
    return;
  }
  if (dismissOverlayViaHistory(overlayId)) {
    // popstate runs closeImpl via the history listener.
    return;
  }
  noteOverlayClosed(overlayId);
  closeImpl();
}

try {
  window.__TRAVIS_TRIP_SHARE_CODE = activeShareCode();
  window.__TRAVIS_ACTIVE_TRIP_ID = activeTripId();
} catch {}
const boundStorageTripId = (() => {
  try { return activeTripId(); } catch { return MADRID_CANONICAL_TRIP_ID; }
})();
function tripStorageKey(name) {
  return "travis_trip_" + boundStorageTripId + "_" + name;
}

/** Move travis_trip_<alias>_* caches onto the canonical Madrid id (once per session). */
function migrateMadridTripLocalStorage() {
  try {
    const canonical = MADRID_CANONICAL_TRIP_ID;
    const prefixFor = (id) => "travis_trip_" + id + "_";
    const canonPrefix = prefixFor(canonical);
    for (const alias of MADRID_TRIP_ID_ALIASES) {
      if (alias === canonical) continue;
      const fromPrefix = prefixFor(alias);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(fromPrefix)) continue;
        const suffix = key.slice(fromPrefix.length);
        const dest = canonPrefix + suffix;
        if (localStorage.getItem(dest) == null) {
          localStorage.setItem(dest, localStorage.getItem(key));
        }
        localStorage.removeItem(key);
      }
    }
    // Legacy `/plan?trip=alias` rewrites are handled by redirectLegacyPlanQueryToSharePath.
    // Embeds on `/plan/index.html?trip=` keep the query for the parent `/t/<code>` URL.
  } catch {}
}
migrateMadridTripLocalStorage();

/** Read trip-scoped cache, migrating legacy unscoped `travis_<name>` keys from pre-#48. */
function readTripCache(name) {
  const key = tripStorageKey(name);
  try {
    const scoped = localStorage.getItem(key);
    if (scoped != null) return scoped;
    if (boundStorageTripId !== MADRID_CANONICAL_TRIP_ID) return null;
    const legacy = localStorage.getItem("travis_" + name);
    if (legacy != null) {
      try { localStorage.setItem(key, legacy); } catch {}
      return legacy;
    }
  } catch {}
  return null;
}

const state = {
  tripId: activeTripId(),
  locks: {},
  profileId: renameLegacyProfile(new URLSearchParams(location.search).get("profile") || localStorage.getItem("travis_profile") || null) || null,
  currency: "USD",
  currencyOptions: null,
  nav: (() => {
    const pathNav = navFromWorkspaceLocation();
    if (pathNav && pathNav !== "home") return pathNav;
    const tab = new URLSearchParams(location.search).get("tab");
    if (tab === "votes") return "results";
    if (tab && ["home", "explore", "plan", "tab", "results"].includes(tab)) return tab;
    return "home";
  })(),
  dates: "all",
  datesOpen: true,
  customArrive: null,
  customDepart: null,
  tier: "all",
  pkgSort: "recommended",
  fltStops: "all",
  fltSort: "recommended",
  fltVotedOnly: false,
  stayCat: "all",
  staySort: "recommended",
  stayVotedOnly: false,
  actMostVoted: false,
  actVotedOnly: false,
  areas: [],
  planTab: "calendar",
  recFilter: "all",
  exploreTab: "flights",
  actSection: "all",
  foodFilter: "all",
  guideImports: { version: 1, food: [], activities: [], stays: [] },
  mapLayers: { stays: true, picks: false, sights: false },
  staysView: "list",
  mapArea: false,
  resTab: "all",
  resSort: "votes-desc",
  // Default off so Votes never opens empty while /api/votes hydrates.
  resVotedOnly: false,
  resNoVeto: false,
  feedFilter: "all",
  timePromptId: null,
  proposeSlotId: null,
  votes: {},
  votesLoadOk: false,
  activity: [],
  proposals: [],
  contactSaved: {},
  myContact: { email: "", whatsapp: "" },
  round2: { flight: { votes: {}, proposers: {} }, stay: { votes: {}, proposers: {} } },
  presence: {},
  notes: {},
  faresAsOfLabel: "Dec 23, 2026",
  checkedAt: null,
  calDay: null,
  calEntries: [],
  customActivities: [],
  extraDates: [],
  /** Manual Early/Late day-grid strip toggles (session; auto-expand still wins when items need those hours). */
  calExpandEarly: false,
  calExpandLate: false,
  planArrive: null,
  planDepart: null,
  planDatesManual: false,
};

function syncGuideStays() {
  const base = (live.enabled || isBootingLiveTrip()) ? (LIVE_EXPLORE?.stays || []) : BASE_STAYS;
  STAYS = base.concat((state.guideImports && state.guideImports.stays) || []);
}

function hydrateGuideImports() {
  state.guideImports = loadGuideImports();
  syncGuideStays();
}

function persistGuideImports() {
  saveGuideImports(state.guideImports || { food: [], activities: [], stays: [] });
  syncGuideStays();
}

function allFoodAndGuideRecs() {
  const imported = (state.guideImports && state.guideImports.food) || [];
  const seen = new Set(imported.map(r => r.id));
  return [...imported, ...RECOMMENDATIONS.filter(r => !seen.has(r.id))];
}

const NAVS = ["explore", "plan", "tab", "results"];
const VIEWS = ["home", ...NAVS];
const EXPLORE_TABS = ["flights", "stays", "activities"];
const PLAN_TABS = ["calendar"];
const TRAVIS_CHIPS = [
  "Add spots from a guide URL",
  "Cheapest nonstop flight",
  "Best stay for 7 near Chueca",
  "What's leading the vote?",
  "Add a pre-trip dinner on May 25",
  "Add post-trip Barcelona day on June 2",
  "Add a constraint",
];
const planParam = new URLSearchParams(location.search).get("plan");
const getProfile = id => PROFILES.find(p => p.id === id) || null;

/* ---------- Traveler roster edits (saved on this device only) ---------- */
const BASE_PROFILES = PROFILES.map(p => ({ ...p }));
const ROOM_TYPES = { solo: { people: 1, tag: "Solo room" }, shared: { people: 1, tag: "Shared room" }, couple: { people: 2, tag: "Couple" } };
const ROSTER_COLORS = ["#0F766E", "#BE185D", "#4338CA", "#B45309", "#0369A1", "#4D7C0F"];
function loadRoster() {
  try {
    const r = JSON.parse(readTripCache("roster_local") || "null");
    if (r && typeof r === "object") {
      return { types: r.types || {}, added: Array.isArray(r.added) ? r.added : [], edits: r.edits || {} };
    }
  } catch {}
  return { types: {}, added: [], edits: {} };
}
function saveRoster(r) { try { localStorage.setItem(tripStorageKey("roster_local"), JSON.stringify(r)); return true; } catch { showToast("Could not save on this device (storage full)"); return false; } }
function applyRoster() {
  if (live.enabled) return;
  const r = loadRoster();
  PROFILES.length = 0;
  for (const base of BASE_PROFILES) {
    const t = ROOM_TYPES[r.types[base.id]] ? r.types[base.id] : base.roomType;
    const ed = r.edits[base.id] || {};
    PROFILES.push({ ...base, label: ed.label || base.label, avatar: ed.avatar || base.avatar, roomType: t, people: ROOM_TYPES[t].people, tag: ROOM_TYPES[t].tag });
  }
  for (const a of r.added) {
    if (!a || !a.id || !a.label || PROFILES.some(p => p.id === a.id)) continue;
    const t = ROOM_TYPES[a.roomType] ? a.roomType : "solo";
    PROFILES.push({ id: a.id, label: a.label, initials: a.initials || String(a.label).slice(0, 2).toUpperCase(), people: ROOM_TYPES[t].people, tag: ROOM_TYPES[t].tag, roomType: t, color: a.color || "#444", avatar: a.avatar || "", added: true });
  }
}
applyRoster();
/** Traveler opted out for themselves (trip continues for everyone else). */
function isTravelerDeclined(id) {
  const trip = state.presence?.[id]?.trip;
  return trip === "canceled" || trip === "declined";
}
function activeProfiles() {
  return PROFILES.filter(p => !isTravelerDeclined(p.id));
}
const groupSize = () => activeProfiles().reduce((s, p) => s + (p.people || 1), 0) || 1;
const majorityNeed = () => Math.floor(groupSize() / 2) + 1;
const roomCount = () => {
  const active = activeProfiles();
  return active.filter(p => p.roomType !== "shared").length + Math.ceil(active.filter(p => p.roomType === "shared").length / 2);
};

const getFlight = id => FLIGHTS.find(f => f.id === id);
const getStay = id => STAYS.find(s => s.id === id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const ICON = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  maybe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.2 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.6 2.4-2.6 3.8"/><path d="M12 17.5h.01"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.6 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9L12 2.6Z"/></svg>',
  thumb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v11"/><path d="M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 7a2 2 0 0 1-2 1.7H7V10l4-8a2.5 2.5 0 0 1 2.5 2.5Z"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 11h18"/></svg>',
  food: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11h16v2a8 8 0 0 1-16 0v-2Z"/><path d="M12 4v7"/><path d="M8 4v3M16 4v3"/></svg>',
  culture: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16"/><path d="M6 20V10l6-4 6 4v10"/><path d="M10 20v-5h4v5"/></svg>',
  entertainment: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 9 7-5 7 5v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9Z"/><path d="M9 21v-6h6v6"/></svg>',
  outdoors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 17 6-8 4 5 3-4 5 7"/><path d="M3 21h18"/></svg>',
  business: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h16v12H4z"/><path d="M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M4 13h16"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
};

/* ---------------- price formatting + Ola interpolation ---------------- */
function currencySymHtml(curr) {
  const c = FX[curr] || FX.USD;
  if (curr === "ILS") return '<span class="ils">' + c.symbol + "</span>";
  return c.symbol;
}
function money(usd, curr = state.currency) {
  const c = FX[curr] || FX.USD;
  return currencySymHtml(curr) + Math.round(usd * c.rate).toLocaleString("en-US");
}
function moneyText(usd, curr = state.currency) {
  const c = FX[curr] || FX.USD;
  return c.symbol + Math.round(usd * c.rate).toLocaleString("en-US");
}
function fmt(usd) {
  return `<span class="amt" data-usd="${Number(usd) || 0}">${money(usd)}</span>`;
}
function fmtPrice(usd) {
  if (usd == null || !Number.isFinite(Number(usd))) return "-";
  return fmt(usd);
}

const rollers = [];
function rollPrices(fromCurr) {
  rollers.splice(0).forEach(r => cancelAnimationFrame(r.raf));
  const nodes = document.querySelectorAll(".amt[data-usd]");
  if (reducedMotion || !Ola) {
    nodes.forEach(n => { n.innerHTML = money(Number(n.dataset.usd)); });
    return;
  }
  const to = FX[state.currency] || FX.USD;
  const from = FX[fromCurr] || to;
  const symHtml = currencySymHtml(state.currency);
  const items = [...nodes].map(n => {
    const usd = Number(n.dataset.usd);
    const start = usd * from.rate, end = usd * to.rate;
    return { n, start, end, ola: Math.abs(end - start) < 0.5 ? null : Ola({ v: start }, 420) };
  });
  // Paint start values synchronously so renderAll()'s final amounts don't flash before the first rAF.
  for (const it of items) {
    if (it.ola) {
      it.n.innerHTML = symHtml + Math.round(it.start).toLocaleString("en-US");
      it.ola.v = it.end;
    } else {
      it.n.innerHTML = symHtml + Math.round(it.end).toLocaleString("en-US");
    }
  }
  const t0 = performance.now();
  const step = now => {
    let moving = false;
    for (const it of items) {
      if (!it.ola || !it.n.isConnected) continue;
      const v = it.ola.v;
      if (now - t0 < 650 && Math.abs(v - it.end) > 0.5) {
        it.n.innerHTML = symHtml + Math.round(v).toLocaleString("en-US");
        moving = true;
      } else {
        it.n.innerHTML = symHtml + Math.round(it.end).toLocaleString("en-US");
        it.ola = null;
      }
    }
    if (moving) rollers.push({ raf: requestAnimationFrame(step) });
  };
  rollers.push({ raf: requestAnimationFrame(step) });
}

function getStayCostForNights(stay, nights = 7) {
  if (!stay || stay.priceOnRequest || stay.nightlyTotalUsd == null) return null;
  const n = Math.max(1, Number(stay.cityStop?.nights || nights) || 7);
  if (!Number.isFinite(Number(stay.nightlyTotalUsd))) return null;
  if (stay.confirmed && n === 7 && stay.sevenNightUsd != null && Number.isFinite(Number(stay.sevenNightUsd))) {
    return stay.sevenNightUsd;
  }
  return Math.round(stay.nightlyTotalUsd * n * 100) / 100;
}
const hasStayPrice = stay => !!stay && !stay.priceOnRequest && stay.nightlyTotalUsd != null;
const GROUP_RATE = "Group-friendly rate";

/* Neighbourhood emphasis: preferred Madrid areas first. */
// AI fit order from the analysis picks; options without a pick keep the legacy order after them.
const aiRankOf = item => typeof item?.aiRank === "number" ? item.aiRank : Number.POSITIVE_INFINITY;
const aiReasonOf = item => typeof item?.aiReason === "string" ? item.aiReason.trim() : "";
const zoneRank = stay => stay?.weddingHotel ? -1 : stay?.zone === "preferred" ? 0 : stay?.zone === "centro" && !live.enabled ? 2 : 1;
/* Area groups for the Stays filter and the map chips. Preferred areas first, Centro & Sol last. */
const AREA_GROUPS = [
  { key: "chamberi", label: "Chamberí", hoods: ["Chamberí"], center: [40.4375, -3.7000], zoom: 15 },
  { key: "malasana", label: "Malasaña", hoods: ["Malasaña"], center: [40.4265, -3.7045], zoom: 15 },
  { key: "chueca", label: "Chueca", hoods: ["Chueca"], center: [40.4230, -3.6980], zoom: 15 },
  { key: "nearby", label: "Justicia & nearby", hoods: ["Trafalgar", "Justicia", "Conde Duque", "Salesas", "Arapiles"], center: [40.4295, -3.7015], zoom: 15 },
  { key: "granvia", label: "Gran Vía", hoods: ["Gran Vía"], center: [40.4207, -3.7067], zoom: 15 },
  { key: "latina", label: "La Latina & Letras", hoods: ["La Latina", "Lavapiés", "Las Letras"], center: [40.4125, -3.7050], zoom: 15 },
  { key: "other", label: "Other areas", hoods: null, center: [40.4230, -3.7000], zoom: 13 },
  { key: "centro", label: "Centro & Sol", hoods: ["Centro", "Sol", "Plaza Mayor", "Ópera", "Austrias"], center: [40.4165, -3.7060], zoom: 15 },
];
function areaGroupOf(stay) {
  if (live.enabled) {
    const name = liveAreaName(stay);
    return name ? liveAreaKey(name) : "other";
  }
  const h = String(stay.hood || "");
  for (const g of AREA_GROUPS) if (g.hoods && g.key !== "other" && g.hoods.some(n => h.includes(n))) return g.key;
  if (stay.zone === "centro") return "centro";
  return "other";
}
function areaSelected(key) { return state.areas.includes(key); }
function stayInSelectedAreas(stay) { return !state.areas.length || state.areas.includes(areaGroupOf(stay)); }
function toggleArea(key) {
  if (key === "all") state.areas = [];
  else state.areas = areaSelected(key) ? state.areas.filter(k => k !== key) : [...state.areas, key];
}
function areaCount(key, stays) { return stays.filter(s => key === "all" || areaGroupOf(s) === key).length; }
function areaPillHtml(stays) {
  const groups = tripAreaGroups();
  if (live.enabled && !groups.length) return "";
  const pill = (key, label) => {
    const on = key === "all" ? !state.areas.length : areaSelected(key);
    return '<button class="cat-pill area-pill ' + (on ? "active" : "") + '" data-hood="' + (live.enabled ? esc(key) : key) + '" type="button" aria-pressed="' + on + '">' + esc(label) + ' <span class="pill-count">' + areaCount(key, stays) + "</span></button>";
  };
  return pill("all", "All areas") + groups.filter(g => !live.enabled || areaCount(g.key, stays) > 0 || areaSelected(g.key)).map(g => pill(g.key, g.label)).join("");
}
function renderAreaPills() {
  const el = document.getElementById("stayHoodPills");
  if (!el) return;
  const base = STAYS.filter(s => state.stayCat === "all" || (state.stayCat === "confirmed" ? s.confirmed : state.stayCat === "guides" ? (s.fromGuide || s.guideBadge) : s.category === state.stayCat));
  const btn = document.getElementById("openMapBtn");
  el.innerHTML = areaPillHtml(base);
  if (btn) el.appendChild(btn);
}
const byPriceNullLast = (a, b) => (a == null) - (b == null) || (a || 0) - (b || 0);

function calcPackageSplits() { return null; }

function getTally(itemId) {
  let yesPpl = 0, maybePpl = 0, noPpl = 0;
  const details = [];
  const comments = [];
  const times = [];
  for (const p of activeProfiles()) {
    const e = state.votes[p.id]?.[itemId];
    if (!e) continue;
    if (e.vote === "yes") yesPpl += p.people;
    if (e.vote === "maybe") maybePpl += p.people;
    if (e.vote === "no") noPpl += p.people;
    if (e.vote) details.push({ p, vote: e.vote, at: e.at || null, proposedTime: e.proposedTime || "" });
    if (e.vote === "yes" && e.proposedTime) times.push({ p, time: e.proposedTime });
    if (e.comment) comments.push({ p, text: e.comment });
  }
  return { yesPpl, maybePpl, noPpl, score: yesPpl * 2 + maybePpl - noPpl, details, comments, times };
}
/* ---------------- toast ---------------- */
let toastTimer;
const TOAST_TONES = new Set(["yes", "maybe", "no", "neutral"]);
function showToast(msg, icon, tone) {
  const el = document.getElementById("toast");
  el.classList.remove("tone-yes", "tone-maybe", "tone-no", "tone-neutral");
  if (TOAST_TONES.has(tone)) el.classList.add("tone-" + tone);
  const iconHtml = icon && ICON[icon] ? ICON[icon] : "";
  el.innerHTML = iconHtml + `<span>${esc(msg)}</span>`;
  clearTimeout(toastTimer);
  el.classList.add("show");
  // Keep x at -50% while animating y/scale so left:50% centering never clips on mobile.
  if (M) anim(el, { opacity: [0, 1], x: "-50%", y: [14, 0], scale: [0.96, 1] }, SPRING);
  else {
    el.style.opacity = 1;
    el.style.transform = "translateX(-50%)";
  }
  toastTimer = setTimeout(() => {
    if (M) {
      const a = anim(el, { opacity: 0, x: "-50%", y: 8 }, { duration: 0.18 });
      if (a?.finished) a.finished.then(() => el.classList.remove("show")).catch(() => {});
      else el.classList.remove("show");
    } else { el.style.opacity = 0; el.classList.remove("show"); }
  }, 1900);
}

/* ---------------- currency ---------------- */
const CURR_OPTS_KEY = pid => (pid ? "travis_curr_opts_" + pid : "travis_curr_opts_default");
const CURR_ACTIVE_KEY = pid => (pid ? "travis_curr_" + pid : "travis_curr_default");
let currencyEditOpen = false;
let currencyEditQuery = "";
let currencyPickerOpen = false;
/** @deprecated long-hold replace flow; kept null so settings render never throws */
let replaceTarget = null;
let replaceQuery = "";
const LONG_PRESS_MS = 420;
const LONG_PRESS_SLOP = 14;

function tripDestinationCurrency() {
  return currencyForTripDestination(typeof TRIP !== "undefined" ? TRIP : { city: "Madrid", country: "Spain", countryCode: "ES", currency: "EUR" });
}

function defaultCurrencyOptions() {
  return smartDefaultCurrencies(typeof TRIP !== "undefined" ? TRIP : { city: "Madrid", country: "Spain", countryCode: "ES", currency: "EUR" });
}

function sanitizeCurrencyList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const code = String(raw || "").toUpperCase();
    if (!FX[code] || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
    if (out.length >= MAX_CURRENCY_OPTIONS) break;
  }
  return out;
}

function readCurrencyOptions(pid) {
  try {
    const raw = JSON.parse(localStorage.getItem(CURR_OPTS_KEY(pid)) || "null");
    if (Array.isArray(raw)) {
      const cleaned = sanitizeCurrencyList(raw);
      if (cleaned.length) {
        const rawCodes = raw.map(c => String(c || "").toUpperCase());
        const changed = rawCodes.length !== cleaned.length || cleaned.some((c, i) => c !== rawCodes[i]);
        if (changed) {
          try { localStorage.setItem(CURR_OPTS_KEY(pid), JSON.stringify(cleaned)); } catch {}
        }
        return cleaned;
      }
    }
  } catch {}
  return defaultCurrencyOptions();
}

function writeCurrencyOptions(list) {
  const cleaned = sanitizeCurrencyList(list);
  const finalList = cleaned.length ? cleaned : defaultCurrencyOptions();
  state.currencyOptions = finalList;
  try { localStorage.setItem(CURR_OPTS_KEY(state.profileId), JSON.stringify(finalList)); } catch {}
  return finalList;
}

function currencyOptionsEdited() {
  const defaults = defaultCurrencyOptions();
  const cur = state.currencyOptions || [];
  if (cur.length !== defaults.length) return true;
  return cur.some((c, i) => c !== defaults[i]);
}

function moveThumb(container, thumb, activeBtn, animateIt = true) {
  if (!container || !thumb || !activeBtn) return;
  const width = activeBtn.offsetWidth;
  if (!width) {
    container.classList.remove("is-ready");
    return;
  }
  // Thumb uses left:0; offsetLeft already includes the switcher's padding inset.
  const left = activeBtn.offsetLeft;
  thumb.style.width = Math.round(width) + "px";
  container.classList.add("is-ready");
  if (M && animateIt) anim(thumb, { x: left }, SPRING);
  else thumb.style.transform = `translateX(${left}px)`;
}

function renderHeaderCurrencySwitch() {
  const switchEl = document.getElementById("currSwitch") || document.querySelector("header .curr-switch");
  if (!switchEl) return;
  const opts = sanitizeCurrencyList(state.currencyOptions || defaultCurrencyOptions());
  state.currencyOptions = opts;
  if (!opts.includes(state.currency)) state.currency = opts[0] || "USD";
  switchEl.classList.remove("is-ready");
  switchEl.dataset.count = String(opts.length || 1);
  switchEl.innerHTML =
    '<span class="curr-thumb" id="currThumb" aria-hidden="true"></span>' +
    opts.map(code =>
      `<button class="curr-btn curr-hold${code === state.currency ? " active" : ""}" data-curr="${esc(code)}" type="button" aria-pressed="${code === state.currency ? "true" : "false"}" aria-label="${esc((FX[code]?.name || code) + ". Hold to choose currencies")}">${currencyButtonHtml(code)}</button>`
    ).join("");
  switchEl.querySelectorAll(".curr-btn").forEach(btn => bindCurrencyPill(btn));
  if (!switchEl.dataset.ctxBound) {
    switchEl.dataset.ctxBound = "1";
    switchEl.addEventListener("contextmenu", e => {
      e.preventDefault();
      e.stopPropagation();
    });
  }
}

function syncCurrencyUI(animateIt = true) {
  document.querySelectorAll(".curr-btn").forEach(b => {
    const on = b.dataset.curr === state.currency;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  document.querySelectorAll(".set-curr-btn").forEach(b => {
    const on = b.dataset.curr === state.currency;
    b.classList.toggle("active", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  const switchEl = document.getElementById("currSwitch") || document.querySelector("header .curr-switch");
  if (switchEl) switchEl.dataset.count = String((state.currencyOptions || []).length || 1);
  const active = switchEl?.querySelector(`.curr-btn[data-curr="${state.currency}"]`);
  const thumb = document.getElementById("currThumb");
  // Only spring when the thumb was already placed — rebuilds snap to avoid a 0→slot flash.
  const doAnimate = !!(animateIt && switchEl?.classList.contains("is-ready") && active?.offsetWidth);
  moveThumb(switchEl, thumb, active, doAnimate);
  if (active && !active.offsetWidth) {
    requestAnimationFrame(() => {
      const again = switchEl?.querySelector(`.curr-btn[data-curr="${state.currency}"]`);
      moveThumb(switchEl, document.getElementById("currThumb"), again, false);
    });
  }
}

function withPreservedScroll(fn) {
  const y = window.scrollY || window.pageYOffset || 0;
  const x = window.scrollX || window.pageXOffset || 0;
  fn();
  window.scrollTo(x, y);
}

function loadCurrency(pid) {
  state.currencyOptions = readCurrencyOptions(pid);
  const saved = localStorage.getItem(CURR_ACTIVE_KEY(pid));
  if (saved && state.currencyOptions.includes(saved) && FX[saved]) state.currency = saved;
  else if (state.currencyOptions.includes("USD")) state.currency = "USD";
  else state.currency = state.currencyOptions[0] || "USD";
  currencyEditOpen = false;
  currencyEditQuery = "";
  renderHeaderCurrencySwitch();
  syncCurrencyUI(false);
}

function saveCurrency(curr) {
  if (!FX[curr]) return;
  if (!(state.currencyOptions || []).includes(curr)) {
    const next = sanitizeCurrencyList([...(state.currencyOptions || []), curr]);
    if (!next.includes(curr)) {
      showToast("Picker is full · remove one first");
      return;
    }
    writeCurrencyOptions(next);
    renderHeaderCurrencySwitch();
  }
  const prev = state.currency;
  if (prev === curr) {
    syncCurrencyUI(true);
    return;
  }
  state.currency = curr;
  try { localStorage.setItem(CURR_ACTIVE_KEY(state.profileId), curr); } catch {}
  syncCurrencyUI(true);
  withPreservedScroll(() => {
    if (settingsOpen) renderSettings();
    // Currency only changes .amt amounts — do not tear down Explore/Votes images.
    if (state.nav === "tab") renderTab();
    else if (state.nav === "home") renderSummaries();
    // Map pins bake prices into L.divIcon HTML — refresh icons (no pan/zoom reset),
    // then rollPrices rewrites listing cards, preview cards, and pin .amt nodes together.
    if (state.staysView === "map" && tripMap) refreshStayMarkerPrices();
    rollPrices(prev);
  });
}

function setCurrencyOptions(list, { select } = {}) {
  const prev = state.currency;
  const next = writeCurrencyOptions(list);
  if (select && next.includes(select)) state.currency = select;
  else if (!next.includes(state.currency)) state.currency = next[0] || "USD";
  try { localStorage.setItem(CURR_ACTIVE_KEY(state.profileId), state.currency); } catch {}
  renderHeaderCurrencySwitch();
  syncCurrencyUI(prev !== state.currency);
  withPreservedScroll(() => {
    if (settingsOpen) renderSettings();
    if (currencyPickerOpen) renderCurrencyPicker();
    if (state.nav === "tab") renderTab();
    else if (state.nav === "home") renderSummaries();
    if (prev !== state.currency) {
      if (state.staysView === "map" && tripMap) refreshStayMarkerPrices();
      rollPrices(prev);
    }
  });
  fetchPrices(false);
}

/** Lenient 1–3 toggle: keep at least one; at max, swap oldest non-active. */
function toggleCurrencyOption(code) {
  if (!FX[code]) return;
  const cur = [...(state.currencyOptions || [])];
  const idx = cur.indexOf(code);
  if (idx >= 0) {
    if (cur.length <= 1) {
      // Soft min: stay at 1, ensure it's the active display currency.
      if (state.currency !== code) saveCurrency(code);
      return;
    }
    cur.splice(idx, 1);
    setCurrencyOptions(cur);
    return;
  }
  if (cur.length >= MAX_CURRENCY_OPTIONS) {
    // Swap out the oldest option that isn't the current active currency.
    let dropIdx = cur.findIndex(c => c !== state.currency);
    if (dropIdx < 0) dropIdx = 0;
    cur.splice(dropIdx, 1);
  }
  cur.push(code);
  setCurrencyOptions(cur, { select: code });
}

function resetCurrencyOptions() {
  try { localStorage.removeItem(CURR_OPTS_KEY(state.profileId)); } catch {}
  currencyEditOpen = false;
  currencyEditQuery = "";
  const defaults = defaultCurrencyOptions();
  setCurrencyOptions(defaults, { select: defaults.includes(state.currency) ? state.currency : defaults[0] });
  showToast("Currencies reset", "check");
}

/** Full ranked catalog codes matching query (empty query → entire CURRENCY_CATALOG). */
function filterCurrencyCatalog(query) {
  const q = String(query || "").trim().toLowerCase();
  const catalogCodes = Object.keys(CURRENCY_CATALOG);
  const ranked = [
    ...POPULAR_CURRENCIES.filter(c => catalogCodes.includes(c)),
    ...catalogCodes.filter(c => !POPULAR_CURRENCIES.includes(c)),
  ];
  return ranked.filter(code => {
    if (!q) return true;
    const meta = CURRENCY_CATALOG[code];
    return code.toLowerCase().includes(q)
      || meta.name.toLowerCase().includes(q)
      || meta.symbol.toLowerCase().includes(q);
  });
}

/**
 * Shared chip order for every currency picker entry point.
 * - Full CURRENCY_CATALOG (no 8/16 cap)
 * - Selected / active currencies always pinned first so green chips match X/3
 * - Search filters by code, symbol, or full name; pinned selected stay visible
 */
function currencyPickerChipCodes(query, pinnedOpts = []) {
  const pinned = [...new Set((pinnedOpts || []).filter(c => CURRENCY_CATALOG[c]))];
  const filtered = filterCurrencyCatalog(query);
  const q = String(query || "").trim();
  if (!q) {
    const rest = filtered.filter(c => !pinned.includes(c));
    return [...pinned, ...rest];
  }
  // Keep pinned selected visible even when they don't match the query,
  // so the green-chip count always equals the header counter.
  const matchRest = filtered.filter(c => !pinned.includes(c));
  return [...pinned, ...matchRest];
}

/** Chip label: symbol + code, but skip code when it equals the symbol (CHF CHF → CHF). */
function currencyChipInnerHtml(code) {
  const meta = CURRENCY_CATALOG[code] || { symbol: code };
  const sym = currencyButtonHtml(code);
  if (String(meta.symbol || code) === String(code)) return sym;
  return `${sym}<span class="curr-chip-code">${esc(code)}</span>`;
}

/**
 * Shared chip-only + Search currencies body used by:
 * long-hold header sheet, Settings → Edit options, replace panel.
 * (Add Expense uses a compact header-chip row + More ⌄ disclosure — not this picker.)
 *
 * mode:
 *  - "toggle"  → multi-select header options (data-toggle-curr, .on)
 *  - "single"  → single active currency (data-exp-curr / data-select-curr, .on)
 *  - "replace" → replace one header slot (data-replace-curr, .on for slot)
 */
function renderCurrencyChipPickerBody({
  query = "",
  pinnedOpts = [],
  searchId,
  hintHtml = "",
  ariaLabel = "Currencies",
  mode = "toggle",
  activeCode = null,
  replaceFrom = null,
  chipRowClass = "curr-chip-row curr-picker-chips",
} = {}) {
  const chips = currencyPickerChipCodes(query, pinnedOpts);
  const buttons = chips.map(code => {
    let on = false;
    let attr = "";
    if (mode === "toggle") {
      on = pinnedOpts.includes(code);
      attr = `data-toggle-curr="${esc(code)}"`;
    } else if (mode === "replace") {
      on = code === replaceFrom;
      attr = `data-replace-curr="${esc(code)}"`;
    } else {
      on = code === activeCode;
      attr = `data-exp-curr="${esc(code)}" data-select-curr="${esc(code)}"`;
    }
    return `<button type="button" class="curr-chip${on ? " on" : ""}" ${attr} aria-pressed="${on ? "true" : "false"}" aria-label="${esc((CURRENCY_CATALOG[code]?.name || code))}">${currencyChipInnerHtml(code)}</button>`;
  }).join("");
  return `
    <input type="search" class="curr-edit-search curr-picker-search propose-input" id="${esc(searchId)}" placeholder="Search currencies" value="${esc(query)}" autocomplete="off" />
    ${hintHtml}
    <div class="${esc(chipRowClass)}" role="group" aria-label="${esc(ariaLabel)}">
      ${buttons || `<div class="curr-edit-empty">No matching currencies</div>`}
    </div>`;
}

function replaceCurrencySlot(from, to) {
  if (!from || !to || !FX[to]) return;
  const cur = [...(state.currencyOptions || [])];
  const idx = cur.indexOf(from);
  if (idx < 0) return;
  if (cur.includes(to) && to !== from) {
    // Swap positions when target is already in the header.
    const other = cur.indexOf(to);
    cur[idx] = to;
    cur[other] = from;
  } else {
    cur[idx] = to;
  }
  replaceTarget = null;
  replaceQuery = "";
  setCurrencyOptions(cur, { select: to === state.currency || from === state.currency ? to : undefined });
}

function renderCurrencyReplacePanel(from) {
  const opts = state.currencyOptions || [];
  return `
        <div class="curr-edit curr-replace-inline" id="currReplacePanel">
          <div class="curr-replace-head">
            <div class="curr-replace-title">Replace ${esc(from)}</div>
            <button type="button" class="set-link-btn" id="currReplaceCancel">Cancel</button>
          </div>
          ${renderCurrencyChipPickerBody({
            query: replaceQuery,
            pinnedOpts: opts,
            searchId: "currReplaceSearch",
            hintHtml: `<div class="curr-edit-hint">Tap a currency to replace ${esc(from)}</div>`,
            ariaLabel: "Replacement currency",
            mode: "replace",
            replaceFrom: from,
          })}
        </div>`;
}

function renderSettingsCurrencySection() {
  const opts = state.currencyOptions || defaultCurrencyOptions();
  const edited = currencyOptionsEdited();
  const local = detectLocalCurrency();
  const dest = tripDestinationCurrency();
  const onCount = opts.filter(c => CURRENCY_CATALOG[c]).length;
  return `
    <div class="set-sec" id="setCurrencySec">
      <div class="set-sec-head">
        <h4>Currency</h4>
        <button type="button" class="set-link-btn" id="setCurrEditBtn">${replaceTarget ? "Done" : (currencyEditOpen ? "Done" : "Edit options")}</button>
      </div>
      <p class="set-note">Defaults: USD · your local (${esc(local)}) · ${esc((typeof TRIP !== "undefined" && TRIP.city) || "trip")} (${esc(dest)}). Pick 1–${MAX_CURRENCY_OPTIONS} currencies.</p>
      <div class="set-curr-switch" id="setCurrSwitch" role="group" aria-label="Display currency">
        ${opts.map(code => {
          const meta = CURRENCY_CATALOG[code] || { symbol: code };
          const codeSpan = String(meta.symbol || code) === String(code)
            ? ""
            : `<span class="set-curr-code">${esc(code)}</span>`;
          return `<button type="button" class="set-curr-btn curr-hold${code === state.currency ? " active" : ""}" data-curr="${esc(code)}" aria-pressed="${code === state.currency ? "true" : "false"}" aria-label="${esc((FX[code]?.name || code) + ". Hold to choose currencies")}">${currencyButtonHtml(code)}${codeSpan}</button>`;
        }).join("")}
      </div>
      <p class="set-note curr-hold-hint">Tap to switch · hold to choose up to ${MAX_CURRENCY_OPTIONS} currencies.</p>
      ${edited ? `<button type="button" class="set-reset-link" id="setCurrReset">Reset to defaults</button>` : ""}
      ${replaceTarget ? renderCurrencyReplacePanel(replaceTarget) : ""}
      ${!replaceTarget && currencyEditOpen ? `
        <div class="curr-edit" id="currEditPanel">
          ${renderCurrencyChipPickerBody({
            query: currencyEditQuery,
            pinnedOpts: opts,
            searchId: "currEditSearch",
            hintHtml: `<div class="curr-edit-hint">${onCount} selected · tap to change</div>`,
            ariaLabel: "Currency options",
            mode: "toggle",
          })}
        </div>` : ""}
    </div>
  `;
}

let currencyClickSuppressUntil = 0;

function bindCurrencyPill(btn) {
  const code = btn?.dataset?.curr;
  if (!btn || !code || btn.dataset.holdBound === "1") return;
  btn.dataset.holdBound = "1";
  let timer = 0;
  let sx = 0;
  let sy = 0;
  let longFired = false;
  const clearPress = () => btn.classList.remove("is-pressing");
  const cancel = () => {
    if (timer) { clearTimeout(timer); timer = 0; }
    clearPress();
  };
  const suppressClick = () => {
    longFired = true;
    currencyClickSuppressUntil = performance.now() + 450;
  };
  btn.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button !== 0) return;
    longFired = false;
    sx = e.clientX;
    sy = e.clientY;
    cancel();
    btn.classList.add("is-pressing");
    // Avoid setPointerCapture on coarse pointers — iOS Safari can swallow the following click.
    const coarse = window.matchMedia?.("(pointer: coarse)")?.matches;
    if (!coarse) {
      try { btn.setPointerCapture(e.pointerId); } catch {}
    }
    timer = window.setTimeout(() => {
      timer = 0;
      clearPress();
      suppressClick();
      openCurrencyPicker();
    }, LONG_PRESS_MS);
  });
  btn.addEventListener("pointermove", (e) => {
    if (!timer) return;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > LONG_PRESS_SLOP) cancel();
  });
  btn.addEventListener("pointerup", cancel);
  btn.addEventListener("pointercancel", cancel);
  btn.addEventListener("click", (e) => {
    clearPress();
    if (longFired || performance.now() < currencyClickSuppressUntil) {
      e.preventDefault();
      e.stopPropagation();
      longFired = false;
      return;
    }
    saveCurrency(code);
  });
  btn.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    cancel();
    suppressClick();
    openCurrencyPicker();
  });
}

function bindCurrencyReplacePanel(root) {
  if (!root || !replaceTarget) return;
  const from = replaceTarget;
  root.querySelector("#currReplaceCancel")?.addEventListener("click", closeCurrencyReplace);
  const search = root.querySelector("#currReplaceSearch");
  if (search) {
    search.addEventListener("input", () => {
      replaceQuery = search.value || "";
      renderSettings();
      const again = document.getElementById("currReplaceSearch");
      if (again) {
        again.focus();
        const len = again.value.length;
        try { again.setSelectionRange(len, len); } catch {}
      }
    });
  }
  root.querySelectorAll("[data-replace-curr]").forEach(btn => {
    btn.addEventListener("click", () => replaceCurrencySlot(from, btn.dataset.replaceCurr));
  });
}

function bindSettingsCurrency(root) {
  if (!root) return;
  root.querySelectorAll(".set-curr-btn").forEach(btn => bindCurrencyPill(btn));
  root.querySelector("#setCurrEditBtn")?.addEventListener("click", () => {
    if (replaceTarget) { closeCurrencyReplace(); return; }
    currencyEditOpen = !currencyEditOpen;
    if (!currencyEditOpen) currencyEditQuery = "";
    renderSettings();
    if (currencyEditOpen) {
      requestAnimationFrame(() => {
        const panel = document.getElementById("currEditPanel");
        panel?.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
        document.getElementById("currEditSearch")?.focus({ preventScroll: true });
      });
    }
  });
  root.querySelector("#setCurrReset")?.addEventListener("click", () => resetCurrencyOptions());
  const search = root.querySelector("#currEditSearch");
  if (search) {
    search.addEventListener("input", () => {
      currencyEditQuery = search.value || "";
      const caret = search.selectionStart ?? search.value.length;
      renderSettings();
      const again = document.getElementById("currEditSearch");
      if (again) {
        again.focus({ preventScroll: true });
        try { again.setSelectionRange(caret, caret); } catch {}
      }
    });
  }
  root.querySelectorAll("[data-toggle-curr]").forEach(btn => {
    btn.addEventListener("click", () => toggleCurrencyOption(btn.dataset.toggleCurr));
  });
}

function renderCurrencyPicker() {
  const sheet = document.getElementById("currReplaceSheet");
  if (!sheet || !currencyPickerOpen) return;
  const opts = state.currencyOptions || [];
  const onCount = opts.filter(c => CURRENCY_CATALOG[c]).length;
  sheet.innerHTML = `
    <div class="sheet-grab" aria-hidden="true"></div>
    <div class="sheet-head">
      <div>
        <div class="sheet-title">Currencies</div>
        <div class="sheet-sub">Choose up to ${MAX_CURRENCY_OPTIONS} currencies</div>
      </div>
      <button class="sheet-close" id="currReplaceClose" type="button" aria-label="Close">${ICON.x}</button>
    </div>
    ${renderCurrencyChipPickerBody({
      query: replaceQuery,
      pinnedOpts: opts,
      searchId: "currPickerSearch",
      hintHtml: `<p class="curr-picker-hint">${onCount} selected · tap to change</p>`,
      ariaLabel: "Currencies",
      mode: "toggle",
    })}
  `;
  document.getElementById("currReplaceClose")?.addEventListener("click", closeCurrencyPicker);
  const search = document.getElementById("currPickerSearch");
  if (search) {
    search.addEventListener("input", () => {
      replaceQuery = search.value || "";
      const caret = search.selectionStart ?? search.value.length;
      renderCurrencyPicker();
      const again = document.getElementById("currPickerSearch");
      if (again) {
        again.focus({ preventScroll: true });
        try { again.setSelectionRange(caret, caret); } catch {}
      }
    });
  }
  sheet.querySelectorAll("[data-toggle-curr]").forEach(btn => {
    btn.addEventListener("click", () => toggleCurrencyOption(btn.dataset.toggleCurr));
  });
}

function openCurrencyPicker() {
  const bd = document.getElementById("currReplaceBackdrop");
  const wasHidden = !bd || bd.classList.contains("hidden");
  currencyPickerOpen = true;
  replaceQuery = "";
  renderCurrencyPicker();
  if (!bd) return;
  bd.classList.remove("hidden");
  bd.setAttribute("aria-hidden", "false");
  bd.setAttribute("aria-label", "Choose currencies");
  if (wasHidden) pushTripOverlay("currency");
  requestAnimationFrame(() => {
    document.getElementById("currPickerSearch")?.focus({ preventScroll: true });
  });
}
// Test/debug hooks (also used by Playwright verification)
window.openCurrencyPicker = openCurrencyPicker;
window.__travisPlanState = state;

function closeCurrencyPicker(opts = {}) {
  const bd = document.getElementById("currReplaceBackdrop");
  if (bd && !bd.classList.contains("hidden")) {
    if (!opts.fromPopstate && !isApplyingHistory()) {
      if (dismissOverlayViaHistory("currency")) return;
    }
    noteOverlayClosed("currency");
    bd.classList.add("hidden");
    bd.setAttribute("aria-hidden", "true");
  }
  currencyPickerOpen = false;
  replaceQuery = "";
}
window.closeCurrencyPicker = closeCurrencyPicker;

/** @deprecated alias — long-hold now opens the multi-select picker */
function openCurrencyReplace() { openCurrencyPicker(); }
function closeCurrencyReplace() { closeCurrencyPicker(); }


/* ---------------- traveler summary (Home view) ---------------- */
function summaryTravelers() {
  const list = PROFILES.map(p => ({ ...p }));
  // Travelers added on another device live only there, but show them here once they appear in the shared data.
  const known = new Set(list.map(p => p.id));
  const extras = new Set();
  for (const k of Object.keys(state.presence || {})) extras.add(k);
  for (const k of Object.keys(state.votes || {})) extras.add(k);
  for (const pr of state.proposals || []) if (pr?.by) extras.add(pr.by);
  for (const kind of ["flight", "stay"]) {
    const cat = state.round2?.[kind] || {};
    for (const k of Object.keys(cat.votes || {})) extras.add(k);
    for (const v of Object.values(cat.proposers || {})) if (v) extras.add(v);
  }
  for (const id of extras) {
    if (!id || known.has(id)) continue;
    known.add(id);
    const member = usesLiveTripData() ? (LIVE_EXPLORE?.members || []).find(m => m.id === id || m.userId === id) : null;
    if (member) {
      if (!list.some(p => p.id === member.id)) list.push(...liveProfilesFromMembers([member]));
      continue;
    }
    const opaque = usesLiveTripData() && (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id) || /^[A-Za-z0-9_-]{24,}$/.test(id));
    const label = opaque ? "Traveler" : id;
    const initials = label.split(/\s+/).filter(w => w !== "&").map(w => w[0]).join("").slice(0, 3).toUpperCase() || "?";
    list.push({ id, label, initials, color: "#444", avatar: "", added: true });
  }
  return list;
}
function travelerHasVote(id) {
  if (Object.values(state.votes?.[id] || {}).some(v => v && (v.vote || v.comment))) return true;
  return ["flight", "stay"].some(kind => state.round2?.[kind]?.votes?.[id]?.itemId);
}
function travelerHasProposed(id) {
  if ((state.proposals || []).some(pr => pr?.by === id)) return true;
  if ((state.activity || []).some(a => a?.voter === id && (a.action === "propose" || a.action === "r2-propose"))) return true;
  return ["flight", "stay"].some(kind => Object.values(state.round2?.[kind]?.proposers || {}).includes(id));
}
function travelerStatus(id) {
  const pr = state.presence?.[id] || {};
  if (isTravelerDeclined(id)) return "canceled";
  if (travelerHasProposed(id)) return "proposed";
  if (travelerHasVote(id)) return "voting";
  if (pr.joinedAt) return "joined";
  return "none";
}
function todayISODate() {
  const n = new Date();
  return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0");
}
function parseISODateUTC(iso) {
  const [y, m, d] = String(iso || "").split("-").map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d);
}
function dayDiffISO(fromISO, toISO) {
  const a = parseISODateUTC(fromISO);
  const b = parseISODateUTC(toISO);
  if (a == null || b == null) return 0;
  return Math.round((b - a) / 86400000);
}
function formatShortTripDate(iso) {
  const ms = parseISODateUTC(iso);
  if (ms == null) return "";
  const d = new Date(ms);
  const dw = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  return dw + " " + d.getUTCDate() + " " + MONTH_SHORT[d.getUTCMonth()];
}
function formatTripRangeLabel(arrive, depart) {
  if (!arrive || !depart) return "Dates TBD";
  const a = new Date(parseISODateUTC(arrive));
  const b = new Date(parseISODateUTC(depart));
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  const left = formatShortTripDate(arrive);
  const right = sameMonth
    ? (["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][b.getUTCDay()] + " " + b.getUTCDate() + " " + MONTH_SHORT[b.getUTCMonth()])
    : formatShortTripDate(depart);
  return left + " – " + right;
}
function tripCountdownStatus(nowISO = todayISODate()) {
  const { arrive, depart } = tripRange();
  if (usesLiveTripData() && !arrive) return { phase: "unknown", label: "Dates TBD", start: "", end: "", days: 0 };
  const start = arrive || "2027-05-25";
  const end = depart || "2027-06-01";
  if (nowISO < start) {
    const days = dayDiffISO(nowISO, start);
    let label;
    if (days <= 0) label = "Starts today";
    else if (days === 1) label = "Starts tomorrow";
    else if (days < 14) label = "Starts in " + days + "d";
    else label = "In " + days + " days";
    return { phase: "upcoming", label, start, end, days };
  }
  if (nowISO <= end) {
    const left = dayDiffISO(nowISO, end);
    const label = left <= 0
      ? "Active · Ends today"
      : left === 1
        ? "Active · Ending tomorrow"
        : "Active · Ending in " + left + " days";
    return { phase: "active", label, start, end, days: left };
  }
  const ago = dayDiffISO(end, nowISO);
  const label = ago === 1 ? "Ended yesterday" : ago + " days ago";
  return { phase: "past", label, start, end, days: ago };
}
function homeCrewStats() {
  const active = activeProfiles();
  const units = active.length;
  const people = groupSize();
  const couples = active.filter(p => (p.people || 1) >= 2 || p.roomType === "couple").length;
  const rooms = roomCount();
  const part = getParticipation();
  const pending = part.list.filter(p => !p.done).length;
  return { units, people, couples, rooms, votedUnits: part.list.filter(p => p.done).length, pending, peopleVoted: part.peopleVoted };
}
function homeLeadingPicks() {
  const nights = getSelectedNights() || 7;
  const r2Flight = typeof getRound2Summary === "function" ? getRound2Summary("flight") : null;
  const r2Stay = typeof getRound2Summary === "function" ? getRound2Summary("stay") : null;
  const lockedFlight = r2Flight?.locked ? getFlight(r2Flight.locked.itemId) : null;
  const lockedStay = r2Stay?.locked ? getStay(r2Stay.locked.itemId) : null;

  const topFlight = lockedFlight
    ? { kind: "flight", id: lockedFlight.id, title: lockedFlight.airline, sub: (lockedFlight.stops === 0 ? "Nonstop" : "1 stop") + " · locked", go: "flights", empty: false }
    : (() => {
        const top = FLIGHTS.map(f => ({ f, t: getTally(f.id) }))
          .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.f.ppUsd - b.f.ppUsd)[0];
        if (!top || top.t.yesPpl <= 0) return { kind: "flight", id: "", title: "No leading flight", sub: "Vote in Explore", go: "flights", empty: true };
        return { kind: "flight", id: top.f.id, title: top.f.airline, sub: top.t.yesPpl + "/" + groupSize() + " yes · " + moneyText(top.f.ppUsd) + " pp", go: "flights", empty: false };
      })();

  const topStay = lockedStay
    ? { kind: "stay", id: lockedStay.id, title: lockedStay.name, sub: (lockedStay.area || (live.enabled ? TRIP.city || "" : "Madrid")) + " · locked", go: "stays", empty: false }
    : (() => {
        const top = STAYS.map(s => ({ s, tot: getStayCostForNights(s, nights), t: getTally(s.id) }))
          .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || ((a.tot ?? Infinity) - (b.tot ?? Infinity)))[0];
        if (!top || top.t.yesPpl <= 0) return { kind: "stay", id: "", title: "No leading stay", sub: "Vote in Explore", go: "stays", empty: true };
        return { kind: "stay", id: top.s.id, title: top.s.name, sub: top.t.yesPpl + "/" + groupSize() + " yes · " + (top.s.area || ""), go: "stays", empty: false };
      })();

  const foodPool = (typeof allFoodItems === "function" ? allFoodItems() : []).map(r => ({
    kind: "food", id: r.id, title: r.name, t: getTally(r.id), go: "food",
    sub: [r.area, r.tag].filter(Boolean).join(" · ")
  }));
  const actPool = [
    ...(EXPLORE_ACTIVITIES || []).map(a => ({
      kind: "activity", id: a.id, title: a.name, t: getTally(a.id), go: "activities",
      sub: [a.area, a.tag].filter(Boolean).join(" · ")
    })),
    ...getAllActivityItems().map(a => ({
      kind: "activity", id: a.id, title: a.title, t: a.t, go: "plan",
      sub: a.slotLabel || "Activity"
    }))
  ];
  const topFood = foodPool.sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl)[0];
  const topAct = actPool.sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl)[0];
  const foodPick = topFood && topFood.t.yesPpl > 0
    ? { ...topFood, sub: topFood.t.yesPpl + "/" + groupSize() + " yes" + (topFood.sub ? " · " + topFood.sub : ""), empty: false }
    : { kind: "food", id: "", title: "No food lead yet", sub: "Browse restaurants", go: "food", empty: true };
  const actPick = topAct && topAct.t.yesPpl > 0
    ? { ...topAct, sub: topAct.t.yesPpl + "/" + groupSize() + " yes" + (topAct.sub ? " · " + topAct.sub : ""), empty: false }
    : { kind: "activity", id: "", title: "No activity lead yet", sub: "Browse things to do", go: "activities", empty: true };

  return [topFlight, topStay, foodPick, actPick];
}
function homeScheduleHighlights(limit = 3) {
  const today = todayISODate();
  const { arrive, depart, all } = tripRange();
  return (WEDDING_EVENTS || [])
    .filter(e => {
      if (!e?.date) return false;
      if (all) return true;
      return e.date >= arrive && e.date <= depart;
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.start || "").localeCompare(String(b.start || "")))
    .filter(e => e.date >= today)
    .slice(0, limit);
}
function homeExpenseSnapshot() {
  const totalMinor = (tabExpenses || []).reduce((s, e) => {
    const row = typeof normalizeTabExpense === "function" ? normalizeTabExpense(e) : e;
    const curr = typeof expenseCurrency === "function" ? expenseCurrency(row) : (row.currency || "EUR");
    return s + convertMinor(Math.trunc(Number(row.amountMinor) || 0), curr, "EUR", FX);
  }, 0);
  const people = groupSize();
  const avgMinor = people ? Math.round(totalMinor / people) : 0;
  const bal = typeof tabBalances === "function" ? tabBalances() : {};
  const me = state.profileId && bal[state.profileId] != null ? state.profileId : null;
  const myBal = me ? (bal[me] || 0) : 0;
  const debts = typeof simplifyTabDebts === "function" ? simplifyTabDebts(bal) : [];
  return { totalMinor, avgMinor, me, myBal, unsettled: debts.length, expenseCount: (tabExpenses || []).length };
}
function homePendingActions() {
  const actions = [];
  const crew = homeCrewStats();
  const picks = homeLeadingPicks();
  const exp = homeExpenseSnapshot();
  const events = homeScheduleHighlights(2);
  const pendingTravelers = getParticipation().list.filter(p => !p.done);

  if (pendingTravelers.length) {
    const names = pendingTravelers.slice(0, 2).map(p => p.label).join(", ");
    const extra = pendingTravelers.length > 2 ? " +" + (pendingTravelers.length - 2) : "";
    actions.push({
      id: "votes-pending",
      ico: "V",
      icoCls: "votes",
      title: pendingTravelers.length === 1 ? "1 traveler still needs to vote" : pendingTravelers.length + " travelers still need to vote",
      sub: names + extra,
      go: "results"
    });
  }
  const flightPick = picks.find(p => p.kind === "flight");
  const stayPick = picks.find(p => p.kind === "stay");
  if (flightPick?.empty) {
    actions.push({ id: "lead-flight", ico: "F", icoCls: "explore", title: "Flights need a clear leading pick", sub: "Open Explore to compare and vote", go: "flights" });
  }
  if (stayPick?.empty) {
    actions.push({ id: "lead-stay", ico: "S", icoCls: "explore", title: "Stays need a clear leading pick", sub: "Open Explore to compare and vote", go: "stays" });
  }
  if (exp.unsettled > 0) {
    actions.push({
      id: "tab-settle",
      ico: "₪",
      icoCls: "tab",
      title: exp.unsettled === 1 ? "1 unsettled balance on Tab" : exp.unsettled + " unsettled balances on Tab",
      sub: "Review who owes whom",
      go: "tab"
    });
  } else if (exp.expenseCount === 0) {
    actions.push({ id: "tab-empty", ico: "$", icoCls: "tab", title: "No shared expenses yet", sub: "Log a group spend on Tab", go: "tab" });
  }
  if (events.length) {
    const next = events[0];
    const when = [formatShortTripDate(next.date), next.start].filter(Boolean).join(" · ");
    actions.push({
      id: "event-" + next.id,
      ico: "★",
      icoCls: "plan",
      title: next.title,
      sub: when + (next.place ? " · " + next.place : ""),
      go: "plan"
    });
  }
  if (!crew.votedUnits && !actions.some(a => a.id === "votes-pending")) {
    actions.unshift({ id: "start-voting", ico: "V", icoCls: "votes", title: "No votes cast yet", sub: "Kick off the ballot on Votes", go: "results" });
  }
  return actions.slice(0, 5);
}
const HOME_CHEV = '<span class="home-next-chev" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></span>';
function travelerFirstName(p) {
  const label = String(p?.label || p?.id || "").trim();
  if (!label) return "?";
  return label.split(/\s*&\s*/)[0].split(/\s+/)[0];
}
function travelerDotClass(st, voted) {
  if (st === "canceled") return "none";
  if (voted || st === "voting" || st === "proposed") return "voted";
  if (st === "none") return "none";
  return "";
}
/** System-derived trip readiness from locked flight/stay picks (not a manual toggle). */
function tripBookingReadiness() {
  const r2Flight = typeof getRound2Summary === "function" ? getRound2Summary("flight") : null;
  const r2Stay = typeof getRound2Summary === "function" ? getRound2Summary("stay") : null;
  const leadFlt = typeof leadingCalendarFlight === "function" ? leadingCalendarFlight() : null;
  const leadStay = typeof leadingCalendarStay === "function" ? leadingCalendarStay() : null;
  const flightLocked = !!(r2Flight?.locked || leadFlt?.locked);
  const stayLocked = !!(r2Stay?.locked || leadStay?.locked);
  const bits = [];
  bits.push(flightLocked ? "Flight locked" : "Flight open");
  bits.push(stayLocked ? "Stay locked" : "Stay open");
  let key = "planning";
  let label = "Planning";
  if (flightLocked && stayLocked) {
    key = "ready";
    label = "All set";
  } else if (flightLocked || stayLocked) {
    key = "partial";
    label = "Partially booked";
  }
  const going = activeProfiles().length;
  const declined = PROFILES.length - going;
  if (declined > 0) {
    bits.push(going === 1 ? "1 going" : going + " going");
  }
  return { key, label, detail: bits.join(" · "), flightLocked, stayLocked, going, declined };
}
function homeMoodPhoto(seed = "") {
  if (usesLiveTripData()) return tripFallbackPhoto();
  const pool = [PHOTOS.granVia, PHOTOS.plazaMayor, PHOTOS.sol, PHOTOS.palacio, PHOTOS.retiro, PHOTOS.alcala, PHOTOS.malasana, PHOTOS.centro];
  let h = 0;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return pool[h % pool.length] || PHOTOS.granVia;
}
function homeAreaPhoto(area, seed) {
  if (usesLiveTripData()) return tripFallbackPhoto();
  const a = String(area || "").toLowerCase();
  if (a.includes("retiro") || a.includes("prado") || a.includes("letras")) return PHOTOS.retiro;
  if (a.includes("sol") || a.includes("ópera") || a.includes("opera")) return PHOTOS.sol;
  if (a.includes("malasa") || a.includes("chueca") || a.includes("chamber") || a.includes("salesas") || a.includes("justicia")) return PHOTOS.malasana;
  if (a.includes("gran") || a.includes("centro")) return PHOTOS.granVia;
  if (a.includes("palace") || a.includes("palacio") || a.includes("debod") || a.includes("sabatini")) return PHOTOS.palacio;
  if (a.includes("plaza")) return PHOTOS.plazaMayor;
  if (a.includes("toledo") || a.includes("alcal") || a.includes("ventas")) return a.includes("ventas") ? PHOTOS.lasVentas : PHOTOS.alcala;
  return homeMoodPhoto(seed || area);
}
function homePickPhoto(p) {
  if (usesLiveTripData() && p.id && p.kind !== "stay" && p.kind !== "flight") {
    const found = resolveExplorePick(p.id);
    if (found?.photo && tripItemPhoto(found.photo)) return found.photo;
  }
  if (p.kind === "stay" && p.id) {
    const stay = getStay(p.id);
    if (stay?.photo) return stay.photo;
    if (stay?.photos?.[0]) return stay.photos[0];
    return homeAreaPhoto(stay?.area || stay?.hood, p.id || p.title);
  }
  if (p.kind === "flight") return homeMoodPhoto(p.id || p.title);
  if (p.kind === "food" && p.id) {
    const rec = RECOMMENDATIONS.find(r => r.id === p.id);
    return homeAreaPhoto(rec?.area || p.sub, p.id);
  }
  return homeAreaPhoto(p.sub, p.id || p.title);
}
function homePickPill(p) {
  if (p.empty) return "Open";
  const yes = String(p.sub || "").match(/(\d+)\s*\/\s*\d+\s*yes/);
  if (yes) return yes[1] + " yes";
  if (p.kind === "flight" && p.id) {
    const f = getFlight(p.id);
    if (f) return money(f.ppUsd) + " pp";
  }
  if (p.kind === "stay" && p.id) {
    const nights = getSelectedNights() || 7;
    const tot = getStayCostForNights(getStay(p.id), nights);
    if (tot != null) return money(tot / groupSize()) + " pp";
  }
  const price = String(p.sub || "").match(/([$€₪]\S+)/);
  if (price) return price[1];
  return (p.kind === "flight" ? "Flight" : p.kind === "stay" ? "Stay" : p.kind === "food" ? "Food" : "Go");
}
function homePersonalTodos() {
  const id = state.profileId;
  const out = [];
  if (!id) {
    out.push({ title: "Pick profile", go: "picker" });
    return out;
  }
  if (isTravelerDeclined(id)) return out;
  const votes = state.votes?.[id] || {};
  if (!FLIGHTS.some(f => votes[f.id]?.vote)) out.push({ title: "Vote on flights", go: "flights" });
  if (!STAYS.some(s => votes[s.id]?.vote)) out.push({ title: "Pick a stay", go: "stays" });
  return out;
}
function shortActionTitle(a) {
  if (a.id === "votes-pending") return "Finish votes";
  if (a.id === "lead-flight") return "Vote on flights";
  if (a.id === "lead-stay") return "Pick a stay";
  if (a.id === "tab-settle") return "Settle Tab";
  if (a.id === "tab-empty") return "Add expense";
  if (a.id === "start-voting") return "Start voting";
  if (String(a.id || "").startsWith("event-")) return a.title;
  return String(a.title || "Open").split(/[·:—-]/)[0].trim().slice(0, 28) || "Open";
}
let tripStatusBusy = false;
let leaveConfirmOpen = false;
function myTripControlsHtml() {
  const readiness = tripBookingReadiness();
  const me = getProfile(state.profileId);
  const dis = tripStatusBusy ? " disabled" : "";
  const readinessHtml =
    '<div class="home-readiness" data-ready="' + esc(readiness.key) + '">' +
      '<span class="home-readiness-label">' + esc(readiness.label) + "</span>" +
      '<span class="home-readiness-detail">' + esc(readiness.detail) + "</span>" +
    "</div>";
  if (!me) {
    return '<div class="home-status">' + readinessHtml + "</div>";
  }
  let personal;
  if (isTravelerDeclined(me.id)) {
    personal =
      '<div class="home-leave">' +
        '<p class="home-leave-note">You\'re not going</p>' +
        '<button class="tsum-btn" data-leave-action="rejoin" type="button"' + dis + ">Rejoin trip</button>" +
      "</div>";
  } else if (leaveConfirmOpen) {
    personal =
      '<div class="home-leave is-confirm" role="group" aria-label="Confirm leaving the trip">' +
        '<p class="home-leave-note">Leave this trip for yourself? The group keeps planning.</p>' +
        '<div class="home-leave-actions">' +
          '<button class="tsum-btn" data-leave-action="abort" type="button"' + dis + ">Keep going</button>" +
          '<button class="tsum-btn danger" data-leave-action="confirm" type="button"' + dis + ">Can\'t make it</button>" +
        "</div>" +
      "</div>";
  } else {
    personal =
      '<div class="home-leave">' +
        '<button class="tsum-btn ghost danger" data-leave-action="ask" type="button"' + dis + ">Can\'t make it</button>" +
      "</div>";
  }
  return '<div class="home-status">' + readinessHtml + personal + "</div>";
}
function homeCrewInviteHtml() {
  if (!live.enabled || !live.slug || !isCaptainProfile(state.profileId)) return "";
  if (summaryTravelers().length < 2) return "";
  return '<a class="home-crew-invite" href="/t/' + encodeURIComponent(live.slug) + '/crew" target="_top">Invite crew</a>';
}
function homePeopleHtml() {
  const partById = Object.fromEntries(getParticipation().list.map(p => [p.id, p]));
  return '<div class="home-people" role="list" aria-label="Travelers">' + summaryTravelers().map((p, i) => {
    const st = travelerStatus(p.id);
    const declined = st === "canceled";
    const voted = !declined && !!(partById[p.id]?.done || travelerHasVote(p.id));
    const dot = travelerDotClass(st, voted);
    const name = travelerFirstName(p);
    const aria = declined
      ? p.label + " (not going)"
      : "View " + p.label + "'s choices";
    const avLoading = i < 6 ? "eager" : "lazy";
    return '<button type="button" class="home-person' + (declined ? " is-canceled" : "") + '" role="listitem" data-open-choices="' + esc(p.id) + '" aria-label="' + esc(aria) + '">' +
      '<span class="home-person-av" style="background:' + esc(p.color || "#444") + '">' +
        (p.avatar
          ? '<img src="' + esc(p.avatar) + '" alt="" loading="' + avLoading + '" decoding="async">'
          : esc(p.initials || name.slice(0, 2).toUpperCase())) +
        '<span class="home-person-dot' + (dot ? " " + dot : "") + '" aria-hidden="true"></span>' +
      "</span>" +
      '<span class="home-person-name">' + esc(name) + "</span>" +
      (declined ? '<span class="home-person-out">Out</span>' : "") +
    "</button>";
  }).join("") + "</div>";
}
function homePicksHtml(picks) {
  const visible = (picks || []).filter(p => p && !p.empty);
  const list = visible.length ? visible : (picks || []).slice(0, 4);
  if (!list.length) return "";
  return '<div class="home-section-label">Leading</div><div class="home-picks" role="list">' + list.map((p, i) => {
    const kicker = p.kind === "flight" ? "Flight" : p.kind === "stay" ? "Stay" : p.kind === "food" ? "Food" : "Activity";
    // First two picks sit near/above the fold on mobile — eager avoids lazy decode flashes while scrolling.
    const loading = i < 2 ? "eager" : "lazy";
    return '<button type="button" class="home-pick" role="listitem" data-home-jump="' + esc(p.go) + '"' + (p.id && !p.empty ? ' data-home-item="' + esc(itemValue(p.kind, p.id)) + '"' : '') + ' aria-label="' + esc(kicker + ": " + p.title) + '">' +
      '<img class="home-pick-img" src="' + esc(homePickPhoto(p)) + '" alt="" loading="' + loading + '" decoding="async">' +
      '<span class="home-pick-scrim" aria-hidden="true"></span>' +
      '<span class="home-pick-body">' +
        '<span class="home-pick-kicker">' + esc(kicker) + "</span>" +
        '<span class="home-pick-title">' + esc(p.title) + "</span>" +
        '<span class="home-pick-pill">' + homePickPill(p) + "</span>" +
      "</span>" +
    "</button>";
  }).join("") + "</div>";
}
function homeNextHtml(events, actions, personal) {
  const rows = [];
  for (const e of (events || []).slice(0, 2)) {
    const d = new Date((e.date || "") + "T12:00:00");
    const pill = Number.isNaN(d.getTime()) ? "Soon" : (MONTH_SHORT[d.getMonth()] + " " + d.getDate());
    rows.push('<button type="button" class="home-next-row" data-home-jump="plan" data-home-item="' + esc(itemValue("plan", e.id)) + '">' +
      '<span class="home-next-ico">' + esc(pill) + "</span>" +
      '<span class="home-next-title">' + esc(e.title) + "</span>" + HOME_CHEV +
    "</button>");
  }
  const todos = [...(personal || []), ...(actions || []).filter(a => !String(a.id || "").startsWith("event-"))].slice(0, 2);
  for (const a of todos) {
    rows.push('<button type="button" class="home-next-row" data-home-jump="' + esc(a.go || "explore") + '">' +
      '<span class="home-next-ico act">To do</span>' +
      '<span class="home-next-title">' + esc(shortActionTitle(a)) + "</span>" + HOME_CHEV +
    "</button>");
  }
  if (!rows.length) return "";
  return '<div class="home-section-label">Up next</div><div class="home-next">' + rows.join("") + "</div>";
}
function summaryEditTripOpener() {
  try {
    if (window.parent === window) return null;
    const open = window.frameElement?.travisOpenEditTrip;
    return typeof open === "function" ? open : null;
  } catch {
    return null;
  }
}
window.addEventListener("travis:edit-trip-ready", () => {
  if (typeof renderSummaries === "function") renderSummaries();
});

function wireHomeSummary(root) {
  if (!root) return;
  root.querySelector("#homeMapCard")?.addEventListener("click", () => {
    document.dispatchEvent(new Event("travis:open-home-map"));
  });
  root.querySelector("#homeEditTripBtn")?.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    const open = summaryEditTripOpener();
    if (open) open();
  });
  root.querySelector("#homeShareBtn")?.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    shareTrip?.open();
  });
  root.querySelectorAll("[data-leave-action]").forEach(b => b.addEventListener("click", e => {
    e.stopPropagation();
    const action = b.dataset.leaveAction;
    if (action === "ask") {
      leaveConfirmOpen = true;
      renderSummaries();
      return;
    }
    if (action === "abort") {
      leaveConfirmOpen = false;
      renderSummaries();
      return;
    }
    if (action === "confirm") {
      leaveConfirmOpen = false;
      setMyTripStatus("canceled");
      return;
    }
    if (action === "rejoin") {
      leaveConfirmOpen = false;
      setMyTripStatus(null);
    }
  }));
  root.querySelectorAll("[data-route-city]").forEach(b => b.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    stayCityIdx = Number(b.dataset.routeCity);
    actCityIdx = stayCityIdx;
    setExploreTab("stays");
  }));
  root.querySelectorAll("[data-home-jump]").forEach(b => b.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    if (b.dataset.homeItem) {
      const linked = parseItemValue(b.dataset.homeItem);
      if (linked) { void openItemLink(linked.id, linked.kind); return; }
    }
    if (b.classList.contains("home-next-row")) {
      if (homeRowTarget(b)) return;
    }
    const go = b.dataset.homeJump;
    if (go === "picker") showPicker();
    else if (go === "flights" || go === "stays" || go === "food" || go === "activities") setExploreTab(go);
    else if (go === "plan") { setNav("plan"); setPlanTab("calendar"); }
    else if (go) setNav(go);
  }));
  root.querySelectorAll("[data-home-todo]").forEach(b => b.addEventListener("click", () => {
    const first = homePersonalTodos()[0] || homePendingActions()[0];
    if (!first) { setNav("results"); return; }
    if (openHomeAction(first)) return;
    const go = first.go;
    if (go === "picker") showPicker();
    else if (go === "flights" || go === "stays" || go === "food" || go === "activities") setExploreTab(go);
    else if (go === "plan") { setNav("plan"); setPlanTab("calendar"); }
    else setNav(go || "results");
  }));
}
function homeVotesHtml() {
  const locks = state.locks || {};
  const flightLocked = FLIGHTS.some(f => locks[f.id]) || !!getRound2Summary("flight").locked;
  const stayLocked = STAYS.some(s => locks[s.id]) || !!getRound2Summary("stay").locked;
  const open = new Set();
  const add = (items, categoryLocked = false) => {
    if (categoryLocked) return;
    for (const item of items || []) {
      if (item && item.id != null && !locks[item.id]) open.add(item.id);
    }
  };
  add(FLIGHTS, flightLocked);
  add(STAYS, stayLocked);
  add(allFoodItems());
  add(allExploreActivities());
  for (const slot of ACTIVITY_SLOTS) add(getSlotItems(slot));
  // Only options the group has actually voted on count as open votes.
  const started = new Set();
  const voters = new Set(activeProfiles().map(p => p.id));
  if (state.profileId && !isTravelerDeclined(state.profileId)) voters.add(state.profileId);
  for (const voter of voters) {
    for (const [id, entry] of Object.entries(state.votes?.[voter] || {})) {
      if (entry?.vote) started.add(String(id));
    }
  }
  for (const id of [...open]) if (!started.has(String(id))) open.delete(id);
  const dates = live.enabled && !liveDatesLocked() ? LIVE_EXPLORE?.dateView?.proposals || [] : [];
  const count = open.size + dates.length;
  const me = state.profileId;
  const canVote = !!me && !isTravelerDeclined(me);
  const votesKnown = state.votesLoadOk || Object.values(state.votes || {}).some(v => v && Object.values(v).some(e => e?.vote));
  let pending = 0;
  if (canVote && votesKnown) {
    const mine = state.votes?.[me] || {};
    for (const id of open) if (!mine[id]?.vote) pending += 1;
    if (LIVE_EXPLORE?.viewer) for (const d of dates) if (!d.myVote) pending += 1;
  }
  const sub = count ? count + (count === 1 ? " open vote" : " open votes")
    : !votesKnown ? ""
    : started.size ? "No open votes" : "No votes yet";
  const pill = canVote && votesKnown && count
    ? '<span class="home-tile-pill ' + (pending ? "neg" : "pos") + '">' +
        (pending ? pending + (pending === 1 ? " needs your vote" : " need your vote") : "All caught up") +
      "</span>"
    : "";
  return '<button type="button" class="home-votes" id="homeVotesBtn" data-home-jump="results">' +
    '<span class="home-votes-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/></svg></span>' +
    '<span class="home-votes-copy"><span class="home-votes-title">Votes</span><span class="home-votes-sub">' + sub + '</span></span>' +
    pill + HOME_CHEV +
  "</button>";
}

/** Last painted Summary markup — skip identical rebuilds so scroll/vote refresh never recreates images. */
let lastHomeSummaryHtml = "";
function homeCompanionHtml() {
  const path = workspacePathname().match(/^\/t\/([A-Za-z0-9_-]+)/);
  const code = embeddedLiveSlug() || live.slug || path?.[1] || "rafa-maia-madrid-2027";
  const base = /^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/i.test(code)
    ? "/demo/madrid"
    : "/t/" + encodeURIComponent(code);
  return '<div class="home-companions">' +
    '<button type="button" class="home-companion home-companion-map" id="homeMapCard" aria-label="Map" aria-haspopup="dialog" aria-controls="homeMapOverlay">' +
      '<svg class="home-companion-art" viewBox="0 0 140 110" aria-hidden="true">' +
        '<path d="M8 32 45 18l43 16 43-15v72l-43 15-43-16-37 14Z" fill="#BFE8CE"/>' +
        '<path d="m45 18 43 16v72l-43-16Z" fill="#8FD6AB"/>' +
        '<path d="M16 64c17-18 29 5 46-6s22-27 59-23" fill="none" stroke="#F6F5EF" stroke-width="5" stroke-linecap="round"/>' +
        '<path d="M25 79c20 5 28-6 39-17s15-13 23-15" fill="none" stroke="#073B30" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="1 6"/>' +
        '<path d="M96 65S75 43 75 29a21 21 0 0 1 42 0c0 14-21 36-21 36Z" class="home-companion-ink"/>' +
        '<circle cx="96" cy="28" r="7.5" fill="#F6F5EF"/>' +
      '</svg>' +
      '<span class="home-companion-label">Map</span>' +
    '</button>' +
    '<a class="home-companion home-companion-keys" id="homeKeysCard" href="' + esc(base + "/keys") + '" target="_top" aria-label="Keys">' +
      '<svg class="home-companion-art" viewBox="0 0 140 110" aria-hidden="true">' +
        '<rect x="46" y="8" width="65" height="83" rx="13" transform="rotate(16 78 49)" fill="#FFF3BA"/>' +
        '<circle cx="79" cy="25" r="4" fill="#D9B93E"/>' +
        '<g transform="translate(0 4)">' +
          '<path d="M55 43h66v13h-8v15H99V56H91v11H78V56H55Z" class="home-companion-ink"/>' +
          '<circle cx="43" cy="49" r="25" class="home-companion-ink"/>' +
          '<circle cx="39" cy="49" r="10" fill="#FFE58A"/>' +
        '</g>' +
      '</svg>' +
      '<span class="home-companion-label">Keys</span>' +
    '</a>' +
  '</div>';
}

/* ---------- Phase-aware Trip overview ---------- */
const SUMMARY_PHASES = ["planning", "week", "during", "after"];

function summaryPhaseOverride() {
  const read = win => {
    try {
      const p = new URLSearchParams(win.location.search).get("phase");
      return SUMMARY_PHASES.includes(p) ? p : null;
    } catch { return null; }
  };
  const own = read(window);
  if (own) return own;
  try {
    if (window.parent !== window && window.parent.location.origin === location.origin) return read(window.parent);
  } catch {}
  return null;
}

/** planning | week | during | after, from the trip's real dates (preview: ?phase=). */
function summaryPhase(status = tripCountdownStatus()) {
  const forced = summaryPhaseOverride();
  if (forced) return forced;
  if (!status.start || !status.end || status.phase === "unknown") return "planning";
  if (status.phase === "past") return "after";
  if (status.phase === "active") return "during";
  return status.days <= 7 ? "week" : "planning";
}

function summaryNowMinutes() {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
}

/** All Plan calendar entries (wedding anchors, travel anchors, crew plans), in order. */
function summaryPlanEntries() {
  const system = calendarSystemEntries();
  const wed = (WEDDING_EVENTS || []).filter(ev => ev && ev.date).map(ev => ({
    id: ev.id,
    date: ev.date,
    start: ev.start || "",
    title: ev.title,
    place: ev.place || "",
    category: "wedding",
  }));
  const user = (state.calEntries || []).filter(e => e && e.date && !e.locked && !String(e.id).startsWith("ev-") && !String(e.id).startsWith("sys-"));
  const sys = (system || []).filter(e => e && e.id && e.date && e.title);
  return [...wed, ...sys, ...user].sort((a, b) =>
    String(a.date).localeCompare(String(b.date)) ||
    (parseTimeToMinutes(a.start) ?? 0) - (parseTimeToMinutes(b.start) ?? 0));
}

function summaryRowHtml(chip, title, sub, attrs, extra = "", href = "") {
  const inner = '<span class="home-next-ico' + (extra ? " " + extra : "") + '">' + esc(chip) + "</span>" +
    '<span class="hp-copy"><span class="home-next-title">' + esc(title) + "</span>" +
    (sub ? '<span class="hp-sub">' + esc(sub) + "</span>" : "") + "</span>" + HOME_CHEV;
  if (href) return '<a class="home-next-row hp-row" href="' + esc(href) + '" ' + attrs + ">" + inner + "</a>";
  return '<button type="button" class="home-next-row hp-row" ' + attrs + ">" + inner + "</button>";
}

function summaryHeading(label, right = "") {
  return '<div class="hp-heading"><span class="home-votes-title">' + esc(label) + "</span>" + right + "</div>";
}

function summaryTodayHtml(status) {
  const realToday = todayISODate();
  const live = realToday >= status.start && realToday <= status.end;
  const day = live ? realToday : status.start;
  const entries = summaryPlanEntries().filter(e => e.date === day);
  if (!entries.length) return { html: "", day };
  const nowMin = summaryNowMinutes();
  const rows = [];
  if (live) {
    for (const e of entries) {
      const s = parseTimeToMinutes(e.start);
      if (s == null) continue;
      let end = parseTimeToMinutes(e.end);
      if (end == null) end = s + (Number(e.durationMin) || DEFAULT_DURATION_MIN);
      if (end < s) end = s + (Number(e.durationMin) || DEFAULT_DURATION_MIN);
      if (s <= nowMin && nowMin < end && !rows.some(x => x.tag === "Now")) rows.push({ e, tag: "Now" });
      else if (s > nowMin && !rows.some(x => x.tag === "Next")) rows.push({ e, tag: "Next" });
    }
  } else {
    entries.slice(0, 2).forEach((e, i) => rows.push({ e, tag: i === 0 ? "Next" : "Later" }));
  }
  if (!rows.length) return { html: "", day };
  return {
    day,
    html: '<section class="home-tile hp-card" aria-label="Today">' +
      summaryHeading(live ? "Today" : "Today · Day 1",
        '<button type="button" class="home-tile-pill pos hp-pill" data-hs-day="' + esc(day) + '">' +
        esc(formatShortTripDate(day)) + "</button>") +
      '<div class="hp-rows">' + rows.map(({ e, tag }) =>
        summaryRowHtml(e.start || "", e.title, [tag, e.place].filter(Boolean).join(" · "),
          'data-hs-map="1" aria-label="' + esc(e.title + ", open map") + '"', tag === "Now" ? "act" : "")).join("") +
      "</div></section>",
  };
}

function summarySettleHtml() {
  const bal = tabBalances();
  const debts = simplifyTabDebts(bal);
  const me = state.profileId && bal[state.profileId] != null ? state.profileId : null;
  const rows = me ? debts.filter(d => d.from === me || d.to === me) : debts;
  const shown = rows.length ? rows : (!me || !rows.length ? debts : rows);
  let content;
  if (!(tabExpenses || []).length) {
    content = '<div class="hp-sub">No expenses</div>';
  } else if (!debts.length) {
    content = '<div class="hp-sub">Everyone is settled</div>';
  } else {
    content = '<div class="hp-rows">' + shown.map(d => {
      const fromLbl = profileLabel(d.from);
      const toLbl = profileLabel(d.to);
      const plural = /&/.test(fromLbl);
      const line = me && d.from === me ? "You owe " + esc(toLbl)
        : me && d.to === me ? esc(fromLbl) + " owe" + (plural ? "" : "s") + " you"
        : esc(fromLbl) + " → " + esc(toLbl);
      return '<button type="button" class="home-next-row hp-row" data-home-jump="tab"><span class="home-next-title">' + line +
        '</span><span class="hp-code">' + formatTabMoney(d.amountMinor, TAB_BASE_CURRENCY) + "</span></button>";
    }).join("") + "</div>";
  }
  return '<section class="home-tile hp-card" aria-label="Settle up">' +
    summaryHeading("Settle up", '<button type="button" class="home-tile-pill pos hp-pill" data-home-jump="tab">Open Tab</button>') +
    content + "</section>";
}

function summaryRecapHtml(status) {
  if (!status.start || !status.end) return "";
  const entries = summaryPlanEntries().filter(e => e.date >= status.start && e.date <= status.end);
  const places = new Set(entries.map(e => String(e.place || "").trim()).filter(Boolean));
  const stats = [{ n: dayDiffISO(status.start, status.end) + 1, label: "Days" }];
  if (places.size) stats.push({ n: places.size, label: "Places" });
  if (entries.length) stats.push({ n: entries.length, label: "Plan items" });
  stats.push({ n: (tabExpenses || []).length, label: "Expenses" });
  return '<section class="home-tile hp-card" aria-label="Recap">' + summaryHeading("Recap") +
    '<div class="hp-stats">' + stats.map(s =>
      '<div class="hp-stat"><span class="hp-stat-num">' + s.n + '</span><span class="hp-sub">' + esc(s.label) + "</span></div>").join("") +
    "</div></section>";
}

function summaryPhaseTopHtml(status) {
  const phase = summaryPhase(status);
  if (phase === "week") return homeCompanionHtml();
  if (phase === "during") {
    const today = summaryTodayHtml(status).html;
    return today ? '<div class="hp-during">' + today + homeCompanionHtml() + "</div>" : homeCompanionHtml();
  }
  if (phase === "after") {
    return '<div class="hp-phase hp-after">' + summarySettleHtml() + summaryRecapHtml(status) + "</div>";
  }
  return "";
}

function wireSummaryPhase(root) {
  if (!root) return;
  root.querySelectorAll("[data-hs-day]").forEach(b => b.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    openCalDay(b.dataset.hsDay);
  }));
  root.querySelectorAll("[data-hs-map]").forEach(b => b.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    document.dispatchEvent(new Event("travis:open-home-map"));
  }));
  root.querySelectorAll("[data-hs-add-expense]").forEach(b => b.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    setNav("tab");
    openTabExpenseSheet();
  }));
}

function buildHomeSummaryHtml() {
  const status = tripCountdownStatus();
  const phase = summaryPhase(status);
  const picks = homeLeadingPicks();
  const events = homeScheduleHighlights(2);
  const exp = homeExpenseSnapshot();
  const actions = homePendingActions();
  const personal = homePersonalTodos();
  const todoCount = personal.length || actions.filter(a => !String(a.id || "").startsWith("event-")).length;
  const cdCls = status.phase === "active" ? "is-active" : status.phase === "past" ? "is-past" : "";
  const heroPhoto = (live.enabled || isBootingLiveTrip()) ? tripFallbackPhoto() : ((TRIP && TRIP.coverUrl) || "/plan/splash/madrid-group.jpg");
  const tripName = (TRIP && TRIP.name) || (live.enabled ? "Your trip" : "Rafa & Maia · Madrid");
  const tripMeta = ((TRIP && TRIP.dateLabel) || (live.enabled ? "Dates TBD" : "May 2027")) + " · " + ((TRIP && TRIP.location) || (live.enabled ? "Trip" : "Madrid"));
  const balCls = !exp.me ? "zero" : exp.myBal > 0 ? "pos" : exp.myBal < 0 ? "neg" : "zero";
  const balPill = !exp.me
    ? "-"
    : (exp.myBal > 0 ? "+" : exp.myBal < 0 ? "−" : "") + formatTabMoney(Math.abs(exp.myBal), "EUR");
  const spendUsd = minorToMajor(exp.totalMinor || 0) / (FX.EUR.rate || 0.9365);
  const spendHtml = '<span class="amt" data-usd="' + spendUsd + '">' + money(spendUsd) + "</span>";

  return (
    '<article class="home-hero" aria-label="Trip hero">' +
      (heroPhoto ? '<img class="home-hero-img" src="' + esc(heroPhoto) + '" alt="' + (live.enabled ? esc(TRIP.location) : "Madrid") + '" loading="eager" decoding="async" fetchpriority="high">' : '<img class="home-hero-img" src="" alt="" style="display:none">') +
      '<div class="home-hero-scrim" aria-hidden="true"></div>' +
      '<button type="button" class="home-share-pill" id="homeShareBtn" aria-label="Share trip">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>' +
        "<span>Share</span>" +
      "</button>" +
      (summaryEditTripOpener() ? '<button type="button" class="home-share-pill home-edit-trip" id="homeEditTripBtn">Edit trip</button>' : "") +
      '<div class="home-hero-body">' +
        '<span class="home-countdown' + (cdCls ? " " + cdCls : "") + '" id="homeStatusPill">' + esc(status.label) + "</span>" +
        '<h1 class="home-hero-title">' + esc(tripName) + "</h1>" +
        '<div class="home-hero-meta">' + esc(tripMeta) + "</div>" +
      "</div>" +
    "</article>" +
    summaryPhaseTopHtml(status) +
    '<div class="home-bento">' +
      (phase === "during" ? '<div class="hp-tab">' : "") +
      '<button type="button" class="home-tile" data-home-jump="tab" aria-label="Open Tab">' +
        '<span class="home-tile-label">Tab<span class="home-tile-pill ' + balCls + '">' + balPill + "</span></span>" +
        '<span class="home-tile-value">' + spendHtml + "</span>" +
      "</button>" +
      (phase === "during" ? '<button type="button" class="hp-add-expense" data-hs-add-expense="1" aria-label="Add expense" title="Add expense"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>' : "") +
      '<button type="button" class="home-tile" data-home-todo="1" aria-label="Open to-dos">' +
        '<span class="home-tile-label">To do</span>' +
        '<span class="home-tile-value">' + todoCount + "</span>" +
      "</button>" +
      homeVotesHtml() +
    "</div>" +
    homePeopleHtml() +
    homeCrewInviteHtml() +
    (phase === "week" || phase === "during" ? "" : homeCompanionHtml()) +
    homeRouteHtml() +
    homePicksHtml(picks) +
    homeNextHtml(events, actions, personal) +
    myTripControlsHtml()
  );
}
function renderSummaries({ force = false } = {}) {
  const home = document.getElementById("homeSummary");
  if (!home) return;
  const html = buildHomeSummaryHtml();
  // Identical markup: keep live <img> nodes so iOS Safari does not flash on vote refresh / renderAll.
  if (!force && html === lastHomeSummaryHtml && home.childNodes.length) return;
  lastHomeSummaryHtml = html;
  home.innerHTML = html;
  wireHomeSummary(home);
  wireSummaryPhase(home);
  warmVisiblePlanImages();
}
let homeCountdownTimer = null;
function syncHomeCountdownPill() {
  const pill = document.getElementById("homeStatusPill");
  if (!pill) return false;
  const next = tripCountdownStatus();
  const cdCls = next.phase === "active" ? "is-active" : next.phase === "past" ? "is-past" : "";
  const nextClass = "home-countdown" + (cdCls ? " " + cdCls : "");
  let changed = false;
  if (pill.textContent !== next.label) {
    pill.textContent = next.label;
    changed = true;
  }
  if (pill.className !== nextClass) {
    pill.className = nextClass;
    changed = true;
  }
  // Keep skip-signature aligned with the builder (avoid browser-serialized innerHTML drift).
  if (changed) lastHomeSummaryHtml = buildHomeSummaryHtml();
  return changed;
}
function renderHome() {
  renderSummaries();
  if (homeCountdownTimer) return;
  homeCountdownTimer = setInterval(() => {
    if (state.nav !== "home") return;
    // Update the pill text/class only — never tear down hero/pick images for a label tick.
    syncHomeCountdownPill();
  }, 60000);
}

async function postPresence(body) {
  if (live.enabled) {
    const presence = { ...(state.presence || {}) };
    const prev = presence[body.voter] || {};
    presence[body.voter] = {
      ...prev,
      joinedAt: prev.joinedAt || new Date().toISOString(),
      ...("status" in body ? { trip: body.status } : {}),
    };
    return { ok: true, presence };
  }
  const r = await fetch("/api/votes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.ok) throw new Error(j?.error || "Could not save");
  return j;
}
const joinedSent = new Set();
async function markJoined(id) {
  if (!id || joinedSent.has(id)) return;
  if (state.presence?.[id]?.joinedAt) { joinedSent.add(id); return; }
  joinedSent.add(id);
  try {
    const j = await postPresence({ action: "presence", voter: id, joined: true });
    applyServerState(j);
    renderAll();
  } catch {
    joinedSent.delete(id);
  }
}
async function setMyTripStatus(status) {
  const id = state.profileId;
  if (!id || tripStatusBusy) return;
  tripStatusBusy = true;
  renderSummaries();
  try {
    const payload = { action: "presence", voter: id, joined: true, status: status == null || status === "" ? null : status };
    const j = await postPresence(payload);
    applyServerState(j);
    const declined = isTravelerDeclined(id);
    showToast(declined ? "You're not going. You can rejoin anytime." : "You're back on the trip", "check");
  } catch {
    showToast("Could not update. Try again.");
  }
  tripStatusBusy = false;
  renderAll();
}
let lastQuietFetch = 0;
async function refreshVotesQuietly() {
  if (embeddedLiveSlug()) await liveHydration;
  if (live.enabled) return refreshLiveTrip();
  if (Date.now() - lastQuietFetch < 15000) return;
  lastQuietFetch = Date.now();
  try {
    const r = await fetch("/api/votes", { cache: "no-store" });
    let j = r.ok ? await r.json().catch(() => null) : null;
    if (j?.storeMeta) applyStoreMeta(j.storeMeta);
    // Demo mode: stay on /api/votes (tmp store). Never fall through to a shared cloud ballot.
    if (j?.storeMeta?.demo) {
      if (j.ok && j.votes) { applyServerState(j); renderAll(); }
      return;
    }
    if (!j || !j.ok || j.clientDirect || !j.votes) {
      try { j = await directReadAllVotes(); } catch {
        if (!(j && j.ok && j.votes)) return;
      }
    }
    if (j.ok && j.votes) { applyServerState(j); renderAll(); }
  } catch {}
}

/* ---------------- profile picker / avatar handoff ---------------- */
let pickerBusy = false;
const PFP_EASE = [0.22, 1, 0.36, 1];
const avatarDecodeCache = new Map();

/** Eager + sync decode so modal avatars paint on frame 1 (no grey flash). */
function avatarImgHtml(src) {
  return `<img src="${esc(src)}" alt="" loading="eager" decoding="sync" fetchpriority="high">`;
}

function preloadAvatar(src) {
  if (!src) return Promise.resolve();
  if (avatarDecodeCache.has(src)) return avatarDecodeCache.get(src);
  const p = new Promise(resolve => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().then(resolve, resolve);
      } else resolve();
    };
    img.onerror = () => resolve();
    img.src = src;
  });
  avatarDecodeCache.set(src, p);
  return p;
}

function preloadAllProfileAvatars() {
  return Promise.all(PROFILES.map(p => (p.avatar ? preloadAvatar(p.avatar) : Promise.resolve())));
}

/** Update selected class in place — never tear down `<img>` nodes on tap. */
function markPickerSelection(id) {
  document.querySelectorAll(".profile-tile[data-pick]").forEach(t => {
    t.classList.toggle("current", t.dataset.pick === id);
  });
}

/**
 * Set header avatar without wiping to empty/grey. Reuses the existing `<img>`
 * when `src` is unchanged so iOS never flashes a blank circle.
 * @param {{ opacity?: string|number, settle?: boolean }} [opts]
 */
function updateProfileBtn(opts = {}) {
  const p = getProfile(state.profileId);
  const dot = document.getElementById("pDot");
  const name = document.getElementById("pName");
  if (!dot || !name) return;
  dot.classList.remove("pfp-settle");
  if (p) {
    dot.style.background = p.color;
    if (p.avatar) {
      let img = dot.querySelector("img");
      if (img && img.getAttribute("src") === p.avatar) {
        img.loading = "eager";
        img.decoding = "sync";
      } else if (img) {
        img.loading = "eager";
        img.decoding = "sync";
        img.fetchPriority = "high";
        img.setAttribute("src", p.avatar);
      } else {
        dot.textContent = "";
        dot.insertAdjacentHTML("beforeend", avatarImgHtml(p.avatar));
      }
      dot.classList.add("has-photo");
    } else {
      dot.textContent = p.initials;
      dot.classList.remove("has-photo");
    }
    name.textContent = p.label.split(" ")[0];
  } else {
    dot.textContent = "?";
    dot.style.background = "#717171";
    dot.classList.remove("has-photo");
    name.textContent = "Profile";
  }
  if (opts.opacity != null) dot.style.opacity = String(opts.opacity);
  else dot.style.opacity = "";
  if (opts.settle) {
    // Retrigger CSS settle pulse
    void dot.offsetWidth;
    dot.classList.add("pfp-settle");
    const clear = () => dot.classList.remove("pfp-settle");
    dot.addEventListener("animationend", clear, { once: true });
    setTimeout(clear, 500);
  }
}

/**
 * Swap header avatar to `profile` in place (reuse `<img>`, never wipe to empty).
 * Keeps opacity at 1 so the slot never blanks during flight.
 */
function swapHeaderAvatarImage(p) {
  if (!p) return;
  const dot = document.getElementById("pDot");
  if (!dot) return;
  dot.classList.remove("pfp-settle");
  dot.style.background = p.color;
  dot.style.transition = "none";
  dot.style.opacity = "1";
  if (p.avatar) {
    let img = dot.querySelector("img");
    if (!img) {
      // Only clear text when inserting a real image (initials → photo).
      if (!dot.querySelector("img")) dot.textContent = "";
      dot.insertAdjacentHTML("beforeend", avatarImgHtml(p.avatar));
    } else if (img.getAttribute("src") !== p.avatar) {
      img.loading = "eager";
      img.decoding = "sync";
      img.fetchPriority = "high";
      img.setAttribute("src", p.avatar);
    } else {
      img.loading = "eager";
      img.decoding = "sync";
    }
    dot.classList.add("has-photo");
  } else {
    dot.textContent = p.initials || "?";
    dot.classList.remove("has-photo");
  }
}

/**
 * Fly a circular GPU-composited clone from the picker avatar to the header.
 * Destination keeps a painted avatar for the whole flight; we swap to the new
 * image under the flyer on the landing frame for a zero-gap handoff.
 */
function flyAvatarToHeader(sourceEl, profile, onDone) {
  const dest = document.getElementById("pDot");
  const name = document.getElementById("pName");
  const landAndHandoff = () => {
    // Swap destination to the new photo WHILE flyer still covers the slot.
    swapHeaderAvatarImage(profile);
    void dest?.offsetWidth;
    if (dest) {
      dest.classList.remove("pfp-settle");
      void dest.offsetWidth;
      dest.classList.add("pfp-settle");
      const clear = () => dest.classList.remove("pfp-settle");
      dest.addEventListener("animationend", clear, { once: true });
      setTimeout(clear, 500);
    }
  };
  if (!sourceEl || !dest || !profile?.avatar || reducedMotion || !M) {
    if (name && profile) name.textContent = profile.label.split(" ")[0];
    updateProfileBtn();
    onDone?.();
    return;
  }

  // Warm decode so the landing-frame src swap never paints grey.
  preloadAvatar(profile.avatar);

  // Set the name first so the header cluster settles at its final width
  // before we measure the landing target (avoids mid-flight layout shift).
  if (name) name.textContent = profile.label.split(" ")[0];

  const srcRect = sourceEl.getBoundingClientRect();
  const destRect = dest.getBoundingClientRect();
  if (srcRect.width < 4 || destRect.width < 4) {
    updateProfileBtn();
    onDone?.();
    return;
  }

  // Keep source painted — only soft-fade so no grey teardown flash.
  const prevSrcOpacity = sourceEl.style.opacity;
  sourceEl.style.opacity = "0.55";
  sourceEl.style.transition = "opacity 0.28s ease";

  const flyer = document.createElement("div");
  flyer.className = "pfp-flyer";
  flyer.setAttribute("aria-hidden", "true");
  flyer.innerHTML = avatarImgHtml(profile.avatar);
  const size = Math.max(srcRect.width, srcRect.height);
  Object.assign(flyer.style, {
    left: srcRect.left + (srcRect.width - size) / 2 + "px",
    top: srcRect.top + (srcRect.height - size) / 2 + "px",
    width: size + "px",
    height: size + "px",
    background: profile.color || "transparent",
  });
  document.body.appendChild(flyer);

  const srcCx = srcRect.left + srcRect.width / 2;
  const srcCy = srcRect.top + srcRect.height / 2;
  const destCx = destRect.left + destRect.width / 2;
  const destCy = destRect.top + destRect.height / 2;
  const dx = destCx - srcCx;
  const dy = destCy - srcCy;
  const scale = destRect.width / size;

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    // 1) Swap destination under the still-visible flyer.
    landAndHandoff();
    // 2) Next frame: drop the flyer — destination already shows the new photo.
    requestAnimationFrame(() => {
      flyer.remove();
      sourceEl.style.opacity = prevSrcOpacity || "";
      sourceEl.style.transition = "";
      if (dest) dest.style.transition = "";
      onDone?.();
    });
  };

  // Double-rAF so iOS commits the initial layer before transform starts.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      flyer.style.transition = "transform 0.58s cubic-bezier(0.22, 1, 0.36, 1)";
      flyer.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`;
    });
  });

  flyer.addEventListener("transitionend", (e) => {
    if (e.propertyName === "transform" || !e.propertyName) cleanup();
  }, { once: true });
  setTimeout(cleanup, 720);
}

const DEMO_BROWSE_KEY = "travis_madrid_demo_browse_session";
function demoBrowsingRemembered() {
  if (!window.__TRAVIS_LOCAL_DEMO) return false;
  try { return sessionStorage.getItem(DEMO_BROWSE_KEY) === "1"; } catch { return false; }
}

function showPicker() {
  if (live.enabled || embeddedLiveSlug()) {
    if (live.memberId) bindLiveViewer(live.memberId);
    return;
  }
  const ov = document.getElementById("pickerOverlay");
  // Warm decode + populate #profileGrid BEFORE revealing the overlay so the
  // first paint never flashes an empty black Netflix screen.
  const wasHidden = ov.classList.contains("hidden");
  preloadAllProfileAvatars();
  renderPicker();
  document.querySelectorAll(".profile-tile").forEach(t => {
    t.classList.toggle("current", t.dataset.pick === state.profileId);
    t.style.opacity = ""; t.style.transform = "";
  });
  ov.classList.remove("hidden");
  ov.style.opacity = "";
  ov.style.transform = "";
  if (wasHidden) pushTripOverlay("picker");
  if (!M) return;
  anim(ov, { opacity: [0, 1] }, { duration: 0.22 });
  anim(".picker-travis-wrap, .picker-eyebrow, .picker-brand, .picker-choose-row, .picker-choose", { opacity: [0, 1], y: [-10, 0] }, { duration: 0.38, ease: "easeOut" });
  anim(".picker-glass", { opacity: [0, 1], y: [16, 0] }, { duration: 0.4, delay: 0.08, ease: PFP_EASE });
  const tiles = document.querySelectorAll(".profile-tile");
  anim(tiles, { opacity: [0, 1], scale: [0.78, 1], y: [14, 0] }, { ...SPRING_SOFT, delay: M.stagger ? M.stagger(0.04, { startDelay: 0.12 }) : 0 });
  anim("#pickerSkip", { opacity: [0, 1] }, { duration: 0.3, delay: 0.32 });
}

function hidePicker(opts = {}) {
  const ov = document.getElementById("pickerOverlay");
  if (!ov || ov.classList.contains("hidden")) return;
  if (!opts.fromPopstate && !isApplyingHistory()) {
    if (dismissOverlayViaHistory("picker")) return;
  }
  noteOverlayClosed("picker");
  const done = () => { ov.classList.add("hidden"); ov.style.opacity = ""; ov.style.transform = ""; };
  if (!M) return done();
  const a = anim(ov, { opacity: [1, 0], scale: [1, 1.04] }, { duration: 0.26, ease: [0.4, 0, 0.2, 1] });
  if (a?.finished) a.finished.then(done).catch(done); else done();
}

function loadLocalMyContact(pid) {
  if (!pid) return { email: "", whatsapp: "" };
  try {
    const raw = localStorage.getItem("travis_my_contact_" + pid);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { email: "", whatsapp: "" };
}
function saveLocalMyContact(pid, c) {
  if (!pid) return;
  try { localStorage.setItem("travis_my_contact_" + pid, JSON.stringify(c)); } catch {}
}
function selectProfile(id, tile) {
  if (live.enabled || embeddedLiveSlug()) return;
  if (pickerBusy) return;
  if (id && window.__TRAVIS_LOCAL_DEMO) {
    try { sessionStorage.removeItem(DEMO_BROWSE_KEY); } catch {}
  }
  state.profileId = id;
  leaveConfirmOpen = false;
  state.myContact = loadLocalMyContact(id);
  if (id) localStorage.setItem("travis_profile", id);
  else localStorage.removeItem("travis_profile");
  loadCurrency(id);

  // In-place selection only — never rebuild the grid (that flashes grey imgs).
  markPickerSelection(id);

  const p = getProfile(id);
  const avatarEl = tile?.querySelector(".profile-avatar");
  const canFly = Boolean(M && tile && p?.avatar && avatarEl);

  const afterSelect = () => {
    pickerBusy = false;
    const skip = document.getElementById("pickerSkip");
    if (skip) skip.style.opacity = "";
    renderAll();
    if (id) { fetchVotes(); markJoined(id); }
  };

  if (canFly) {
    pickerBusy = true;
    const tiles = [...document.querySelectorAll(".profile-tile")];
    anim(tiles.filter(t => t !== tile), { opacity: 0.22, scale: 0.94 }, { duration: 0.28, ease: PFP_EASE });
    anim("#pickerSkip", { opacity: 0 }, { duration: 0.2 });
    // Fade the overlay while the clone flies so the handoff feels continuous.
    const ov = document.getElementById("pickerOverlay");
    if (ov) anim(ov, { opacity: [1, 0] }, { duration: 0.5, delay: 0.08, ease: PFP_EASE });

    flyAvatarToHeader(avatarEl, p, () => {
      // Flyer finish already revealed + settle-pulsed the header avatar.
      const ovEl = document.getElementById("pickerOverlay");
      if (ovEl) {
        ovEl.classList.add("hidden");
        ovEl.style.opacity = "";
        ovEl.style.transform = "";
      }
      afterSelect();
    });
  } else {
    updateProfileBtn();
    hidePicker();
    afterSelect();
  }
}


/* Apply the refresh job's prices and availability. Options without a fresh offer keep their last known price. */
function applyLivePrices(j) {
  if (!j || !j.ok) return;
  let updated = 0;
  for (const [id, v] of Object.entries(j.flights || {})) {
    const f = FLIGHTS.find(x => x.id === id);
    if (!f) continue;
    if (v.available === true && v.ppUsd) {
      f.ppUsd = v.ppUsd;
      f.groupUsd = v.groupUsd;
      f.confirmed = true;
      f.statusLabel = v.live ? "Live fare" : "Latest fare";
      f.sourceLabel = v.google ? "Google Flights · Dec 23" : (v.live ? "Kiwi.com API · live" : "Kiwi.com API · latest check");
      if (v.url) f.source = v.url;
      updated++;
    }
  }
  for (const [id, v] of Object.entries(j.stays || {})) {
    const st = STAYS.find(x => x.id === id);
    if (!st || st.priceOnRequest) continue;
    if (v.available === true && v.totalUsd) {
      st.sevenNightUsd = v.totalUsd;
      st.nightlyTotalUsd = Math.round(v.totalUsd / 7 * 100) / 100;
      st.confirmed = true;
      st.statusLabel = "Live price";
      if (v.url) st.source = v.url;
      updated++;
    } else if (v.available === null && v.note) {
      st.statusLabel = "No live offer · last price";
    }
  }
  state.liveUpdated = updated;
}

/* ---------------- data fetching ---------------- */
async function fetchPrices(manual = false) {
  try {
    const want = new Set([
      ...Object.keys(CURRENCY_CATALOG),
      ...(state.currencyOptions || []),
      state.currency,
      detectLocalCurrency(),
      tripDestinationCurrency(),
    ].filter(Boolean));
    const qs = new URLSearchParams({ currencies: [...want].join(",") });
    const r = await fetch("/api/prices?" + qs.toString(), { cache: "no-store" });
    if (r.ok) {
      const j = await r.json();
      if (j.fx && typeof j.fx === "object") {
        for (const [code, rate] of Object.entries(j.fx)) {
          if (!FX[code]) {
            const meta = CURRENCY_CATALOG[code] || j.fxMeta?.[code] || { symbol: code, name: code };
            FX[code] = { rate: 1, symbol: meta.symbol || code, name: meta.name || code };
          }
          if (typeof rate === "number" && rate > 0) FX[code].rate = rate;
        }
        FX.date = j.fxDate || j.date || FX.date;
      }
      applyLivePrices(j);
      if (j.liveFares?.wizzRefreshed && j.liveFares?.wizzMayEurOneWay) {
        const wizzFlt = FLIGHTS.find(f => f.id === "flt-w4-6d");
        if (wizzFlt) {
          const ppUsd = Math.round((j.liveFares.wizzMayEurOneWay * 2.08) / FX.EUR.rate);
          wizzFlt.ppUsd = ppUsd;
          wizzFlt.groupUsd = ppUsd * groupSize();
          wizzFlt.sourceLabel = `Wizz Link May €${j.liveFares.wizzMayEurOneWay}+ OW (live)`;
        }
      }
      state.faresAsOfLabel = j.faresAsOfLabel || state.faresAsOfLabel;
      state.checkedAt = j.checkedAt;
      if (manual) {
        const when = j.checkedAt || j.asOf || state.checkedAt;
        const d = when ? new Date(when) : new Date();
        const t = Number.isNaN(d.getTime())
          ? "just now"
          : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        showToast("Updated " + t, "check");
      }
      renderAll();
    } else if (manual) showToast("Could not refresh");
  } catch {
    if (manual) showToast("Could not refresh");
  }
}

/** Pull-to-refresh: prices + votes / activity / trip-state. */
async function refreshPlanData() {
  await Promise.all([fetchPrices(true), fetchVotes()]);
}

function normalizeRound2Client(r2) {
  const clean = cat => ({
    votes: (cat && typeof cat.votes === "object") ? { ...cat.votes } : {},
    proposers: (cat && typeof cat.proposers === "object") ? { ...cat.proposers } : {}
  });
  return { flight: clean(r2?.flight), stay: clean(r2?.stay) };
}

function applyServerState(j) {
  if (!j || typeof j !== "object" || workspaceTripIsStale()) return;
  if (j.storeMeta) applyStoreMeta(j.storeMeta);
  if (j.votes) {
    state.votes = migrateLegacyVotes(j.votes);
    state.votesLoadOk = j.ok !== false;
    localStorage.setItem(tripStorageKey("votes_cache"), JSON.stringify(state.votes));
  }
  if (Array.isArray(j.activity)) {
    state.activity = j.activity;
    localStorage.setItem(tripStorageKey("activity_cache"), JSON.stringify(state.activity));
  }
  if (Array.isArray(j.proposals)) {
    state.proposals = j.proposals;
    localStorage.setItem(tripStorageKey("proposals_cache"), JSON.stringify(state.proposals));
  }
  if (j.round2) {
    state.round2 = normalizeRound2Client(j.round2);
    localStorage.setItem(tripStorageKey("round2_cache"), JSON.stringify(state.round2));
  }
  if (j.contactSaved && typeof j.contactSaved === "object") {
    state.contactSaved = j.contactSaved;
    localStorage.setItem("travis_contact_saved_cache", JSON.stringify(state.contactSaved));
  }
  if (j.presence && typeof j.presence === "object") {
    state.presence = j.presence;
    try { localStorage.setItem(tripStorageKey("presence_cache"), JSON.stringify(state.presence)); } catch {}
  }
  if (j.notes && typeof j.notes === "object" && !Array.isArray(j.notes)) {
    state.notes = j.notes;
    try { localStorage.setItem(tripStorageKey("notes_cache"), JSON.stringify(state.notes)); } catch {}
    refreshSheetNotes();
  }
  if (j.myContact && state.profileId) {
    state.myContact = { email: j.myContact.email || "", whatsapp: j.myContact.whatsapp || "" };
    saveLocalMyContact(state.profileId, state.myContact);
  }
}

async function fetchVotes() {
  if (embeddedLiveSlug() || !isMadridDemoShareCode(activeShareCode())) await liveHydration;
  if (live.enabled) {
    try {
      const propC = readTripCache("proposals_cache");
      if (propC) state.proposals = JSON.parse(propC);
      const r2C = readTripCache("round2_cache");
      if (r2C) state.round2 = normalizeRound2Client(JSON.parse(r2C));
      const ntC = readTripCache("notes_cache");
      if (ntC) state.notes = JSON.parse(ntC) || {};
      const prC = readTripCache("presence_cache");
      if (prC) state.presence = JSON.parse(prC) || {};
      const actC = readTripCache("activity_cache");
      if (actC) state.activity = JSON.parse(actC);
    } catch {}
    live.votesSig = "";
    await refreshLiveTrip();
    return;
  }
  let paintedFromCache = false;
  try {
    const cached = readTripCache("votes_cache");
    if (cached) {
      state.votes = migrateLegacyVotes(JSON.parse(cached));
      paintedFromCache = Object.keys(state.votes || {}).some(pid =>
        Object.values(state.votes[pid] || {}).some(v => v?.vote)
      );
    }
    const actC = readTripCache("activity_cache");
    if (actC) state.activity = JSON.parse(actC);
    const propC = readTripCache("proposals_cache");
    if (propC) state.proposals = JSON.parse(propC);
    const r2C = readTripCache("round2_cache");
    if (r2C) state.round2 = normalizeRound2Client(JSON.parse(r2C));
    const csC = localStorage.getItem("travis_contact_saved_cache");
    if (csC) state.contactSaved = JSON.parse(csC);
    const prC = readTripCache("presence_cache");
    if (prC) state.presence = JSON.parse(prC) || {};
    const ntC = readTripCache("notes_cache");
    if (ntC) state.notes = JSON.parse(ntC) || {};
    if (state.profileId) state.myContact = loadLocalMyContact(state.profileId);
  } catch {}
  // Paint cached ballots immediately so Votes never flashes "0 of 7" while /api/votes loads.
  if (paintedFromCache) {
    try { renderAll(); } catch {}
  }
  try {
    const qs = state.profileId ? "?profile=" + encodeURIComponent(state.profileId) : "";
    const r = await fetch("/api/votes" + qs, { cache: "no-store" });
    let j = r.ok ? await r.json().catch(() => null) : null;
    if (j?.storeMeta) applyStoreMeta(j.storeMeta);
    // Demo mode: /api/votes is the only store — do not POST/GET a shared production ballot.
    if (!(j?.storeMeta?.demo) && (!j || !j.ok || j.clientDirect || !j.votes)) {
      try {
        j = await directReadAllVotes();
      } catch (err) {
        // Keep API snapshot/cache if CORS direct assembly fails.
        if (!(j && j.votes)) throw err;
      }
    }
    if (j.ok && j.votes) {
      state.votesLoadOk = true;
      applyServerState(j);
      renderAll();
      const ov = document.getElementById("pickerOverlay");
      // Never tear down picker imgs mid-selection / mid-flight (grey flash on iOS).
      if (ov && !ov.classList.contains("hidden") && !pickerBusy) { renderPicker(); }
    }
  } catch {
    // Leave votesLoadOk false unless a prior successful load already set it.
  }
  // Shared calendar / expenses / roster / locks (localStorage remains cache).
  // Empty tmp blobs (updatedAt:null / []) must NEVER wipe Madrid defaults.
  try {
    const tr = await fetch("/api/trip-state?trip=" + encodeURIComponent(boundStorageTripId), { cache: "no-store" });
    const tj = tr.ok ? await tr.json().catch(() => null) : null;
    if (workspaceTripIsStale()) return;
    applyTripStatePayload(tj);
  } catch {}
}

/** Apply /api/trip-state only when the blob has real data. Empty arrays are no-ops. */
function applyTripStatePayload(tj) {
  if (!tj || tj.ok === false) return;
  if (tj.locks && typeof tj.locks === "object" && Object.keys(tj.locks).length) {
    state.locks = { ...(state.locks || {}), ...tj.locks };
    saveLocks(state.locks);
  }
  // Only adopt expenses when the server has a non-empty list (never wipe DEMO_EXPENSES).
  if (Array.isArray(tj.expenses) && tj.expenses.length) {
    tabExpenses = tj.expenses;
    saveTabExpenses(tabExpenses);
    if (state.nav === "tab") renderTab();
  }
  // roster / calendar / party_size from an empty tmp store are intentionally ignored —
  // PROFILES + WEDDING_EVENTS remain the Madrid demo source of truth.
}
/* ---------------- voting ---------------- */
let pendingConfirm = null;
let voteSaveChain = Promise.resolve();

function pushLocalActivity(ev) {
  state.activity = [ev, ...(state.activity || [])].slice(0, 150);
  try { localStorage.setItem(tripStorageKey("activity_cache"), JSON.stringify(state.activity)); } catch {}
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* Direct restful-api.dev ballot access (CORS). Used when /api/votes cannot reach the store. */
const DIRECT_STORE = {
  base: "",
  ballots: {},
  demo: true,
};

function applyStoreMeta(meta) {
  if (!meta || typeof meta !== "object") return;
  if (meta.demo) DIRECT_STORE.demo = true;
  // Never adopt a shared cloud ballot base while running the Travis demo.
  if (DIRECT_STORE.demo) return;
  if (meta.base) DIRECT_STORE.base = meta.base;
  if (meta.ballots) Object.assign(DIRECT_STORE.ballots, meta.ballots);
  if (meta.shared) DIRECT_STORE.shared = meta.shared;
  if (meta.activity) DIRECT_STORE.activity = meta.activity;
}

function fflateApi() {
  const f = globalThis.fflate;
  if (!f || typeof f.zlibSync !== "function" || typeof f.unzlibSync !== "function") {
    throw new Error("Vote compression library missing");
  }
  return f;
}

function packBallotPayload(obj) {
  const f = fflateApi();
  const z = f.zlibSync(new TextEncoder().encode(JSON.stringify(obj)));
  let s = "";
  for (let i = 0; i < z.length; i++) s += String.fromCharCode(z[i]);
  return btoa(s);
}

function unpackBallotPayload(data) {
  if (!data || typeof data !== "object") return null;
  if (data.items && typeof data.items === "object") {
    return { items: data.items, updatedAt: data.updatedAt || null };
  }
  if (typeof data.z !== "string") return null;
  const f = fflateApi();
  const bin = Uint8Array.from(atob(data.z), (c) => c.charCodeAt(0));
  const json = new TextDecoder().decode(f.unzlibSync(bin));
  const parsed = JSON.parse(json);
  return {
    items: (parsed && parsed.items) || parsed || {},
    updatedAt: parsed?.updatedAt || null
  };
}

async function directGetObject(id) {
  const r = await fetch(DIRECT_STORE.base + id, {
    method: "GET",
    headers: { Accept: "application/json" },
    cache: "no-store"
  });
  if (!r.ok) throw new Error("Direct read failed (" + r.status + ")");
  return r.json();
}

async function directPutObject(id, name, data) {
  const r = await fetch(DIRECT_STORE.base + id, {
    method: "PUT",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ name, data })
  });
  if (!r.ok) throw new Error("Direct write failed (" + r.status + ")");
  return r.json();
}

async function directReadAllVotes() {
  const votes = {};
  for (const [voter, id] of Object.entries(DIRECT_STORE.ballots)) {
    const obj = await directGetObject(id);
    const packed = unpackBallotPayload(obj.data || {});
    if (!packed) throw new Error("Could not decode ballot for " + voter);
    votes[voter] = packed.items || {};
  }
  const sharedObj = await directGetObject(DIRECT_STORE.shared);
  const shared = unpackBallotPayload(sharedObj.data || {}) || sharedObj.data || {};
  // shared may be zlib { notes, presence, ... } without items key
  let sharedDoc = shared;
  if (shared.items && !shared.notes) sharedDoc = shared;
  if (typeof (sharedObj.data || {}).z === "string" && !shared.notes) {
    const f = fflateApi();
    const bin = Uint8Array.from(atob(sharedObj.data.z), (c) => c.charCodeAt(0));
    sharedDoc = JSON.parse(new TextDecoder().decode(f.unzlibSync(bin)));
  }
  let activity = [];
  try {
    const actObj = await directGetObject(DIRECT_STORE.activity);
    if (typeof (actObj.data || {}).z === "string") {
      const f = fflateApi();
      const bin = Uint8Array.from(atob(actObj.data.z), (c) => c.charCodeAt(0));
      const doc = JSON.parse(new TextDecoder().decode(f.unzlibSync(bin)));
      activity = Array.isArray(doc.activity) ? doc.activity : [];
    }
  } catch {}
  return {
    ok: true,
    storage: "shared-cloud-direct",
    votes,
    activity,
    proposals: Array.isArray(sharedDoc.proposals) ? sharedDoc.proposals : [],
    round2: sharedDoc.round2 || { flight: { votes: {}, proposers: {} }, stay: { votes: {}, proposers: {} } },
    presence: sharedDoc.presence || {},
    notes: sharedDoc.notes || {},
    updatedAt: sharedDoc.updatedAt || null,
    storeMeta: {
      ballots: { ...DIRECT_STORE.ballots },
      shared: DIRECT_STORE.shared,
      activity: DIRECT_STORE.activity,
      base: DIRECT_STORE.base
    }
  };
}

async function directSaveVote(voter, itemId, nextVote, nextComment, nextTime) {
  const id = DIRECT_STORE.ballots[voter];
  if (!id) throw new Error("Unknown voter ballot");
  const obj = await directGetObject(id);
  const packed = unpackBallotPayload(obj.data || {});
  if (!packed) throw new Error("Could not read existing ballot, save aborted");
  const items = { ...(packed.items || {}) };
  if (!nextVote && !nextComment) delete items[itemId];
  else {
    items[itemId] = {
      vote: nextVote,
      comment: nextComment || "",
      ...(nextVote === "yes" && nextTime ? { proposedTime: nextTime } : {}),
      at: new Date().toISOString()
    };
  }
  const payload = { items, updatedAt: new Date().toISOString() };
  const z = packBallotPayload(payload);
  if (z.length > 900) throw new Error("Ballot too large to save directly");
  await directPutObject(id, "travis-ballot-" + voter, { z });
  // Verify
  const verify = await directGetObject(id);
  const verified = unpackBallotPayload(verify.data || {});
  if (!verified) throw new Error("Could not verify ballot save");
  const got = verified.items?.[itemId];
  if (!nextVote && !nextComment) {
    if (got && (got.vote || got.comment)) throw new Error("Vote clear did not persist");
  } else if (!got || (got.vote || null) !== (nextVote || null)) {
    throw new Error("Vote did not persist");
  }
  return directReadAllVotes();
}

/* Read-only: one traveler's ballot via CORS (no writes). */
async function directReadBallot(voter) {
  const id = DIRECT_STORE.ballots[voter];
  if (!id) throw new Error("Unknown traveler ballot");
  const obj = await directGetObject(id);
  const packed = unpackBallotPayload(obj.data || {});
  if (!packed) throw new Error("Could not decode ballot");
  return packed.items || {};
}

async function loadTravelerChoices(voterId) {
  // Demo: choices come from the local /api/votes snapshot already in memory.
  if (DIRECT_STORE.demo || !DIRECT_STORE.base) {
    if (state.votesLoadOk && state.votes && typeof state.votes === "object") {
      return { ok: true, items: state.votes[voterId] || {} };
    }
    return { ok: false, error: "Choices could not be loaded." };
  }
  try {
    const items = await directReadBallot(voterId);
    return { ok: true, items };
  } catch {
    // Only fall back to in-memory votes after a successful load — never treat a failed
    // read as an empty ballot (that would look like they voted for nothing).
    if (state.votesLoadOk && state.votes && typeof state.votes === "object") {
      return { ok: true, items: state.votes[voterId] || {} };
    }
    return { ok: false, error: "Choices could not be loaded." };
  }
}

function choicesItemKind(itemId) {
  if (getFlight(itemId) || String(itemId || "").startsWith("flt-")) return "flight";
  if (getStay(itemId) || String(itemId || "").startsWith("stay-")) return "stay";
  if (String(itemId || "").startsWith("act-")) return "activity";
  const info = resolveItem(itemId);
  return info?.kind === "flight" || info?.kind === "stay" || info?.kind === "activity" ? info.kind : "activity";
}

function choicesThumbHtml(itemId, kind) {
  if (kind === "flight") {
    const f = getFlight(itemId);
    return '<div class="ch-thumb logo">' + airlineLogos(f ? f.airline : "") + "</div>";
  }
  if (kind === "stay") {
    const st = getStay(itemId);
    const ph = st ? (stayPhotos(st)[0] || st.photo || "") : "";
    if (ph) {
      return '<div class="ch-thumb"><img src="' + esc(ph) + '" alt="" loading="lazy" data-ch-img /></div>';
    }
    return '<div class="ch-thumb fallback" aria-hidden="true">🏠</div>';
  }
  const found = findActivity(itemId);
  const icon = found?.item?.official ? "💍" : "📍";
  return '<div class="ch-thumb act fallback" aria-hidden="true">' + icon + "</div>";
}

function choicesCardModel(itemId, entry) {
  const kind = choicesItemKind(itemId);
  const nights = getSelectedNights();
  let title = itemId;
  let meta = "";
  let priceHtml = "";
  let open = null;

  if (kind === "flight") {
    const f = getFlight(itemId);
    if (f) {
      title = f.airline + " · " + f.dates;
      meta = (f.stops === 0 ? "Nonstop" : live.enabled ? (f.stops + (f.stops === 1 ? " stop" : " stops") + (f.hub ? " via " + f.hub : "")) : "1 stop via " + f.hub) + (customFlightLegs(f) ? ` · ${flightRouteLabel(f)}` : ` · ${activeFlightRoute().origin}↔${activeFlightRoute().dest}`);
      priceHtml = '<div class="ch-price">' + fmt(f.ppUsd) + ' <span style="font-weight:600;color:var(--muted);font-size:12px">pp</span></div>';
      open = () => openFlightSheet(f.id);
    } else {
      title = "Flight";
      meta = itemId;
    }
  } else if (kind === "stay") {
    const st = getStay(itemId);
    if (st) {
      title = st.name;
      meta = [st.categoryLabel || st.category, st.area].filter(Boolean).join(" · ");
      const tot = getStayCostForNights(st, nights);
      if (tot != null) {
        priceHtml = '<div class="ch-price">' + fmt(tot / groupSize()) + ' <span style="font-weight:600;color:var(--muted);font-size:12px">pp · ' + nights + "n</span></div>";
      } else {
        priceHtml = '<div class="ch-meta">' + GROUP_RATE + "</div>";
      }
      open = () => openStaySheet(st.id);
    } else {
      title = "Stay";
      meta = itemId;
    }
  } else {
    const found = findActivity(itemId);
    if (found) {
      title = found.item.name;
      meta = [found.slot.label, found.item.meta].filter(Boolean).join(" · ");
      open = () => openActivitySheet(itemId);
    } else {
      // Never pull resolveItem.sub here — it embeds fmt() HTML that must not be escaped as text.
      const pick = resolveExplorePick(itemId);
      if (pick) {
        title = pick.name || "Activity";
        meta = [pickIsFood(pick) ? "Food" : "Activity", pick.area].filter(Boolean).join(" · ");
        open = () => openExplorePickSheet(pick);
      } else {
        title = "Activity";
        meta = String(itemId || "");
      }
    }
  }

  const extras = [];
  if (entry?.proposedTime) extras.push("Time · " + entry.proposedTime);
  if (entry?.comment) extras.push("“" + entry.comment + "”");

  return {
    itemId,
    kind,
    title,
    // Meta is plain text only (escaped on render). Prices live in priceHtml via fmt().
    meta: String(meta || "").replace(/<[^>]*>/g, ""),
    priceHtml,
    extra: extras.join(" · "),
    open,
    thumb: choicesThumbHtml(itemId, kind)
  };
}

function buildChoicesBuckets(items) {
  const empty = () => ({ flight: [], stay: [], activity: [] });
  const buckets = { yes: empty(), maybe: empty(), no: empty() };
  for (const [itemId, entry] of Object.entries(items || {})) {
    const vote = entry?.vote;
    if (vote !== "yes" && vote !== "maybe" && vote !== "no") continue;
    const card = choicesCardModel(itemId, entry);
    const kind = card.kind === "flight" || card.kind === "stay" ? card.kind : "activity";
    buckets[vote][kind].push(card);
  }
  return buckets;
}

function choicesCount(bucket) {
  return (bucket.flight?.length || 0) + (bucket.stay?.length || 0) + (bucket.activity?.length || 0);
}

function renderChoicesPanel(bucket) {
  const kindOrder = [
    ["flight", "Flights"],
    ["stay", "Stays"],
    ["activity", "Activities"]
  ];
  let html = "";
  let any = false;
  for (const [kind, label] of kindOrder) {
    const list = bucket[kind] || [];
    if (!list.length) continue;
    any = true;
    html += '<section class="choices-sec"><h3 class="choices-sec-h">' + label + "</h3>";
    html += list.map(it => {
      return '<button type="button" class="ch-card" data-ch-open="' + esc(it.itemId) + '">' +
        it.thumb +
        '<div class="ch-main">' +
          '<div class="ch-title">' + esc(it.title) + "</div>" +
          (it.meta ? '<div class="ch-meta">' + esc(it.meta) + "</div>" : "") +
          (it.priceHtml || "") +
          (it.extra ? '<div class="ch-extra">' + esc(it.extra) + "</div>" : "") +
        "</div></button>";
    }).join("");
    html += "</section>";
  }
  if (!any) return '<div class="choices-empty">Nothing in this tab yet.</div>';
  return html;
}

function wireChoicesPanel(body) {
  body.querySelectorAll("[data-ch-img]").forEach(img => {
    img.addEventListener("error", () => {
      const thumb = img.closest(".ch-thumb");
      if (!thumb) return;
      thumb.classList.add("fallback");
      thumb.textContent = "🏠";
      img.remove();
    });
  });
  body.querySelectorAll("[data-ch-open]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-ch-open");
      void openItemLink(id);
    });
  });
}

function travelerTabExpenses(travelerId) {
  const id = String(travelerId || "");
  return (tabExpenses || []).filter(e =>
    e.payerId === id || (e.splitIds || []).includes(id)
  );
}

function tabCategoryLabel(cat) {
  const c = String(cat || "general").toLowerCase();
  if (c === "stay") return "Stay";
  if (c === "food") return "Food";
  if (c === "activity") return "Activity";
  if (c === "transport" || c === "flight") return "Transport";
  if (c === "general") return "General";
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** Traveler share in Tab base currency (EUR) minors — matches tabBalances(). */
function travelerExpenseShareMinor(expense, travelerId) {
  const row = normalizeTabExpense(expense);
  const id = String(travelerId || "");
  if (!(row.splitIds || []).includes(id)) return 0;
  const nativeShares = computeExpenseShares(row);
  const { shares } = convertSharesToBase(
    nativeShares,
    Math.trunc(Number(row.amountMinor) || 0),
    expenseCurrency(row),
    TAB_BASE_CURRENCY,
    tabFxRates(),
  );
  return shares.find(s => s.id === id)?.amountMinor || 0;
}

function travelerTabPaidMinor(travelerId) {
  const id = String(travelerId || "");
  let paid = 0;
  for (const e of travelerTabExpenses(id)) {
    if (e.payerId !== id) continue;
    const row = normalizeTabExpense(e);
    paid += convertMinor(
      Math.trunc(Number(row.amountMinor) || 0),
      expenseCurrency(row),
      TAB_BASE_CURRENCY,
      tabFxRates(),
    );
  }
  return paid;
}

function travelerTabShareMinor(travelerId) {
  const id = String(travelerId || "");
  let share = 0;
  for (const e of travelerTabExpenses(id)) share += travelerExpenseShareMinor(e, id);
  return share;
}

function renderChoicesTabPanel(travelerId) {
  const id = String(travelerId || "");
  const name = profileLabel(id);
  const rows = travelerTabExpenses(id);
  const bal = tabBalances();
  const net = bal[id] != null ? bal[id] : (travelerTabPaidMinor(id) - travelerTabShareMinor(id));
  const paid = travelerTabPaidMinor(id);
  const share = travelerTabShareMinor(id);
  const netCls = net > 0 ? "pos" : net < 0 ? "neg" : "zero";
  const netLabel = net > 0 ? "Owed" : net < 0 ? "Owes" : "Settled up";
  const netAmt = (net > 0 ? "+" : net < 0 ? "−" : "") + formatTabMoney(Math.abs(net), TAB_BASE_CURRENCY);

  if (!rows.length) {
    return '<div class="choices-empty ch-tab-empty">' +
      '<div>No expenses involving ' + esc(name) + " yet.</div>" +
      '<button type="button" class="empty-btn" data-choices-goto-tab>Open Tab</button>' +
      "</div>";
  }

  const list = rows.map(e => {
    const myShare = travelerExpenseShareMinor(e, id);
    const paidByMe = e.payerId === id;
    const row = normalizeTabExpense(e);
    const paidBase = paidByMe
      ? convertMinor(Math.trunc(Number(row.amountMinor) || 0), expenseCurrency(row), TAB_BASE_CURRENCY, tabFxRates())
      : 0;
    const impactMinor = paidByMe ? paidBase - myShare : -myShare;
    const impactCls = impactMinor > 0 ? "pos" : impactMinor < 0 ? "neg" : "zero";
    const impactLbl = impactMinor > 0
      ? "+" + formatTabMoney(impactMinor, TAB_BASE_CURRENCY)
      : impactMinor < 0
        ? "−" + formatTabMoney(Math.abs(impactMinor), TAB_BASE_CURRENCY)
        : formatTabMoney(0, TAB_BASE_CURRENCY);
    const metaBits = [
      "Paid by " + profileLabel(e.payerId),
      e.expenseDate || "",
      tabCategoryLabel(e.category)
    ].filter(Boolean);
    return '<div class="ch-tab-row">' +
      '<div class="ch-tab-main">' +
        '<div class="ch-tab-desc">' + esc(e.description) + "</div>" +
        '<div class="ch-tab-meta">' + esc(metaBits.join(" · ")) + "</div>" +
        '<div class="ch-tab-share">Share ' + formatTabMoney(myShare, TAB_BASE_CURRENCY) +
          (paidByMe ? " · paid full" : "") +
        "</div>" +
      "</div>" +
      '<div class="ch-tab-side">' +
        '<div class="ch-tab-total">' + formatExpenseListAmount(e) + "</div>" +
        '<div class="ch-tab-impact ' + impactCls + '">' + impactLbl + "</div>" +
      "</div>" +
    "</div>";
  }).join("");

  return '<div class="ch-tab-panel">' +
    '<div class="ch-tab-summary">' +
      '<div class="ch-tab-stats">' +
        '<div class="ch-tab-stat"><span class="ch-tab-stat-l">Paid</span><span class="ch-tab-stat-v">' + formatTabMoney(paid, TAB_BASE_CURRENCY) + "</span></div>" +
        '<div class="ch-tab-stat"><span class="ch-tab-stat-l">Share</span><span class="ch-tab-stat-v">' + formatTabMoney(share, TAB_BASE_CURRENCY) + "</span></div>" +
        '<div class="ch-tab-stat"><span class="ch-tab-stat-l">' + netLabel + '</span><span class="ch-tab-stat-v ' + netCls + '">' + netAmt + "</span></div>" +
      "</div>" +
    "</div>" +
    '<div class="ch-tab-list">' + list + "</div>" +
    '<button type="button" class="ch-tab-link" data-choices-goto-tab><span>View full Tab</span><span class="nav-chev" aria-hidden="true">›</span></button>' +
  "</div>";
}

function wireChoicesTabPanel(body) {
  body.querySelectorAll("[data-choices-goto-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      closeChoicesView();
      setNav("tab");
    });
  });
}

function renderChoicesView(items, { preferTab = false } = {}) {
  const body = document.getElementById("choicesBody");
  if (!body) return;
  const travelerId = choicesOpenFor;
  const buckets = buildChoicesBuckets(items);
  const tabCount = travelerId ? travelerTabExpenses(travelerId).length : 0;
  const counts = {
    yes: choicesCount(buckets.yes),
    maybe: choicesCount(buckets.maybe),
    no: choicesCount(buckets.no),
    tab: tabCount
  };
  const voteTotal = counts.yes + counts.maybe + counts.no;
  // On first open, land on a tab that has content. Explicit tab taps keep their selection
  // even when empty ("Nothing in this tab yet.").
  if (preferTab || !["yes", "maybe", "no", "tab"].includes(choicesTab)) {
    choicesTab = counts.yes
      ? "yes"
      : counts.maybe
        ? "maybe"
        : counts.no
          ? "no"
          : tabCount
            ? "tab"
            : "yes";
  }
  const panelHtml = choicesTab === "tab"
    ? renderChoicesTabPanel(travelerId)
    : (voteTotal || counts[choicesTab]
      ? renderChoicesPanel(buckets[choicesTab])
      : '<div class="choices-empty">No Yes, Maybe, or No votes yet.</div>');

  body.innerHTML =
    '<div class="choices-tabs" role="tablist" aria-label="Traveler details">' +
      [["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"], ["tab", "Tab"]].map(([key, label]) =>
        '<button type="button" class="choices-tab ' + key + (choicesTab === key ? " active" : "") + '" role="tab" aria-selected="' + (choicesTab === key) + '" data-choices-tab="' + key + '">' +
          '<span class="ch-tab-n">' + counts[key] + "</span>" +
          "<span>" + label + "</span>" +
        "</button>"
      ).join("") +
    "</div>" +
    '<div class="choices-panel" role="tabpanel">' + panelHtml + "</div>";

  body.querySelectorAll("[data-choices-tab]").forEach(tab => {
    tab.addEventListener("click", () => {
      choicesTab = tab.getAttribute("data-choices-tab");
      renderChoicesView(choicesItemsCache || items);
    });
  });
  if (choicesTab === "tab") wireChoicesTabPanel(body);
  else wireChoicesPanel(body);
}

let choicesOpenFor = null;
let choicesTab = "yes";
let choicesItemsCache = null;

function choicesLoadingSkeleton() {
  const row = () =>
    '<div class="choices-skel-row">' +
      '<div class="skel skel-av" aria-hidden="true"></div>' +
      '<div class="choices-skel-lines">' +
        '<div class="skel skel-line w80"></div>' +
        '<div class="skel skel-line w55"></div>' +
      "</div>" +
    "</div>";
  const pills = [0, 1, 2, 3].map(() => '<div class="skel skel-pill" aria-hidden="true"></div>').join("");
  return '<div class="choices-skel" aria-busy="true" aria-label="Loading choices">' +
    '<div class="choices-skel-tabs">' + pills + "</div>" +
    row() + row() + row() + row() +
  "</div>";
}

function closeChoicesView(opts = {}) {
  const bd = document.getElementById("choicesBackdrop");
  if (!bd || bd.classList.contains("hidden")) return;
  if (!opts.fromPopstate && !isApplyingHistory()) {
    if (dismissOverlayViaHistory("choices")) return;
  }
  noteOverlayClosed("choices");
  bd.classList.add("hidden");
  if (bd.hasAttribute("data-deep-link")) {
    bd.removeAttribute("data-deep-link");
    bd.classList.remove("is-deep-link-target");
    clearItemAddress();
  }
  choicesOpenFor = null;
  choicesItemsCache = null;
}

async function openChoicesView(voterId) {
  const id = renameLegacyProfile(String(voterId || "").trim());
  if (!id) return;
  const p = getProfile(id) || summaryTravelers().find(x => x.id === id) || {
    id, label: id, initials: String(id).slice(0, 2).toUpperCase(), color: "#444", avatar: ""
  };
  const bd = document.getElementById("choicesBackdrop");
  const who = document.getElementById("choicesWho");
  const body = document.getElementById("choicesBody");
  if (!bd || !who || !body) return;

  const wasHidden = bd.classList.contains("hidden");
  // Never route through the Netflix picker — viewing choices must not change who votes.
  choicesOpenFor = id;
  choicesTab = "yes";
  choicesItemsCache = null;
  who.innerHTML =
    '<div class="choices-av" style="background:' + esc(p.color || "#444") + '">' +
      (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="">' : esc(p.initials || "?")) +
    '</div>' +
    '<div><div class="choices-name">' + esc(p.label) + (id === state.profileId ? ' <span class="tsum-you">(you)</span>' : "") + '</div>' +
    '<div class="choices-sub">Choices</div></div>';
  body.innerHTML = choicesLoadingSkeleton();
  bd.classList.remove("hidden");
  if (wasHidden) pushTripOverlay("choices");

  const result = await loadTravelerChoices(id);
  if (choicesOpenFor !== id) return;
  if (!result.ok) {
    body.innerHTML = '<div class="choices-error">' + esc(result.error || "Choices could not be loaded.") + '</div>';
    return;
  }
  if (!state.votes) state.votes = {};
  state.votes[id] = result.items || {};
  choicesItemsCache = result.items || {};
  renderChoicesView(choicesItemsCache, { preferTab: true });
}

// POST with retries so a flaky shared store or brief conflict does not silently drop a vote.
async function postVotes(body, { attempts = 4 } = {}) {
  if (live.enabled) return postLiveVote(body);
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await fetch("/api/votes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j && j.ok !== false) {
        if (j.storeMeta) applyStoreMeta(j.storeMeta);
        return j;
      }
      lastErr = new Error((j && (j.error || j.detail)) || ("Save failed (" + r.status + ")"));
      lastErr.status = r.status;
      lastErr.payload = j;
      if (r.status >= 400 && r.status < 500 && r.status !== 409 && r.status !== 503) break;
    } catch (err) {
      lastErr = err;
    }
    await sleepMs(180 * (i + 1));
  }
  throw lastErr || new Error("Save failed");
}

function enqueueVoteSave(task) {
  const run = voteSaveChain.then(task, task);
  voteSaveChain = run.catch(() => {});
  return run;
}

/** Soft post-vote sign-in nudge (signed-out guests after their 2nd vote). */
const SIGNIN_NUDGE_KEY = "travis_plan_signin_nudge_dismissed";
const DEMO_AUTH_KEY = "travis_demo_v2";

function isTravisSignedIn() {
  try {
    const demo = JSON.parse(localStorage.getItem(DEMO_AUTH_KEY) || "null");
    return !!(demo && demo.currentUserId);
  } catch {
    return false;
  }
}

function isSignInNudgeDismissed() {
  try {
    return localStorage.getItem(SIGNIN_NUDGE_KEY) === "1";
  } catch {
    return false;
  }
}

function dismissSignInNudge(persist) {
  const el = document.getElementById("signinNudge");
  if (el) {
    el.classList.remove("is-visible");
    el.hidden = true;
  }
  if (persist) {
    try { localStorage.setItem(SIGNIN_NUDGE_KEY, "1"); } catch {}
  }
}

function countMyActiveVotes() {
  if (!state.profileId) return 0;
  const ballot = state.votes[state.profileId] || {};
  let n = 0;
  for (const entry of Object.values(ballot)) {
    if (entry && entry.vote) n += 1;
  }
  return n;
}

function signInNudgeHref() {
  const code =
    (typeof window !== "undefined" && window.__TRAVIS_TRIP_SHARE_CODE) ||
    activeShareCode() ||
    MADRID_SHARE_CODE;
  const next = window.__TRAVIS_LOCAL_DEMO ? "/demo/madrid" : `/t/${encodeURIComponent(code)}`;
  return `/app/auth?next=${encodeURIComponent(next)}`;
}

function maybeShowSignInNudge() {
  const el = document.getElementById("signinNudge");
  if (!el) return;
  if (isTravisSignedIn()) {
    dismissSignInNudge(true);
    return;
  }
  if (isSignInNudgeDismissed()) return;
  if (countMyActiveVotes() < 2) return;

  const cta = document.getElementById("signinNudgeCta");
  if (cta) cta.setAttribute("href", signInNudgeHref());
  if (cta && live.enabled) cta.setAttribute("target", "_top");
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add("is-visible"));
}

function wireSignInNudge() {
  document.getElementById("signinNudgeDismiss")?.addEventListener("click", () => {
    dismissSignInNudge(true);
  });
  document.getElementById("signinNudgeCta")?.addEventListener("click", () => {
    // Persist so the banner never nags again after they tap Sign in.
    try { localStorage.setItem(SIGNIN_NUDGE_KEY, "1"); } catch {}
  });
  if (isTravisSignedIn() || isSignInNudgeDismissed()) dismissSignInNudge(isTravisSignedIn());
}

async function castVote(itemId, vote, comment, proposedTime) {
  if (!state.profileId) {
    showPicker();
    showToast("Pick your profile first");
    return;
  }
  if (isTravelerDeclined(state.profileId)) {
    showToast("Rejoin the trip to vote");
    if (state.nav === "home") renderSummaries();
    else setNav("home");
    return;
  }
  const voter = state.profileId;
  if (!state.votes[voter]) state.votes[voter] = {};
  const prev = state.votes[voter][itemId] || {};
  const prevVote = prev.vote || null;
  const prevComment = prev.comment || "";
  const prevTime = prev.proposedTime || "";
  const nextVote = vote !== undefined ? (prev.vote === vote ? null : vote) : (prev.vote || null);
  const nextComment = comment !== undefined ? comment : prevComment;
  const nextTime = nextVote === "yes" ? (proposedTime !== undefined ? proposedTime : prevTime) : "";
  const now = new Date().toISOString();

  if (!nextVote && !nextComment) delete state.votes[voter][itemId];
  else state.votes[voter][itemId] = { vote: nextVote, comment: nextComment, ...(nextTime ? { proposedTime: nextTime } : {}), at: now };

  if (nextVote !== prevVote || (nextComment && nextComment !== prevComment) || (nextTime && nextTime !== prevTime)) {
    pushLocalActivity({
      voter,
      itemId,
      vote: nextVote,
      prevVote,
      proposedTime: nextTime,
      comment: nextComment !== prevComment ? nextComment : "",
      at: now
    });
  }

  // If voting Yes on an activity (not just saving time), open optional time prompt
  if (itemId.startsWith("act-") && vote === "yes" && nextVote === "yes" && proposedTime === undefined) {
    state.timePromptId = itemId;
  } else if (state.timePromptId === itemId && (nextVote !== "yes" || proposedTime !== undefined)) {
    state.timePromptId = null;
  }

  localStorage.setItem(tripStorageKey("votes_cache"), JSON.stringify(state.votes));
  pendingConfirm = (vote !== undefined && nextVote) ? { itemId, vote: nextVote } : null;
  paintAfterVote(itemId);
  // Soft deferred sign-up: after a guest's 2nd cast vote.
  if (vote !== undefined && nextVote && nextVote !== prevVote) maybeShowSignInNudge();
  if (proposedTime !== undefined) showToast(nextTime ? "Proposed " + nextTime : "Time cleared", "check");
  else if (vote !== undefined && !nextVote) showToast("Vote cleared", null, "neutral");

  const body = { voter, itemId, vote: nextVote, comment: nextComment };
  if (proposedTime !== undefined) body.proposedTime = nextTime;

  return enqueueVoteSave(async () => {
    try {
      let j;
      try {
        j = await postVotes(body);
      } catch (err) {
        // Demo votes stay on /api/votes (tmp). Never write a shared production ballot.
        if (DIRECT_STORE.demo || !DIRECT_STORE.base) throw err;
        const detail = String(err?.message || err?.payload?.detail || err?.payload?.error || "");
        const unavailable = err?.status === 503 || err?.status === 409 || err?.status >= 500
          || /unavailable|root \d+|object read|store \d+|Could not save|Shared store/i.test(detail);
        if (!unavailable) throw err;
        // Server cannot reach the store — write only this traveler's ballot via CORS.
        j = await directSaveVote(voter, itemId, nextVote, nextComment, nextTime);
      }
      if (j.votes) {
        applyServerState(j);
        paintAfterVote(itemId);
      } else {
        throw new Error((j && (j.error || j.detail)) || "Save did not confirm");
      }
    } catch {
      // Revert optimistic UI — a failed save must not keep looking saved.
      if (!prevVote && !prevComment) delete state.votes[voter][itemId];
      else {
        state.votes[voter][itemId] = {
          vote: prevVote,
          comment: prevComment,
          ...(prevVote === "yes" && prevTime ? { proposedTime: prevTime } : {}),
          at: prev.at || null
        };
      }
      try { localStorage.setItem(tripStorageKey("votes_cache"), JSON.stringify(state.votes)); } catch {}
      pendingConfirm = null;
      showToast("Vote did not save. Try again.");
      paintAfterVote(itemId);
      try { await fetchVotes(); } catch { /* keep reverted local state */ }
    }
  });
}

function wireTimeControls(root) {
  root.querySelectorAll("[data-open-time]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      state.timePromptId = btn.dataset.openTime;
      renderAll();
    });
  });
  root.querySelectorAll("[data-time-preset]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      castVote(btn.dataset.timePreset, undefined, undefined, btn.dataset.tval);
    });
  });
  root.querySelectorAll("[data-time-save]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const id = btn.dataset.timeSave;
      const inp = root.querySelector(`[data-time-input="${id}"]`);
      const val = String(inp?.value || "").trim().slice(0, 40);
      castVote(id, undefined, undefined, val);
    });
  });
  root.querySelectorAll("[data-time-skip]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      state.timePromptId = null;
      renderAll();
    });
  });
}

async function proposeActivity(slotId, { name, area, note, proposedTime }) {
  if (!state.profileId) {
    showPicker();
    showToast("Pick your profile first");
    return;
  }
  const voter = state.profileId;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28) || "idea";
  const id = "prop-" + slug + "-" + Math.random().toString(36).slice(2, 6);
  const now = new Date().toISOString();
  const proposal = { id, slotId, name, area: area || "", note: note || "", by: voter, at: now };
  const itemId = id; // canonical proposal id (slot is metadata on the proposal)

  state.proposals = [proposal, ...(state.proposals || [])].slice(0, 100);
  if (!state.votes[voter]) state.votes[voter] = {};
  state.votes[voter][itemId] = { vote: "yes", comment: "", ...(proposedTime ? { proposedTime } : {}), at: now };
  pushLocalActivity({ voter, itemId, vote: "yes", prevVote: null, action: "propose", kind: "activity", name, slotId, proposedTime: proposedTime || "", comment: "", at: now });
  state.proposeSlotId = null;

  localStorage.setItem(tripStorageKey("proposals_cache"), JSON.stringify(state.proposals));
  localStorage.setItem(tripStorageKey("votes_cache"), JSON.stringify(state.votes));
  renderAll();
  showToast("Activity proposed", "check");

  return enqueueVoteSave(async () => {
    try {
      const j = await postVotes({ action: "propose", voter, id, slotId, name, area, note, proposedTime });
      if (j.ok) { applyServerState(j); renderAll(); }
    } catch {
      showToast("Proposal did not save. Try again.");
      await fetchVotes();
    }
  });
}

async function saveContact(email, whatsapp) {
  if (!state.profileId) return;
  // Contact details stay on this device only; nothing is sent to the shared vote store.
  state.myContact = { email, whatsapp };
  saveLocalMyContact(state.profileId, state.myContact);
  showToast((email || whatsapp) ? "Saved on this device" : "Contact cleared", "check");
  renderSettings();
}

function getRound2Summary(kind) {
  const cat = state.round2?.[kind] || { votes: {}, proposers: {} };
  const byItem = new Map();
  for (const [voter, entry] of Object.entries(cat.votes || {})) {
    if (!entry?.itemId) continue;
    if (isTravelerDeclined(voter)) continue;
    const p = getProfile(voter);
    if (!p) continue;
    if (!byItem.has(entry.itemId)) byItem.set(entry.itemId, { itemId: entry.itemId, ppl: 0, voters: [], proposer: cat.proposers?.[entry.itemId] || voter });
    const row = byItem.get(entry.itemId);
    row.ppl += p.people;
    row.voters.push(p);
  }
  const options = [...byItem.values()].sort((a, b) => b.ppl - a.ppl || a.itemId.localeCompare(b.itemId));
  const locked = options.find(o => o.ppl >= majorityNeed()) || null;
  const myPick = state.profileId ? (cat.votes?.[state.profileId]?.itemId || null) : null;
  return { options, locked, myPick, totalPpl: options.reduce((s, o) => s + o.ppl, 0) };
}

async function castRound2(kind, itemId) {
  if (!state.profileId) {
    showPicker();
    showToast("Pick your profile first");
    return;
  }
  if (isTravelerDeclined(state.profileId)) {
    showToast("Rejoin the trip to vote");
    if (state.nav === "home") renderSummaries();
    else setNav("home");
    return;
  }
  const voter = state.profileId;
  const cat = state.round2[kind] || (state.round2[kind] = { votes: {}, proposers: {} });
  const prevLocked = getRound2Summary(kind).locked?.itemId || null;
  const now = new Date().toISOString();

  if (!itemId) {
    delete cat.votes[voter];
  } else {
    const isNew = !cat.proposers[itemId];
    if (isNew) cat.proposers[itemId] = voter;
    cat.votes[voter] = { itemId, at: now };
    pushLocalActivity({ voter, itemId, action: isNew ? "r2-propose" : "r2-accept", kind, at: now });
  }
  const nextLocked = getRound2Summary(kind).locked?.itemId || null;
  if (nextLocked && nextLocked !== prevLocked) {
    pushLocalActivity({ voter, itemId: nextLocked, action: "r2-lock", kind, at: now });
  }

  localStorage.setItem(tripStorageKey("round2_cache"), JSON.stringify(state.round2));
  withPreservedScroll(() => renderAll());
  if (!itemId) showToast("Final pick cleared");
  else if (nextLocked && nextLocked !== prevLocked) showToast((kind === "flight" ? "Flight" : "Stay") + " locked by majority!", "check");
  else showToast("Final round pick saved", "check");

  return enqueueVoteSave(async () => {
    try {
      const j = await postVotes({ action: "round2", voter, kind, itemId: itemId || "" });
      if (j.ok) { applyServerState(j); withPreservedScroll(() => renderAll()); }
    } catch {
      showToast("Final pick did not save. Try again.");
      await fetchVotes();
    }
  });
}

/* Small profile-picture avatars of everyone who voted Yes or Maybe on an item. */
function voterAvatars(itemId, cls) {
  const liked = [];
  for (const p of PROFILES) {
    const v = state.votes[p.id]?.[itemId]?.vote;
    if (v === "yes" || v === "maybe") liked.push({ p, v });
  }
  if (!liked.length) return "";
  liked.sort((a, b) => (a.v === "maybe") - (b.v === "maybe"));
  const label = liked.map(x => x.p.label + (x.v === "maybe" ? " (maybe)" : " (yes)")).join(", ");
  return '<span class="voter-avs ' + (cls || "") + '" role="group" aria-label="' + esc("Liked by " + label) + '" title="' + esc(label) + '">' +
    liked.map(({ p, v }) => '<button type="button" class="voter-av ' + v + '" data-open-choices="' + esc(p.id) + '" title="' + esc(p.label + (v === "maybe" ? " · maybe" : " · yes") + " · view choices") + '" aria-label="' + esc("View " + p.label + "'s choices") + '">' +
      (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="" loading="lazy" />' : esc(p.initials)) +
      (v === "maybe" ? '<i class="voter-av-q" aria-hidden="true">?</i>' : '<i class="voter-av-y" aria-hidden="true">✓</i>') + '</button>').join("") +
    '</span>';
}

function noVoterAvatars(itemId) {
  const nos = PROFILES.filter(p => state.votes[p.id]?.[itemId]?.vote === "no");
  if (!nos.length) return "";
  const label = nos.map(p => p.label).join(", ");
  return '<span class="voter-avs" role="group" aria-label="' + esc("No from " + label) + '" title="' + esc(label) + '">' +
    nos.map(p => '<button type="button" class="voter-av no" data-open-choices="' + esc(p.id) + '" title="' + esc(p.label + " · no · view choices") + '" aria-label="' + esc("View " + p.label + "'s choices") + '">' +
      (p.avatar ? '<img src="' + esc(p.avatar) + '" alt="" loading="lazy" />' : esc(p.initials)) +
      '<i class="voter-av-x" aria-hidden="true">×</i></button>').join("") +
    '</span>';
}
function sheetAvsRow(id) {
  const liked = voterAvatars(id, "sheet-avs");
  const nos = noVoterAvatars(id);
  return '<div class="sheet-avs-row" data-sheet-avs="' + esc(id) + '">' + liked + nos + "</div>";
}
function sheetFootHtml(id, ctaHtml) {
  const myVote = state.profileId ? state.votes[state.profileId]?.[id]?.vote : null;
  return '<div class="sheet-foot" data-stop-prop data-sheet-vote="' + esc(id) + '">' +
    voteButtons(id, myVote, "data-sheetvote") +
    (ctaHtml || "") +
    "</div>";
}
function sheetFootCtaBook(item, bookingType) {
  if (!live.enabled || window.parent === window) return "";
  const exploreItemId = item?.exploreItemId || live.idMap.toDb.get(String(item?.id || ""));
  const tripRef = live.tripId || live.slug;
  if (!exploreItemId || !tripRef) return "";
  return (
    '<button type="button" class="sheet-foot-cta" data-travis-book' +
    ' data-explore-item-id="' + esc(exploreItemId) + '"' +
    ' data-trip-id="' + esc(tripRef) + '"' +
    ' data-booking-type="' + esc(bookingType) + '"' +
    ' data-title="' + esc(item?.name || item?.airline || "Booking") + '"' +
    ">Book</button>"
  );
}
function sheetFootCtaListing(stay) {
  const book = sheetFootCtaBook(stay, "stay");
  if (book) return book;
  const url = listingUrl(stay);
  if (!url) return "";
  return '<a class="sheet-foot-cta" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" data-listing-link aria-label="Open listing on ' + esc(listingSiteName(url)) + ' (opens in a new tab)">Open listing <span aria-hidden="true">↗</span></a>';
}
function sheetFootCtaFlight(f) {
  const book = sheetFootCtaBook(f, "flight");
  if (book) return book;
  const d = flightDatesIso(f);
  if (!d) return "";
  const gq = `Flights from ${activeFlightRoute().origin} to ${activeFlightRoute().dest} on ${d.out} through ${d.ret}`;
  const google = `https://www.google.com/travel/flights?q=${encodeURIComponent(gq)}&hl=en&curr=USD`;
  return '<a class="sheet-foot-cta" href="' + esc(google) + '" target="_blank" rel="noopener noreferrer" data-engine-link>Google Flights <span aria-hidden="true">↗</span></a>';
}
document.addEventListener("click", (e) => {
  const btn = e.target?.closest?.("[data-travis-book]");
  if (!btn || window.parent === window) return;
  e.preventDefault();
  e.stopPropagation();
  window.parent.postMessage({
    type: "travis:booking-checkout",
    tripId: btn.getAttribute("data-trip-id") || "",
    exploreItemId: btn.getAttribute("data-explore-item-id") || "",
    title: btn.getAttribute("data-title") || undefined,
    bookingType: btn.getAttribute("data-booking-type") || undefined,
  }, window.location.origin);
}, true);
/** @deprecated Prefer sheetAvsRow + sheetFootHtml */
function sheetVoteBlock(id) {
  return sheetFootHtml(id, "");
}

function cssAttrEscape(value) {
  const s = String(value ?? "");
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(s);
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Filters/sorts that change list membership or order after a vote — need a full list rebuild. */
function voteNeedsFullListRebuild(itemId) {
  if (state.timePromptId) return true;
  if (state.nav === "explore") {
    if (state.exploreTab === "flights" && (state.fltVotedOnly || state.fltSort === "votes-desc")) return true;
    if (state.exploreTab === "stays" && (state.stayVotedOnly || state.staySort === "votes-desc")) return true;
    if (state.exploreTab === "activities" && (state.actVotedOnly || state.actMostVoted)) return true;
  }
  if (state.nav === "results") {
    if (state.resVotedOnly || state.resNoVeto) return true;
    if (state.resSort === "votes-desc" || state.resSort === "score-desc") return true;
  }
  return false;
}

function patchVoteButtonsForItem(itemId) {
  const myVote = state.profileId ? state.votes[state.profileId]?.[itemId]?.vote : null;
  document.querySelectorAll(`.vbtn[data-item="${cssAttrEscape(itemId)}"]`).forEach((btn) => {
    const on = btn.dataset.v === myVote;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function patchStayCardVoteUi(itemId, t) {
  const card = document.querySelector(`[data-open-stay="${cssAttrEscape(itemId)}"]`);
  if (!card) return;
  const wrap = card.querySelector(".card-photo-wrap");
  if (!wrap) return;
  const pill = wrap.querySelector(".photo-tally");
  if (t.yesPpl > 0) {
    const html = tallyPill(t);
    if (pill) pill.outerHTML = html;
    else wrap.insertAdjacentHTML("beforeend", html);
  } else if (pill) {
    pill.remove();
  }
  wrap.querySelectorAll(".voter-avs").forEach((el) => el.remove());
  const yAvs = voterAvatars(itemId, "on-photo");
  if (yAvs) wrap.insertAdjacentHTML("beforeend", yAvs);
}

function patchFlightCardVoteUi(itemId, t) {
  const card = document.querySelector(`[data-open-flight="${cssAttrEscape(itemId)}"]`);
  if (!card) return;
  const actions = card.querySelector(".f-actions");
  if (actions) {
    const avsRow = actions.querySelector(".f-avs-row");
    const yAvs = voterAvatars(itemId, "f-avs");
    const nAvs = noVoterAvatars(itemId);
    if (yAvs || nAvs) {
      const html = '<div class="f-avs-row">' + yAvs + nAvs + "</div>";
      if (avsRow) avsRow.outerHTML = html;
      else actions.insertAdjacentHTML("afterbegin", html);
    } else if (avsRow) {
      avsRow.remove();
    }
  }
  const foot = card.querySelector(".f-foot");
  const tallyTxt = typeof actScore === "function" ? actScore(t) : "";
  if (foot) {
    const spans = foot.querySelectorAll(":scope > span");
    const tallySpan = spans[spans.length - 1];
    if (tallySpan && tallyTxt) tallySpan.textContent = tallyTxt;
  }
}

function patchRankCardVoteUi(itemId, t) {
  document.querySelectorAll(".rank-card").forEach((card) => {
    if (!card.querySelector(`.vbtn[data-item="${cssAttrEscape(itemId)}"]`)) return;
    const gs = groupSize() || 1;
    const y = card.querySelector(".rank-bar-yes");
    const m = card.querySelector(".rank-bar-maybe");
    const n = card.querySelector(".rank-bar-no");
    if (y) y.style.width = ((t.yesPpl / gs) * 100) + "%";
    if (m) m.style.width = ((t.maybePpl / gs) * 100) + "%";
    if (n) n.style.width = ((t.noPpl / gs) * 100) + "%";
    const cy = card.querySelector(".rank-counts .y");
    const cm = card.querySelector(".rank-counts .m");
    const cn = card.querySelector(".rank-counts .n");
    if (cy) cy.innerHTML = ICON.check + t.yesPpl;
    if (cm) cm.innerHTML = ICON.maybe + t.maybePpl;
    if (cn) cn.innerHTML = ICON.x + t.noPpl;
  });
}

function patchPickCardVoteUi(itemId) {
  // Vote buttons already patched globally; pick cards have no tally pill.
  void itemId;
}

/** Surgical vote paint: update buttons/tallies/avs without tearing down card images. */
function patchVoteUi(itemId) {
  const t = getTally(itemId);
  patchVoteButtonsForItem(itemId);
  patchStayCardVoteUi(itemId, t);
  patchFlightCardVoteUi(itemId, t);
  patchRankCardVoteUi(itemId, t);
  patchPickCardVoteUi(itemId);
  refreshSheetVotes();
  // data-open-choices uses document-level delegation — no per-node rebind needed.
}

function paintAfterVote(itemId) {
  if (voteNeedsFullListRebuild(itemId)) {
    withPreservedScroll(() => renderAll());
    warmVisiblePlanImages();
    return;
  }
  patchVoteUi(itemId);
  // Home / summaries skip-identical; keep other views' images intact.
  if (state.nav === "home") renderHome();
  else renderSummaries();
  if (pendingConfirm) requestAnimationFrame(confirmVote);
  warmVisiblePlanImages();
}

let openSheetStayId = null;
function refreshSheetVotes() {
  if (!openSheetStayId) return;
  const bd = document.getElementById("sheetBackdrop");
  if (!bd || bd.classList.contains("hidden")) return;
  const id = openSheetStayId;
  const myVote = state.profileId ? state.votes[state.profileId]?.[id]?.vote : null;
  const foot = document.querySelector("#sheetContent .sheet-foot[data-sheet-vote], #sheetContent [data-sheet-vote]");
  if (foot) {
    const row = foot.querySelector(".vote-row");
    if (row) {
      const tmp = document.createElement("div");
      tmp.innerHTML = voteButtons(id, myVote, "data-sheetvote");
      row.replaceWith(tmp.firstElementChild);
    }
  }
  const avs = document.querySelector("#sheetContent [data-sheet-avs]");
  if (avs) {
    avs.innerHTML = voterAvatars(id, "sheet-avs") + noVoterAvatars(id);
  }
  wireVotes(document.getElementById("sheetContent"), "data-sheetvote");
}

function voteButtons(id, myVote, attr) {
  return `
    <div class="vote-row" data-stop-prop>
      <button class="vbtn yes ${myVote === "yes" ? "active" : ""}" ${attr}="${esc(id)}:yes" data-item="${esc(id)}" data-v="yes" type="button" aria-pressed="${myVote === "yes"}">${ICON.check}Yes</button>
      <button class="vbtn maybe ${myVote === "maybe" ? "active" : ""}" ${attr}="${esc(id)}:maybe" data-item="${esc(id)}" data-v="maybe" type="button" aria-pressed="${myVote === "maybe"}">${ICON.maybe}Maybe</button>
      <button class="vbtn no ${myVote === "no" ? "active" : ""}" ${attr}="${esc(id)}:no" data-item="${esc(id)}" data-v="no" type="button" aria-pressed="${myVote === "no"}">${ICON.x}No</button>
    </div>`;
}

function confirmVote() {
  if (!pendingConfirm) return;
  const { itemId, vote } = pendingConfirm;
  pendingConfirm = null;
  const label = vote === "yes" ? "Voted Yes" : vote === "maybe" ? "Voted Maybe" : "Voted No";
  const icon = vote === "yes" ? "check" : vote === "maybe" ? "maybe" : "x";
  const showVoteToast = () => showToast(label, icon, vote);
  const btns = [...document.querySelectorAll(`.vbtn.active[data-v="${vote}"]`)].filter(b => b.dataset.item === itemId);
  if (!btns.length) { showVoteToast(); return; }
  btns.forEach(btn => {
    if (M) anim(btn, { scale: [0.9, 1.06, 1] }, { duration: 0.42, ease: "easeOut" });
    const svg = btn.querySelector("svg");
    if (A && svg) {
      try {
        const d = A.svg.createDrawable(svg.querySelectorAll("path"));
        A.animate(d, { draw: ["0 0", "0 1"] }, { duration: 420, ease: "outQuad" });
      } catch {}
    }
    if (!reducedMotion) {
      const color = vote === "yes" ? "#19C76B" : vote === "maybe" ? "#f0a500" : "#c13515";
      for (let i = 0; i < 7; i++) {
        const s = document.createElement("span");
        s.className = "burst";
        s.style.background = i % 2 ? color : "#222";
        btn.appendChild(s);
        const ang = (Math.PI * 2 * i) / 7 - Math.PI / 2;
        const dist = 26 + (i % 3) * 5;
        if (M) {
          const a = anim(s, { x: [0, Math.cos(ang) * dist], y: [0, Math.sin(ang) * dist], scale: [1, 0.2], opacity: [1, 0] }, { duration: 0.55, ease: "easeOut" });
          if (a?.finished) a.finished.then(() => s.remove()).catch(() => s.remove()); else setTimeout(() => s.remove(), 600);
        } else setTimeout(() => s.remove(), 600);
      }
    }
  });
  if (navigator.vibrate) { try { navigator.vibrate(12); } catch {} }
  showVoteToast();
}

function tallyPill(t) {
  return t.yesPpl > 0 ? `<span class="photo-tally">${ICON.thumb}${t.yesPpl}/${groupSize()}</span>` : "";
}

/* ---------------- rendering ---------------- */
function renderPicker() {
  // Skip destructive rebuild while a selection flight is in progress.
  if (pickerBusy) {
    markPickerSelection(state.profileId);
    return;
  }
  const grid = document.getElementById("profileGrid");
  const existing = [...grid.querySelectorAll(".profile-tile[data-pick]")];
  const sameRoster =
    existing.length === PROFILES.length &&
    existing.every((el, i) => el.dataset.pick === PROFILES[i]?.id);

  if (sameRoster) {
    // Update selection + labels in place; keep hot `<img>` nodes.
    PROFILES.forEach((p, i) => {
      const tile = existing[i];
      if (!tile) return;
      tile.classList.toggle("current", p.id === state.profileId);
      const av = tile.querySelector(".profile-avatar");
      const nameEl = tile.querySelector(".profile-name");
      const tagEl = tile.querySelector(".profile-tag");
      if (nameEl) nameEl.textContent = p.label;
      if (tagEl) tagEl.textContent = p.tag;
      if (av) {
        av.style.background = p.color;
        if (p.avatar) {
          av.classList.add("has-photo");
          let img = av.querySelector("img");
          if (!img) {
            av.textContent = "";
            av.insertAdjacentHTML("beforeend", avatarImgHtml(p.avatar));
          } else if (img.getAttribute("src") !== p.avatar) {
            img.loading = "eager";
            img.decoding = "sync";
            img.setAttribute("src", p.avatar);
          }
        } else if (!av.classList.contains("add-avatar")) {
          av.classList.remove("has-photo");
          av.textContent = p.initials;
        }
      }
    });
    markPickerSelection(state.profileId);
    renderSummaries();
    return;
  }

  grid.innerHTML = PROFILES.map(p => `
    <div class="profile-tile ${p.id === state.profileId ? "current" : ""}" data-pick="${esc(p.id)}" role="button" tabindex="0">
      <div class="profile-avatar${p.avatar ? " has-photo" : ""}" style="background:${p.color}">${p.avatar ? avatarImgHtml(p.avatar) : esc(p.initials)}</div>
      <div class="profile-name">${esc(p.label)}</div>
      <div class="profile-tag">${esc(p.tag)}</div>
    </div>
  `).join("") + `
    <div class="profile-tile add-tile" data-add-traveler role="button" tabindex="0" aria-label="Add traveler">
      <div class="profile-avatar add-avatar">+</div>
      <div class="profile-name">Add traveler</div>
    </div>`;
  grid.querySelectorAll("[data-pick]").forEach(btn => {
    btn.addEventListener("click", e => {
      if (e.target.closest("[data-edit-traveler]")) return;
      closeTravelerForm();
      selectProfile(btn.dataset.pick, btn);
    });
  });
  grid.querySelectorAll("[data-edit-traveler]").forEach(b => {
    b.addEventListener("click", e => { e.stopPropagation(); openTravelerForm("edit", b.dataset.editTraveler, "picker"); });
  });
  grid.querySelector("[data-add-traveler]")?.addEventListener("click", () => openTravelerForm("add", null, "picker"));
  renderSummaries();
}

function renderPickerContact() {
  const box = document.getElementById("pickerContact");
  if (!box) return;
  const prof = getProfile(state.profileId);
  if (!prof) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  const savedMeta = state.contactSaved?.[prof.id];
  const hasSaved = Boolean(savedMeta?.any || state.myContact?.email || state.myContact?.whatsapp);
  const emailVal = state.myContact?.email || "";
  const waVal = state.myContact?.whatsapp || "";
  box.innerHTML = `
    <div class="picker-contact-head">
      <div class="picker-contact-title">Planning notifications · ${esc(prof.label)}</div>
      <span class="picker-contact-badge">${hasSaved ? "Saved" : "Optional"}</span>
    </div>
    <div class="picker-contact-sub">Add your email or WhatsApp so you can get planning updates later, once notifications are turned on. For now it is saved on this device only.</div>
    <form class="picker-contact-fields" id="contactForm">
      <div class="ios-group">
        <div class="ios-row">
          <label class="picker-contact-label">Email (optional)
            <input class="propose-input" type="email" name="email" maxlength="120" placeholder="you@example.com" value="${esc(emailVal)}" />
          </label>
        </div>
        <div class="ios-row">
          <label class="picker-contact-label">WhatsApp number (optional)
            <input class="propose-input" type="tel" name="whatsapp" maxlength="40" placeholder="+52 55 1234 5678" value="${esc(waVal)}" />
          </label>
        </div>
      </div>
      <div class="picker-contact-actions">
        <div style="display:flex;gap:8px">
          <button type="submit" class="propose-submit">Save contact</button>
          <button type="button" class="propose-cancel" id="contactDoneBtn">Done</button>
        </div>
        <span class="picker-contact-note">No messages sent yet</span>
      </div>
    </form>
  `;
  document.getElementById("contactForm")?.addEventListener("submit", e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    saveContact(String(fd.get("email") || "").trim(), String(fd.get("whatsapp") || "").trim());
  });
  document.getElementById("contactDoneBtn")?.addEventListener("click", hidePicker);
}

/** Mobile (<1024): calendar + date strip under Explore tabs.
 *  Desktop (≥1024): calendar in header actions, date strip folded beside utilities. */
function syncDatesChromePlacement() {
  const desktop = isDesktopLayout();
  const toggleBtn = document.getElementById("datesToggleBtn");
  const stripWrap = document.getElementById("dateStripWrap");
  const toggleMobile = document.getElementById("datesToggleMobileHost");
  const toggleDesktop = document.getElementById("datesToggleSlot");
  const stripMobile = document.getElementById("dateStripMobileHost");
  const stripDesktop = document.getElementById("dateStripDesktopHost");
  if (!toggleBtn || !stripWrap || !toggleMobile || !toggleDesktop || !stripMobile || !stripDesktop) return;

  const toggleHost = desktop ? toggleDesktop : toggleMobile;
  const stripHost = desktop ? stripDesktop : stripMobile;
  if (toggleBtn.parentElement !== toggleHost) toggleHost.appendChild(toggleBtn);
  if (stripWrap.parentElement !== stripHost) stripHost.appendChild(stripWrap);

  document.documentElement.dataset.datesChrome = desktop ? "desktop" : "mobile";
  toggleDesktop.setAttribute("aria-hidden", String(!desktop));
  toggleMobile.setAttribute("aria-hidden", String(desktop));
  stripDesktop.setAttribute("aria-hidden", String(!desktop));
  stripMobile.setAttribute("aria-hidden", String(desktop));
}

function syncDatesToggleBtn() {
  const btn = document.getElementById("datesToggleBtn");
  if (!btn) return;
  const explore = state.nav === "explore";
  const open = state.datesOpen !== false;
  const desktop = isDesktopLayout();
  btn.setAttribute("aria-pressed", String(open));
  btn.classList.toggle("has-date-filter", explore && hasActiveDateFilter());
  btn.title = open ? "Hide dates" : "Show dates";
  // Desktop: calendar stays in the header — hide icon off Explore but keep the slot.
  // Mobile: calendar lives inside Explore band (already hidden off Explore).
  btn.classList.toggle("is-off-explore", desktop && !explore);
  btn.tabIndex = explore ? 0 : -1;
  btn.setAttribute("aria-hidden", String(!explore));
  if (explore) btn.removeAttribute("aria-disabled");
  else btn.setAttribute("aria-disabled", "true");
  const deskSlot = document.getElementById("datesToggleSlot");
  if (deskSlot) deskSlot.setAttribute("aria-hidden", String(!(desktop && explore)));
}

/** Dates strip + calendar toggle: Explore-only; placement depends on viewport. */
function syncDatesChromeForNav({ animate = false } = {}) {
  const header = document.getElementById("planChrome");
  if (!header) return;
  syncDatesChromePlacement();
  const explore = state.nav === "explore";
  const primary = state.nav === "results" ? "votes" : state.nav;
  header.setAttribute("data-primary-nav", primary);
  if (!animate) header.classList.add("chrome-nav-sync");
  // Off Explore always collapse the strip; on Explore respect datesOpen.
  const showStrip = explore && state.datesOpen !== false &&
    !(liveDatesLocked() && LIVE_EXPLORE?.viewer?.role !== "captain");
  header.classList.toggle("dates-collapsed", !showStrip);
  syncDatesToggleBtn();
  if (typeof window.__syncPlanChromeMetrics === "function") window.__syncPlanChromeMetrics();
  if (!animate) {
    // Drop the no-transition flag after layout has been measured this frame.
    requestAnimationFrame(() => header.classList.remove("chrome-nav-sync"));
  }
}

function setDatesOpen(open, { persist = true } = {}) {
  state.datesOpen = !!open;
  syncDatesChromeForNav({ animate: state.nav === "explore" });
  if (persist) saveUiState();
}

function setExploreDates(key, { arrive = null, depart = null } = {}) {
  if (isMadridWeddingDemo()) {
    key = "25-1";
  } else if (live.enabled) {
    const w = key === "custom" ? { arrive, depart } : DATE_WINDOWS.find(d => d.key === key);
    return w ? chooseTripDates(w.arrive, w.depart) : false;
  }
  if (key === "custom") {
    const a = normalizeIsoDate(arrive);
    const b = normalizeIsoDate(depart);
    if (!a || !b) return false;
    state.customArrive = a <= b ? a : b;
    state.customDepart = a <= b ? b : a;
    state.dates = "custom";
  } else {
    state.dates = key || "all";
    // Keep last customArrive/customDepart so reopening More restores them.
  }
  renderDateStrip();
  renderAll();
  saveUiState();
  return true;
}

function clearExploreDateFilter() {
  state.dates = live.enabled ? "d0" : isMadridWeddingDemo() ? "25-1" : "all";
  if (typeof datePreviewRange !== "undefined") datePreviewRange = null;
  renderDateStrip();
  renderAll();
  saveUiState();
}

function isDateCaptain() {
  return live.enabled && LIVE_EXPLORE?.viewer?.role === "captain";
}

function isMadridWeddingDemo() {
  if (live.enabled || isBootingLiveTrip()) return false;
  if (window.__TRAVIS_LOCAL_DEMO) return true;
  try { return activeTripId() === MADRID_CANONICAL_TRIP_ID; } catch { return false; }
}

function liveDateSort(windows) {
  return windows.filter(d => d.key !== "all").slice().sort((a, b) =>
    String(a.arrive || "").localeCompare(String(b.arrive || "")) ||
    String(a.depart || "").localeCompare(String(b.depart || "")));
}

let pendingTripDates = null;
let queuedTripDates = null;
let dateUndoTimer = null;
let datePreviewRange = null;

function datePillHtml(d, info) {
  let active = state.dates === d.key || (live.enabled && state.dates === "anchor" && d.key === "d0");
  let preview = false;
  let pending = false;
  if (live.enabled) {
    active = d.key === "d0";
    pending = Boolean(pendingTripDates && pendingTripDates.depart === d.arrive && pendingTripDates.return === d.depart);
    preview = !isDateCaptain() && d.key !== "d0" && state.dates === d.key;
    if (pendingTripDates) {
      active = pending;
    }
  }
  const title = [preview ? "Preview" : "", info?.title, d.addedBy?.name ? "Added by " + d.addedBy.name : ""].filter(Boolean).join(" · ");
  return '<button class="date-chip ' + (active ? "active" : "") + (preview ? " date-chip-preview" : "") + (pending ? " date-chip-pending" : "") +
    '" data-dates="' + esc(d.key) + '" type="button" aria-pressed="' + (active || preview) + '"' +
    (pending ? ' aria-busy="true"' : "") +
    (title ? ' title="' + esc(title) + '"' : "") + '>' + esc(d.label) + (info?.label ? " · " + esc(info.label) : "") + "</button>";
}

function viewTripDate(key) {
  if (isMadridWeddingDemo()) {
    state.dates = "25-1";
  } else if (live.enabled) {
    if (!selectDateView(state, key, DATE_WINDOWS)) return false;
    if (key !== "custom") datePreviewRange = null;
  } else state.dates = key;
  renderDateStrip();
  renderAll();
  saveUiState();
  refreshChatDateCards();
  return true;
}

function clearDateUndoToast() {
  clearTimeout(dateUndoTimer);
  dateUndoTimer = null;
  document.getElementById("dateUndoToast")?.remove();
}

function showDateUndoToast(previous, result) {
  clearDateUndoToast();
  const toast = document.createElement("div");
  toast.id = "dateUndoToast";
  toast.className = "toast show date-undo-toast";
  toast.setAttribute("role", "status");
  toast.innerHTML = '<span>Dates changed ·</span><button type="button" data-date-undo>Undo</button>';
  document.body.appendChild(toast);
  const slug = live.slug;
  toast.querySelector("[data-date-undo]").addEventListener("click", async event => {
    const button = event.currentTarget;
    if (slug !== live.slug || workspaceLeft) {
      clearDateUndoToast();
      return;
    }
    button.disabled = true;
    clearTimeout(dateUndoTimer);
    const body = { action: "set", depart: previous.arrive, return: previous.depart };
    if (result.undoToken) body.undoToken = result.undoToken;
    const undone = await changeTripDates(body, { undo: true });
    if (undone) {
      clearDateUndoToast();
      showToast("Dates restored");
    } else {
      clearDateUndoToast();
    }
  });
  dateUndoTimer = setTimeout(clearDateUndoToast, 5000);
}

async function changeTripDates(body, { undo = false } = {}) {
  if (!live.enabled || !live.slug || !isDateCaptain()) return null;
  const system = liveDateSystem();
  if (liveDatesLocked() || (system?.mode === "strict" && !system.unlockedByCaptain)) {
    showToast("These dates are fixed. Unlock them first.");
    return null;
  }
  if (tripDateActionBusy) {
    if (!undo) {
      queuedTripDates = body;
      pendingTripDates = { depart: body.depart, return: body.return };
      renderDateStrip();
      refreshChatDateCards();
    }
    return null;
  }
  const base = DATE_WINDOWS.find(d => d.key === "d0");
  if (!base) return null;
  if (base.arrive === body.depart && base.depart === body.return) return null;
  const previous = { arrive: base.arrive, depart: base.depart };
  clearDateUndoToast();
  pendingTripDates = { depart: body.depart, return: body.return };
  renderDateStrip();
  refreshChatDateCards();
  let result = null;
  try {
    result = await runTripDateAction(body);
  } finally {
    if (!queuedTripDates) pendingTripDates = null;
  }
  if (result?.changed && !undo) showDateUndoToast(previous, result);
  if (queuedTripDates) {
    const next = queuedTripDates;
    queuedTripDates = null;
    pendingTripDates = null;
    const anchor = DATE_WINDOWS.find(d => d.key === "d0");
    if (result && anchor && !(anchor.arrive === next.depart && anchor.depart === next.return)) {
      void changeTripDates(next);
      return result;
    }
  }
  renderDateStrip();
  refreshChatDateCards();
  return result;
}

function chooseTripDates(arrive, depart) {
  const a = normalizeIsoDate(arrive), b = normalizeIsoDate(depart);
  if (!live.enabled || !a || !b || b <= a) return false;
  const base = DATE_WINDOWS.find(d => d.key === "d0");
  const system = liveDateSystem();
  const w = DATE_WINDOWS.find(d => d.key !== "all" && d.arrive === a && d.depart === b);
  if (isDateCaptain()) {
    if (base && base.arrive === a && base.depart === b && !tripDateActionBusy) {
      viewTripDate("d0");
      return true;
    }
    const body = { action: "set", depart: a, return: b };
    if (!tripDateOptionsContains(system, a, b)) body.custom = true;
    void changeTripDates(body);
    return true;
  }
  if (liveDatesLocked() || (system?.mode === "strict" && !system.unlockedByCaptain)) return false;
  if (w && w.key !== "custom") return viewTripDate(w.key);
  if (w?.key === "custom") {
    renderDateStrip();
    renderAll();
    return true;
  }
  datePreviewRange = { arrive: a, depart: b };
  addDatePreviewWindow();
  state.dates = "custom";
  state.customArrive = a;
  state.customDepart = b;
  renderDateStrip();
  renderAll();
  refreshChatDateCards();
  enterList(currentList(), 10);
  return true;
}

function tripDateOptionsContains(system, a, b) {
  return Boolean(system && [system.anchor, ...(system.candidates || []), ...(system.customPicks || [])]
    .some(p => p && p.depart === a && p.return === b));
}

function addDatePreviewWindow() {
  if (!datePreviewRange) return;
  const existing = DATE_WINDOWS.find(d => d.key !== "all" && d.arrive === datePreviewRange.arrive && d.depart === datePreviewRange.depart);
  if (existing) {
    if (state.dates === "custom") state.dates = existing.key;
    return;
  }
  const index = DATE_WINDOWS.findIndex(d => d.key === "custom");
  if (index >= 0) DATE_WINDOWS.splice(index, 1);
  const base = DATE_WINDOWS.find(d => d.key === "d0");
  const nights = nightsBetweenIso(datePreviewRange.arrive, datePreviewRange.depart);
  state.customArrive = datePreviewRange.arrive;
  state.customDepart = datePreviewRange.depart;
  DATE_WINDOWS.push({
    key: "custom",
    label: shortDateRange(datePreviewRange.arrive, datePreviewRange.depart) +
      (base && nights !== base.nights ? " · " + nights + (nights === 1 ? " night" : " nights") : ""),
    short: true,
    nights,
    arrive: datePreviewRange.arrive,
    depart: datePreviewRange.depart,
  });
}

function refreshChatDateCards() {
  document.querySelectorAll("[data-chat-dates]").forEach(el => {
    el.innerHTML = chatDatePillsHtml();
  });
}

function chatDatePillsHtml(savedOptions = []) {
  if (!live.enabled) return "";
  if (liveDatesLocked()) return "";
  const comparisons = liveDateComparisons();
  const ds = liveDateSort(DATE_WINDOWS);
  if (ds.length) {
    return ds.map(d => datePillHtml(d, comparisons.get(d.key)).replace("data-dates=", "data-chat-date=")).join("") +
      (liveDateSystem()?.mode === "strict" && !liveDateSystem()?.unlockedByCaptain ? "" :
        '<button class="date-chip date-chip-more" data-chat-date-more type="button">More</button>');
  }
  return savedOptions.map(o => '<span class="date-chip">' + esc(o.label || shortDateRange(o.depart, o.return)) + "</span>").join("");
}

function renderDateStrip() {
  const strip = document.getElementById("dateStrip");
  if (!strip) return;
  if (isMadridWeddingDemo()) {
    if (state.dates !== "25-1") state.dates = "25-1";
    const wedding = DATE_WINDOWS.find(d => d.key === "25-1");
    strip.innerHTML = wedding
      ? '<button class="date-chip active date-chip-locked" type="button" data-dates="25-1" aria-pressed="true" aria-disabled="true" title="Wedding dates are fixed" aria-label="' +
        esc(shortDateRange(wedding.arrive, wedding.depart) + ", wedding dates are fixed") + '">' +
        esc(shortDateRange(wedding.arrive, wedding.depart)) + '<span class="date-lock" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path></svg></span></button>'
      : "";
    syncDatesToggleBtn();
    syncDatesChromeForNav();
    return;
  }
  if (liveDatesLocked()) {
    const base = DATE_WINDOWS.find(d => d.key === "d0");
    strip.innerHTML = (base ? datePillHtml(base, null) : "") + (LIVE_EXPLORE?.viewer?.role === "captain"
      ? '<button class="date-chip date-chip-more" type="button" data-date-unlock>Unlock dates</button>'
      : "");
    strip.querySelector("[data-date-unlock]")?.addEventListener("click", () => runTripDateAction({ action: "unlock" }));
    syncDatesToggleBtn();
    syncDatesChromeForNav();
    return;
  }
  const custom = live.enabled ? null : customDateWindow();
  const comparisons = live.enabled ? liveDateComparisons() : new Map();
  const system = live.enabled ? liveDateSystem() : null;
  const strict = Boolean(system?.mode === "strict" && !system.unlockedByCaptain);
  const windows = live.enabled ? liveDateSort(DATE_WINDOWS) : DATE_WINDOWS.slice();
  if (live.enabled && pendingTripDates && !windows.some(d => d.arrive === pendingTripDates.depart && d.depart === pendingTripDates.return)) {
    const pending = { key: "pending", arrive: pendingTripDates.depart, depart: pendingTripDates.return, label: shortDateRange(pendingTripDates.depart, pendingTripDates.return) };
    windows.push(pending);
    windows.sort((a, b) => String(a.arrive || "").localeCompare(String(b.arrive || "")));
  }
  const chips = windows.filter(d => !live.enabled || d.key !== "all").map(d => {
    const info = comparisons.get(d.key);
    if (live.enabled) return datePillHtml(d, info);
    const active = state.dates === d.key;
    return `
    <button class="date-chip ${active ? "active" : ""}" data-dates="${esc(d.key)}" type="button" aria-pressed="${active}"${info?.title ? ` title="${esc(info.title)}"` : ""}>${esc(d.label)}${info?.label ? " · " + esc(info.label) : ""}</button>
  `;
  });
  // Active custom range sits ahead of More so users can reselect / see it clearly.
  if (custom) {
    chips.push(`
      <button class="date-chip ${state.dates === "custom" ? "active" : ""}" data-dates="custom" type="button" aria-pressed="${state.dates === "custom"}" title="Custom dates">${esc(custom.label)}</button>
    `);
  }
  // Inline More pill scrolls with the chips (never pinned beside the calendar toggle).
  chips.push('<button class="date-chip date-chip-more" id="datesMoreBtn" data-dates-more type="button" aria-label="Pick custom dates" title="Custom dates">More</button>');
  if (strict) chips.pop();
  if (live.enabled && strict && LIVE_EXPLORE?.viewer?.role === "captain") {
    chips.push('<button class="date-chip date-chip-action" type="button" data-date-unlock>Unlock dates</button>');
  }
  strip.innerHTML = chips.join("");
  strip.setAttribute("aria-busy", pendingTripDates ? "true" : "false");
  strip.querySelector("[data-date-unlock]")?.addEventListener("click", () => runTripDateAction({ action: "unlock" }));
  strip.querySelectorAll("[data-dates]").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.dates;
      if (live.enabled) {
        const w = DATE_WINDOWS.find(d => d.key === key && d.key !== "all");
        if (w) chooseTripDates(w.arrive, w.depart);
        return;
      }
      if (state.dates === key) return;
      if (key === "custom") {
        if (!customDateWindow()) {
          openExploreDateRangePicker();
          return;
        }
        state.dates = "custom";
      } else {
        state.dates = key;
      }
      renderDateStrip();
      renderAll();
      saveUiState();
      btn.scrollIntoView({ inline: "nearest", block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
      enterList(currentList(), 10);
    });
  });
  strip.querySelector("[data-dates-more]")?.addEventListener("click", () => {
    if (state.nav !== "explore") return;
    if (state.datesOpen === false) setDatesOpen(true);
    openExploreDateRangePicker();
  });
  syncDatesToggleBtn();
}

const XCAL_MIN = "2027-04-01";
const XCAL_MAX = "2027-07-31";
const XCAL_DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const XCAL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function isoFromParts(y, m, d) {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

let tripDateActionBusy = false;
async function runTripDateAction(body) {
  if (!live.enabled || !live.slug || tripDateActionBusy) return null;
  if (!LIVE_EXPLORE?.viewer) {
    showToast("Join this trip to change dates");
    return null;
  }
  tripDateActionBusy = true;
  const slug = live.slug;
  const buttons = [...document.querySelectorAll("[data-date-unlock], [data-date-vote]")];
  buttons.forEach(b => { b.disabled = true; });
  const wasPreview = pendingTripDates || body.action === "set";
  try {
    const res = await fetch(liveApi("dates"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) throw new Error(json?.error || "Could not update dates");
    if (workspaceLeft || slug !== live.slug) return null;
    if (body.action === "set" || body.action === "unlock" || json.applied) {
      state.dates = "d0";
      datePreviewRange = null;
    }
    let hydrated = await hydrateLiveExplore();
    if (workspaceLeft || slug !== live.slug) return null;
    const applied = () => body.action !== "set" ||
      (normalizeIsoDate(LIVE_EXPLORE?.trip?.startDate) === body.depart && normalizeIsoDate(LIVE_EXPLORE?.trip?.endDate) === body.return);
    if (!hydrated || !applied()) hydrated = await hydrateLiveExplore();
    if (workspaceLeft || slug !== live.slug) return null;
    if (body.action === "set" || body.action === "unlock" || json.applied) {
      state.dates = "d0";
      datePreviewRange = null;
    }
    if (wasPreview && !queuedTripDates) pendingTripDates = null;
    renderDateStrip();
    renderAll();
    try { refreshMapData(false); } catch { /* map not mounted */ }
    refreshChatDateCards();
    saveUiState();
    if (body.action === "set" && !applied()) {
      showToast("Dates saved. Reload to see the updated trip.");
    }
    return json;
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not update dates");
    return null;
  } finally {
    tripDateActionBusy = false;
    buttons.filter(b => b.isConnected).forEach(b => { b.disabled = false; });
  }
}

function calendarPriceData() {
  const prices = {};
  let currency = "USD";
  if (live.enabled) {
    const system = liveDateSystem();
    const nights = system?.anchor?.nights || liveDefaultNights();
    const cached = (Array.isArray(LIVE_EXPLORE?.dateMatrix) ? LIVE_EXPLORE.dateMatrix : [])
      .filter(r => r?.depart && r?.return && nightsBetweenIso(r.depart, r.return) === nights)
      .filter(r => !DATE_WINDOWS.some(w => w.arrive === r.depart && w.depart === r.return))
      .map(r => ({ key: "cached-" + r.depart, arrive: r.depart, depart: r.return, nights }));
    const data = liveDatePriceData(cached);
    currency = data.target;
    const all = [...DATE_WINDOWS, ...cached].filter(w => w.key !== "all");
    const sameLength = all.filter(w => w.nights === nights);
    // Use one basis across the calendar so a flight-only day is never shown as cheaper than a whole trip.
    const coverage = k => sameLength.filter(w => Number(data.values.get(w.key)?.[k]) > 0).length;
    const basis = ["trip", "flight", "stay"].reduce((best, k) => coverage(k) > coverage(best) ? k : best, "trip");
    if (basis) {
      const people = liveDateTravelers();
      for (const w of sameLength) {
        const v = data.values.get(w.key)?.[basis];
        if (v > 0 && people > 0) prices[w.arrive] = v / people;
      }
    }
  } else {
    for (const w of DATE_WINDOWS) {
      if (w.key === "all" || !w.arrive || w.nights !== 7) continue;
      const p = (FLIGHTS || []).filter(f => f.dateKey === w.key).map(f => Number(f.ppUsd)).filter(n => n > 0);
      if (p.length) prices[w.arrive] = Math.min(...p);
    }
  }
  const nums = Object.values(prices);
  return { prices, currency, min: nums.length ? Math.min(...nums) : null, max: nums.length ? Math.max(...nums) : null };
}

function calendarDayHtml(iso, d, context, selectedStart, selectedEnd) {
  const info = calendarDayState(iso, context);
  const dots =
    (info.anchor ? '<i class="xcal-dot xcal-dot-anchor"></i>' : "") +
    (info.events.length ? '<i class="xcal-dot xcal-dot-event"></i>' : "");
  const label = [iso, info.anchor ? "Trip dates" : "", ...info.events,
    info.price != null ? plainDateMoney(info.price, context.currency || "USD") + " per person" : ""].filter(Boolean).join(", ");
  const heatColor = info.heat
    ? "color-mix(in srgb, #F59E42 " + Math.round(info.mix * 100) + "%, #19C76B)"
    : "";
  const cls = [
    "xcal-day", "xcal-heat-day",
    info.inWindow ? "xcal-window" : "",
    info.heat ? "xcal-priced" : "",
    selectedStart === iso ? "xcal-selected" : "",
    selectedStart && selectedEnd && iso > selectedStart && iso <= selectedEnd ? "xcal-stay-day" : "",
  ].filter(Boolean).join(" ");
  return '<button type="button" class="' + cls + '" data-xcal-day="' + iso + '" ' +
    (info.disabled ? "disabled " : "") +
    (heatColor ? 'style="--xcal-heat:' + heatColor + '" ' : "") +
    'aria-label="' + esc(label) + '" title="' + esc(label) + '"><span>' + d + '</span>' +
    (dots ? '<span class="xcal-dots">' + dots + "</span>" : "") + "</button>";
}

function calendarContext() {
  const data = calendarPriceData();
  const today = todayISODate();
  if (!live.enabled) {
    const base = DATE_WINDOWS.find(w => w.key === "25-1");
    const starts = DATE_WINDOWS.filter(w => w.arrive).map(w => w.arrive).sort();
    return {
      ...data, today, floor: today,
      anchor: base ? { depart: base.arrive, return: base.depart } : null,
      window: starts.length ? { start: starts[0], end: starts[starts.length - 1] } : null,
      events: (WEDDING_EVENTS || []).map(e => ({ date: e.date, title: e.title })),
    };
  }
  const system = liveDateSystem();
  const base = DATE_WINDOWS.find(w => w.key === "d0");
  const starts = DATE_WINDOWS.filter(w => w.arrive && w.key !== "all").map(w => w.arrive).sort();
  return {
    ...data, today,
    floor: system?.floor && system.floor > today ? system.floor : today,
    anchor: system?.anchor || (base ? { depart: base.arrive, return: base.depart } : null),
    window: system?.window || (starts.length ? { start: starts[0], end: starts[starts.length - 1] } : null),
    events: LIVE_EXPLORE?.dateView?.events || [],
  };
}

function openLiveDateHeatmap() {
  const content = document.getElementById("sheetContent");
  if (!content || liveDatesLocked()) return;
  const base = DATE_WINDOWS.find(w => w.key === "d0");
  if (!base) return;
  const system = liveDateSystem();
  if (system?.mode === "strict" && !system.unlockedByCaptain) return;
  content.classList.remove("pick-sheet");
  document.getElementById("sheetBackdrop")?.classList.remove("pick-open");
  destroyPickModalMap();
  pickSheetState = null;
  openSheetStayId = null;

  let draft = null;
  const current = DATE_WINDOWS.find(w => w.key === state.dates && w.arrive) || base;
  let viewYm = current.arrive.slice(0, 7);
  const nights = Number(system?.anchor?.nights || base.nights);
  const fixedLength = Array.isArray(LIVE_EXPLORE?.trip?.metadata?.plan?.cityItinerary) &&
    LIVE_EXPLORE.trip.metadata.plan.cityItinerary.length >= 2;
  const finish = (start, end) => {
    closeSheet();
    chooseTripDates(start, end);
  };
  const render = () => {
    const context = calendarContext();
    const [y, m] = viewYm.split("-").map(Number);
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const count = new Date(Date.UTC(y, m - 1 + 1, 0)).getUTCDate();
    const canPrev = shiftMonth(viewYm, -1) >= context.today.slice(0, 7);
    const shownStart = draft || current.arrive;
    const shownEnd = draft ? null : current.depart;
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<span class="xcal-day out-month" aria-hidden="true"></span>');
    for (let d = 1; d <= count; d++) cells.push(calendarDayHtml(isoFromParts(y, m, d), d, context, shownStart, shownEnd));
    const monthEvents = context.events.filter((e, i, all) => String(e.date).slice(0, 7) === viewYm &&
      all.findIndex(o => o.date === e.date && String(o.title).toLowerCase() === String(e.title).toLowerCase()) === i);
    const legendAnchor = context.anchor && (context.anchor.depart.slice(0, 7) === viewYm || context.anchor.return.slice(0, 7) === viewYm);
    content.innerHTML =
      '<div class="sheet-grab"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">Dates</div></div>' +
      '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + '</button></div>' +
      '<div class="xcal-nav"><button type="button" class="xcal-nav-btn" data-xcal-prev aria-label="Previous month" ' + (canPrev ? "" : "disabled") + '>‹</button>' +
      '<div class="xcal-month">' + XCAL_MONTHS[m - 1] + ' ' + y + '</div>' +
      '<button type="button" class="xcal-nav-btn" data-xcal-next aria-label="Next month">›</button></div>' +
      '<div class="xcal-dow">' + XCAL_DOW.map(d => '<span>' + d + '</span>').join("") + '</div>' +
      '<div class="xcal-grid">' + cells.join("") + '</div>' +
      (monthEvents.length || legendAnchor ? '<div class="xcal-legend">' +
        (legendAnchor ? '<span><i class="xcal-dot xcal-dot-anchor"></i>' + esc(shortDateRange(context.anchor.depart, context.anchor.return)) + '</span>' : "") +
        monthEvents.map(e => '<span><i class="xcal-dot xcal-dot-event"></i>' + esc(e.title) + '</span>').join("") + '</div>' : "") +
      '<div class="xcal-summary" data-xcal-summary>' + esc(fixedLength
        ? nights + (nights === 1 ? " night" : " nights")
        : draft ? shortIso(draft) + " → …" : shortDateRange(current.arrive, current.depart)) + '</div>';

    content.querySelector("[data-xcal-prev]")?.addEventListener("click", () => {
      if (canPrev) { viewYm = shiftMonth(viewYm, -1); render(); }
    });
    content.querySelector("[data-xcal-next]")?.addEventListener("click", () => {
      viewYm = shiftMonth(viewYm, 1); render();
    });
    content.querySelectorAll("[data-xcal-day]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const day = btn.dataset.xcalDay;
        if (fixedLength) {
          finish(day, liveDateShift(day, nights));
        } else if (!draft || day < draft) {
          draft = day;
          render();
        } else if (day > draft) {
          finish(draft, day);
        }
      });
      btn.addEventListener("mouseenter", () => {
        const day = btn.dataset.xcalDay;
        const start = draft || (fixedLength ? day : null);
        const end = draft ? day : fixedLength ? liveDateShift(day, nights) : null;
        content.querySelectorAll("[data-xcal-day]").forEach(cell => {
          const d = cell.dataset.xcalDay;
          cell.classList.toggle("xcal-preview-day", Boolean(start && end && end > start && d >= start && d <= end));
        });
      });
    });
    content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  };
  render();
  showSheet();
}

function renderDateProposals() {
  const strip = document.getElementById("partStrip");
  if (!strip) return;
  let box = document.getElementById("dateProposals");
  const proposals = live.enabled && !liveDatesLocked() ? LIVE_EXPLORE?.dateView?.proposals || [] : [];
  if (!proposals.length) {
    box?.remove();
    return;
  }
  if (!box) {
    box = document.createElement("div");
    box.id = "dateProposals";
    strip.insertAdjacentElement("afterend", box);
  }
  const viewer = LIVE_EXPLORE?.viewer;
  box.innerHTML = proposals.map(p =>
    '<div class="date-proposal" data-date-proposal="' + esc(p.id) + '"><div><strong>' + esc(shortDateRange(p.depart, p.return)) + '</strong>' +
    '<span>' + esc((p.proposedBy?.name ? p.proposedBy.name + " · " : "") + p.upvotes + "/" + p.totalMembers + " yes") + '</span></div>' +
    (viewer ? '<div class="date-proposal-actions">' +
      '<button type="button" class="date-chip" aria-pressed="' + (p.myVote === "yes") + '" data-date-vote="yes" data-proposal="' + esc(p.id) + '">Yes</button>' +
      '<button type="button" class="date-chip" aria-pressed="' + (p.myVote === "no") + '" data-date-vote="no" data-proposal="' + esc(p.id) + '">No</button>' +
      (viewer.role === "captain" ? '<button type="button" class="date-chip" data-date-accept="' + esc(p.id) + '">Use these dates</button>' : "") +
      '</div>' : "") + '</div>'
  ).join("");
  box.querySelectorAll("[data-date-vote]").forEach(b => b.addEventListener("click", () =>
    runTripDateAction({ action: "vote", proposalId: b.dataset.proposal, value: b.dataset.dateVote })));
  box.querySelectorAll("[data-date-accept]").forEach(b => b.addEventListener("click", () => {
    const p = proposals.find(x => x.id === b.dataset.dateAccept);
    if (p) chooseTripDates(p.depart, p.return);
  }));
}

document.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target : null;
  const pick = target?.closest("[data-chat-date]");
  if (pick) {
    event.preventDefault();
    event.stopPropagation();
    const key = pick.getAttribute("data-chat-date");
    const w = DATE_WINDOWS.find(d => d.key === key && d.key !== "all");
    if (w) chooseTripDates(w.arrive, w.depart);
    return;
  }
  if (target?.closest("[data-chat-date-more]")) {
    event.preventDefault();
    event.stopPropagation();
    openExploreDateRangePicker();
  }
});

function openExploreDateRangePicker() {
  if (isMadridWeddingDemo()) return;
  if (live.enabled) {
    openLiveDateHeatmap();
    return;
  }
  const content = document.getElementById("sheetContent");
  if (!content) return;
  content.classList.remove("pick-sheet");
  document.getElementById("sheetBackdrop")?.classList.remove("pick-open");
  destroyPickModalMap();
  pickSheetState = null;
  openSheetStayId = null;

  const existing = customDateWindow();
  let viewYm = (existing?.arrive || state.customArrive || (live.enabled ? LIVE_EXPLORE?.trip?.startDate || todayISODate() : "2027-05-01")).slice(0, 7);
  let draftStart = existing?.arrive || null;
  let draftEnd = existing?.depart || null;

  const renderPicker = () => {
    const [y, m] = viewYm.split("-").map(Number);
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const prevYm = shiftMonth(viewYm, -1);
    const nextYm = shiftMonth(viewYm, 1);
    const canPrev = prevYm + "-01" >= XCAL_MIN.slice(0, 7) + "-01";
    const canNext = nextYm + "-01" <= XCAL_MAX.slice(0, 7) + "-01";

    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<button type="button" class="xcal-day out-month" tabindex="-1" disabled></button>');
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = isoFromParts(y, m, d);
      const disabled = iso < XCAL_MIN || iso > XCAL_MAX;
      const isStart = draftStart && iso === draftStart;
      const isEnd = draftEnd && iso === draftEnd;
      let inRange = false;
      if (draftStart && draftEnd) {
        const a = draftStart <= draftEnd ? draftStart : draftEnd;
        const b = draftStart <= draftEnd ? draftEnd : draftStart;
        inRange = iso > a && iso < b;
      }
      const cls = [
        "xcal-day",
        isStart ? "range-start" : "",
        isEnd ? "range-end" : "",
        inRange ? "in-range" : "",
      ].filter(Boolean).join(" ");
      cells.push(
        `<button type="button" class="${cls}" data-xcal-day="${iso}" ${disabled ? "disabled" : ""} aria-label="${iso}">${d}</button>`
      );
    }

    let summary = "Tap a start date, then an end date";
    let summaryEmpty = true;
    if (draftStart && draftEnd) {
      const a = draftStart <= draftEnd ? draftStart : draftEnd;
      const b = draftStart <= draftEnd ? draftEnd : draftStart;
      const nights = nightsBetweenIso(a, b);
      summary = formatRangeChipLabel(a, b, nights);
      summaryEmpty = false;
    } else if (draftStart) {
      summary = `${Number(draftStart.slice(8, 10))} ${monthLabel(draftStart)} · pick end date`;
      summaryEmpty = false;
    }

    content.innerHTML =
      '<div class="sheet-grab"></div>' +
      '<div class="sheet-head"><div><div class="sheet-title">Custom dates</div>' +
        '<div class="sheet-sub">Pick any arrive and depart for this trip.</div></div>' +
        '<button class="sheet-close" type="button" data-close-sheet aria-label="Close">' + ICON.x + "</button></div>" +
      '<div class="xcal-nav">' +
        `<button type="button" class="xcal-nav-btn" data-xcal-prev aria-label="Previous month" ${canPrev ? "" : "disabled"}>‹</button>` +
        `<div class="xcal-month">${XCAL_MONTHS[m - 1]} ${y}</div>` +
        `<button type="button" class="xcal-nav-btn" data-xcal-next aria-label="Next month" ${canNext ? "" : "disabled"}>›</button>` +
      "</div>" +
      `<div class="xcal-dow">${XCAL_DOW.map(d => `<span>${d}</span>`).join("")}</div>` +
      `<div class="xcal-grid">${cells.join("")}</div>` +
      `<div class="xcal-summary${summaryEmpty ? " is-empty" : ""}" data-xcal-summary>${esc(summary)}</div>` +
      '<div class="xcal-actions">' +
        '<button type="button" class="propose-cancel" data-xcal-clear>Clear</button>' +
        `<button type="button" class="propose-submit" data-xcal-apply ${draftStart && draftEnd ? "" : "disabled"}>Apply</button>` +
      "</div>";

    const demoCalendar = calendarContext();
    content.querySelectorAll("[data-xcal-day]").forEach(btn => {
      const iso = btn.dataset.xcalDay;
      const info = calendarDayState(iso, demoCalendar);
      btn.classList.add("xcal-heat-day");
      if (info.inWindow) btn.classList.add("xcal-window");
      if (info.heat) {
        btn.classList.add("xcal-priced");
        btn.style.setProperty("--xcal-heat", "color-mix(in srgb, #F59E42 " + Math.round(info.mix * 100) + "%, #19C76B)");
      }
      const dots = (info.anchor ? '<i class="xcal-dot xcal-dot-anchor"></i>' : "") +
        (info.events.length ? '<i class="xcal-dot xcal-dot-event"></i>' : "");
      if (dots) btn.insertAdjacentHTML("beforeend", '<span class="xcal-dots">' + dots + '</span>');
      if (info.events.length) {
        btn.title = [iso, ...info.events].join(", ");
        btn.setAttribute("aria-label", btn.title);
      }
      if (info.disabled) btn.disabled = true;
    });
    content.querySelector("[data-xcal-prev]")?.addEventListener("click", () => {
      if (!canPrev) return;
      viewYm = prevYm;
      renderPicker();
    });
    content.querySelector("[data-xcal-next]")?.addEventListener("click", () => {
      if (!canNext) return;
      viewYm = nextYm;
      renderPicker();
    });
    content.querySelectorAll("[data-xcal-day]").forEach(btn => {
      btn.addEventListener("click", () => {
        const iso = btn.dataset.xcalDay;
        if (!iso) return;
        if (!draftStart || (draftStart && draftEnd)) {
          draftStart = iso;
          draftEnd = null;
        } else if (iso < draftStart) {
          draftEnd = draftStart;
          draftStart = iso;
        } else if (iso === draftStart) {
          draftEnd = iso;
        } else {
          draftEnd = iso;
        }
        renderPicker();
      });
    });
    content.querySelector("[data-xcal-clear]")?.addEventListener("click", () => {
      draftStart = null;
      draftEnd = null;
      state.customArrive = null;
      state.customDepart = null;
      if (state.dates === "custom") state.dates = "all";
      renderDateStrip();
      renderAll();
      saveUiState();
      closeSheet();
    });
    content.querySelector("[data-xcal-apply]")?.addEventListener("click", () => {
      if (!draftStart || !draftEnd) return;
      if (setExploreDates("custom", { arrive: draftStart, depart: draftEnd })) {
        setDatesOpen(true);
        closeSheet();
        const customBtn = document.querySelector('#dateStrip [data-dates="custom"]');
        customBtn?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
      }
    });
    content.querySelectorAll("[data-close-sheet]").forEach(b => b.addEventListener("click", closeSheet));
  };

  renderPicker();
  showSheet();
}

function syncPlanChromePin() {
  const explore = state.nav === "explore";
  // Explore is the only primary tab that needs sub-tabs + filter bands in sticky chrome.
  // Plan / Votes / Tab keep a clean top app bar so content starts ~12–16px below it
  // (no dead blank gap from leftover pin rows).
  document.getElementById("exploreTabsBand")?.classList.toggle("hidden", !explore);
  document.getElementById("planTabsBand")?.classList.add("hidden");
  document.getElementById("pinFiltersFlights")?.classList.toggle("hidden", !(explore && state.exploreTab === "flights"));
  document.getElementById("pinFiltersStays")?.classList.toggle("hidden", !(explore && state.exploreTab === "stays"));
  document.getElementById("pinFiltersActivities")?.classList.toggle("hidden", !(explore && state.exploreTab === "activities"));
  document.getElementById("actFoodSubFilters")?.classList.toggle("hidden", !(explore && state.exploreTab === "activities" && state.actSection === "food"));
  document.getElementById("pinFiltersVotes")?.classList.add("hidden");
  document.getElementById("pinTabsSlot")?.classList.toggle("hidden", !explore);
  document.getElementById("pinTabsRow")?.classList.toggle("hidden", !explore);
  syncDatesChromeForNav({ animate: false });
}

function currentList() {
  if (state.nav === "explore") {
    return document.getElementById({
      flights: "flightsList",
      stays: "staysGrid",
      activities: "exploreActList",
    }[state.exploreTab]);
  }
  return document.getElementById({ results: "rankList", plan: "plan-" + state.planTab, tab: "tabExpenseList" }[state.nav]);
}

function enterList(el, dy = 14, dx = 0) {
  if (!M || !el) return;
  const kids = [...el.children].slice(0, 8);
  if (!kids.length) return;
  anim(kids, { opacity: [0, 1], y: [dy, 0], x: [dx, 0] }, { duration: 0.38, ease: [0.22, 1, 0.36, 1], delay: M.stagger ? M.stagger(0.035) : 0 });
}

function syncExplorePanels() {
  document.querySelectorAll("#exploreTabs .explore-tab").forEach(b => {
    const on = b.dataset.explore === state.exploreTab;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  EXPLORE_TABS.forEach(tab => {
    document.getElementById("explore-" + tab)?.classList.toggle("hidden", tab !== state.exploreTab);
  });
}

function resetChromeForTabSwitch() {
  // Same-frame: reveal top chrome, jump scroll to 0, then measure pad (no rAF wait).
  if (typeof window.__setPlanChromeHidden === "function") window.__setPlanChromeHidden(false);
  window.scrollTo({ top: 0, behavior: "auto" });
  if (typeof window.__syncPlanChromeMetrics === "function") window.__syncPlanChromeMetrics();
}

function setExploreTab(tab, { scroll = true, actSection, historyMode = "push" } = {}) {
  // Legacy deep links / home jumps: Food now lives under Activities.
  if (tab === "food") {
    tab = "activities";
    if (actSection == null) actSection = "food";
  }
  if (!EXPLORE_TABS.includes(tab)) tab = "flights";
  const navChanged = state.nav !== "explore";
  const changed = tab !== state.exploreTab || navChanged;
  state.exploreTab = tab;
  if (actSection != null && ACTIVITY_SECTIONS.includes(actSection)) state.actSection = actSection;
  if (state.nav !== "explore") state.nav = "explore";
  syncExplorePanels();
  syncPlanChromePin();
  document.querySelectorAll("[data-nav]").forEach(b => b.classList.toggle("active", b.dataset.nav === "explore"));
  document.getElementById("view-explore")?.classList.remove("hidden");
  [...VIEWS].forEach(v => {
    if (v === "explore") return;
    document.getElementById("view-" + v)?.classList.add("hidden");
  });
  if (scroll) resetChromeForTabSwitch();
  else if (typeof window.__syncPlanChromeMetrics === "function") window.__syncPlanChromeMetrics();
  renderAll();
  if (changed) enterList(currentList(), 10, 0);
  if (changed && historyMode !== "none") pushTripViewHistory(historyMode);
}

function setActSection(section, { scroll = false } = {}) {
  if (!ACTIVITY_SECTIONS.includes(section)) section = "all";
  const changed = section !== state.actSection;
  state.actSection = section;
  if (state.exploreTab !== "activities") {
    setExploreTab("activities", { scroll, actSection: section });
    return;
  }
  syncPlanChromePin();
  renderExploreActivities();
  if (changed && scroll) enterList(currentList(), 10, 0);
}

function setNav(nav, dir = 0, { historyMode = "push" } = {}) {
  if (nav === "flights" || nav === "stays" || nav === "food" || nav === "activities") {
    setExploreTab(nav, { historyMode });
    return;
  }
  if (!VIEWS.includes(nav)) nav = "home";
  const changed = nav !== state.nav;
  if (changed && state.nav !== "home") homeReturnNav = state.nav;
  state.nav = nav;
  document.querySelectorAll("[data-nav]").forEach(b => b.classList.toggle("active", b.dataset.nav === nav));
  [...VIEWS].forEach(v => { const el = document.getElementById("view-" + v); if (el) el.classList.toggle("hidden", v !== nav); });
  if (nav === "explore") syncExplorePanels();
  syncPlanChromePin();
  syncBrandHomeActive(nav === "home");
  if (changed) resetChromeForTabSwitch();
  else if (typeof window.__syncPlanChromeMetrics === "function") window.__syncPlanChromeMetrics();
  renderAll();
  if (nav === "home") refreshVotesQuietly();
  else if (homeCountdownTimer) { clearInterval(homeCountdownTimer); homeCountdownTimer = null; }
  if (changed) {
    const view = document.getElementById("view-" + nav);
    if (M) anim(view, { opacity: [0, 1], x: [dir * 28, 0] }, { duration: 0.32, ease: [0.22, 1, 0.36, 1] });
    enterList(currentList(), dir ? 0 : 12, 0);
  }
  if (changed) requestAnimationFrame(() => warmVisiblePlanImages());
  if (changed && historyMode !== "none") pushTripViewHistory(historyMode);
}

function syncBrandHomeActive(on) {
  const brand = document.getElementById("brandHome");
  const btn = document.getElementById("brandHomeBtn");
  brand?.classList.toggle("is-home", on);
  if (btn) {
    btn.classList.toggle("is-home", on);
    btn.setAttribute("aria-pressed", String(!!on));
  }
}

/** Mobile header Travis: open Summary, or toggle back to the previous tab. */
function toggleHomeFromBrand() {
  if (state.nav === "home") {
    const back = VIEWS.includes(homeReturnNav) && homeReturnNav !== "home" ? homeReturnNav : "explore";
    setNav(back);
    return;
  }
  homeReturnNav = state.nav;
  setNav("home");
}

function wireVotes(root, attr) {
  root.querySelectorAll("[data-stop-prop]").forEach(el => el.addEventListener("click", e => e.stopPropagation()));
  root.querySelectorAll(`[${attr}]`).forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const [id, v] = btn.getAttribute(attr).split(":");
      castVote(id, v);
    });
  });
}
function renderPackagesInner() { /* Packages removed */ return ""; }


const AIRLINE_LOGOS = [
  ["wizz air malta", "W4"], ["wizz air link", "W4"], ["wizz air", "W6"],
  ["air europa", "UX"], ["el al", "LY"], ["iberia", "IB"], ["ryanair", "FR"],
  ["ita airways", "AZ"], ["sky express", "GQ"], ["aegean", "A3"],
  ["lufthansa", "LH"], ["tarom", "RO"],
  ["avianca", "AV"], ["latam", "LA"],
];
function airlineLogoCodes(name) {
  return String(name || "").split("+").map(part => {
    const n = part.trim().toLowerCase();
    const hit = AIRLINE_LOGOS.find(([k]) => n.includes(k));
    return hit ? hit[1] : null;
  }).filter((c, i, arr) => c && arr.indexOf(c) === i);
}
function airlineLogos(name) {
  const codes = airlineLogoCodes(name);
  if (!codes.length) return '<span class="f-logo f-logo-fallback" aria-hidden="true">✈</span>';
  return `<span class="f-logos" aria-hidden="true">${codes.map(c => `<img class="f-logo" src="/plan/airlines/${c}.png" alt="" width="32" height="32" loading="lazy">`).join("")}</span>`;
}

function syncFlightFilterButtons(votedCnt) {
  const mv = document.getElementById("fltMostVotedBtn");
  const vo = document.getElementById("fltVotedOnlyBtn");
  const sel = document.getElementById("fltSort");
  if (mv) {
    const on = state.fltSort === "votes-desc";
    mv.classList.toggle("active", on);
    mv.setAttribute("aria-pressed", String(on));
  }
  if (vo) {
    vo.classList.toggle("active", state.fltVotedOnly);
    vo.setAttribute("aria-pressed", String(state.fltVotedOnly));
    vo.innerHTML = "Voted" + (votedCnt ? `<span class="pill-cnt">· ${votedCnt}</span>` : "");
  }
  if (sel && sel.value !== state.fltSort) sel.value = state.fltSort;
}

function filterFlightsByDates(list) {
  if (state.dates === "all") return { list, flexible: false };
  if (live.enabled && state.dates === "custom") {
    const w = DATE_WINDOWS.find(d => d.key === "custom");
    return { list: w ? list.filter(x => liveFlightMatchesWindow(x.f, w)) : [], flexible: false };
  }
  if (state.dates !== "custom") {
    const targetKey = state.dates === "anchor" ? "d0" : state.dates;
    if (live.enabled) {
      const w = DATE_WINDOWS.find(d => d.key === targetKey);
      return { list: list.filter(x => liveFlightMatchesWindow(x.f, w)), flexible: false };
    }
    const matched = list.filter(x => x.f.dateKey === targetKey);
    if (matched.length || !live.enabled) return { list: matched, flexible: false };
    return { list, flexible: true };
  }
  const custom = customDateWindow();
  if (!custom) return { list, flexible: false };

  const scored = list.map(x => {
    const w = DATE_WINDOWS.find(d => d.key === x.f.dateKey);
    return { ...x, _score: scoreWindowOverlap(w, custom.arrive, custom.depart) };
  }).filter(x => x._score >= 0);

  const exact = scored.filter(x => x._score >= 1000);
  if (exact.length) return { list: exact.map(({ _score, ...rest }) => rest), flexible: false };

  const overlapping = scored.filter(x => x._score >= 200).sort((a, b) => b._score - a._score);
  if (overlapping.length) {
    return { list: overlapping.map(({ _score, ...rest }) => rest), flexible: true };
  }

  const closest = scored.sort((a, b) => b._score - a._score).slice(0, 8);
  if (closest.length) {
    return { list: closest.map(({ _score, ...rest }) => rest), flexible: true };
  }
  return { list: [], flexible: false };
}

let flightRecoveryTrip = "";
let flightRecoveryBusy = false;
let flightRecoveryAttempted = false;
let flightRecoveryError = "";
let flightRecoveryDraft = "";
let flightRecoveryNeedsOrigin = false;

function flightRecoveryState() {
  const trip = LIVE_EXPLORE?.trip;
  const key = String(trip?.id || trip?.slug || "");
  if (flightRecoveryTrip !== key) {
    flightRecoveryTrip = key;
    flightRecoveryBusy = false;
    flightRecoveryAttempted = false;
    flightRecoveryError = "";
    flightRecoveryDraft = "";
    flightRecoveryNeedsOrigin = false;
  }
  return trip || null;
}

function flightDepartureMissing(meta) {
  const plan = meta?.plan;
  if (!plan?.origin || !plan?.destination) return false;
  if (meta.flightSearchStatus?.message === "Choose a departure city to see flights.") return true;
  const multi = plan.flightType === "multi_city" || plan.flightType === "open_jaw";
  const norm = v => String(v || "").split(",")[0].trim().toLowerCase();
  if (multi && plan.cityStops?.[0]?.city) return norm(plan.origin.raw || plan.origin.label) === norm(plan.cityStops[0].city);
  const a = plan.origin.duffel?.iataCode, b = plan.destination.duffel?.iataCode;
  if (a && b) return String(a).toUpperCase() === String(b).toUpperCase();
  return Boolean(norm(plan.origin.raw) && norm(plan.origin.raw) === norm(plan.destination.raw));
}

function shouldAutoRecoverFlights() {
  const trip = flightRecoveryState();
  if (!trip || !live.enabled || FLIGHTS.length || LIVE_EXPLORE?.viewer?.role !== "captain") return false;
  const meta = trip.metadata || {};
  if (flightRecoveryAttempted || flightRecoveryBusy || meta.flightRecoveryAttempted) return false;
  if (meta.intakeProfile?.skippedCategories?.includes("flights")) return false;
  const status = meta.flightSearchStatus;
  if (!status || (status.status !== "error" && !flightDepartureMissing(meta))) return false;
  if (status.message === "Flight search isn't set up right now." ||
      status.message === "The flight provider refused the search. Access to flights may not be enabled.") return false;
  return true;
}

async function recoverFlights(options = {}) {
  const trip = flightRecoveryState();
  if (!trip || flightRecoveryBusy) return;
  const key = flightRecoveryTrip;
  const slug = trip.slug || live.slug || live.tripId;
  flightRecoveryAttempted = true;
  flightRecoveryBusy = true;
  flightRecoveryError = "";
  renderFlights();
  try {
    let clientTimeZone;
    try { clientTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* optional */ }
    const res = await fetch("/api/trips/" + encodeURIComponent(slug) + "/flights/retry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...options, ...(clientTimeZone ? { clientTimeZone } : {}) }),
    });
    const json = await res.json().catch(() => null);
    if (flightRecoveryState() && flightRecoveryTrip !== key) return;
    if (!res.ok || !json?.ok) throw new Error(json?.error || "Couldn't load flights. Try again.");
    if (json.recovered) {
      await hydrateLiveExplore();
      flightRecoveryBusy = false;
      renderAll();
      return;
    }
    if (json.flightSearchStatus && LIVE_EXPLORE?.trip) {
      LIVE_EXPLORE.trip.metadata = {
        ...(LIVE_EXPLORE.trip.metadata || {}),
        flightSearchStatus: json.flightSearchStatus,
        ...(options.automatic ? { flightRecoveryAttempted: true } : {}),
      };
      if (json.flightSearchStatus.status === "skipped" &&
          json.flightSearchStatus.message === "Choose a departure city to see flights.") {
        flightRecoveryNeedsOrigin = true;
      }
    }
  } catch (error) {
    if (key !== flightRecoveryTrip) return;
    flightRecoveryError = error?.message || "Couldn't load flights. Try again.";
  } finally {
    if (key === flightRecoveryTrip) {
      flightRecoveryBusy = false;
      renderFlights();
    }
  }
}

function startAutoFlightRecovery() {
  if (!shouldAutoRecoverFlights()) return;
  const key = flightRecoveryTrip;
  setTimeout(() => {
    if (flightRecoveryState() && key === flightRecoveryTrip && shouldAutoRecoverFlights()) {
      recoverFlights({ automatic: true });
    }
  }, 0);
}

function renderFlights() {
  let list = FLIGHTS.map(f => ({ f, t: getTally(f.id) }));
  const dateFilter = filterFlightsByDates(list);
  list = dateFilter.list;
  if (state.fltStops === "nonstop") list = list.filter(x => x.f.stops === 0);
  else if (state.fltStops === "1stop") list = list.filter(x => x.f.stops > 0);
  else if (state.fltStops === "safe") list = list.filter(x => true);

  const votedInScope = list.filter(x => x.t.details.length > 0).length;
  syncFlightFilterButtons(votedInScope);
  if (state.fltVotedOnly) list = list.filter(x => x.t.details.length > 0);

  if (state.fltSort === "recommended") list.sort((a, b) => Number(a.f.weddingClash) - Number(b.f.weddingClash) || aiRankOf(a.f) - aiRankOf(b.f) || a.f.ppUsd - b.f.ppUsd);
  else if (state.fltSort === "price-asc") list.sort((a, b) => Number(a.f.weddingClash) - Number(b.f.weddingClash) || a.f.ppUsd - b.f.ppUsd);
  else if (state.fltSort === "nonstop-first") list.sort((a, b) => a.f.stops - b.f.stops || a.f.ppUsd - b.f.ppUsd);
  else if (state.fltSort === "votes-desc") list.sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.t.noPpl - b.t.noPpl || b.t.details.length - a.t.details.length || a.f.ppUsd - b.f.ppUsd);

  const cnt = document.getElementById("fltCount");
  if (cnt) cnt.textContent = `${list.length} flight${list.length === 1 ? "" : "s"}`;

  const wrap = document.getElementById("flightsList");
  if (!list.length) {
    if (live.enabled && FLIGHTS.length === 0) {
      const hasOrigin = Boolean(
        LIVE_EXPLORE?.trip?.metadata?.origin ||
          LIVE_EXPLORE?.trip?.metadata?.plan?.origin?.duffel?.iataCode,
      );
      const flightMeta = LIVE_EXPLORE?.trip?.metadata || {};
      const flightStatus = flightMeta.flightSearchStatus;
      const unresolved = flightMeta.plan?.destination && !flightMeta.plan.destination.duffel;
      flightRecoveryState();
      const missingDeparture = flightRecoveryNeedsOrigin || flightDepartureMissing(flightMeta);
      const captainCanRetry = LIVE_EXPLORE?.viewer?.role === "captain";
      const autoRecover = shouldAutoRecoverFlights();
      if (autoRecover) startAutoFlightRecovery();
      if (flightRecoveryBusy || autoRecover || missingDeparture || flightStatus?.status === "error" || flightRecoveryError) {
        if (flightRecoveryBusy || autoRecover) {
          wrap.innerHTML = '<div class="empty" role="status">Finding flights…</div>';
          return;
        }
        const message = flightRecoveryError || (missingDeparture
          ? "Choose a departure city to see flights."
          : captainCanRetry && flightStatus?.message === "The flight search failed because the flight provider returned an error. Ask Travis to search again."
            ? "Couldn't load flights. Try again."
            : flightStatus?.message || "Couldn't load flights right now.");
        let controls = "";
        if (captainCanRetry && missingDeparture) {
          controls = '<form id="flightDepartureForm" class="flight-recovery">' +
            '<input name="origin" type="text" aria-label="Departure city" placeholder="Departure city" autocomplete="off" maxlength="160" required value="' + esc(flightRecoveryDraft) + '">' +
            '<button type="submit" class="empty-btn">Find flights</button></form>';
        } else if (captainCanRetry) {
          controls = '<div class="flight-recovery"><button type="button" class="empty-btn" id="retryFlightsBtn">Try again</button></div>';
        }
        wrap.innerHTML = '<div class="empty" role="status">' + esc(message) + controls + "</div>";
        wrap.querySelector("#retryFlightsBtn")?.addEventListener("click", () => recoverFlights());
        const form = wrap.querySelector("#flightDepartureForm");
        if (form) {
          form.querySelector("input")?.addEventListener("input", e => { flightRecoveryDraft = e.target.value; });
          form.addEventListener("submit", e => {
            e.preventDefault();
            const origin = String(form.querySelector("input")?.value || "").trim();
            if (origin) recoverFlights({ origin });
          });
        }
        return;
      }
      const flightMessage = flightStatus?.message || (!hasOrigin
        ? "No departure city set yet. Tell Travis where you are flying from to fetch live flights."
        : unresolved
          ? "Flights haven't been searched for " + (LIVE_EXPLORE?.trip?.destination || "this destination") + " yet. Ask Travis to search for flights."
          : "Flights haven't been searched for this trip yet. Ask Travis to search for flights.");
      wrap.innerHTML = '<div class="empty">' + esc(flightMessage) + '</div>';
      return;
    }
    const dateMsg = hasActiveDateFilter()
      ? `No flights match these dates.<br><button type="button" class="empty-btn" id="resetFltDates">Show all dates</button>`
      : (state.fltVotedOnly ? "No voted flights match this filter yet." : "No flights match this filter.");
    wrap.innerHTML = `<div class="empty">${dateMsg}${hasActiveDateFilter() ? "" : `<br><button type="button" class="empty-btn" id="resetFltFilters">Show all flights</button>`}</div>`;
    document.getElementById("resetFltDates")?.addEventListener("click", () => {
      clearExploreDateFilter();
    });
    document.getElementById("resetFltFilters")?.addEventListener("click", () => {
      state.fltStops = "all"; state.fltVotedOnly = false;
      document.querySelectorAll("#stopPills [data-stops]").forEach(b => b.classList.toggle("active", b.dataset.stops === "all"));
      clearExploreDateFilter();
    });
    return;
  }

  const flexNote = dateFilter.flexible
    ? datesFlexNoteHtml("Showing closest matches for your custom dates.", "fltDatesFlexNote")
    : "";

  const legGroups = [];
  if (list.some(x => x.f.flightLeg)) {
    const seenCards = new Set();
    const byLeg = new Map();
    for (const x of list) {
      const lg = x.f.flightLeg;
      const key = lg ? `${lg.index}:${lg.date}:${x.f.id}` : String(x.f.id);
      if (seenCards.has(key)) continue;
      seenCards.add(key);
      const gi = lg ? lg.index : 99;
      if (!byLeg.has(gi)) byLeg.set(gi, { leg: lg || null, rows: [] });
      byLeg.get(gi).rows.push(x);
    }
    for (const gi of [...byLeg.keys()].sort((a, b) => a - b)) legGroups.push(byLeg.get(gi));
  }
  const hubs = [...new Set(list.map(x => x.f.departureHub).filter(Boolean))];
  let hubHtml = "";
  let hubCards = null;
  if (hubs.length > 1) {
    if (state.fltHub && !hubs.includes(state.fltHub)) state.fltHub = null;
    const activeHub = state.fltHub || null;
    setVisibleFlightBadges(list.filter(x => !activeHub || x.f.departureHub === activeHub).map(x => x.f));
    hubHtml = `<div class="city-bar flight-hub-bar" role="group" aria-label="Departure cities"><button type="button" class="cat-pill ${activeHub ? "" : "active"}" data-hub-pick="">All</button>${hubs.map((h, i) => `<button type="button" class="cat-pill ${activeHub === h ? "active" : ""}" data-hub-pick="${esc(h)}"><i class="city-dot city-c${i % 5}"></i>${esc(h)}</button>`).join("")}</div>`;
    const shown = activeHub ? hubs.filter(h => h === activeHub) : hubs;
    hubCards = shown.map(h => {
      const rows = list.filter(x => x.f.departureHub === h);
      const legs = [];
      if (rows.some(x => x.f.flightLeg)) {
        const byLeg = new Map();
        for (const x of rows) {
          const gi = x.f.flightLeg ? x.f.flightLeg.index : 99;
          if (!byLeg.has(gi)) byLeg.set(gi, { leg: x.f.flightLeg || null, rows: [] });
          byLeg.get(gi).rows.push(x);
        }
        for (const gi of [...byLeg.keys()].sort((a, b) => a - b)) legs.push(byLeg.get(gi));
      }
      const body = legs.length
        ? legs.map(g => `<div class="route-legs-title flight-leg-title">${g.leg ? `${g.leg.index + 1}. ${esc(g.leg.origin)} → ${esc(g.leg.destination)}` : "Other flights"}</div>` + g.rows.map(x => flightCardHtml(x)).join("")).join("")
        : rows.map(x => flightCardHtml(x)).join("");
      return `<div class="route-legs-title flight-leg-title flight-hub-title">From ${esc(h)}</div>` + body;
    }).join("");
    const rest = list.filter(x => !x.f.departureHub);
    if (!activeHub && rest.length) hubCards += rest.map(x => flightCardHtml(x)).join("");
  }
  if (hubCards == null) {
    setVisibleFlightBadges((legGroups.length ? legGroups.flatMap(g => g.rows) : list).map(x => x.f));
  }
  const cardsHtml = hubCards != null ? hubCards : legGroups.length
    ? legGroups.map(g => `<div class="route-legs-title flight-leg-title">${g.leg ? `${g.leg.index + 1}. ${esc(g.leg.origin)} → ${esc(g.leg.destination)}` : "Other flights"}</div>` + g.rows.map(x => flightCardHtml(x)).join("")).join("")
    : list.map(x => flightCardHtml(x)).join("");
  wrap.innerHTML = flightPlanHtml() + hubHtml + flexNote + cardsHtml;
  wrap.querySelectorAll("[data-hub-pick]").forEach(b => b.addEventListener("click", () => { state.fltHub = b.dataset.hubPick || null; renderFlights(); }));
  finishFlightsRender(wrap);
}

function setVisibleFlightBadges(flights) {
  renderedFlightBadges = live.enabled ? computeVisibleFlightBadges(flights) : new Map();
}

function flightCardHtml({ f, t }) {
    const livePlan = LIVE_EXPLORE?.trip?.metadata?.plan;
    const actualOut = live.enabled && Array.isArray(f.legs) ? f.legs[0] : null;
    const actualBack = live.enabled && Array.isArray(f.legs) ? f.legs[1] : null;
    const airportCode = v => typeof v === "string" ? v : (v?.iataCode || v?.iata_code || "");
    const ORIGIN = (live.enabled && (airportCode(actualOut?.from) || livePlan?.origin?.duffel?.iataCode)) || (live.enabled ? "" : "TLV");
    const DEST = (live.enabled && (airportCode(actualOut?.to) || livePlan?.destination?.duffel?.iataCode)) || (live.enabled ? "" : "MAD");
    const leg = (label, dir, from, dep, to, arr, dur, stops, hub) => `
      <div class="f-leg ${dir}">
        <div class="f-leg-label"><span class="f-leg-ico" aria-hidden="true">${dir === "back" ? "←" : "→"}</span>${label}</div>
        <div class="f-route">
          <div class="f-end"><span class="f-time ${/\d/.test(dep) ? "" : "txt"}">${esc(dep)}</span><span class="f-ap">${esc(from)}</span></div>
          <div class="f-mid">
            <span class="f-dur">${esc(dur)}</span>
            <span class="f-line">${stops > 0 ? '<span class="dot"></span>' : ""}</span>
            <span class="f-stop ${stops === 0 ? "direct" : "via"}">${stops === 0 ? "Nonstop" : live.enabled && !hub ? esc(stops + (stops === 1 ? " stop" : " stops")) : "via " + esc(hub)}</span>
          </div>
          <div class="f-end r"><span class="f-time ${/\d/.test(arr) ? "" : "txt"}">${esc(arr)}</span><span class="f-ap">${esc(to)}</span></div>
        </div>
      </div>`;

    const myVote = state.profileId ? state.votes[state.profileId]?.[f.id]?.vote : null;
    const status = f.weddingClash
      ? '<span class="f-status clash">Timing conflict</span>'
      : (f.statusLabel === "Est. May" ? '<span class="f-status">Estimate</span>' : "");
    const overnight = /^\d\d:\d\d$/.test(f.retDep) && Number(f.retDep.slice(0, 2)) < 5;
    const retDay = String(f.retDateNote || "").split(" ").slice(0, 3).join(" ");
    const hub = f.stops > 0 ? (f.hub || (live.enabled ? "" : "FCO")) : null;
    return `
      <article class="fcard ${f.weddingClash ? "clash" : ""}" data-open-flight="${esc(f.id)}" role="button" tabindex="0" aria-label="Open ${esc(f.airline)} ${esc(f.dates)} details">
        <div class="fcard-top">
          <div class="f-id">
            ${airlineLogos(f.airline)}
            <div>
              <div class="f-airline">${esc(f.airline)} ${live.enabled && f.showTestBadge === true ? '<span class="flight-test-badge" title="Test inventory">Test</span> ' : "" }${status}</div>
              <div class="f-meta">${esc(f.dates)}</div>
              ${live.enabled && renderedFlightBadges.has(f) ? rankBadgeHtml({ rankBadges: renderedFlightBadges.get(f) }) : rankBadgeHtml(f)}
            </div>
          </div>
          <div class="f-price-col">
            <div class="f-price-pp">${fmt(f.ppUsd)}</div>
            <div class="f-price-grp">pp</div>
          </div>
        </div>

        ${aiReasonOf(f) ? `<div class="card-why muted f-why">${esc(aiReasonOf(f))}</div>` : ""}
        <div class="f-legs">
          ${customFlightLegs(f)
            ? customFlightLegs(f).map(l => leg(l.label, l.dir, l.from, l.dep, l.to, l.arr, l.dur, l.stops, l.hub)).join("")
            : leg("Outbound", "out", ORIGIN, f.outDep, DEST, f.outArr, f.outDur, f.stops, hub) + (f.oneWay || (!f.retDep && live.enabled) ? "" : leg("Return", "back", airportCode(actualBack?.from) || DEST, f.retDep, airportCode(actualBack?.to) || ORIGIN, f.retArr, f.retDur, actualBack && typeof actualBack.stops === "number" ? actualBack.stops : f.stops, actualBack ? airportCode(actualBack.hub) : hub))}
        </div>
        ${live.enabled && f.arrivalNote ? `<div class="card-why muted f-arrival">${esc(f.arrivalNote)}</div>` : ""}

        <div class="f-price-desk" aria-hidden="true">
          <div class="f-price-pp">${fmt(f.ppUsd)}</div>
          <div class="f-price-grp">pp</div>
        </div>

        ${(() => {
          const tallyTxt = actScore(t);
          return (overnight || f.weddingClash || f.clashNote || tallyTxt) ? `<div class="f-foot">
            <span class="${f.weddingClash ? "clash-warn" : ""}">${f.weddingClash ? esc(f.clashReason || "Tight timing. Check the schedule.") : (overnight ? `Overnight return, ${esc(retDay)}` : "")}</span>
            <span>${esc(tallyTxt)}</span>
          </div>` : "";
        })()}

        <div class="f-actions">
          ${(() => {
            const yAvs = voterAvatars(f.id, "f-avs");
            const nAvs = noVoterAvatars(f.id);
            return (yAvs || nAvs) ? '<div class="f-avs-row">' + yAvs + nAvs + '</div>' : "";
          })()}
          ${voteButtons(f.id, myVote, "data-fvote")}
        </div>
      </article>
    `;
}

function finishFlightsRender(wrap) {
  wireDatesFlexNote(wrap);
  wireVotes(wrap, "data-fvote");
  warmVisiblePlanImages();
  if (!wrap.dataset.flightOpenBound) {
    wrap.dataset.flightOpenBound = "1";
    const ignore = e => e.target.closest("button, a, input, textarea, select, [data-stop-prop], [data-fvote], .vote-btns, .f-actions");
    wrap.addEventListener("click", e => {
      const card = e.target.closest("[data-open-flight]");
      if (!card || !wrap.contains(card) || ignore(e)) return;
      openFlightSheet(card.dataset.openFlight);
    });
    wrap.addEventListener("keydown", e => {
      const card = e.target.closest("[data-open-flight]");
      if (!card || e.target !== card) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openFlightSheet(card.dataset.openFlight);
      }
    });
  }
}

function getSelectedNights() {
  return exploreDateWindow().nights;
}

function renderStaysInner() {
  syncLiveStayTypePills();
  if (live.enabled && state.areas.length) {
    const valid = new Set(tripAreaGroups().map(g => g.key));
    state.areas = state.areas.filter(a => valid.has(a));
  }
  const prof = getProfile(state.profileId);
  const dateWin = exploreDateWindow();
  const nights = dateWin.nights;
  let list = STAYS.filter(liveStayInSelectedDates).map(stay => {
    const totalUsd = getStayCostForNights(stay, nights);
    const rooms = Math.max(1, roomCount());
    const roomUsd = totalUsd != null && Number.isFinite(Number(totalUsd)) ? Number(totalUsd) / rooms : null;
    return { stay, totalUsd, roomUsd, nights, t: getTally(stay.id) };
  });

  const stops = cityItinerary();
  if (stops.length) {
    if (!stops.some(c => c.index === stayCityIdx)) stayCityIdx = stops[0].index;
    const c = stops.find(x => x.index === stayCityIdx);
    mountCityBar("explore-stays", "stay", stayCityIdx, false, `<div class="city-note">${esc(c.city)} · ${esc(cityRange(c))} · ${nightsLabel(c.nights)}</div>`);
    list = list.filter(x => !x.stay.cityStop || x.stay.cityStop.index === stayCityIdx);
  } else mountCityBar("explore-stays", "stay", 0, false);
  if (state.stayCat === "confirmed") list = list.filter(x => x.stay.confirmed);
  else if (state.stayCat === "guides") list = list.filter(x => x.stay.fromGuide || x.stay.guideBadge);
  else if (state.stayCat !== "all") list = list.filter(x => x.stay.category === state.stayCat);
  list = list.filter(x => stayInSelectedAreas(x.stay));
  if (state.mapArea) list = list.filter(x => stayInMapBounds(x.stay));

  const votedInScope = list.filter(x => x.t.details.length > 0).length;
  const mvBtn = document.getElementById("stayMostVotedBtn");
  const voBtn = document.getElementById("stayVotedOnlyBtn");
  const sSel = document.getElementById("staySort");
  if (mvBtn) {
    const on = state.staySort === "votes-desc";
    mvBtn.classList.toggle("active", on);
    mvBtn.setAttribute("aria-pressed", String(on));
  }
  if (voBtn) {
    voBtn.classList.toggle("active", state.stayVotedOnly);
    voBtn.setAttribute("aria-pressed", String(state.stayVotedOnly));
    voBtn.innerHTML = "Voted" + (votedInScope ? `<span class="pill-cnt">· ${votedInScope}</span>` : "");
  }
  if (sSel && sSel.value !== state.staySort) sSel.value = state.staySort;

  if (state.stayVotedOnly) list = list.filter(x => x.t.details.length > 0);

  if (state.staySort === "recommended") list.sort((a, b) => (a.stay?.weddingHotel ? 0 : 1) - (b.stay?.weddingHotel ? 0 : 1) || aiRankOf(a.stay) - aiRankOf(b.stay) || zoneRank(a.stay) - zoneRank(b.stay) || byPriceNullLast(a.totalUsd, b.totalUsd));
  else if (state.staySort === "price-asc") list.sort((a, b) => byPriceNullLast(a.totalUsd, b.totalUsd));
  else if (state.staySort === "price-desc") list.sort((a, b) => (a.totalUsd == null) - (b.totalUsd == null) || (b.totalUsd || 0) - (a.totalUsd || 0));
  else if (state.staySort === "votes-desc") list.sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.t.noPpl - b.t.noPpl || b.t.details.length - a.t.details.length || byPriceNullLast(a.totalUsd, b.totalUsd));

  const sCnt = document.getElementById("stayCount");
  renderAreaPills();
  document.querySelector("#explore-stays > .hood-row")?.classList.toggle("hidden", stops.length > 0);
  renderMapAreaNote();
  if (sCnt) sCnt.textContent = `${list.length} stay${list.length === 1 ? "" : "s"}`;

  const grid = document.getElementById("staysGrid");
  if (!list.length) {
    const liveEmpty = live.enabled && !(STAYS || []).length;
    grid.innerHTML = liveEmpty
      ? exploreEmptyCtaHtml("stays", "No stays yet for this trip.")
      : `<div class="empty">${state.stayVotedOnly ? "No voted stays match this filter yet." : "No stays match this filter."}<br><button type="button" class="empty-btn" id="resetStayFilters">Show all stays</button></div>`;
    wireExploreEmptyCta(grid);
    document.getElementById("resetStayFilters")?.addEventListener("click", () => {
      state.stayCat = "all"; state.stayVotedOnly = false; state.areas = []; state.mapArea = false;
      document.querySelectorAll("#stayCatPills [data-scat]").forEach(b => b.classList.toggle("active", b.dataset.scat === "all"));
      renderStays();
      if (state.staysView === "map") { refreshMapData(true); renderMapChips(); }
    });
    return;
  }

  const stayDatesNote = !dateWin.all
    ? datesFlexNoteHtml(`Stay pricing for <strong>${esc(formatStayWindowShort(dateWin))}</strong>.`, "stayDatesFlexNote")
    : "";
  const stayWindowLine = formatStayWindowShort(dateWin);

  grid.innerHTML = (stops.length ? "" : stayDatesNote) + list.map(({ stay, totalUsd, roomUsd, t }, idx) => {
    const nights = stay.cityStop?.nights || dateWin.nights;
    const myVote = state.profileId ? state.votes[state.profileId]?.[stay.id]?.vote : null;
    const split = safePerPerson(totalUsd, nights);
    const priced = split?.pp != null;
    const mainPrice = priced ? fmt(split.pp) : "";

    const isConf = stay.confirmed && nights === (live.enabled ? Number(stay.nights || liveDefaultNights()) : 7) && priced;
    const isWedding = !!stay.weddingHotel;
    // Wedding stays: one "Group pick" badge only (skip redundant statusLabel / price subline)
    const statusBadge = isConf
      ? "Confirmed"
      : stay.freeCancel
        ? "Free Cancel"
        : (isWedding ? null : stay.statusLabel);
    const statusNote = !isWedding && stay.statusLabel && !isConf ? stay.statusLabel : "";

    return `
      <article class="card" data-open-stay="${esc(stay.id)}">
        <div class="card-photo-wrap">
          ${galleryHtml(stay, "card", { eager: idx < 2 })}
          ${statusBadge ? `<span class="photo-badge ${isConf ? "confirmed" : ""}${stay.freeCancel && !isConf ? " free-cancel" : ""}">${esc(statusBadge)}</span>` : ""}
          ${rankBadgeHtml(stay)}
          ${stay.fromGuide || stay.guideBadge ? `<span class="stay-guide-badge">${esc(stay.guideBadge || "From guide")}</span>` : ""}
          ${isWedding ? WEDDING_BADGE : ""}
          ${tallyPill(t)}
          ${voterAvatars(stay.id, "on-photo")}
        </div>
        <div class="card-body">
          <div class="card-row-1">
            <div class="card-title">${esc(stay.name)}</div>
            <div class="card-meta-r">${ICON.star}${esc(String(stay.rating).split("/")[0])}</div>
          </div>
          ${stay.cityStop && stops.length
            ? `<div class="card-sub">${cityTagHtml(stay)} ${stay.area && stay.area !== stay.cityStop.city ? esc(stay.area) : ""}</div>`
            : live.enabled ? `<div class="card-sub">${[liveStayCategoryLabel(stay), stay.area, liveVenueDistance(stay)].filter(Boolean).map(esc).join(" · ")}${statusNote ? ` · <span class="muted">${esc(statusNote)}</span>` : ""}</div>`
            : `<div class="card-sub">${esc(stay.categoryLabel)} · ${esc(stay.area)} · ${esc(stay.vinuelas)} to venue${statusNote ? ` · <span class="muted">${esc(statusNote)}</span>` : ""}</div>`}
          ${aiReasonOf(stay) || stay.whyThisPick || stay.editorialCue || stay.note ? `<div class="card-why muted">${esc(aiReasonOf(stay) || stay.whyThisPick || stay.editorialCue || stay.note)}</div>` : ""}
          ${stay.cityStop && stops.length ? `<div class="card-dates" data-stay-dates>${esc(cityRange(stay.cityStop))}</div>` : !dateWin.all ? `<div class="card-dates" data-stay-dates>${esc(stayWindowLine)}</div>` : ""}
          <div class="card-price-line">
            ${priced ? `<div class="price-big">${mainPrice} <span>per person</span></div>
            <div class="price-group">${nights} night${nights === 1 ? "" : "s"} · per person</div>` : `<div class="price-big price-request">${GROUP_RATE}</div>
            <div class="price-group">${nights} night${nights === 1 ? "" : "s"} · on request</div>`}
          </div>
          ${voteButtons(stay.id, myVote, "data-svote")}
          ${listingBtn(stay, "listing-btn-card")}
        </div>
      </article>
    `;
  }).join("");

  resetDeck("staysGrid", [stayCityIdx, state.dates, state.customArrive, state.customDepart, state.stayCat, state.staySort, state.stayVotedOnly, state.mapArea, state.areas.join(",")].join("|"));
  wireDatesFlexNote(grid);
  grid.querySelectorAll("[data-open-stay]").forEach(el => el.addEventListener("click", e => { if (e.target.closest("[data-listing-link]")) return; openStaySheet(el.dataset.openStay); }));
  wireGalleries(grid);
  wireVotes(grid, "data-svote");
  warmVisiblePlanImages();
}
/* ---------------- sheets ---------------- */
function resetSheetScroll() {
  const sheet = document.getElementById("sheetContent");
  if (!sheet) return;
  sheet.scrollTop = 0;
  const scroll = sheet.querySelector(".sheet-body, .pick-sheet-scroll");
  if (scroll) scroll.scrollTop = 0;
}
function showSheet() {
  const bd = document.getElementById("sheetBackdrop");
  const sheet = document.getElementById("sheetContent");
  sheet.removeAttribute("data-deep-link");
  sheet.classList.remove("is-deep-link-target");
  const wasHidden = bd.classList.contains("hidden");
  bd.classList.remove("hidden");
  resetSheetScroll();
  if (M) {
    anim(bd, { backgroundColor: ["rgba(0,0,0,0)", "rgba(0,0,0,0.45)"] }, { duration: 0.25 });
    if (window.innerWidth < 640) anim(sheet, { y: ["100%", "0%"] }, { type: "spring", stiffness: 380, damping: 38 });
    else anim(sheet, { opacity: [0, 1], scale: [0.96, 1], y: [12, 0] }, SPRING);
  }
  if (wasHidden) pushTripOverlay("sheet");
}

let sheetClosing = false;
function resetSheetChrome() {
  destroyStayModalMap();
  destroyPickModalMap();
  pickSheetState = null;
  openSheetStayId = null;
  const sheet = document.getElementById("sheetContent");
  const bd = document.getElementById("sheetBackdrop");
  closeAllTravisSelects();
  if (sheet) destroyTravisSelectsIn(sheet);
  sheet?.classList.remove("pick-sheet", "sheet-with-foot");
  bd?.classList.remove("pick-open");
}

function prepDetailSheet(extraClass) {
  const content = document.getElementById("sheetContent");
  content.classList.remove("pick-sheet", "sheet-with-foot");
  document.getElementById("sheetBackdrop")?.classList.remove("pick-open");
  destroyPickModalMap();
  pickSheetState = null;
  if (extraClass) content.classList.add(extraClass);
  content.classList.add("sheet-with-foot");
  return content;
}
function closeSheet(opts = {}) {
  const bd = document.getElementById("sheetBackdrop");
  if (bd.classList.contains("hidden") || sheetClosing) return;
  if (!opts.fromPopstate && !isApplyingHistory()) {
    if (dismissOverlayViaHistory("sheet")) return;
  }
  noteOverlayClosed("sheet");
  const sheet = document.getElementById("sheetContent");
  sheet.removeAttribute("data-deep-link");
  sheet.classList.remove("is-deep-link-target");
  clearItemAddress();
  const done = () => {
    resetSheetChrome();
    sheetClosing = false;
    bd.classList.add("hidden");
    sheet.style.transform = "";
    sheet.style.opacity = "";
  };
  if (!M) return done();
  sheetClosing = true;
  anim(bd, { backgroundColor: "rgba(0,0,0,0)" }, { duration: 0.22 });
  const mobile = window.innerWidth < 640;
  const a = mobile
    ? anim(sheet, { y: "100%" }, { duration: 0.24, ease: [0.4, 0, 1, 1] })
    : anim(sheet, { opacity: 0, scale: 0.97 }, { duration: 0.18 });
  if (a?.finished) a.finished.then(done).catch(done); else done();
}

function enableSheetDrag() {
  const sheet = document.getElementById("sheetContent");
  const bd = document.getElementById("sheetBackdrop");
  let startY = null, startX = 0, dy = 0, axis = null, fromGal = false;
  let lastY = 0, lastT = 0, vy = 0, dragging = false;
  const setY = y => {
    sheet.style.transform = y ? `translateY(${y}px)` : "";
    const p = Math.min(1, Math.max(0, y / Math.max(280, sheet.offsetHeight)));
    bd.style.backgroundColor = `rgba(0,0,0,${(0.45 * (1 - p)).toFixed(3)})`;
  };
  const sheetScrollTop = () => {
    const inner = sheet.querySelector(".sheet-body, .pick-sheet-scroll");
    return inner ? inner.scrollTop : sheet.scrollTop;
  };
  sheet.addEventListener("touchstart", e => {
    if (window.innerWidth >= 640 || sheetClosing) return;
    fromGal = !!e.target.closest("[data-gal]");
    const onGrab = e.target.closest(".sheet-grab, .sheet-head");
    if (sheetScrollTop() > 0 && !onGrab) { startY = null; return; }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    lastY = startY; lastT = e.timeStamp; vy = 0;
    dy = 0; axis = null; dragging = false;
  }, { passive: true });
  sheet.addEventListener("touchmove", e => {
    if (startY === null) return;
    const y = e.touches[0].clientY;
    dy = y - startY;
    const dx = e.touches[0].clientX - startX;
    if (!axis && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (axis === "x") { startY = null; if (dragging) setY(0); dragging = false; return; }
    if (fromGal && axis !== "y") return;
    if (dy <= 0) {
      if (dragging) setY(0);
      dragging = false;
      return;
    }
    if (sheetScrollTop() > 0 && !e.target.closest(".sheet-grab, .sheet-head")) return;
    const dt = e.timeStamp - lastT;
    if (dt > 0) vy = (y - lastY) / dt;
    lastY = y; lastT = e.timeStamp;
    dragging = true;
    sheet.style.transition = "none";
    setY(dy);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (startY === null) { dragging = false; return; }
    startY = null;
    if (!dragging) return;
    dragging = false;
    const flick = vy > 0.55 && dy > 36;
    if (dy > 110 || flick) {
      sheetClosing = true;
      const dist = Math.max(0, sheet.offsetHeight - dy);
      const ms = Math.round(Math.min(320, Math.max(160, dist * 0.45)));
      sheet.style.transition = `transform ${ms}ms cubic-bezier(0.22, 0.8, 0.28, 1)`;
      bd.style.transition = `background-color ${ms}ms ease`;
      sheet.style.transform = "translateY(100%)";
      bd.style.backgroundColor = "rgba(0,0,0,0)";
      setTimeout(() => {
        sheet.style.transition = "";
        bd.style.transition = "";
        sheet.style.transform = "";
        bd.style.backgroundColor = "";
        resetSheetChrome();
        bd.classList.add("hidden");
        sheetClosing = false;
      }, ms + 20);
    } else {
      sheet.style.transition = "transform 0.28s cubic-bezier(0.22, 0.8, 0.28, 1)";
      bd.style.transition = "background-color 0.28s ease";
      setY(0);
      setTimeout(() => { sheet.style.transition = ""; bd.style.transition = ""; bd.style.backgroundColor = ""; }, 300);
    }
    dy = 0;
  };
  sheet.addEventListener("touchend", end);
  sheet.addEventListener("touchcancel", end);
}

function meClass(kind) {
  const p = getProfile(state.profileId);
  return p?.roomType === kind ? " me" : "";
}

function commentsBlock(id, t) {
  return `<div class="sheet-sec notes-sec" data-notes-for="${esc(id)}">${notesInner(id)}</div>`;
}

/* ---------------- notes thread + @mentions ---------------- */
function notesForItem(id) {
  const out = [];
  for (const [voter, items] of Object.entries(state.votes || {})) {
    const e = items?.[id];
    if (e && e.comment) out.push({ id: "legacy-" + voter, by: renameLegacyProfile(voter), text: e.comment, at: e.at || null });
  }
  for (const n of (state.notes?.[id] || [])) if (n && n.text) out.push(n);
  out.sort((a, b) => (Date.parse(a.at || "") || 0) - (Date.parse(b.at || "") || 0));
  return out;
}

function mentionLabels() {
  return [...new Set(PROFILES.map(p => p.label).filter(Boolean))].sort((a, b) => b.length - a.length);
}
const escapeRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function mentionsIn(text) {
  const labels = mentionLabels();
  if (!labels.length || !text) return [];
  const re = new RegExp("(^|[^\\w@])@(" + labels.map(escapeRe).join("|") + ")(?![\\w])", "gi");
  const found = new Set();
  let m;
  while ((m = re.exec(text))) {
    const hit = labels.find(l => l.toLowerCase() === m[2].toLowerCase());
    if (hit) found.add(hit);
  }
  return [...found];
}

function noteHtml(text) {
  const labels = mentionLabels();
  const safe = esc(text);
  if (!labels.length) return safe;
  const re = new RegExp("(^|[^\\w@])@(" + labels.map(l => escapeRe(esc(l))).join("|") + ")(?![\\w])", "gi");
  return safe.replace(re, (all, pre, name) => {
    const me = getProfile(state.profileId);
    const mine = me && me.label.toLowerCase() === name.replace(/&amp;/g, "&").toLowerCase();
    return `${pre}<span class="mention${mine ? " me" : ""}">@${name}</span>`;
  });
}

function noteTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return relTime(iso);
}

function notesInner(id) {
  const notes = notesForItem(id);
  return `
      <h4>Notes${notes.length ? ` (${notes.length})` : ""}</h4>
      <div class="notes-list" data-notes-list>
        ${notes.length ? notes.map(n => {
          const p = getProfile(n.by);
          const av = p ? `<div class="note-av" style="background:${p.color}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : esc(p.initials)}</div>` : `<div class="note-av" style="background:#6a6a6a">${esc(String(n.by).slice(0, 2).toUpperCase())}</div>`;
          return `<div class="note-row${n.pending ? " pending" : ""}" data-note-id="${esc(n.id)}">${av}<div class="note-body"><div class="note-meta"><strong>${esc(p ? p.label : n.by)}</strong>${n.at ? ` <span class="note-time">· ${esc(noteTime(n.at))}</span>` : ""}</div><div class="note-text">${noteHtml(n.text)}</div></div></div>`;
        }).join("") : '<div class="muted notes-empty">No notes yet.</div>'}
      </div>
      <div class="note-compose">
        <div class="mention-menu hidden" data-mention-menu role="listbox"></div>
        <textarea id="sheetComment" class="comment-box" maxlength="500" rows="2" placeholder="Add a note… @ to tag"></textarea>
        <div class="note-compose-row">
          <span class="note-status" data-note-status></span>
          <button id="saveCommentBtn" class="save-comment-btn" type="button">Save note</button>
        </div>
      </div>`;
}

function refreshSheetNotes(id) {
  const sec = document.querySelector("#sheetContent [data-notes-for]");
  if (!sec) return;
  const itemId = id || sec.dataset.notesFor;
  if (sec.dataset.notesFor !== itemId) return;
  const list = sec.querySelector("[data-notes-list]");
  if (!list) return;
  const tmp = document.createElement("div");
  tmp.innerHTML = notesInner(itemId);
  const fresh = tmp.querySelector("[data-notes-list]");
  list.replaceWith(fresh);
  const h = sec.querySelector("h4");
  const fh = tmp.querySelector("h4");
  if (h && fh) h.textContent = fh.textContent;
}

function mentionQueryAt(ta) {
  const pos = ta.selectionStart ?? ta.value.length;
  const before = ta.value.slice(0, pos);
  const m = before.match(/(^|[^\w@])@([^@\n]{0,24})$/);
  if (!m) return null;
  return { start: pos - m[2].length - 1, end: pos, q: m[2] };
}

function updateMentionMenu(ta) {
  const menu = ta.closest(".note-compose")?.querySelector("[data-mention-menu]");
  if (!menu) return;
  const q = mentionQueryAt(ta);
  if (!q) { menu.classList.add("hidden"); return; }
  const needle = q.q.toLowerCase();
  const people = PROFILES.filter(p => !needle || p.label.toLowerCase().startsWith(needle) || p.label.toLowerCase().split(/\s+/).some(w => w.startsWith(needle)));
  if (!people.length) { menu.classList.add("hidden"); return; }
  menu.innerHTML = people.map(p => `<button type="button" class="mention-opt" role="option" data-mention="${esc(p.label)}"><span class="note-av" style="background:${p.color}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" />` : esc(p.initials)}</span><span>${esc(p.label)}</span></button>`).join("");
  menu.classList.remove("hidden");
  menu.querySelectorAll("[data-mention]").forEach(b => {
    b.addEventListener("pointerdown", e => e.preventDefault());
    b.addEventListener("click", e => {
      e.preventDefault();
      const cur = mentionQueryAt(ta);
      if (!cur) return;
      const insert = "@" + b.dataset.mention + " ";
      ta.value = ta.value.slice(0, cur.start) + insert + ta.value.slice(cur.end);
      const caret = cur.start + insert.length;
      ta.focus();
      ta.setSelectionRange(caret, caret);
      menu.classList.add("hidden");
    });
  });
}

async function saveNote(id) {
  if (!state.profileId) { showPicker(); showToast("Pick your profile first"); return; }
  const ta = document.getElementById("sheetComment");
  const btn = document.getElementById("saveCommentBtn");
  const status = document.querySelector("#sheetContent [data-note-status]");
  const text = (ta?.value || "").trim().slice(0, 500);
  if (!text) { showToast("Write a note first"); ta?.focus(); return; }
  const noteId = "note-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  const note = { id: noteId, by: state.profileId, text, at: new Date().toISOString(), pending: true };
  if (!state.notes[id]) state.notes[id] = [];
  state.notes[id] = [...state.notes[id], note];
  ta.value = "";
  ta.closest(".note-compose")?.querySelector("[data-mention-menu]")?.classList.add("hidden");
  refreshSheetNotes(id);
  if (btn) btn.disabled = true;
  if (status) status.textContent = "Saving…";
  let ok = false;
  try {
    const j = await postVotes({ action: "note", voter: state.profileId, itemId: id, text, noteId });
    if (j && j.ok !== false && j.notes) {
      ok = true;
      applyServerState(j);
    }
  } catch {}
  if (btn) btn.disabled = false;
  if (ok) {
    try { localStorage.setItem(tripStorageKey("notes_cache"), JSON.stringify(state.notes)); } catch {}
    if (status) status.textContent = "";
    const tagged = mentionsIn(text).filter(l => l !== getProfile(state.profileId)?.label);
    showToast(tagged.length ? "Note saved · tagged " + tagged.join(", ") : "Note saved", "check");
    updateBellBadge();
  } else {
    state.notes[id] = (state.notes[id] || []).filter(n => n.id !== noteId);
    refreshSheetNotes(id);
    const again = document.getElementById("sheetComment");
    if (again && !again.value) again.value = text;
    if (status) status.textContent = "Could not save. Try again.";
    showToast("Could not save note");
  }
}

const SHEET_TOP = '<div class="sheet-grab" aria-hidden="true"></div>';
const CLOSE_BTN = `<button class="sheet-close" id="closeSheetBtn" type="button" aria-label="Close">${ICON.x}</button>`;
/** Frosted × pinned to the sheet chrome (outside the scrolling body) on photo-hero details. */
const HERO_CLOSE_BTN = `<button class="sheet-close sheet-close-hero" id="closeSheetBtn" type="button" aria-label="Close">${ICON.x}</button>`;
function sheetHeroHtml(galleryMarkup) {
  return `<div class="sheet-hero">${galleryMarkup}</div>`;
}

function wireSheetClose(id) {
  document.getElementById("closeSheetBtn").addEventListener("click", closeSheet);
  const saveBtn = document.getElementById("saveCommentBtn");
  if (saveBtn) saveBtn.addEventListener("click", () => saveNote(id));
  const ta = document.getElementById("sheetComment");
  if (ta) {
    ta.addEventListener("input", () => updateMentionMenu(ta));
    ta.addEventListener("click", () => updateMentionMenu(ta));
    ta.addEventListener("keyup", e => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) updateMentionMenu(ta); });
    ta.addEventListener("keydown", e => {
      if (e.key === "Escape") ta.closest(".note-compose")?.querySelector("[data-mention-menu]")?.classList.add("hidden");
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveNote(id); }
    });
    ta.addEventListener("blur", () => setTimeout(() => ta.closest(".note-compose")?.querySelector("[data-mention-menu]")?.classList.add("hidden"), 150));
  }
}

function openPackageSheet() { /* Packages removed */ }


const KEY_PLACES = [
  { name: "Wedding venue", lat: VENUE.lat, lng: VENUE.lng, kind: "venue" },
  { name: "Prado", lat: 40.41379, lng: -3.69204 },
  { name: "Retiro", lat: 40.41495, lng: -3.68328 },
  { name: "Royal Palace", lat: 40.41674, lng: -3.71362 },
  { name: "Plaza Mayor", lat: 40.41539, lng: -3.707 },
  { name: "Gran Vía", lat: 40.42073, lng: -3.70666 },
  { name: "Temple of Debod", lat: 40.42407, lng: -3.71761 },
  { name: "Plaza de Olavide", lat: 40.43277, lng: -3.70103 },
];
let stayModalMap = null;
function destroyStayModalMap() {
  if (stayModalMap) { stayModalMap.remove(); stayModalMap = null; }
}
async function renderStayModalMap(stay) {
  const el = document.getElementById("stayModalMap");
  if (!el || stay.lat == null || stay.lng == null) return;
  try {
    const m = await loadSharedMaps();
    await m.whenMapVisible(el);
    await loadLeaflet();
  } catch { return; }
  const L = window.L;
  if (!el.isConnected || document.getElementById("stayModalMap") !== el || openSheetStayId !== stay.id) return;
  destroyStayModalMap();
  const map = L.map(el, { scrollWheelZoom: false, zoomControl: true, attributionControl: true, maxZoom: 19, zoomSnap: 0.5 });
  stayModalMap = map;
  map.setView([stay.lat, stay.lng], 13);
  sharedMaps.attachBasemap(L, map);
  const pin = L.divIcon({ className: "stay-map-pin", html: '<span>' + sharedMaps.mapIconSvg("stays") + '<b>This stay</b></span>', iconSize: [0, 0] });
  L.marker([stay.lat, stay.lng], { icon: pin, zIndexOffset: 600, title: stay.name }).addTo(map);
  const cityBounds = [[stay.lat, stay.lng]];
  const allBounds = [[stay.lat, stay.lng]];
  for (const area of (stay.exploreItemId ? [] : live.enabled ? (liveTripAnchor(stay) ? [{ ...liveTripAnchor(stay), kind: "venue" }] : []) : KEY_PLACES)) {
    const icon = L.divIcon({ className: "stay-map-area" + (area.kind === "venue" ? " venue" : ""), html: '<span><b>' + esc(area.name) + '</b></span>', iconSize: [0, 0] });
    L.marker([area.lat, area.lng], { icon, zIndexOffset: area.kind === "venue" ? 400 : 100, title: area.name, interactive: false }).addTo(map);
    allBounds.push([area.lat, area.lng]);
    if (area.kind !== "venue") cityBounds.push([area.lat, area.lng]);
  }
  const localCity = sharedMaps.tripViewPoints({
    places: cityBounds.map(p => ({ lat: Number(p[0]), lng: Number(p[1]) })),
    cities: [], center: [Number(stay.lat), Number(stay.lng)], city: null,
  });
  const fitCity = () => { sharedMaps.fitMapPoints(map, localCity, el, false, 14); sharedMaps.layoutExistingMap(map); };
  const fitAll = () => { sharedMaps.fitMapPoints(map, allBounds.map(p => [Number(p[0]), Number(p[1])]), el, false, 13); sharedMaps.layoutExistingMap(map); };
  fitCity();
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "stay-map-venue-btn";
  toggle.textContent = "Meetup spot";
  let showingVenue = false;
  L.DomEvent.disableClickPropagation(toggle);
  const watcher = sharedMaps.watchMapResize(map, () => { if (showingVenue) fitAll(); else fitCity(); });
  toggle.addEventListener("click", e => {
    e.stopPropagation();
    showingVenue = !showingVenue;
    watcher.reset();
    if (showingVenue) fitAll(); else fitCity();
    toggle.textContent = showingVenue ? "Back to the city" : "Meetup spot";
  });
  if (!stay.exploreItemId) el.appendChild(toggle);
  let frame = 0;
  map.on("moveend", () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { if (el.isConnected) sharedMaps.layoutExistingMap(map); });
  });
  map.on("unload", () => cancelAnimationFrame(frame));
}

function openStaySheet(stayId) {
  const stay = getStay(stayId);
  if (!stay) return;
  const dateWin = exploreDateWindow();
  const nights = stay.cityStop?.nights || dateWin.nights;
  const totalUsd = getStayCostForNights(stay, nights);
  const split = safePerPerson(totalUsd, nights);
  const t = getTally(stay.id);
  const stayWindowLine = stay.cityStop ? `${stay.cityStop.city} · ${cityRange(stay.cityStop)}` : formatStayWindowShort(dateWin);

  const content = prepDetailSheet();
  content.innerHTML = `
    ${HERO_CLOSE_BTN}
    <div class="sheet-body">
      ${SHEET_TOP}
      ${sheetHeroHtml(galleryHtml(stay, "sheet"))}
      <div class="sheet-head">
        <div>
          <div class="sheet-title">${esc(stay.name)}</div>
          ${stay.weddingHotel ? `<div style="margin:4px 0">${WEDDING_BADGE_INLINE}</div>` : ""}
          <div class="sheet-sub">${stay.exploreItemId ? esc([stay.stars ? `${stay.stars}-star hotel` : "Hotel", stay.area, stay.rating != null ? `★ ${stay.rating}` : ""].filter(Boolean).join(" · ")) : `${esc(stay.categoryLabel)} · ${esc(stay.area)} · ★ ${esc(stay.rating)} (${esc(stay.reviews)})`}</div>
          <div class="sheet-dates" data-stay-dates>${esc(stayWindowLine)}</div>
        </div>
      </div>
      ${sheetAvsRow(stay.id)}

      <div class="split-grid">
        ${split?.pp != null ? `<div class="split-box"><div class="lbl">Per person (${nights} night${nights === 1 ? "" : "s"})</div><div class="val">${fmt(split.pp)}</div></div>
        <div class="split-box"><div class="lbl">Per person per night</div><div class="val">${split.ppn != null ? fmt(split.ppn) : "–"}</div></div>` : `<div class="split-box"><div class="lbl">Price</div><div class="val" style="font-size:15px">${GROUP_RATE}</div></div>`}
      </div>

      <div class="sheet-sec">
        <h4>Setup &amp; location</h4>
        <div>${esc(stay.setup || stay.area)}</div>
        ${live.enabled ? (liveVenueDistance(stay) ? `<div class="muted" style="margin-top:4px">${esc(liveVenueDistance(stay))}</div>` : "") : stay.vinuelas ? `<div class="muted" style="margin-top:4px">${esc(stay.vinuelas)} to the meetup spot</div>` : ""}
        ${stay.lat != null && stay.lng != null ? `<div class="stay-modal-map" id="stayModalMap" aria-label="Map showing ${esc(stay.name)} and key areas"></div>` : ""}
      </div>

      ${stay.pros?.length || stay.cons?.length ? `<div class="sheet-sec">
        <h4>Pros &amp; trade-offs</h4>
        <ul>${(stay.pros || []).map(x => `<li>${esc(x)}</li>`).join("")}${(stay.cons || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      </div>` : ""}

      ${commentsBlock(stay.id, t)}
    </div>
    ${sheetFootHtml(stay.id, sheetFootCtaListing(stay))}
  `;
  openSheetStayId = stay.id;
  showSheet();
  wireGalleries(content);
  wireVotes(content, "data-sheetvote");
  wireSheetClose(stay.id);
  renderStayModalMap(stay);
}
/* ---------------- results ---------------- */
function getParticipation() {
  let peopleVoted = 0;
  const list = activeProfiles().map(p => {
    const cnt = Object.values(state.votes[p.id] || {}).filter(v => v?.vote).length;
    if (cnt > 0) peopleVoted += p.people;
    return { ...p, done: cnt > 0, cnt };
  });
  return { peopleVoted, list };
}

function syncSegThumb(animateIt = true) {
  const seg = document.getElementById("resTabPills");
  const thumb = document.getElementById("segThumb");
  const active = seg.querySelector(".cat-pill.active");
  if (!active || !active.offsetWidth) return;
  thumb.style.width = active.offsetWidth + "px";
  const left = active.offsetLeft - 4;
  if (M && animateIt) anim(thumb, { x: left }, SPRING);
  else thumb.style.transform = `translateX(${left}px)`;
}

function getAllActivityItems() {
  const out = [];
  const seen = new Set();
  for (const slot of ACTIVITY_SLOTS) {
    for (const item of getSlotItems(slot)) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({
        id: item.id,
        kind: "activity",
        slotId: slot.id,
        slotLabel: slot.label,
        title: item.name,
        sub: `Activity · ${slot.label}`,
        priceUsd: null,
        t: getTally(item.id),
        open: () => {
          setNav("explore");
          setExploreTab("activities");
          requestAnimationFrame(() => openExplorePickSheet(findPick(item.optId || item.id) || item));
        }
      });
    }
  }
  return out;
}

function resolveItem(itemId) {
  const f = getFlight(itemId);
  if (f) {
    return {
      id: f.id,
      kind: "flight",
      title: `${f.airline} · ${f.dates}`,
      sub: `Flight · ${f.stops === 0 ? "Nonstop" : live.enabled ? (f.stops + (f.stops === 1 ? " stop" : " stops") + (f.hub ? " via " + f.hub : "")) : "1 stop via " + f.hub} · ${fmt(f.ppUsd)} pp`,
      priceUsd: f.ppUsd,
      open: () => openFlightSheet(f.id)
    };
  }
  const stay = getStay(itemId);
  if (stay) {
    const nights = getSelectedNights();
    const tot = getStayCostForNights(stay, nights);
    return {
      id: stay.id,
      kind: "stay",
      title: stay.name,
      sub: `Stay · ${stay.area} · ${tot != null ? `${fmt(tot / groupSize())} pp (${nights}n)` : GROUP_RATE}`,
      priceUsd: tot != null ? tot / groupSize() : null,
      open: () => openStaySheet(stay.id)
    };
  }
  if (itemId && itemId.startsWith("act-")) {
    const hit = getAllActivityItems().find(a => a.id === itemId);
    if (hit) return hit;
    return { id: itemId, kind: "activity", title: "Activity", sub: "Activity", priceUsd: null, open: null };
  }
  const pick = typeof resolveExplorePick === "function" ? resolveExplorePick(itemId) : null;
  if (pick) {
    const kind = pickIsFood(pick) ? "food" : "activity";
    return {
      id: pick.id,
      kind,
      title: pick.name || "Place",
      sub: [kind === "food" ? "Food" : "Activity", pick.area, pick.tag].filter(Boolean).join(" · "),
      priceUsd: null,
      open: () => openExplorePickSheet(pick)
    };
  }
  const actHit = getAllActivityItems().find(a => a.id === itemId);
  if (actHit) return actHit;
  // Never surface raw ids in the feed; keep a short readable fallback.
  const fallback = String(itemId || "Option")
    .replace(/^rec-mr-/, "")
    .replace(/^xp-/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  const pretty = fallback ? fallback.replace(/\b\w/g, c => c.toUpperCase()) : "Option";
  return { id: itemId, kind: "other", title: pretty, sub: "", priceUsd: null, open: null };
}

function relTime(iso) {
  if (!iso) return "earlier";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "earlier";
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return mins + "m ago";
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + "h ago";
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return days + "d ago";
  const d = new Date(ts);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Compact relative time for notification rows (`2m`, `3h`, `1d`). */
function feedRelTime(iso) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return mins + "m";
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + "h";
  const days = Math.floor(hrs / 24);
  if (days < 7) return days + "d";
  const d = new Date(ts);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function feedTitleShort(title) {
  const t = String(title || "").trim();
  if (!t) return "option";
  // Prefer the leading name before a middle-dot separator (e.g. airline · dates).
  const cut = t.split(/\s·\s/)[0];
  return (cut || t).slice(0, 42);
}

function feedSnippetText(raw) {
  const t = String(raw || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  return t.length > 72 ? t.slice(0, 69) + "…" : t;
}

/** Shared ranking: require at least one Yes; never crown Maybe-only; show ties honestly (no price tie-break for leadership). */
function rankOptions(candidates) {
  const withVotes = candidates.filter(c => c.t && c.t.details && c.t.details.length > 0);
  const positive = withVotes.filter(c => c.t.yesPpl > 0 && c.t.score > 0);
  if (!positive.length) {
    return { status: withVotes.length ? "no-positive" : "empty", leaders: [], ranked: [] };
  }
  // Sort for display only — leadership ties ignore price.
  const ranked = [...positive].sort((a, b) =>
    b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.t.noPpl - b.t.noPpl || byPriceNullLast(a.priceUsd, b.priceUsd)
  );
  const top = ranked[0];
  const tied = ranked.filter(c => c.t.score === top.t.score && c.t.yesPpl === top.t.yesPpl && c.t.noPpl === top.t.noPpl);
  if (tied.length > 1) return { status: "tie", leaders: tied, ranked };
  return { status: "lead", leaders: [top], ranked };
}
function pickLeader(candidates) {
  return rankOptions(candidates);
}

function isCaptainProfile(pid) {
  if (!pid) return false;
  if (live.enabled) return getProfile(pid)?.tag === "Captain";
  // Plan demo: first roster member is Captain; React trips use isLeader/Captain role.
  const p = getProfile(pid);
  if (p && (p.role === "Captain" || p.isCaptain || p.isLeader)) return true;
  return PROFILES[0] && PROFILES[0].id === pid;
}

function loadLocks() {
  try {
    const raw = JSON.parse(readTripCache("locks") || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch { return {}; }
}
function saveLocks(locks) {
  try {
    localStorage.setItem(tripStorageKey("locks"), JSON.stringify(locks || {}));
  } catch {}
}
function getItemLock(itemId) {
  return Boolean((state.locks || loadLocks())[itemId]);
}
function setItemLock(itemId, locked) {
  if (!state.locks) state.locks = loadLocks();
  if (locked) state.locks[itemId] = true;
  else delete state.locks[itemId];
  saveLocks(state.locks);
}
function autoLockUncontested(itemId, tally) {
  if (!tally || getItemLock(itemId)) return;
  if (tally.yesPpl >= majorityNeed() && tally.noPpl === 0) {
    // Uncontested majority Yes with no opposing No → auto-lock
    setItemLock(itemId, true);
  }
}

function renderRoundBar(part, r2Flight, r2Stay) {
  const el = document.getElementById("roundBar");
  if (!el) return;
  // P2: Drop Final round / Levels 1–3. Quiet captain lock hint only.
  el.innerHTML = "";
}

function renderFinalSchedule(r2Flight, r2Stay) {
  const el = document.getElementById("finalSchedule");
  if (!el) return;
  if (!r2Flight.locked && !r2Stay.locked) { el.innerHTML = ""; return; }

  const f = r2Flight.locked ? getFlight(r2Flight.locked.itemId) : null;
  const st = r2Stay.locked ? getStay(r2Stay.locked.itemId) : null;
  const nights = getSelectedNights();
  const stTot = st ? getStayCostForNights(st, nights) : null;
  const bothLocked = Boolean(f && st);

  // Build chosen/leading activities by slot
  const actsBySlot = new Map();
  for (const slot of ACTIVITY_SLOTS) {
    const items = getSlotItems(slot)
      .map(it => ({ it, t: getTally(it.id) }))
      .filter(x => x.t.score > 0)
      .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl);
    if (items.length) actsBySlot.set(slot.id, items.slice(0, 2));
  }

  const { arrive: schedArrive, depart: schedDepart, all: schedAll } = tripRange();
  const schedDays = TRIP_DAYS
    .filter(d => schedAll || (d.date >= schedArrive && d.date <= schedDepart))
    .map(d => ({
      label: d.label,
      date: d.date,
      slots: ACTIVITY_SLOTS.filter(s => s.date === d.date).map(s => s.id),
    }));

  const daysHtml = bothLocked ? `
    <div class="sched-days">
      ${schedDays.map(day => {
        const anchors = WEDDING_EVENTS.filter(e => e.date === day.date).map(e => `
          <div class="sched-ev anchor" data-item-link="${esc(itemValue("plan", e.id))}" role="button" tabindex="0">
            <span class="t">${esc(e.end ? e.start + "–" + e.end : e.start)}</span>
            <span class="n">${esc(e.title)}${e.place ? " · " + esc(e.place) : ""}</span>
          </div>
        `).join("");
        const acts = day.slots.flatMap(sid => (actsBySlot.get(sid) || []).map(({ it, t }) => {
          const timesTxt = t.times.length ? t.times.map(x => x.time).join(" / ") : "Flexible";
          return `
            <div class="sched-ev flex" data-item-link="${esc(itemValue("activity", it.id))}" role="button" tabindex="0">
              <span class="t">${esc(timesTxt)}</span>
              <span class="n">${esc(it.name)} <span class="muted">(${t.yesPpl}/${groupSize()} yes)</span></span>
            </div>
          `;
        })).join("");
        return `
          <div class="sched-day">
            <div class="sched-day-lbl">${esc(day.label)}</div>
            <div class="sched-ev-list">${anchors}${acts || '<div class="sched-ev flex"><span class="t">Free</span><span class="n muted">No activities voted yet</span></div>'}</div>
          </div>
        `;
      }).join("")}
    </div>
  ` : "";

  el.innerHTML = `
    <section class="sched-box" aria-label="Final schedule">
      <div class="sched-head">
        <div>
          <span class="sched-meta">${bothLocked ? "Plan locked · Final schedule" : (f ? "Flight locked" : "Stay locked")}</span>
          <div class="sched-title">${bothLocked ? "Everyone's plan is locked" : "Finish the remaining category below"}</div>
        </div>
      </div>
      <div class="sched-cards">
        ${f ? `
          <div class="sched-card" data-item-link="${esc(itemValue("flight", f.id))}" role="button" tabindex="0">
            <div class="sched-card-k">Locked flight · ${r2Flight.locked.ppl}/${groupSize()} agreed</div>
            <div class="sched-card-n">${esc(f.airline)} · ${esc(f.dates)}</div>
            <div class="sched-card-s">${f.stops === 0 ? "Nonstop" : "via " + esc(f.hub)} · ${customFlightLegs(f) ? customFlightLegs(f).map(l => `${esc(l.from)} ${esc(l.dep)} → ${esc(l.to)} ${esc(l.arr)}`).join(" / ") : `${esc(activeFlightRoute().origin)} ${esc(f.outDep)} → ${esc(activeFlightRoute().dest)} ${esc(f.outArr)} / ${esc(activeFlightRoute().dest)} ${esc(f.retDep)} → ${esc(activeFlightRoute().origin)} ${esc(f.retArr)}`}</div>
            <div class="sched-card-s"><strong>${fmt(f.ppUsd)} per person</strong></div>
          </div>
        ` : ""}
        ${st ? `
          <div class="sched-card" data-item-link="${esc(itemValue("stay", st.id))}" role="button" tabindex="0">
            <div class="sched-card-k">Locked stay · ${r2Stay.locked.ppl}/${groupSize()} agreed</div>
            <div class="sched-card-n">${esc(st.name)}</div>
            <div class="sched-card-s">${live.enabled ? [liveStayCategoryLabel(st), st.area].filter(Boolean).map(esc).join(" · ") : esc(st.categoryLabel) + " · " + esc(st.area)} · ${stTot != null ? `<strong>${fmt(stTot / groupSize())} pp</strong> (${nights}n)` : GROUP_RATE}</div>
            ${listingUrl(st) ? `<a class="sched-card-link" href="${esc(listingUrl(st))}" target="_blank" rel="noopener">View original listing ↗</a>` : ""}
          </div>
        ` : ""}
      </div>
      ${daysHtml}
      <div class="sched-note">
        <span>Activities remain editable in Plan → Activities.</span>
        <button type="button" class="r2-btn ghost" id="schedEditActs">Edit activities</button>
      </div>
    </section>
  `;
  document.getElementById("schedEditActs")?.addEventListener("click", () => { setNav("plan"); setPlanTab("activities"); });
}

function renderRound2Box(r2Flight, r2Stay) {
  const el = document.getElementById("round2Box");
  if (!el) return;
  const nights = getSelectedNights();
  const anyProposed = r2Flight.options.length + r2Stay.options.length > 0;
  const r2Open = state.r2Expanded == null ? anyProposed : state.r2Expanded;
  const lockTxt = (r2, k) => r2.locked ? `${k} locked` : (r2.options.length ? `${k}: ${r2.options.length} proposed` : `${k}: not started`);
  const r2SummaryLine = `${lockTxt(r2Flight, "Flight")} · ${lockTxt(r2Stay, "Stay")}`;

  const renderCat = (kind, label, r2, shortlist) => {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const proposedIds = new Set(r2.options.map(o => o.itemId));
    const optsHtml = r2.options.length ? r2.options.map((o, i) => {
      const info = resolveItem(o.itemId);
      const isMine = r2.myPick === o.itemId;
      const isLocked = r2.locked?.itemId === o.itemId;
      const pct = Math.min(100, (o.ppl / groupSize()) * 100);
      const avs = o.voters.map(p => `<button type="button" class="voter-av yes" data-open-choices="${esc(p.id)}" title="${esc(p.label + " · view choices")}" aria-label="${esc("View " + p.label + "'s choices")}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : esc(p.initials)}</button>`).join("");
      return `
        <div class="r2-opt ${isMine ? "mine" : ""} ${isLocked ? "locked" : ""}">
          <div class="r2-opt-top">
            <div>
              <div class="r2-opt-tag">Option ${letters[i] || (i + 1)} · proposed by ${esc(o.proposer)}</div>
              <div class="r2-opt-name">${esc(info.title)}</div>
              <div class="r2-opt-meta">${info.sub}</div>
            </div>
            ${isLocked ? '<span class="fp-muted">Locked</span>' : ""}
          </div>
          <div class="r2-opt-bar"><div class="r2-opt-fill" style="width:${pct}%"></div></div>
          <div class="r2-opt-foot">
            <div style="display:flex;align-items:center;gap:8px">
              <span class="voter-avs">${avs}</span>
              <span class="r2-opt-cnt">${o.ppl}/${groupSize()} ${isLocked ? "majority" : "(need " + majorityNeed() + ")"}</span>
            </div>
            <button type="button" class="r2-btn ${isMine ? "active" : ""}" data-r2-accept="${kind}:${esc(o.itemId)}">${isMine ? "Accepted ✓" : "Accept"}</button>
          </div>
        </div>
      `;
    }).join("") : '<div class="fp-sub">No final proposal yet. Pick an option below to start the final round.</div>';

    const avail = shortlist.filter(x => !proposedIds.has(x.id));
    const pickHtml = avail.length ? `
      <div class="r2-pick-row">
        ${travisSelectHtml({
          variant: "boxed",
          align: "start",
          ariaLabel: `Propose final ${kind}`,
          value: "",
          options: [
            { value: "", label: `Propose ${r2.options.length ? "another option…" : "Option A…"}` },
            ...avail.map((x) => ({ value: x.id, label: x.label })),
          ],
          attrs: { "data-r2-select": kind },
        })}
        <button type="button" class="r2-btn" data-r2-propose="${kind}">Propose</button>
      </div>
    ` : "";

    const clearHtml = r2.myPick ? `<button type="button" class="r2-btn ghost" style="align-self:flex-start" data-r2-clear="${kind}">Withdraw my pick</button>` : "";

    return `
      <div class="r2-cat">
        <div class="r2-cat-head">
          <span class="r2-cat-kicker">${label}</span>
          <span class="fp-muted">${r2.locked ? "Locked (" + r2.locked.ppl + "/" + groupSize() + ")" : (r2.options.length ? r2.options.length + " proposed" : "Open")}</span>
        </div>
        ${optsHtml}
        ${pickHtml}
        ${clearHtml}
      </div>
    `;
  };

  const fltShortlist = FLIGHTS.map(f => ({ id: f.id, t: getTally(f.id), label: `${f.airline} (${f.dates}) · ${moneyText(f.ppUsd)} pp${getTally(f.id).yesPpl ? " · " + getTally(f.id).yesPpl + "/" + groupSize() + " yes" : ""}`, price: f.ppUsd }))
    .sort((a, b) => b.t.score - a.t.score || a.price - b.price).slice(0, 10);
  const stayShortlist = STAYS.map(s => {
    const tot = getStayCostForNights(s, nights);
    const t = getTally(s.id);
    return { id: s.id, t, label: `${s.name} (${s.area}) · ${tot != null ? moneyText(tot / groupSize()) + " pp" : GROUP_RATE}${t.yesPpl ? " · " + t.yesPpl + "/" + groupSize() + " yes" : ""}`, price: tot ?? Infinity };
  }).sort((a, b) => b.t.score - a.t.score || a.price - b.price).slice(0, 10);

  destroyTravisSelectsIn(el);
  el.innerHTML = `
    <section class="r2-box compact ${r2Open ? "open" : ""}" aria-label="Final round">
      <button type="button" class="r2-toggle" id="r2Toggle" aria-expanded="${r2Open}">
        <div>
          <div class="r2-title">Final round · Propose &amp; lock</div>
          <div class="r2-sub">${r2SummaryLine}</div>
        </div>
        <span class="chev" aria-hidden="true">⌄</span>
      </button>
      <div class="r2-body ${r2Open ? "" : "hidden"}">
      <div class="r2-sub" style="margin-bottom:10px">Pick your final flight or stay. ${majorityNeed()} of ${groupSize()} people (couples count as 2) locks it.</div>
      <div class="r2-grid">
        ${renderCat("flight", "Final flight", r2Flight, fltShortlist)}
        ${renderCat("stay", "Final stay", r2Stay, stayShortlist)}
      </div>
      </div>
    </section>
  `;

  mountAllTravisSelects(el);
  el.querySelectorAll("[data-r2-accept]").forEach(btn => {
    btn.addEventListener("click", () => {
      const [kind, itemId] = btn.dataset.r2Accept.split(":");
      const cur = (kind === "flight" ? r2Flight : r2Stay).myPick;
      castRound2(kind, cur === itemId ? "" : itemId);
    });
  });
  el.querySelectorAll("[data-r2-propose]").forEach(btn => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.r2Propose;
      const sel = el.querySelector(`[data-r2-select="${kind}"]`);
      if (!sel || !sel.value) { showToast("Choose an option first"); return; }
      castRound2(kind, sel.value);
    });
  });
  el.querySelectorAll("[data-r2-clear]").forEach(btn => {
    btn.addEventListener("click", () => castRound2(btn.dataset.r2Clear, ""));
  });
  document.getElementById("r2Toggle")?.addEventListener("click", () => { state.r2Expanded = !r2Open; renderRound2Box(r2Flight, r2Stay); });
}

function renderFinalPicks(part) {
  const el = document.getElementById("finalPicks");
  if (!el) return;
  const nights = getSelectedNights();

  const fltCands = FLIGHTS.map(f => ({
    id: f.id, title: `${f.airline} · ${f.dates}`, sub: `${f.stops === 0 ? "Nonstop" : live.enabled ? (f.stops + (f.stops === 1 ? " stop" : " stops") + (f.hub ? " via " + f.hub : "")) : "1 stop via " + f.hub} · ${fmt(f.ppUsd)} per person`, priceUsd: f.ppUsd, t: getTally(f.id), open: null
  }));
  const stayCands = STAYS.map(stay => {
    const tot = getStayCostForNights(stay, nights);
    return {
      id: stay.id, title: stay.name, sub: `${stay.area} · ${tot != null ? `${fmt(tot / groupSize())} per person (${nights}n)` : GROUP_RATE}`, priceUsd: tot != null ? tot / groupSize() : null, t: getTally(stay.id), open: () => openStaySheet(stay.id)
    };
  });
  const actCands = getAllActivityItems();

  const fltPick = pickLeader(fltCands);
  const stayPick = pickLeader(stayCands);
  const topActs = actCands
    .filter(a => a.t.details.length > 0 && a.t.score > 0)
    .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.t.noPpl - b.t.noPpl)
    .slice(0, 3);

  const statusCls = part.peopleVoted >= majorityNeed() ? "ready" : (part.peopleVoted > 0 ? "early" : "");
  const statusText = part.peopleVoted === 0
    ? "No votes yet"
    : part.peopleVoted < majorityNeed()
      ? `Early lead · ${part.peopleVoted} of ${groupSize()} voted`
      : part.peopleVoted < groupSize()
        ? `${part.peopleVoted} of ${groupSize()} voted`
        : `All ${groupSize()} voted`;

  const renderSlotCard = (kicker, pick, emptyCta, emptyNav) => {
    if (pick.status === "empty" || pick.status === "no-positive") {
      return `
        <div class="fp-item">
          <div class="fp-kicker-row"><span class="fp-kicker">${kicker}</span><span class="fp-muted">Waiting</span></div>
          <div class="fp-sub">${pick.status === "no-positive" ? "Only No votes so far. No leader yet." : "No votes yet."}</div>
          <button type="button" class="fp-cta" data-fp-nav="${emptyNav}">${emptyCta}</button>
        </div>
      `;
    }
    if (pick.status === "tie") {
      const top = pick.leaders[0];
      return `
        <div class="fp-item">
          <div class="fp-kicker-row"><span class="fp-kicker">${kicker}</span><span class="fp-badge tie">Tied (${pick.leaders.length})</span></div>
          <div class="fp-sub">Tied at ${top.t.yesPpl}/${groupSize()} yes${top.t.maybePpl ? ` · ${top.t.maybePpl} maybe` : ""}. Needs more votes to break the tie.</div>
          <div class="fp-tie-list">
            ${pick.leaders.slice(0, 3).map(c => `
              <div class="fp-tie-opt ${c.open ? "clickable" : ""}" ${c.open ? `data-fp-stay="${esc(c.id)}"` : ""}>
                <strong>${esc(c.title)}</strong>
                <span>${c.priceUsd != null ? fmt(c.priceUsd) + " pp" : GROUP_RATE}</span>
              </div>
            `).join("")}
          </div>
          <div class="fp-meta">${voterAvatars(top.id)}</div>
        </div>
      `;
    }
    const win = pick.leaders[0];
    const locked = getItemLock(win.id);
    autoLockUncontested(win.id, win.t);
    const nowLocked = getItemLock(win.id);
    const badgeTxt = nowLocked
      ? "Locked"
      : part.peopleVoted < majorityNeed()
        ? "Early lead"
        : (win.t.noPpl > 0 ? `Leads (${win.t.noPpl} no)` : (win.t.yesPpl >= majorityNeed() ? "Leading pick" : "Leading"));
    const captain = isCaptainProfile(state.profileId);
    const lockBtn = captain
      ? `<button type="button" class="fp-cta" data-fp-lock="${esc(win.id)}" data-fp-lock-on="${nowLocked ? "0" : "1"}">${nowLocked ? "Unlock" : "Lock pick"}</button>`
      : "";
    return `
      <div class="fp-item ${win.open ? "clickable" : ""}" ${win.open ? `data-fp-stay="${esc(win.id)}"` : ""}>
        <div class="fp-kicker-row"><span class="fp-kicker">${kicker}</span><span class="fp-muted">${badgeTxt}</span></div>
        <div class="fp-name">${esc(win.title)}</div>
        <div class="fp-sub">${win.sub}</div>
        <div class="fp-meta">
          <span class="fp-tally">${win.t.yesPpl}/${groupSize()} yes${win.t.maybePpl ? ` · ${win.t.maybePpl} maybe` : ""}${win.t.noPpl ? ` · ${win.t.noPpl} no` : ""}</span>
          ${voterAvatars(win.id)}
        </div>
        ${lockBtn}
      </div>
    `;
  };

  const actCardHtml = topActs.length ? `
    <div class="fp-item">
      <div class="fp-kicker-row"><span class="fp-kicker">Activities</span><span class="fp-muted">${topActs.length} leading</span></div>
      <div class="fp-tie-list">
        ${topActs.map(a => `
          <div class="fp-tie-opt">
            <div>
              <strong>${esc(a.title)}</strong>
              <div style="font-size:11px;color:var(--muted)">${esc(a.slotLabel)}${a.t.times.length ? " · " + esc(a.t.times.map(x => x.time).join(", ")) : ""}</div>
            </div>
            <span>${a.t.yesPpl}/${groupSize()} yes</span>
          </div>
        `).join("")}
      </div>
    </div>
  ` : `
    <div class="fp-item">
      <div class="fp-kicker-row"><span class="fp-kicker">Activities</span><span class="fp-muted">Waiting</span></div>
      <div class="fp-sub">No activity votes yet.</div>
      <button type="button" class="fp-cta" data-fp-nav="activities">Vote in Explore</button>
    </div>
  `;

  const comboTotal = (fltPick.status === "lead" && stayPick.status === "lead" && fltPick.leaders[0].priceUsd != null && stayPick.leaders[0].priceUsd != null)
    ? `<div class="fp-total"><span>Leading flight + stay (${nights} nights)</span><strong>${fmt(fltPick.leaders[0].priceUsd + stayPick.leaders[0].priceUsd)} per person</strong></div>`
    : "";

  el.innerHTML = `
    <section class="fp-box" aria-label="Final picks">
      <div class="fp-head">
        <div class="fp-title">Round 1 · Leading picks</div>
        <span class="fp-status ${statusCls}">${statusText}</span>
      </div>
      <div class="fp-grid">
        ${renderSlotCard("Flight", fltPick, "Browse flights", "flights")}
        ${renderSlotCard("Stay", stayPick, "Browse stays", "stays")}
        ${actCardHtml}
      </div>
      ${comboTotal}
    </section>
  `;

  el.querySelectorAll("[data-fp-stay]").forEach(node => {
    node.addEventListener("click", () => openStaySheet(node.dataset.fpStay));
  });
  el.querySelectorAll("[data-fp-nav]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.fpNav;
      if (target === "activities") { setNav("explore"); setExploreTab("activities"); }
      else setNav(target);
    });
  });
  el.querySelectorAll("[data-fp-lock]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      if (!isCaptainProfile(state.profileId)) {
        showToast("Only the Captain can lock picks");
        return;
      }
      const id = btn.dataset.fpLock;
      const on = btn.dataset.fpLockOn === "1";
      setItemLock(id, on);
      if (!live.enabled) try {
        fetch("/api/trip-state?trip=" + encodeURIComponent(activeTripId()), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "locks", tripId: activeTripId(), locks: state.locks }),
        }).catch(() => {});
      } catch {}
      renderResults();
      renderCalendar?.();
      showToast(on ? "Pick locked" : "Pick unlocked", "check");
    });
  });
}

function getActivityFeedEntries() {
  const out = [];
  const seen = new Set();

  // Live Postgres activity (members, votes, Tab, bookings) for real trips.
  for (const n of (live.enabled ? live.serverNotifications : []) || []) {
    if (!n || !n.id) continue;
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    out.push({
      voter: n.actorName || "travis",
      itemId: "",
      action: "server",
      kind: n.kind,
      name: n.title,
      comment: n.body || "",
      at: n.at || null,
      serverId: n.id,
      serverUnread: Boolean(n.unread),
      serverTarget: n.target || null,
      bookingType: n.bookingType || null,
    });
  }

  for (const ev of (state.activity || [])) {
    if (!ev || !ev.voter) continue;
    const voter = renameLegacyProfile(ev.voter);
    const key = [voter, ev.itemId || "", ev.action || ev.vote || "", ev.at || ""].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...ev, voter });
  }

  // Notes threads show up in the bell, and a note that @tags someone says so.
  for (const [itemId, list] of Object.entries(state.notes || {})) {
    for (const n of (Array.isArray(list) ? list : [])) {
      if (!n || !n.text || n.pending) continue;
      out.push({ voter: renameLegacyProfile(n.by), itemId, action: "note", comment: n.text, mentions: mentionsIn(n.text), at: n.at || null });
    }
  }

  // Synthesize from current votes for existing production votes that predate activity[]
  // Skip when live server notifications already cover Postgres votes.
  if (!live.enabled) {
    for (const p of PROFILES) {
      const items = state.votes[p.id] || {};
      for (const [itemId, entry] of Object.entries(items)) {
        if (!entry || (!entry.vote && !entry.comment)) continue;
        const already = out.some(e => e.voter === p.id && e.itemId === itemId && (!entry.at || e.at === entry.at || !e.at));
        if (already) continue;
        out.push({
          voter: p.id,
          itemId,
          vote: entry.vote || null,
          prevVote: null,
          proposedTime: entry.proposedTime || "",
          comment: entry.comment || "",
          at: entry.at || null
        });
      }
    }
  }

  out.sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : 0;
    const tb = b.at ? Date.parse(b.at) : 0;
    return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
  });
  return out;
}

function renderActivityFeed() {
  const el = document.getElementById("activityFeed");
  if (!el) return;
  const seen = feedSeenAt();
  const readKeys = loadFeedReadKeys();
  const allEntries = getActivityFeedEntries().map(ev => ({ ev, info: resolveItem(ev.itemId) }));
  const unreadCount = allEntries.filter(x => isFeedEntryUnread(x.ev, seen, readKeys)).length;
  syncNotiMarkAllBtn(unreadCount);

  const rows = allEntries.length ? allEntries.slice(0, 40).map(({ ev, info }) => {
    const p = getProfile(ev.voter);
    const av = p
      ? `<button type="button" class="feed-av" data-open-choices="${esc(p.id)}" style="background:${p.color}" aria-label="${esc("View " + p.label + "'s choices")}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" loading="lazy" />` : esc(p.initials)}</button>`
      : `<button type="button" class="feed-av" data-open-choices="${esc(ev.voter)}" style="background:#6a6a6a" aria-label="${esc("View " + ev.voter + "'s choices")}">${esc(ev.voter.slice(0, 2).toUpperCase())}</button>`;
    const who = esc(p ? p.label : ev.voter);
    const title = esc(feedTitleShort(ev.name || info.title));
    let line = "";
    if (ev.action === "server") {
      line = `<strong>${esc(ev.name || "Update")}</strong>`;
    } else if (ev.action === "propose") {
      line = `<strong>${who}</strong> <span class="feed-verb">proposed</span> <strong>${title}</strong>`;
    } else if (ev.action === "r2-propose") {
      line = `<strong>${who}</strong> <span class="feed-verb">proposed</span> <strong>${title}</strong>`;
    } else if (ev.action === "r2-accept") {
      line = `<strong>${who}</strong> <span class="feed-verb">accepted</span> <strong>${title}</strong>`;
    } else if (ev.action === "note") {
      const tags = ev.mentions || [];
      const me = getProfile(state.profileId);
      const taggedMe = Boolean(me && tags.includes(me.label) && ev.voter !== state.profileId);
      if (taggedMe) line = `<strong>${who}</strong> <span class="feed-verb">mentioned you on</span> <strong>${title}</strong>`;
      else if (tags.length) line = `<strong>${who}</strong> <span class="feed-verb">tagged</span> <strong>${esc(tags[0])}</strong> <span class="feed-verb">on</span> <strong>${title}</strong>`;
      else line = `<strong>${who}</strong> <span class="feed-verb">noted on</span> <strong>${title}</strong>`;
    } else if (ev.action === "r2-lock") {
      line = `<span class="feed-verb">Locked</span> <strong>${title}</strong>`;
    } else if (ev.vote === "yes") {
      line = `<strong>${who}</strong> <span class="feed-verb">liked</span> <strong>${title}</strong>`;
    } else if (ev.vote === "maybe") {
      line = `<strong>${who}</strong> <span class="feed-verb">maybe on</span> <strong>${title}</strong>`;
    } else if (ev.vote === "no") {
      line = `<strong>${who}</strong> <span class="feed-verb">passed on</span> <strong>${title}</strong>`;
    } else {
      line = `<strong>${who}</strong> <span class="feed-verb">cleared</span> <strong>${title}</strong>`;
    }

    const snippet = feedSnippetText(ev.comment);
    const unread = ev.action === "server"
      ? Boolean(ev.serverUnread)
      : isFeedEntryUnread(ev, seen, readKeys);
    const entryKey = feedEntryKey(ev);
    const feedTarget = ev.action === "server"
      ? (parseItemValue(ev.serverTarget) || legacyServerNotificationTarget(ev))
      : (ev.itemId ? parseItemValue(String(ev.itemId)) : null);
    const bookingList = ev.action === "server" && ev.kind === "booking_confirmed" && !feedTarget;
    const clickable = Boolean(feedTarget) || bookingList;
    const time = feedRelTime(ev.at);
    return `
      <div class="feed-row${clickable ? " clickable" : ""}${unread ? " is-unread" : ""}"${clickable ? ` data-feed-open="${esc(feedTarget ? itemValue(feedTarget.kind, feedTarget.id) : "booking:" + (ev.bookingType || ""))}" role="button" tabindex="0"` : ""} data-feed-key="${esc(entryKey)}"${unread ? ' data-unread="1"' : ""}>
        ${av}
        <div class="feed-body">
          <div class="feed-line">${line}</div>
          ${snippet ? `<div class="feed-snippet">${esc(snippet)}</div>` : ""}
        </div>
        <div class="feed-meta">
          ${time ? `<div class="feed-time">${esc(time)}</div>` : ""}
          ${unread ? `<span class="feed-dot" aria-label="Unread"></span>` : ""}
        </div>
      </div>
    `;
  }).join("") : '<div class="feed-empty">No activity yet</div>';

  el.innerHTML = `<div class="feed-list">${rows}</div>`;

  el.querySelectorAll("[data-feed-open]").forEach(node => {
    node.addEventListener("keydown", e => {
      if (e.target === node && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); node.click(); }
    });
    node.addEventListener("click", () => {
      const key = node.dataset.feedKey || "";
      if (key) markFeedEntryReadByKey(key);
      updateBellBadge();
      node.classList.remove("is-unread");
      node.removeAttribute("data-unread");
      node.querySelector(".feed-dot")?.remove();
      const value = node.dataset.feedOpen || "";
      if (value.startsWith("booking:")) {
        void dlCloseOverlays().then(() => {
          const type = value.slice(8);
          if (type === "flight" || type === "stay") dlGo(type, "push");
          else if (type === "experience") dlGo("activity", "push");
          else setNav("home");
        });
        return;
      }
      const linked = parseItemValue(value);
      if (linked) void openItemLink(linked.id, linked.kind);
    });
  });
  updateBellBadge();
}

function renderResults() {
  renderDateProposals();
  const part = getParticipation();
  const sub = document.getElementById("votesSub");
  if (sub) sub.textContent = `${part.peopleVoted} of ${groupSize()} voted`;

  const strip = document.getElementById("partStrip");
  strip.innerHTML = part.list.map(p => `
    <div class="part ${p.done ? "done" : ""}" title="${esc(p.label)} · ${p.cnt} vote${p.cnt === 1 ? "" : "s"}">
      <button type="button" class="part-av${p.avatar ? " has-photo" : ""}" data-open-choices="${esc(p.id)}" style="background:${p.color}" aria-label="${esc("View " + p.label + "'s choices")}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="">` : esc(p.initials)}${p.done ? `<span class="part-check">${ICON.check}</span>` : ""}</button>
      <div class="part-name">${esc(p.label)}</div>
    </div>
  `).join("");

  const r2Flight = getRound2Summary("flight");
  const r2Stay = getRound2Summary("stay");
  renderFinalSchedule(r2Flight, r2Stay);
  // P2: Final round UI removed — captain locks winners instead.
  const r2El = document.getElementById("round2Box");
  if (r2El) r2El.innerHTML = "";

  let items = [];
  const nights = getSelectedNights();
  if (state.resTab === "all") {
    const flights = FLIGHTS.map(f => ({
      id: f.id, kind: "flight", title: `${f.airline} · ${f.dates}`,
      sub: `Flight · ${f.stops === 0 ? "Nonstop" : live.enabled ? (f.stops + (f.stops === 1 ? " stop" : " stops") + (f.hub ? " via " + f.hub : "")) : "1 stop via " + f.hub} · ${fmt(f.ppUsd)} per person`,
      priceUsd: f.ppUsd, t: getTally(f.id), open: null
    }));
    const stays = STAYS.map(stay => {
      const tot = getStayCostForNights(stay, nights);
      return { id: stay.id, kind: "stay", title: stay.name, sub: `Stay · ${stay.categoryLabel} · ${stay.area} · ${tot != null ? `${fmt(tot / groupSize())} per person (${nights} nights)` : GROUP_RATE}`, priceUsd: tot != null ? tot / groupSize() : null, t: getTally(stay.id), open: () => openStaySheet(stay.id) };
    });
    const acts = getAllActivityItems();
    const food = allFoodItems().map(r => ({
      id: r.id, kind: "food", title: r.name,
      sub: `Food · ${[r.area, r.tag].filter(Boolean).join(" · ")}`,
      priceUsd: null, t: getTally(r.id), open: () => openExplorePickSheet(r)
    }));
    const xp = allExploreActivities().map(a => ({
      id: a.id, kind: "activity", title: a.name,
      sub: `Activity · ${[a.area, a.tag].filter(Boolean).join(" · ")}`,
      priceUsd: null, t: getTally(a.id), open: () => openExplorePickSheet(a)
    }));
    // Deduplicate by id so slot calendar rows don't double-count Explore places
    const merged = [...flights, ...stays, ...food, ...xp, ...acts];
    const seen = new Set();
    items = merged.filter(it => {
      if (seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    });
  } else if (state.resTab === "flights") {
    items = FLIGHTS.map(f => ({
      id: f.id, kind: "flight", title: `${f.airline} · ${f.dates}`,
      sub: `${f.stops === 0 ? "Nonstop" : live.enabled ? (f.stops + (f.stops === 1 ? " stop" : " stops") + (f.hub ? " via " + f.hub : "")) : "1 stop via " + f.hub} · ${fmt(f.ppUsd)} per person`,
      priceUsd: f.ppUsd, t: getTally(f.id), open: null
    }));
  } else if (state.resTab === "stays") {
    items = STAYS.map(stay => {
      const tot = getStayCostForNights(stay, nights);
      return { id: stay.id, kind: "stay", title: stay.name, sub: `${stay.categoryLabel} · ${stay.area} · ${tot != null ? `${fmt(tot / groupSize())} per person (${nights} nights)` : GROUP_RATE}`, priceUsd: tot != null ? tot / groupSize() : null, t: getTally(stay.id), open: () => openStaySheet(stay.id) };
    });
  } else if (state.resTab === "activities") {
    const food = allFoodItems().map(r => ({
      id: r.id, kind: "food", title: r.name,
      sub: `Food · ${[r.area, r.tag].filter(Boolean).join(" · ")}`,
      priceUsd: null, t: getTally(r.id), open: () => openExplorePickSheet(r)
    }));
    const xp = allExploreActivities().map(a => ({
      id: a.id, kind: "activity", title: a.name,
      sub: `Activity · ${[a.area, a.tag].filter(Boolean).join(" · ")}`,
      priceUsd: null, t: getTally(a.id), open: () => openExplorePickSheet(a)
    }));
    const acts = getAllActivityItems();
    const merged = [...food, ...xp, ...acts];
    const seen = new Set();
    items = merged.filter(it => {
      if (seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    });
  } else {
    items = STAYS.map(stay => {
      const tot = getStayCostForNights(stay, nights);
      return { id: stay.id, kind: "stay", title: stay.name, sub: `${stay.categoryLabel} · ${stay.area} · ${tot != null ? `${fmt(tot / groupSize())} per person (${nights} nights)` : GROUP_RATE}`, priceUsd: tot != null ? tot / groupSize() : null, t: getTally(stay.id), open: () => openStaySheet(stay.id) };
    });
  }

  const votedInTab = items.filter(x => x.t.details.length > 0 || x.t.comments.length > 0).length;
  // Never strand Votes on an empty "Voted only" filter when nothing is voted yet.
  if (state.resVotedOnly && votedInTab === 0) state.resVotedOnly = false;
  const voBtn = document.getElementById("resVotedOnlyBtn");
  const nvBtn = document.getElementById("resNoVetoBtn");
  const rSel = document.getElementById("resSort");
  if (voBtn) {
    voBtn.classList.toggle("active", state.resVotedOnly);
    voBtn.setAttribute("aria-pressed", String(state.resVotedOnly));
    voBtn.innerHTML = "Voted" + (votedInTab ? `<span class="pill-cnt">· ${votedInTab}</span>` : "");
  }
  if (nvBtn) {
    nvBtn.classList.toggle("active", state.resNoVeto);
    nvBtn.setAttribute("aria-pressed", String(state.resNoVeto));
  }
  if (rSel && rSel.value !== state.resSort) rSel.value = state.resSort;

  let shown = items.slice();
  if (state.resVotedOnly) shown = shown.filter(x => x.t.details.length > 0 || x.t.comments.length > 0);
  if (state.resNoVeto) shown = shown.filter(x => x.t.noPpl === 0);

  if (state.resSort === "votes-desc") {
    shown.sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.t.noPpl - b.t.noPpl || b.t.details.length - a.t.details.length || byPriceNullLast(a.priceUsd, b.priceUsd));
  } else if (state.resSort === "yes-desc") {
    shown.sort((a, b) => b.t.yesPpl - a.t.yesPpl || b.t.score - a.t.score || a.t.noPpl - b.t.noPpl || byPriceNullLast(a.priceUsd, b.priceUsd));
  } else if (state.resSort === "price-asc") {
    shown.sort((a, b) => byPriceNullLast(a.priceUsd, b.priceUsd) || b.t.score - a.t.score);
  }

  const rCnt = document.getElementById("resCount");
  if (rCnt) rCnt.textContent = `${shown.length} option${shown.length === 1 ? "" : "s"}`;

  const listEl = document.getElementById("rankList");

  if (!shown.length) {
    listEl.classList.remove("votes-board");
    listEl.innerHTML = `<div class="empty">${state.resVotedOnly ? "No voted options in this tab yet." : "No options match these filters."}<br><button type="button" class="empty-btn" id="resResetBtn">Show all options</button></div>`;
    document.getElementById("resResetBtn")?.addEventListener("click", () => { state.resVotedOnly = false; state.resNoVeto = false; renderResults(); });
  } else {
    const topItem = shown[0];
    const hasPositiveTop = topItem && topItem.t.details.length > 0 && topItem.t.score > 0;
    const topTiedCount = hasPositiveTop
      ? shown.filter(x => x.t.score === topItem.t.score && x.t.yesPpl === topItem.t.yesPpl && x.t.noPpl === topItem.t.noPpl).length
      : 0;

    const rankCardHtml = (item, idx, opts = {}) => {
      const yPct = (item.t.yesPpl / groupSize()) * 100;
      const mPct = (item.t.maybePpl / groupSize()) * 100;
      const nPct = (item.t.noPpl / groupSize()) * 100;
      const isTopTied = !opts.board && hasPositiveTop && topTiedCount > 1 && item.t.score === topItem.t.score && item.t.yesPpl === topItem.t.yesPpl && item.t.noPpl === topItem.t.noPpl;
      const leader = opts.board
        ? idx === 0 && item.t.details.length > 0 && item.t.score > 0
        : idx === 0 && hasPositiveTop && topTiedCount === 1;
      const myVote = state.profileId ? state.votes[state.profileId]?.[item.id]?.vote : null;
      const badge = isTopTied ? '<span class="rank-top-badge tie">Tied</span>' : "";
      return `
        <article class="rank-card ${leader ? "leader" : ""}">
          <div class="rank-row rank-open" data-ropen="${esc(item.id)}" role="button" tabindex="0" aria-label="Open ${esc(item.title)}">
            <div class="rank-pos small">${idx + 1}</div>
            ${rankThumb(item)}
            <div class="rank-main">
              <div class="rank-title">${esc(item.title)}${badge}</div>
              <div class="rank-sub">${item.sub}</div>
            </div>
            <span class="rank-chev" aria-hidden="true">›</span>
          </div>
          <div class="rank-bar-wrap">
            <div class="rank-bar-yes" style="width:${yPct}%"></div>
            <div class="rank-bar-maybe" style="width:${mPct}%"></div>
            <div class="rank-bar-no" style="width:${nPct}%"></div>
          </div>
          <div class="rank-counts">
            <span class="y">${ICON.check}${item.t.yesPpl}</span>
            <span class="m">${ICON.maybe}${item.t.maybePpl}</span>
            <span class="n">${ICON.x}${item.t.noPpl}</span>
          </div>
          ${item.kind === "activity" ? renderTimeChips(item.t, item.id, false) : ""}
          ${voteButtons(item.id, myVote, "data-rvote")}
        </article>
      `;
    };

    const useBoard = isDesktopLayout() && state.resTab === "all";
    if (useBoard) {
      const cols = [
        { key: "flight", label: "Flights" },
        { key: "stay", label: "Stays" },
        { key: "food", label: "Food" },
        { key: "activity", label: "Activities" },
      ];
      listEl.classList.add("votes-board");
      // Hide empty category columns so Votes doesn't show four hollow "No picks yet" stacks
      listEl.innerHTML = cols.map(col => {
        const colItems = shown.filter(x => x.kind === col.key).slice(0, 6);
        if (!colItems.length) return "";
        return `<section class="votes-col" aria-label="${esc(col.label)}">
          <div class="votes-col-head">${esc(col.label)}</div>
          ${colItems.map((item, idx) => rankCardHtml(item, idx, { board: true })).join("")}
        </section>`;
      }).join("");
      if (!listEl.innerHTML.trim()) {
        listEl.classList.remove("votes-board");
        listEl.innerHTML = `<div class="empty">${state.resVotedOnly ? "No voted options in this tab yet." : "No options match these filters."}<br><button type="button" class="empty-btn" id="resResetBtn">Show all options</button></div>`;
        document.getElementById("resResetBtn")?.addEventListener("click", () => { state.resVotedOnly = false; state.resNoVeto = false; renderResults(); });
      }
    } else {
      listEl.classList.remove("votes-board");
      listEl.innerHTML = shown.slice(0, 30).map((item, idx) => rankCardHtml(item, idx)).join("");
    }

    listEl.querySelectorAll("[data-ropen]").forEach(el => {
      el.addEventListener("click", () => openItemLink(el.dataset.ropen));
      el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openItemLink(el.dataset.ropen); } });
    });
    wireVotes(listEl, "data-rvote");

    if (M) {
      const bars = listEl.querySelectorAll(".rank-bar-yes, .rank-bar-maybe, .rank-bar-no");
      if (bars.length) anim(bars, { scaleX: [0, 1] }, { duration: 0.6, ease: [0.22, 1, 0.36, 1], delay: 0.1 });
    }
  }

  renderActivityFeed();
  requestAnimationFrame(() => syncSegThumb(false));
}

async function copyGroupSummary() {
  const part = getParticipation();
  const topFlights = FLIGHTS
    .map(f => ({ f, t: getTally(f.id) }))
    .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.f.ppUsd - b.f.ppUsd)
    .slice(0, 3);
  const nights = getSelectedNights();
  const topStays = STAYS
    .map(stay => ({ stay, tot: getStayCostForNights(stay, nights), t: getTally(stay.id) }))
    .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || (a.tot ?? Infinity) - (b.tot ?? Infinity))
    .slice(0, 3);
  const topActs = getAllActivityItems()
    .filter(a => a.t.score > 0)
    .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl)
    .slice(0, 3);

  const lines = [
    `Travis · Travel, made multiplayer`,
    `Voted: ${part.peopleVoted}/${groupSize()} people`,
    ``,
    `Top Flights (${state.currency}):`,
    ...topFlights.map((x, i) => `${i + 1}. ${x.f.airline} (${x.f.dates}) · ${moneyText(x.f.ppUsd)} per person | ${x.t.yesPpl}/${groupSize()} yes`),
    ``,
    `Top Stays (${state.currency}, ${nights} nights):`,
    ...topStays.map((x, i) => `${i + 1}. ${x.stay.name} · ${x.tot != null ? moneyText(x.tot / groupSize()) + " per person" : GROUP_RATE} | ${x.t.yesPpl}/${groupSize()} yes`),
    ...(topActs.length ? [``, `Top Activities:`, ...topActs.map((a, i) => `${i + 1}. ${a.title} (${a.slotLabel}) | ${a.t.yesPpl}/${groupSize()} yes`)] : []),
    ``,
    `Vote here: ${location.origin}`
  ];
  const text = lines.join("\n");
  try {
    await navigator.clipboard.writeText(text);
    showToast("Summary copied for WhatsApp", "check");
  } catch {
    showToast("Ready to share: " + location.origin);
  }
}

/* ---------------- Tab (Splitwise-style demo expenses) ---------------- */
function loadTabExpenses() {
  if (live.enabled || isBootingLiveTrip()) return [];
  try {
    const raw = JSON.parse(readTripCache("tab_expenses") || "null");
    if (Array.isArray(raw) && raw.length) return raw;
  } catch {}
  return DEMO_EXPENSES.map(e => ({ ...e, splitIds: [...e.splitIds] }));
}
function saveTabExpenses(list) {
  if (live.enabled) return;
  try { localStorage.setItem(tripStorageKey("tab_expenses"), JSON.stringify(list)); } catch {}
}
let tabExpenses = loadTabExpenses();

const TAB_BASE_CURRENCY = "EUR";

function travelerShareWeight(p) {
  return Math.max(1, Number(p?.people) || 1);
}

function tabPeopleWeightOf(id) {
  return travelerShareWeight(getProfile(id));
}

/** Currency of amountMinor on the expense row (currency field is authoritative). */
function expenseCurrency(e) {
  const code = e?.currency || e?.entryCurrency || TAB_BASE_CURRENCY;
  return FX[code] ? code : TAB_BASE_CURRENCY;
}

/**
 * Normalize legacy rows that stored FX-converted EUR minors while remembering
 * the entry currency. New rows keep amountMinor in native currency cents.
 */
function normalizeTabExpense(e) {
  if (!e || typeof e !== "object") return e;
  const entry = e.entryCurrency && FX[e.entryCurrency] ? e.entryCurrency : null;
  const curr = e.currency && FX[e.currency] ? e.currency : null;
  // Legacy: currency forced to EUR, entryCurrency is the real spend currency,
  // amountMinor already EUR — keep as EUR so balances stay consistent.
  if (entry && curr === "EUR" && entry !== "EUR" && e.nativeAmountMinor == null) {
    return { ...e, currency: "EUR", entryCurrency: entry };
  }
  // New / correct: amountMinor is in currency (native).
  if (curr) return { ...e, currency: curr, entryCurrency: entry || curr };
  return { ...e, currency: TAB_BASE_CURRENCY, entryCurrency: entry || TAB_BASE_CURRENCY };
}

function computeExpenseShares(e) {
  const ids = (e?.splitIds || []).filter(id => getProfile(id));
  return computeExpenseSharesPure({ ...e, splitIds: ids }, tabPeopleWeightOf);
}

function tabFxRates() {
  return FX;
}

function tabBalances() {
  const expenses = (tabExpenses || []).map(normalizeTabExpense);
  return computeBalances(
    expenses,
    PROFILES.map(p => p.id),
    tabFxRates(),
    TAB_BASE_CURRENCY,
    tabPeopleWeightOf,
  );
}

function simplifyTabDebts(bal) {
  // Integer-cent balances: no epsilon fudge. ±1 cent is a real debt.
  return simplifyDebts(bal, 0);
}

function profileLabel(id) {
  return getProfile(id)?.label || id;
}
function tabCurrencySym(curr = state.currency) {
  return (FX[curr] || FX.USD).symbol;
}

/**
 * Format integer minors of `currency` into the active display currency.
 * Whole-unit presentation matches existing Tab summary chrome.
 */
function formatTabMoney(minor, currency = TAB_BASE_CURRENCY) {
  const curr = FX[currency] ? currency : TAB_BASE_CURRENCY;
  const major = minorToMajor(minor);
  const usd = curr === "USD" ? major : major / ((FX[curr] || FX.USD).rate || 1);
  return money(usd);
}

function formatTabMoneyFromMajor(major, curr = state.currency) {
  return tabCurrencySym(curr) + (Number(major) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatExpenseListAmount(e) {
  const row = normalizeTabExpense(e);
  return formatTabMoney(row.amountMinor, expenseCurrency(row));
}

/** Format integer minors in their own currency (no FX). */
function formatExpenseNativeMoney(minor, currency) {
  return formatTabMoneyFromMajor(minorToMajor(minor), FX[currency] ? currency : TAB_BASE_CURRENCY);
}

/** Exact major-unit string for expense form inputs (avoids float noise). */
function minorToMajorInput(minor) {
  const m = Math.trunc(Number(minor) || 0);
  const neg = m < 0;
  const abs = Math.abs(m);
  const whole = Math.trunc(abs / 100);
  const cents = abs % 100;
  const body = cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, "0")}`;
  return neg ? `-${body}` : body;
}

const EXPENSE_CATEGORIES = [
  { id: "food", label: "Food" },
  { id: "stay", label: "Stay" },
  { id: "activity", label: "Activity" },
  { id: "transport", label: "Transport" },
  { id: "general", label: "General" },
];

const EXPENSE_SPLIT_LABELS = {
  equal: "Equal",
  exact: "Exact",
  shares: "Shares",
  percent: "Percent",
};

function expenseCategoryLabel(cat) {
  const id = String(cat || "general").toLowerCase();
  return EXPENSE_CATEGORIES.find(c => c.id === id)?.label
    || (id ? id.charAt(0).toUpperCase() + id.slice(1) : "General");
}

function formatExpenseDateLabel(iso) {
  const raw = String(iso || "").trim();
  if (!raw) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return raw;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(dt.getTime())) return raw;
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function todayExpenseDate() {
  return new Date().toISOString().slice(0, 10);
}

function findTabExpense(id) {
  return (tabExpenses || []).find(e => e && e.id === id) || null;
}

function persistTabExpenses(list) {
  if (live.enabled) return;
  tabExpenses = list;
  saveTabExpenses(tabExpenses);
  try {
    fetch("/api/trip-state?trip=" + encodeURIComponent(activeTripId()), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "expenses", tripId: activeTripId(), expenses: tabExpenses }),
    }).catch(() => {});
  } catch {}
}

function deleteTabExpense(id) {
  if (!id) return false;
  if (live.enabled) {
    const row = findTabExpense(id);
    if (!row?.ledgerSplits) return false;
    tabExpenses = tabExpenses.filter(e => e.id !== id);
    void writeLiveLedger([tabVoidLedgerBody(row, live.tripId)]);
    return true;
  }
  const next = (tabExpenses || []).filter(e => e && e.id !== id);
  if (next.length === (tabExpenses || []).length) return false;
  persistTabExpenses(next);
  return true;
}

function submitTabExpenseFromDraft(draft) {
  const desc = String(draft.description || "").trim();
  const entryCurrency = FX[draft.currency] ? draft.currency : state.currency;
  const nativeMinor = majorToMinor(draft.amountMajor);
  const payerId = draft.payerId || activeProfiles()[0]?.id || PROFILES[0]?.id;
  const splitIds = (draft.splitIds || []).filter(id => getProfile(id) && !isTravelerDeclined(id));
  const splitMode = draft.splitMode || "equal";
  const category = EXPENSE_CATEGORIES.some(c => c.id === draft.category)
    ? draft.category
    : "general";
  const expenseDate = String(draft.expenseDate || "").trim() || todayExpenseDate();
  const notes = String(draft.notes || "").trim();
  const editId = draft.editId || null;

  if (!desc || !(nativeMinor > 0) || !splitIds.length) {
    showToast("Add a name, amount, and at least one person");
    return false;
  }

  if (splitMode === "exact") {
    const usedCents = draft.exactMinors
      ? splitIds.reduce((s, id) => s + Math.trunc(Number(draft.exactMinors[id]) || 0), 0)
      : splitIds.reduce((s, id) => s + majorToMinor(draft.exactMajors?.[id]), 0);
    if (usedCents !== nativeMinor) {
      showToast("Exact amounts must add up to the total");
      return false;
    }
  }

  if (splitMode === "percent") {
    const pct = splitIds.reduce((s, id) => s + (Number(draft.percents?.[id]) || 0), 0);
    if (Math.abs(pct - 100) > 0.05) {
      showToast("Percents must add up to 100%");
      return false;
    }
  }

  if (splitMode === "shares") {
    const sumW = splitIds.reduce((s, id) => s + Math.max(0, Number(draft.shareWeights?.[id]) || 0), 0);
    if (!(sumW > 0)) {
      showToast("Add at least one share");
      return false;
    }
  }

  const exactMinors = splitMode === "exact"
    ? (draft.exactMinors || Object.fromEntries(
        splitIds.map(id => [id, majorToMinor(draft.exactMajors?.[id])])
      ))
    : undefined;

  const nativeShares = computeExpenseShares({
    amountMinor: nativeMinor,
    splitIds,
    splitMode,
    exactMinors,
    shareWeights: draft.shareWeights,
    percents: draft.percents,
  });
  const { baseTotal, shares: baseShares } = convertSharesToBase(
    nativeShares,
    nativeMinor,
    entryCurrency,
    TAB_BASE_CURRENCY,
    tabFxRates(),
  );

  const row = {
    id: editId || ("exp_local_" + Date.now()),
    description: desc,
    category,
    amountMinor: nativeMinor,
    currency: entryCurrency,
    entryCurrency,
    nativeAmountMinor: nativeMinor,
    amountBaseMinor: baseTotal,
    baseCurrency: TAB_BASE_CURRENCY,
    splitMinors: Object.fromEntries(nativeShares.map(s => [s.id, s.amountMinor])),
    splitBaseMinors: Object.fromEntries(baseShares.map(s => [s.id, s.amountMinor])),
    expenseDate,
    payerId,
    splitIds,
    splitMode,
  };
  if (notes) row.notes = notes;
  if (splitMode === "exact") row.exactMinors = exactMinors;
  if (splitMode === "shares") row.shareWeights = draft.shareWeights || {};
  if (splitMode === "percent") row.percents = draft.percents || {};

  if (live.enabled) {
    const key = crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2);
    let body;
    try {
      body = tabExpenseToLedgerBody(row, live.tripId, key);
    } catch (err) {
      showToast(err.message);
      return false;
    }
    const previous = editId ? findTabExpense(editId) : null;
    const bodies = previous?.ledgerSplits ? [body, tabVoidLedgerBody(previous, live.tripId)] : [body];
    void writeLiveLedger(bodies);
    return true;
  }

  if (editId) {
    let found = false;
    const next = (tabExpenses || []).map(e => {
      if (!e || e.id !== editId) return e;
      found = true;
      return row;
    });
    if (!found) next.unshift(row);
    persistTabExpenses(next);
  } else {
    persistTabExpenses([row, ...(tabExpenses || [])]);
  }
  return true;
}

function openTabExpenseSheet(expenseId) {
  const content = document.getElementById("sheetContent");
  if (!content) return;
  const existing = expenseId ? findTabExpense(expenseId) : null;
  const editing = existing ? normalizeTabExpense(existing) : null;
  const splitPool = activeProfiles();
  const me = state.profileId && !isTravelerDeclined(state.profileId)
    ? state.profileId
    : (splitPool[0]?.id || PROFILES[0]?.id);
  const initialCurrency = editing
    ? expenseCurrency(editing)
    : (FX[state.currency] ? state.currency : (state.currencyOptions || defaultCurrencyOptions())[0] || "USD");
  const initialSplitIds = editing?.splitIds?.length
    ? editing.splitIds.filter(id => getProfile(id) && !isTravelerDeclined(id))
    : splitPool.map(p => p.id);
  const poolIds = new Set(splitPool.map(p => p.id));
  // Keep historical participants who may no longer be "active" so edit stays faithful.
  const editExtras = initialSplitIds
    .filter(id => !poolIds.has(id) && getProfile(id))
    .map(id => getProfile(id));
  const formPool = [...splitPool, ...editExtras];
  const draft = {
    editId: editing?.id || null,
    description: editing?.description || "",
    amountMajor: editing ? minorToMajorInput(editing.amountMinor || 0) : "",
    currency: FX[initialCurrency] ? initialCurrency : "USD",
    currencyExpanded: false,
    payerId: (editing?.payerId && getProfile(editing.payerId)) ? editing.payerId : me,
    splitMode: editing?.splitMode || "equal",
    splitIds: initialSplitIds.length ? initialSplitIds : formPool.map(p => p.id),
    exactMajors: Object.fromEntries(
      (editing?.exactMinors
        ? Object.entries(editing.exactMinors)
        : Object.entries(editing?.splitMinors || {})
      ).map(([id, minor]) => [id, minorToMajorInput(minor)])
    ),
    shareWeights: {
      ...Object.fromEntries(formPool.map(p => [p.id, travelerShareWeight(p)])),
      ...(editing?.shareWeights || {}),
    },
    percents: { ...(editing?.percents || {}) },
    category: EXPENSE_CATEGORIES.some(c => c.id === editing?.category)
      ? editing.category
      : "general",
    expenseDate: editing?.expenseDate || todayExpenseDate(),
    notes: editing?.notes || "",
  };
  if (editing?.splitMode === "exact" && !Object.keys(draft.exactMajors).length && editing.splitMinors) {
    for (const [id, minor] of Object.entries(editing.splitMinors)) {
      draft.exactMajors[id] = minorToMajorInput(minor);
    }
  }

  function draftSym() {
    return tabCurrencySym(draft.currency);
  }

  function moneyLabel(major) {
    return formatTabMoneyFromMajor(major, draft.currency);
  }

  function selectedProfiles() {
    return PROFILES.filter(p => draft.splitIds.includes(p.id));
  }

  function liveSharesPreview() {
    const nativeMinor = majorToMinor(draft.amountMajor);
    if (!(nativeMinor > 0) || !draft.splitIds.length) return [];
    const fake = {
      amountMinor: nativeMinor,
      splitIds: draft.splitIds,
      splitMode: draft.splitMode,
      exactMinors: Object.fromEntries(
        Object.entries(draft.exactMajors || {}).map(([id, maj]) => [id, majorToMinor(maj)])
      ),
      shareWeights: draft.shareWeights,
      percents: draft.percents,
    };
    // Split entirely in draft.currency cents — zero FX round-trip.
    return computeExpenseShares(fake).map(s => ({
      id: s.id,
      amountMinor: s.amountMinor,
      major: minorToMajor(s.amountMinor),
    }));
  }

  function remainingExactCents() {
    const total = majorToMinor(draft.amountMajor);
    const used = draft.splitIds.reduce((s, id) => s + majorToMinor(draft.exactMajors[id]), 0);
    return total - used;
  }

  function remainingExact() {
    return minorToMajor(remainingExactCents());
  }

  function percentTotal() {
    return draft.splitIds.reduce((s, id) => s + (Number(draft.percents[id]) || 0), 0);
  }

  function summaryLine() {
    const amt = Number(draft.amountMajor) || 0;
    const sel = selectedProfiles();
    if (!(amt > 0) || !sel.length) return "Add a name and amount to preview the split";
    const payer = getProfile(draft.payerId);
    const payerName = draft.payerId === me ? "You" : (payer?.label || "Someone");
    if (sel.length === 2 && draft.splitMode === "equal") {
      const other = sel.find(p => p.id !== draft.payerId) || sel[0];
      const shares = liveSharesPreview();
      const otherShare = shares.find(s => s.id === other.id);
      if (draft.payerId === me) {
        return `You paid, split equally · ${esc(other.label)} owes you ${esc(moneyLabel(otherShare?.major || 0))}`;
      }
      return `${esc(payerName)} paid, split equally`;
    }
    const modeLbl = { equal: "equally", exact: "by exact amounts", shares: "by shares", percent: "by %" }[draft.splitMode] || "equally";
    return `${esc(payerName)} paid · split ${modeLbl} among ${sel.length}`;
  }

  function bindPersonToggle(el) {
    const toggle = e => {
      if (e.target.closest("input, button, .exp-stepper, .exp-mini, .exp-exact-wrap, .exp-pct-wrap")) return;
      const id = el.dataset.togglePerson;
      if (draft.splitIds.includes(id)) draft.splitIds = draft.splitIds.filter(x => x !== id);
      else draft.splitIds = [...draft.splitIds, id];
      render();
    };
    el.addEventListener("click", toggle);
    el.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== el) return;
      e.preventDefault();
      toggle(e);
    });
  }

  function render() {
    const shares = liveSharesPreview();
    const shareMap = Object.fromEntries(shares.map(s => [s.id, s.major]));
    const rem = remainingExact();
    const pct = percentTotal();
    const sym = draftSym();
    // Compact: 1–3 header chips + More ⌄ disclosure for the rest of CURRENCY_CATALOG.
    // Full chip+search stays in Settings / header sheet.
    const headerCurrencies = (state.currencyOptions || defaultCurrencyOptions())
      .filter(c => CURRENCY_CATALOG[c]);
    const currencyOutsideHeader = !headerCurrencies.includes(draft.currency);
    const topRowCodes = currencyOutsideHeader
      ? [...headerCurrencies, draft.currency]
      : headerCurrencies;
    const topRowSet = new Set(topRowCodes);
    const catalogCodes = filterCurrencyCatalog("");
    const trayCodes = catalogCodes.filter(c => !topRowSet.has(c));
    const currExpanded = !!draft.currencyExpanded;
    const headerChips = topRowCodes.map(code => {
      const on = code === draft.currency;
      return `<button type="button" class="curr-chip exp-curr-chip${on ? " on" : ""}" data-exp-curr="${esc(code)}" aria-pressed="${on ? "true" : "false"}" aria-label="${esc((CURRENCY_CATALOG[code]?.name || code))}">${currencyChipInnerHtml(code)}</button>`;
    }).join("");
    const trayChips = trayCodes.map(code => {
      const on = code === draft.currency;
      return `<button type="button" class="curr-chip exp-curr-chip${on ? " on" : ""}" data-exp-curr="${esc(code)}" data-exp-curr-tray="1" aria-pressed="${on ? "true" : "false"}" aria-label="${esc((CURRENCY_CATALOG[code]?.name || code))}">${currencyChipInnerHtml(code)}</button>`;
    }).join("");

    const isEdit = !!draft.editId;
    const allFormSelected = draft.splitIds.length === formPool.length && formPool.every(p => draft.splitIds.includes(p.id));
    content.innerHTML = `
      ${SHEET_TOP}
      <div class="sheet-head tab-expense-sheet">
        <div><div class="sheet-title">${isEdit ? "Edit expense" : "Add an expense"}</div></div>
        ${CLOSE_BTN}
      </div>
      <div class="tab-expense-sheet exp-sheet" data-scroll-lock-scroll>
        <label class="exp-label">Expense name</label>
        <input id="tabDesc" class="tab-field exp-name" type="text" placeholder="${esc(usesLiveTripData() ? "Dinner with the group" : "Tapas dinner at Juana La Loca")}" maxlength="80" autocomplete="off" value="${esc(draft.description)}" />

        <label class="exp-label">Amount</label>
        <div class="exp-amount-row">
          <input id="tabAmount" class="tab-field exp-amount" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off" value="${esc(String(draft.amountMajor))}" />
        </div>
        <label class="exp-label" id="expCurrLabel">Currency</label>
        <div class="exp-curr-wrap${currExpanded ? " is-open" : ""}" id="expCurrWrap">
          <div class="exp-curr-compact" role="group" aria-labelledby="expCurrLabel" aria-label="Expense currency">
            ${headerChips}
            <button type="button" class="exp-curr-toggle" id="expCurrToggle" aria-expanded="${currExpanded ? "true" : "false"}" aria-controls="expCurrTray" aria-label="${currExpanded ? "Hide more currencies" : "More currencies"}"><span class="exp-curr-toggle-label">More</span><span class="exp-curr-toggle-chev" aria-hidden="true">⌄</span></button>
          </div>
          <div class="exp-curr-tray" id="expCurrTray"${currExpanded ? "" : " inert"}>
            <div class="exp-curr-tray-inner">
              <div class="exp-curr-tray-chips" role="group" aria-label="More currencies">${trayChips}</div>
            </div>
          </div>
        </div>

        <label class="exp-label">Category</label>
        <div class="exp-cat-row" role="group" aria-label="Category">
          ${EXPENSE_CATEGORIES.map(c => {
            const on = c.id === draft.category;
            return `<button type="button" class="exp-cat${on ? " active" : ""}" data-exp-cat="${esc(c.id)}" aria-pressed="${on}">${esc(c.label)}</button>`;
          }).join("")}
        </div>

        <label class="exp-label" for="tabExpenseDate">Date</label>
        <input id="tabExpenseDate" class="tab-field" type="date" value="${esc(draft.expenseDate)}" />

        <label class="exp-label">Paid by</label>
        <div class="exp-payer-row" role="listbox" aria-label="Paid by">
          ${formPool.map(p => {
            const you = p.id === me;
            const on = p.id === draft.payerId;
            return `<button type="button" class="exp-payer${on ? " active" : ""}" data-payer="${esc(p.id)}" aria-pressed="${on}">${you ? "You" : esc(p.label.split(" ")[0])}</button>`;
          }).join("")}
        </div>

        <label class="exp-label">Split</label>
        <div class="exp-mode-seg" role="tablist" aria-label="Split mode">
          ${[["equal","Equally"],["exact","Exact"],["shares","Shares"],["percent","%"]].map(([m,l]) =>
            `<button type="button" class="exp-mode${draft.splitMode === m ? " active" : ""}" data-mode="${m}" role="tab" aria-selected="${draft.splitMode === m}">${l}</button>`
          ).join("")}
        </div>

        <div class="exp-divide-head">
          <span class="exp-label" style="margin:0">Divide among</span>
          <button type="button" class="exp-select-all" id="expSelectAll">${allFormSelected ? "Clear all" : "Select all"}</button>
        </div>
        <div class="exp-people" role="group" aria-label="Divide among">
          ${formPool.map(p => {
            const on = draft.splitIds.includes(p.id);
            const couple = (p.people || 1) > 1;
            const share = shareMap[p.id];
            let right = "";
            if (on && draft.splitMode === "equal") {
              right = share != null
                ? `<span class="exp-share">${esc(moneyLabel(share))}</span>${couple ? `<span class="exp-couple">Couple · ${p.people}</span>` : ""}`
                : (couple ? `<span class="exp-couple">Couple · ${p.people}</span>` : "");
            } else if (on && draft.splitMode === "exact") {
              right = `<span class="exp-exact-wrap"><span class="exp-exact-sym" aria-hidden="true">${esc(sym)}</span><input class="exp-mini" data-exact="${esc(p.id)}" type="text" inputmode="decimal" value="${esc(String(draft.exactMajors[p.id] ?? ""))}" placeholder="0.00" aria-label="Exact amount for ${esc(p.label)}" /></span>`;
            } else if (on && draft.splitMode === "shares") {
              const w = draft.shareWeights[p.id] || 1;
              right = `<span class="exp-stepper" role="group" aria-label="Shares for ${esc(p.label)}"><button type="button" class="exp-step-btn" data-share-dec="${esc(p.id)}" aria-label="Fewer shares">−</button><span class="exp-step-val">${w}x</span><button type="button" class="exp-step-btn" data-share-inc="${esc(p.id)}" aria-label="More shares">+</button></span>${share != null ? `<span class="exp-share">${esc(moneyLabel(share))}</span>` : ""}`;
            } else if (on && draft.splitMode === "percent") {
              right = `<span class="exp-pct-wrap"><input class="exp-mini exp-pct" data-pct="${esc(p.id)}" type="text" inputmode="decimal" value="${esc(String(draft.percents[p.id] ?? ""))}" placeholder="0" aria-label="Percent for ${esc(p.label)}" /><span class="exp-pct-sym">%</span></span>`;
            }
            return `<div class="exp-person${on ? " on" : ""}" role="button" tabindex="0" data-toggle-person="${esc(p.id)}" aria-pressed="${on}">
              <span class="exp-person-left">
                <span class="exp-check" aria-hidden="true">${on ? "✓" : ""}</span>
                <span class="exp-person-av" style="background:${p.color}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" />` : esc(p.initials)}</span>
                <span class="exp-person-name">${esc(p.label)}</span>
              </span>
              <span class="exp-person-right">${right}</span>
            </div>`;
          }).join("")}
        </div>

        ${draft.splitMode === "exact" ? `<p class="exp-live-hint${remainingExactCents() === 0 ? " ok" : ""}">${esc(moneyLabel(rem))} left</p>` : ""}
        ${draft.splitMode === "percent" ? `<p class="exp-live-hint${Math.abs(pct - 100) < 0.05 ? " ok" : ""}">${pct}% total</p>` : ""}

        ${selectedProfiles().length === 2 ? `
          <div class="exp-presets" role="group" aria-label="Quick 1-on-1">
            <button type="button" class="exp-preset" data-preset="you-equal">You paid, split equally</button>
            <button type="button" class="exp-preset" data-preset="you-owed">You are owed full amount</button>
            <button type="button" class="exp-preset" data-preset="they-equal">They paid, split equally</button>
          </div>
        ` : ""}

        <label class="exp-label" for="tabExpenseNotes">Notes <span style="font-weight:600;opacity:0.7">(optional)</span></label>
        <textarea id="tabExpenseNotes" class="exp-notes-field" maxlength="280" placeholder="Add a note" rows="2">${esc(draft.notes)}</textarea>

        <p class="exp-summary" id="expSummary">${summaryLine()}</p>
        <button type="button" class="travis-btn exp-save" id="tabAddBtn" disabled>${isEdit ? "Save changes" : "Save expense"}</button>
      </div>
    `;

    document.getElementById("closeSheetBtn")?.addEventListener("click", closeSheet);
    document.getElementById("tabDesc")?.addEventListener("input", e => { draft.description = e.target.value; syncSave(); });
    document.getElementById("tabAmount")?.addEventListener("input", e => {
      draft.amountMajor = e.target.value.replace(/[^0-9.]/g, "");
      render();
      const a = document.getElementById("tabAmount");
      if (a) { a.focus(); try { a.setSelectionRange(a.value.length, a.value.length); } catch {} }
    });
    document.getElementById("tabExpenseDate")?.addEventListener("change", e => {
      draft.expenseDate = e.target.value || todayExpenseDate();
      syncSave();
    });
    document.getElementById("tabExpenseNotes")?.addEventListener("input", e => {
      draft.notes = e.target.value;
    });
    content.querySelectorAll("[data-exp-cat]").forEach(b => b.addEventListener("click", () => {
      draft.category = b.dataset.expCat || "general";
      render();
    }));
    content.querySelectorAll("[data-exp-curr]").forEach(b => b.addEventListener("click", () => {
      const next = b.dataset.expCurr;
      const fromTray = b.hasAttribute("data-exp-curr-tray");
      if (!FX[next]) return;
      if (next === draft.currency) {
        // Re-tapping the active chip (esp. from tray) still collapses the disclosure.
        if (fromTray && draft.currencyExpanded) {
          draft.currencyExpanded = false;
          render();
        }
        return;
      }
      draft.currency = next;
      if (fromTray || draft.currencyExpanded) draft.currencyExpanded = false;
      render();
    }));
    document.getElementById("expCurrToggle")?.addEventListener("click", () => {
      draft.currencyExpanded = !draft.currencyExpanded;
      render();
    });
    content.querySelectorAll("[data-payer]").forEach(b => b.addEventListener("click", () => { draft.payerId = b.dataset.payer; render(); }));
    content.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => { draft.splitMode = b.dataset.mode; render(); }));
    document.getElementById("expSelectAll")?.addEventListener("click", () => {
      draft.splitIds = allFormSelected ? [] : formPool.map(p => p.id);
      render();
    });
    content.querySelectorAll("[data-toggle-person]").forEach(bindPersonToggle);
    content.querySelectorAll("[data-exact]").forEach(inp => {
      inp.addEventListener("click", e => e.stopPropagation());
      inp.addEventListener("input", () => {
        draft.exactMajors[inp.dataset.exact] = inp.value.replace(/[^0-9.]/g, "");
        const hint = content.querySelector(".exp-live-hint");
        if (hint) {
          const rCents = remainingExactCents();
          hint.textContent = moneyLabel(minorToMajor(rCents)) + " left";
          hint.classList.toggle("ok", rCents === 0);
        }
        syncSave();
      });
    });
    content.querySelectorAll("[data-pct]").forEach(inp => {
      inp.addEventListener("click", e => e.stopPropagation());
      inp.addEventListener("input", () => {
        draft.percents[inp.dataset.pct] = inp.value.replace(/[^0-9.]/g, "");
        const hint = content.querySelector(".exp-live-hint");
        if (hint) {
          const t = percentTotal();
          hint.textContent = t + "% total";
          hint.classList.toggle("ok", Math.abs(t - 100) < 0.05);
        }
        syncSave();
      });
    });
    content.querySelectorAll("[data-share-inc]").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      const id = b.dataset.shareInc;
      draft.shareWeights[id] = (Number(draft.shareWeights[id]) || 1) + 1;
      render();
    }));
    content.querySelectorAll("[data-share-dec]").forEach(b => b.addEventListener("click", e => {
      e.stopPropagation();
      const id = b.dataset.shareDec;
      draft.shareWeights[id] = Math.max(0, (Number(draft.shareWeights[id]) || 1) - 1);
      render();
    }));
    content.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
      const sel = selectedProfiles();
      if (sel.length !== 2) return;
      const other = sel.find(p => p.id !== me) || sel[1];
      if (b.dataset.preset === "you-equal") {
        draft.payerId = me;
        draft.splitMode = "equal";
        draft.splitIds = [me, other.id];
      } else if (b.dataset.preset === "you-owed") {
        draft.payerId = me;
        draft.splitMode = "exact";
        draft.splitIds = [me, other.id];
        draft.exactMajors = { [me]: "0", [other.id]: String(draft.amountMajor || "0") };
      } else if (b.dataset.preset === "they-equal") {
        draft.payerId = other.id;
        draft.splitMode = "equal";
        draft.splitIds = [me, other.id];
      }
      render();
    }));
    document.getElementById("tabAddBtn")?.addEventListener("click", () => {
      const ok = submitTabExpenseFromDraft({
        editId: draft.editId,
        description: draft.description,
        amountMajor: draft.amountMajor,
        currency: draft.currency,
        payerId: draft.payerId,
        splitIds: draft.splitIds,
        splitMode: draft.splitMode,
        category: draft.category,
        expenseDate: draft.expenseDate,
        notes: draft.notes,
        exactMinors: Object.fromEntries(
          Object.entries(draft.exactMajors).map(([id, maj]) => [id, majorToMinor(maj)])
        ),
        exactMajors: draft.exactMajors,
        shareWeights: draft.shareWeights,
        percents: draft.percents,
      });
      if (!ok) return;
      closeSheet();
      renderTab();
      showToast(draft.editId ? "Expense updated" : "Expense saved", "check");
    });
    syncSave();
  }

  function syncSave() {
    const btn = document.getElementById("tabAddBtn");
    const sum = document.getElementById("expSummary");
    if (sum) {
      const amt = majorToMinor(draft.amountMajor);
      const sel = selectedProfiles();
      if (!(amt > 0) || !sel.length) sum.textContent = "Add a name and amount to preview the split";
      else {
        const payer = getProfile(draft.payerId);
        const payerName = draft.payerId === me ? "You" : (payer?.label || "Someone");
        sum.textContent = `${payerName} paid · ${sel.length} people`;
      }
    }
    let canSave = !!(draft.description.trim() && majorToMinor(draft.amountMajor) > 0 && draft.splitIds.length);
    if (canSave && draft.splitMode === "exact") canSave = remainingExactCents() === 0;
    if (canSave && draft.splitMode === "percent") canSave = Math.abs(percentTotal() - 100) < 0.05;
    if (canSave && draft.splitMode === "shares") {
      canSave = draft.splitIds.reduce((s, id) => s + Math.max(0, Number(draft.shareWeights[id]) || 0), 0) > 0;
    }
    if (btn) btn.disabled = !canSave;
  }

  const bd = document.getElementById("sheetBackdrop");
  const alreadyOpen = !!(bd && !bd.classList.contains("hidden"));
  render();
  syncSave();
  if (!alreadyOpen) showSheet();
  requestAnimationFrame(() => document.getElementById("tabDesc")?.focus());
}

function renderTab() {
  const sumEl = document.getElementById("tabSummary");
  const listEl = document.getElementById("tabExpenseList");
  const addBtn = document.getElementById("tabAddExpenseBtn");
  if (!sumEl || !listEl) return;
  const bal = tabBalances();
  const debts = simplifyTabDebts(bal);
  const me = state.profileId && bal[state.profileId] != null ? state.profileId : null;
  const myBal = me ? (bal[me] || 0) : 0;
  const netCls = myBal > 0 ? "pos" : myBal < 0 ? "neg" : "zero";
  const netLabel = !me
    ? "Pick a traveler to see your balance"
    : myBal > 0 ? "You're owed" : myBal < 0 ? "You owe" : "You're settled up";
  const netAmt = !me
    ? "-"
    : (myBal > 0 ? "+" : myBal < 0 ? "−" : "") + formatTabMoney(Math.abs(myBal), TAB_BASE_CURRENCY);
  const settleDebts = me
    ? debts.filter(d => d.from === me || d.to === me)
    : debts;
  const settleRows = settleDebts.length
    ? `<ul class="tab-settle">${settleDebts.map(d => {
        const youPay = me && d.from === me;
        const youGet = me && d.to === me;
        const fromLbl = profileLabel(d.from);
        const toLbl = profileLabel(d.to);
        const plural = /&/.test(fromLbl);
        const line = youPay
          ? `You owe ${esc(toLbl)}`
          : youGet
            ? `${esc(fromLbl)} owe${plural ? "" : "s"} you`
            : `${esc(fromLbl)} → ${esc(toLbl)}`;
        return `<li><span class="ts-muted">${line}</span><span class="ts-amt">${formatTabMoney(d.amountMinor, TAB_BASE_CURRENCY)}</span></li>`;
      }).join("")}</ul>`
    : (me && myBal === 0
      ? ""
      : `<ul class="tab-settle"><li><span class="ts-muted">${me ? "No open settlements with you" : "Everyone is settled"}</span><span class="ts-amt"></span></li></ul>`);

  sumEl.innerHTML =
    `<div class="tab-summary">
      <div class="tab-net">
        <div class="tab-net-label">${netLabel}</div>
        <div class="tab-net-amt ${netCls}">${netAmt}</div>
        ${me ? `<div class="tab-net-hint">${esc(profileLabel(me))}</div>` : ""}
      </div>
      ${settleRows}
    </div>`;

  if (addBtn && !addBtn.dataset.wired) {
    addBtn.dataset.wired = "1";
    addBtn.addEventListener("click", () => openTabExpenseSheet());
  }

  listEl.innerHTML = tabExpenses.map(e => {
    const row = normalizeTabExpense(e);
    const dateLbl = formatExpenseDateLabel(row.expenseDate) || row.expenseDate || "";
    return `
    <button type="button" class="tab-expense-row" data-expense-id="${esc(row.id)}" aria-label="View ${esc(row.description || "expense")}">
      <div>
        <div class="te-desc">${esc(row.description)}</div>
        <div class="te-meta">${esc(profileLabel(row.payerId))}${dateLbl ? ` · ${esc(dateLbl)}` : ""}</div>
      </div>
      <div class="te-amt">${formatExpenseListAmount(row)}</div>
    </button>`;
  }).join("") || '<div class="empty">No expenses yet.</div>';

  listEl.querySelectorAll("[data-expense-id]").forEach(btn => {
    btn.addEventListener("click", () => openTabExpenseDetail(btn.dataset.expenseId));
  });
}

function openTabExpenseDetail(expenseId) {
  const content = document.getElementById("sheetContent");
  if (!content || !expenseId) return;
  const raw = findTabExpense(expenseId);
  if (!raw) {
    showToast("Expense not found");
    return;
  }
  const row = normalizeTabExpense(raw);
  const curr = expenseCurrency(row);
  const displayCurr = FX[state.currency] ? state.currency : curr;
  const nativeLabel = formatExpenseNativeMoney(row.amountMinor, curr);
  const showConverted = displayCurr !== curr;
  const convertedLabel = showConverted
    ? formatExpenseNativeMoney(
        convertMinor(row.amountMinor, curr, displayCurr, tabFxRates()),
        displayCurr,
      )
    : "";
  const splitMode = row.splitMode || "equal";
  const splitLabel = EXPENSE_SPLIT_LABELS[splitMode] || "Equal";
  const shares = computeExpenseShares(row);
  const payer = getProfile(row.payerId);
  const payerName = profileLabel(row.payerId);
  const dateLbl = formatExpenseDateLabel(row.expenseDate) || row.expenseDate || "";
  const notes = String(row.notes || "").trim();
  let deleteArmed = false;

  const peopleHtml = shares.length
    ? shares.map(s => {
        const p = getProfile(s.id);
        const couple = (p?.people || 1) > 1 && splitMode === "equal";
        const av = p
          ? `<span class="exp-person-av" style="background:${p.color}">${p.avatar ? `<img src="${esc(p.avatar)}" alt="" />` : esc(p.initials)}</span>`
          : `<span class="exp-person-av" style="background:var(--muted)">?</span>`;
        return `<div class="exp-detail-person">
          <span class="exp-detail-person-left">
            ${av}
            <span class="exp-detail-person-name">${esc(p?.label || s.id)}</span>
          </span>
          <span class="exp-detail-person-right">
            ${couple ? `<span class="exp-couple">Couple · ${p.people}</span>` : ""}
            <span class="exp-detail-share">${esc(formatExpenseNativeMoney(s.amountMinor, curr))}</span>
          </span>
        </div>`;
      }).join("")
    : `<div class="exp-detail-person"><span class="exp-detail-person-name" style="color:var(--muted)">No split participants</span></div>`;

  content.innerHTML = `
    <div class="sheet-body">
      ${SHEET_TOP}
      <div class="sheet-head tab-expense-sheet">
        <div>
          <div class="sheet-title">${esc(row.description || "Expense")}</div>
          <div class="sheet-sub">${esc(expenseCategoryLabel(row.category))}${dateLbl ? ` · ${esc(dateLbl)}` : ""}</div>
        </div>
        ${CLOSE_BTN}
      </div>
      <div class="exp-detail" data-scroll-lock-scroll>
        <div class="exp-detail-amount">${esc(nativeLabel)}</div>
        ${showConverted ? `<p class="exp-detail-converted">≈ ${esc(convertedLabel)} ${esc(displayCurr)}</p>` : ""}

        <div class="exp-detail-meta">
          <div class="exp-detail-meta-row">
            <span class="exp-detail-meta-k">Category</span>
            <span class="exp-detail-meta-v">${esc(expenseCategoryLabel(row.category))}</span>
          </div>
          <div class="exp-detail-meta-row">
            <span class="exp-detail-meta-k">Date</span>
            <span class="exp-detail-meta-v">${esc(dateLbl || "No date")}</span>
          </div>
          <div class="exp-detail-meta-row">
            <span class="exp-detail-meta-k">Paid by</span>
            <span class="exp-detail-meta-v">${esc(payerName)}${payer?.people > 1 ? " · Couple" : ""}</span>
          </div>
          <div class="exp-detail-meta-row">
            <span class="exp-detail-meta-k">Split</span>
            <span class="exp-detail-meta-v">${esc(splitLabel)}</span>
          </div>
        </div>

        ${notes ? `<div><p class="exp-detail-notes-label">Notes</p><p class="exp-detail-notes">${esc(notes)}</p></div>` : ""}

        <div>
          <p class="exp-detail-split-label">Per person</p>
          <div class="exp-detail-people">${peopleHtml}</div>
        </div>
      </div>
    </div>
    <div class="sheet-foot exp-detail-foot" data-stop-prop>
      <button type="button" class="travis-btn" id="expDetailEdit">Edit</button>
      <button type="button" class="exp-detail-delete" id="expDetailDelete">Delete</button>
    </div>
  `;

  document.getElementById("closeSheetBtn")?.addEventListener("click", closeSheet);
  document.getElementById("expDetailEdit")?.addEventListener("click", () => {
    openTabExpenseSheet(row.id);
  });
  document.getElementById("expDetailDelete")?.addEventListener("click", () => {
    const btn = document.getElementById("expDetailDelete");
    if (!btn) return;
    if (!deleteArmed) {
      deleteArmed = true;
      btn.classList.add("is-confirm");
      btn.textContent = "Tap again to delete";
      window.setTimeout(() => {
        if (!deleteArmed) return;
        deleteArmed = false;
        const again = document.getElementById("expDetailDelete");
        if (again) {
          again.classList.remove("is-confirm");
          again.textContent = "Delete";
        }
      }, 3500);
      return;
    }
    if (!deleteTabExpense(row.id)) {
      showToast("Could not delete expense");
      return;
    }
    closeSheet();
    renderTab();
    showToast("Expense deleted", "check");
  });

  showSheet();
}

/* Body scroll lock lives in /plan/scroll-lock.js (ref-counted + MutationObserver). */

/* ---------------- Travis Assistant (demo, in-planner) ---------------- */
let travisOpen = false;
let travisThread = [];
let travisConstraints = [];
let travisVvCleanup = null;
let travisStickToBottom = true;
let travisLastVvHeight = null;
let travisMsgsScrollWired = false;

function focusTravisInput() {
  const input = document.getElementById("travisInput");
  if (!input) return;
  try {
    input.focus({ preventScroll: true });
  } catch {
    try { input.focus(); } catch { /* ignore */ }
  }
}

function travisMsgsNearBottom(el, threshold = 96) {
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight <= threshold;
}

function scrollTravisMsgs({ force = false, behavior } = {}) {
  const el = document.getElementById("travisMsgs");
  if (!el) return;
  if (!force && !travisStickToBottom && !travisMsgsNearBottom(el)) return;
  travisStickToBottom = true;
  const motion = behavior ?? (reducedMotion ? "auto" : "smooth");
  try {
    el.scrollTo({ top: el.scrollHeight, behavior: motion });
  } catch {
    el.scrollTop = el.scrollHeight;
  }
}

function wireTravisMsgsScrollTracking() {
  const el = document.getElementById("travisMsgs");
  if (!el || travisMsgsScrollWired) return;
  travisMsgsScrollWired = true;
  el.addEventListener(
    "scroll",
    () => {
      travisStickToBottom = travisMsgsNearBottom(el);
    },
    { passive: true },
  );
}

function syncTravisSheetToVisualViewport() {
  const sheet = document.getElementById("travisSheet");
  if (!sheet || !travisOpen) return;
  if (window.matchMedia("(min-width: 1024px)").matches) {
    sheet.style.top = "";
    sheet.style.height = "";
    sheet.style.left = "";
    sheet.style.right = "";
    sheet.style.width = "";
    sheet.style.bottom = "";
    sheet.style.maxHeight = "";
    sheet.style.transform = "";
    travisLastVvHeight = null;
    return;
  }
  const vv = window.visualViewport;
  const top = vv ? vv.offsetTop : 0;
  const height = vv && vv.height > 0 ? vv.height : null;
  sheet.style.position = "fixed";
  sheet.style.left = "0";
  sheet.style.right = "0";
  sheet.style.width = "100%";
  sheet.style.bottom = "auto";
  sheet.style.transform = "none";
  sheet.style.maxHeight = "none";
  sheet.style.top = `${top}px`;
  sheet.style.height = height != null ? `${height}px` : "100dvh";
  // Keyboard open: viewport shrinks — keep the latest message above the composer
  if (height != null) {
    const prev = travisLastVvHeight;
    if (prev != null && height < prev - 24) {
      scrollTravisMsgs({ force: true });
    }
    travisLastVvHeight = height;
  }
}

function startTravisViewportPin() {
  stopTravisViewportPin();
  const sync = () => syncTravisSheetToVisualViewport();
  sync();
  const vv = window.visualViewport;
  window.addEventListener("resize", sync);
  vv?.addEventListener("resize", sync);
  vv?.addEventListener("scroll", sync);
  travisVvCleanup = () => {
    window.removeEventListener("resize", sync);
    vv?.removeEventListener("resize", sync);
    vv?.removeEventListener("scroll", sync);
    const sheet = document.getElementById("travisSheet");
    if (sheet) {
      sheet.style.top = "";
      sheet.style.height = "";
      sheet.style.left = "";
      sheet.style.right = "";
      sheet.style.width = "";
      sheet.style.bottom = "";
      sheet.style.maxHeight = "";
      sheet.style.transform = "";
    }
    travisLastVvHeight = null;
    travisVvCleanup = null;
  };
}

function stopTravisViewportPin() {
  if (travisVvCleanup) travisVvCleanup();
}

function travelerName() {
  return getProfile(state.profileId)?.label || "traveler";
}
function openTravisAssistant() {
  if (travisOpen) return;
  travisOpen = true;
  const sheet = document.getElementById("travisSheet");
  const bd = document.getElementById("travisBackdrop");
  if (!sheet || !bd) {
    travisOpen = false;
    return;
  }
  // Mount/display first so iOS Safari accepts focus in this user gesture
  bd.classList.remove("hidden");
  sheet.classList.remove("hidden");
  bd.setAttribute("aria-hidden", "false");
  document.querySelectorAll("[data-open-travis]").forEach(b => b.setAttribute("aria-pressed", "true"));
  const sub = document.getElementById("travisAssistSub");
  const liveChat = Boolean(live.enabled && live.slug);
  const pendingLive = !liveChat && Boolean(embeddedLiveSlug() || activeShareCode()) && !isMadridDemoShareCode(embeddedLiveSlug() || activeShareCode());
  if (sub && liveChat) {
    const where = [TRIP.location, TRIP.dateLabel].filter(Boolean).join(" ");
    const who = LIVE_EXPLORE?.viewer?.displayName;
    sub.textContent = who ? `Helping ${who} · ${where}` : where;
  } else if (sub) sub.textContent = state.profileId ? `Helping ${travelerName()} · Madrid May 2027` : "Madrid wedding · May 2027";
  wireTravisMsgsScrollTracking();
  renderTravisChips();
  if (liveChat) void loadLiveTravisChat();
  else if (pendingLive) {
    if (sub) sub.textContent = "";
    document.getElementById("travisChips")?.replaceChildren();
    void Promise.resolve(liveHydration).then(() => {
      if (!travisOpen || !(live.enabled && live.slug)) return;
      const where = [TRIP.location, TRIP.dateLabel].filter(Boolean).join(" ");
      const who = LIVE_EXPLORE?.viewer?.displayName;
      if (sub) sub.textContent = who ? `Helping ${who} · ${where}` : where;
      void loadLiveTravisChat();
    });
  } else if (!travisThread.length) {
    travisThread.push({
      role: "bot",
      html: greetTravisHtml(),
    });
  }
  renderTravisMsgs({ forceScroll: true });
  startTravisViewportPin();
  // Synchronous focus in the tap/click gesture opens the keyboard immediately
  focusTravisInput();
  pushTripOverlay("travis");
}
function closeTravisAssistant(opts = {}) {
  if (!travisOpen) return;
  if (!opts.fromPopstate && !isApplyingHistory()) {
    if (dismissOverlayViaHistory("travis")) return;
  }
  travisOpen = false;
  noteOverlayClosed("travis");
  stopTravisViewportPin();
  document.getElementById("travisSheet")?.classList.add("hidden");
  document.getElementById("travisBackdrop")?.classList.add("hidden");
  document.getElementById("travisBackdrop")?.setAttribute("aria-hidden", "true");
  document.querySelectorAll("[data-open-travis]").forEach(b => b.setAttribute("aria-pressed", "false"));
}
function greetTravisHtml() {
  const nFlt = FLIGHTS.length;
  const nStay = STAYS.length;
  return `${usesLiveTripData() ? esc(TRIP.name || TRIP.location || "Your trip") : "Madrid wedding"} · <strong>${nFlt} flights</strong> · <strong>${nStay} stays</strong> · currency ${esc(state.currency)}.`;
}
function renderTravisChips() {
  const el = document.getElementById("travisChips");
  if (!el) return;
  const chips = live.enabled && live.slug ? liveTravisChips : usesLiveTripData() ? ["Add spots from a guide URL", "Cheapest nonstop flight", "What's leading the vote?", "Add a constraint"] : TRAVIS_CHIPS;
  el.innerHTML = chips.map(c => `<button type="button" class="travis-chip" data-chip="${esc(c)}">${esc(c)}</button>`).join("");
  el.querySelectorAll("[data-chip]").forEach(b => b.addEventListener("click", () => sendTravisMessage(b.dataset.chip)));
}
function jumpFromTravisChat(tab, selector) {
  closeTravisAssistant();
  if (cityItinerary().length) {
    if (tab === "stays") {
      const hit = STAYS.find(s => selector.includes(`"${CSS.escape(String(s.id))}"`));
      if (hit?.cityStop) stayCityIdx = hit.cityStop.index;
    } else if (tab === "activities") actCityIdx = -1;
  }
  if (tab === "food") setExploreTab("activities", { scroll: false, actSection: "food" });
  else setExploreTab(tab, { scroll: false });
  const go = () => {
    const target = document.querySelector(selector);
    if (!target) {
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    target.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
    target.classList.add("is-chat-target");
    window.setTimeout(() => target.classList.remove("is-chat-target"), 2000);
  };
  requestAnimationFrame(() => requestAnimationFrame(go));
}

function renderTravisMsgs({ forceScroll = false } = {}) {
  const el = document.getElementById("travisMsgs");
  if (!el) return;
  const shouldStick = forceScroll || travisStickToBottom || travisMsgsNearBottom(el);
  el.innerHTML = travisThread.map(m => {
    if (m.role === "user") return `<div class="travis-msg user">${esc(m.text)}</div>`;
    const hasPrev = /class="travis-prev/.test(m.html || "");
    return `<div class="travis-msg bot${hasPrev ? " has-prev" : ""}">${m.html}</div>`;
  }).join("");
  el.querySelectorAll("[data-jump-flight]").forEach(b => b.addEventListener("click", () => {
    void openItemLink(b.dataset.jumpFlight, "flight");
  }));
  el.querySelectorAll("[data-jump-stay]").forEach(b => b.addEventListener("click", () => {
    void openItemLink(b.dataset.jumpStay, "stay");
  }));
  el.querySelectorAll("[data-jump-food]").forEach(b => b.addEventListener("click", () => {
    void openItemLink(b.dataset.jumpFood, "food");
  }));
  el.querySelectorAll("[data-jump-activity]").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.jumpActivity;
    void openItemLink(id, chatIsDateProposal(id) ? "date" : "activity");
  }));
  el.querySelectorAll("[data-jump-votes]").forEach(b => b.addEventListener("click", () => {
    void dlCloseOverlays().then(() => setNav("results"));
  }));
  el.querySelectorAll("[data-jump-calendar]").forEach(b => b.addEventListener("click", () => {
    if (b.dataset.jumpCalendar && b.dataset.jumpPlan) {
      void openItemLink(b.dataset.jumpPlan, "plan");
      return;
    }
    void dlCloseOverlays().then(() => openCalDay(b.dataset.jumpCalendar || null));
  }));
  el.querySelectorAll("[data-chip]").forEach(b => b.addEventListener("click", () => sendTravisMessage(b.dataset.chip)));
  if (shouldStick) scrollTravisMsgs({ force: true });
}

function travisPrevHtml({ jumpAttr, thumb, kicker, tag, sub, priceHtml }) {
  const thumbHtml = thumb
    ? `<img class="travis-prev-thumb" src="${esc(thumb)}" alt="" width="40" height="40" loading="lazy" />`
    : "";
  const tagHtml = tag ? `<span class="travis-prev-tag">${esc(tag)}</span>` : "";
  const price = priceHtml
    ? `<span class="travis-prev-price">${priceHtml}</span>`
    : "";
  return `<button type="button" class="travis-prev" ${jumpAttr}>
    ${thumbHtml}
    <span class="travis-prev-main">
      <span class="travis-prev-kicker"><span class="travis-prev-name">${esc(kicker)}</span>${tagHtml}</span>
      ${sub ? `<span class="travis-prev-sub">${esc(sub)}</span>` : ""}
    </span>
    <span class="travis-prev-side">${price}<span class="travis-prev-go" aria-hidden="true">→</span></span>
  </button>`;
}

function flightPrevHtml(f) {
  const tag = f.stops === 0 ? "Nonstop" : "";
  return travisPrevHtml({
    jumpAttr: `data-jump-flight="${esc(f.id)}"`,
    kicker: f.airline,
    tag,
    sub: `${flightRouteLabel(f)} · ${f.dates}`,
    priceHtml: fmtPrice(f.ppUsd),
  });
}

function stayPrevHtml(s) {
  const nights = getSelectedNights() || 7;
  const tot = getStayCostForNights(s, nights);
  const votes = getTally(s.id).yesPpl;
  const room = String(s.setup || s.categoryLabel || "").split(" · ")[0];
  const bits = [s.hood || s.area, room, votes > 0 ? `${votes} yes` : null].filter(Boolean);
  const thumb = s.photo || (Array.isArray(s.photos) ? s.photos[0] : "") || "";
  return travisPrevHtml({
    jumpAttr: `data-jump-stay="${esc(s.id)}"`,
    thumb,
    kicker: s.name,
    sub: bits.join(" · "),
    priceHtml: tot != null ? fmtPrice(tot / groupSize()) : "-",
  });
}

function foodPrevHtml(r) {
  return travisPrevHtml({
    jumpAttr: `data-jump-food="${esc(r.id)}"`,
    kicker: r.name,
    tag: r.tag || "",
    sub: [r.area, r.kind === "eat" ? "Eat" : r.kind].filter(Boolean).join(" · "),
  });
}

function activityPrevHtml(a) {
  return travisPrevHtml({
    jumpAttr: `data-jump-activity="${esc(a.id)}"`,
    kicker: a.name,
    tag: a.tag || "",
    sub: a.area || "",
  });
}

function replyCheapestNonstop() {
  const list = FLIGHTS.filter(f => f.stops === 0).slice().sort((a, b) => a.ppUsd - b.ppUsd).slice(0, 3);
  if (!list.length) return live.enabled ? "No nonstop options for this trip." : "No nonstop options in the Madrid set.";
  return `<p class="travis-intro">Cheapest nonstop flights</p><div class="travis-prevs">${list.map(flightPrevHtml).join("")}</div>`;
}
function replyChuecaStay() {
  const nights = getSelectedNights() || 7;
  const list = STAYS
    .filter(s => live.enabled || /chueca/i.test(s.area || "") || /chueca/i.test(s.hood || "") || /chueca/i.test(s.name || ""))
    .map(s => ({ s, tot: getStayCostForNights(s, nights), t: getTally(s.id) }))
    .sort((a, b) => (b.t.score - a.t.score) || ((a.tot ?? Infinity) - (b.tot ?? Infinity)))
    .slice(0, 3);
  if (!list.length) return live.enabled ? "No stays for this trip yet." : "No Chueca stays matched.";
  return `<p class="travis-intro">${live.enabled ? "Best stays in " + esc(TRIP.city || "this trip") : "Best stays near Chueca"} · ${nights} nights</p><div class="travis-prevs">${list.map(({ s }) => stayPrevHtml(s)).join("")}</div>`;
}
function replyFoodPicks() {
  const list = RECOMMENDATIONS
    .filter(r => r.kind === "eat" || r.kind === "drink" || r.kind === "coffee" || r.kind === "bar")
    .slice()
    .sort((a, b) => Number(!!b.couple) - Number(!!a.couple) || (a.num || 99) - (b.num || 99))
    .slice(0, 3);
  if (!list.length) return "No food picks loaded.";
  return `<p class="travis-intro">Food picks</p><div class="travis-prevs">${list.map(foodPrevHtml).join("")}</div>`;
}
function replyActivityPicks() {
  const list = (EXPLORE_ACTIVITIES || []).slice(0, 3);
  if (!list.length) return "No activities loaded.";
  return `<p class="travis-intro">Things to do</p><div class="travis-prevs">${list.map(activityPrevHtml).join("")}</div>`;
}
function replyLeadingVote() {
  const topF = FLIGHTS.map(f => ({ f, t: getTally(f.id) })).sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || a.f.ppUsd - b.f.ppUsd)[0];
  const nights = getSelectedNights() || 7;
  const topS = STAYS.map(s => ({ s, tot: getStayCostForNights(s, nights), t: getTally(s.id) }))
    .sort((a, b) => b.t.score - a.t.score || b.t.yesPpl - a.t.yesPpl || ((a.tot ?? Infinity) - (b.tot ?? Infinity)))[0];
  const cards = [];
  if (topF && topF.t.yesPpl > 0) cards.push(flightPrevHtml(topF.f));
  if (topS && topS.t.yesPpl > 0) cards.push(stayPrevHtml(topS.s));
  if (!cards.length) return `<p class="travis-intro">Nothing is leading yet.</p>`;
  return `<p class="travis-intro">Leading the vote</p><div class="travis-prevs">${cards.join("")}</div><div class="opt-actions"><button type="button" data-jump-votes>Open Votes</button></div>`;
}
function replyConstraint(text) {
  const note = text.replace(/add a constraint[:\s]*/i, "").trim() || text.trim();
  if (!note || /^add a constraint$/i.test(note)) {
    return `Add a hard no or must-do (e.g. “no overnight returns” or “must be near ${live.enabled ? esc(liveAreaName(STAYS[0]) || TRIP.city || "the center") : "Chamberí"}”). Saved for ${esc(travelerName())} on this device.`;
  }
  travisConstraints.push({ at: Date.now(), text: note, who: state.profileId || "anon" });
  try { localStorage.setItem(tripStorageKey("constraints_local"), JSON.stringify(travisConstraints)); } catch {}
  return `Saved constraint for ${esc(travelerName())}: <strong>${esc(note)}</strong>. Demo-only on this device.`;
}
function replyWedding() {
  const events = (WEDDING_EVENTS || []).slice(0, 4);
  const liveAnchors = live.enabled && currentTripTheme() !== "wedding";
  if (!events.length) return liveAnchors ? "No fixed events yet. The schedule is in Plan → Calendar." : "Wedding schedule is in Plan → Calendar.";
  return (liveAnchors ? "Trip anchors:" : "Wedding anchors:") + events.map(ev => {
    const when = [ev.date, ev.start].filter(Boolean).join(" · ");
    return `<div class="opt" data-item-link="${esc(itemValue("plan", ev.id))}" role="button" tabindex="0"><div class="opt-title">${esc(ev.title || "Event")}</div><div class="opt-sub">${esc(when)}${ev.place ? " · " + esc(ev.place) : ""}${ev.note ? " · " + esc(ev.note) : ""}</div></div>`;
  }).join("");
}
function replyAdaptiveCalendar(text) {
  const raw = String(text || "").trim();
  const q = raw.toLowerCase();
  const wantsPre = /pre[\s-]?trip/.test(q);
  const wantsPost = /post[\s-]?trip/.test(q);
  const wantsAdd = /\badd\b|\bschedule\b|\bput\b/.test(q);
  if (!wantsAdd && !wantsPre && !wantsPost) return null;

  const date = parseLooseDate(raw);
  if (!date && (wantsPre || wantsPost) && !/may|jun|june|\d{4}-\d{2}-\d{2}|\d{1,2}/.test(q)) {
    // Adjacent day when no date named
    const added = wantsPre ? addAdjacentPreTripDay() : addAdjacentPostTripDay();
    if (!added) return `I couldn't extend the calendar just now.`;
    const meta = dayMeta(added);
    return `Added a <strong>${wantsPre ? "pre-trip" : "post-trip"}</strong> day on <strong>${esc(meta.label)}</strong>. It's on Plan → Calendar.` +
      `<div class="opt-actions"><button type="button" data-jump-calendar="${esc(added)}">Open calendar</button></div>`;
  }
  if (!date) return null;

  // Title heuristics: "dinner", "brunch", named activity after add/on
  let title = "";
  const dinner = /\b(dinner|lunch|brunch|breakfast|tapas|drinks?|coffee)\b/i.exec(raw);
  const named = /(?:add(?:\s+a|\s+an)?\s+)(.+?)(?:\s+on\s+|\s+for\s+)/i.exec(raw);
  if (named) {
    title = named[1]
      .replace(/^(pre[\s-]?trip|post[\s-]?trip)\s+/i, "")
      .replace(/\b(day|night|evening|morning|afternoon)\b/gi, "")
      .trim();
  }
  if (!title && dinner) {
    const place = /\b(barcelona|toledo|madrid|chueca|malasaña|malasana)\b/i.exec(raw);
    title = dinner[1].charAt(0).toUpperCase() + dinner[1].slice(1).toLowerCase() +
      (place ? " in " + place[1].replace(/^./, c => c.toUpperCase()) : "");
  }
  if (!title && /barcelona/i.test(q)) title = "Barcelona day";
  if (!title && (wantsPre || wantsPost) && /\bday\b/.test(q)) {
    title = wantsPost ? "Post-trip day" : "Pre-trip day";
    // day-only: just ensure the date, no forced activity title beyond label
    if (/^(pre|post)[\s-]?trip day$/i.test(title)) title = wantsPost && /barcelona/i.test(q) ? "Barcelona day" : "";
  }

  let start = null;
  const timeMatch = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/) || raw.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (timeMatch) {
    if (timeMatch[2] && /am|pm/i.test(timeMatch[2])) {
      let h = Number(timeMatch[1]) % 12;
      if (/pm/i.test(timeMatch[2])) h += 12;
      start = String(h).padStart(2, "0") + ":00";
    } else {
      start = String(timeMatch[1]).padStart(2, "0") + ":" + timeMatch[2];
    }
  }

  const category = dinner ? "food" : "Activity";
  const result = travisAddToAdaptiveCalendar({
    date,
    title: title || null,
    start,
    notes: wantsPre ? "Pre-trip" : wantsPost ? "Post-trip" : "",
    place: /barcelona/i.test(q) ? "Barcelona" : "",
    category,
    ensureDay: true,
  });
  if (!result.ok) return `I couldn't add that: ${esc(result.error || "unknown error")}.`;
  const meta = dayMeta(result.date);
  const roleBit = result.role === "pre" ? "pre-trip" : result.role === "post" ? "post-trip" : "trip";
  if (result.entryTitle) {
    return `Done. Added <strong>${esc(result.entryTitle)}</strong> on <strong>${esc(meta.label)}</strong> (${esc(roleBit)}) to the adaptive calendar.` +
      `<div class="opt-actions"><button type="button" data-jump-calendar="${esc(result.date)}"${result.entryId ? ` data-jump-plan="${esc(result.entryId)}"` : ""}>Open day</button></div>`;
  }
  return `Done. Added a <strong>${esc(roleBit)}</strong> day on <strong>${esc(meta.label)}</strong>.` +
    `<div class="opt-actions"><button type="button" data-jump-calendar="${esc(result.date)}">Open calendar</button></div>`;
}

function guideSpotPrevHtml(spot, target) {
  const jump = target === "stays"
    ? `data-jump-stay="${esc(spot.id)}"`
    : isFoodKind(spot.kind)
      ? `data-jump-food="${esc(spot.id)}"`
      : `data-jump-activity="${esc(spot.id)}"`;
  return travisPrevHtml({
    jumpAttr: jump,
    thumb: spot.photo || "",
    kicker: spot.name,
    tag: spot.guideBadge || "From guide",
    sub: [spot.area, spot.tag || spot.kind].filter(Boolean).join(" · "),
  });
}

function commitGuideImport(scan) {
  if (!scan || !scan.spots || !scan.spots.length) return [];
  const gi = state.guideImports || { food: [], activities: [], stays: [] };
  const added = [];
  const stamp = Date.now();
  for (let i = 0; i < scan.spots.length; i++) {
    const raw = scan.spots[i];
    const asStay = scan.target === "stays" || raw.kind === "stay";
    const asFood = !asStay && (isFoodKind(raw.kind) || !raw.kind || raw.kind === "eat" || raw.kind === "drink" || raw.kind === "coffee" || raw.kind === "bar");
    const id = raw.id || nextId(asStay ? "stay-guide" : asFood ? "rec-guide" : "xp-guide");
    if (asStay) {
      const stay = {
        id,
        name: raw.name,
        category: raw.category || "hotel",
        categoryLabel: raw.categoryLabel || raw.tag || "Stay",
        area: raw.area || "",
        hood: raw.hood || raw.area || "",
        zone: "preferred",
        rating: raw.rating || "",
        reviews: raw.reviews || "",
        photo: raw.photo || "",
        photos: raw.photo ? [raw.photo] : [],
        photoCredit: raw.guideBadge || "Guide import",
        confirmed: false,
        statusLabel: raw.statusLabel || "Guide pick",
        nightlyTotalUsd: raw.nightlyTotalUsd ?? null,
        sevenNightUsd: raw.sevenNightUsd ?? null,
        setup: raw.setup || "Imported from a guide",
        vinuelas: raw.vinuelas || "",
        note: raw.note || "",
        fromGuide: true,
        guideBadge: raw.guideBadge || scan.badge || "From guide",
        guideSourceUrl: scan.sourceUrl || "",
        lat: raw.lat,
        lng: raw.lng,
      };
      if (!gi.stays.some(s => s.name === stay.name)) {
        gi.stays = [stay, ...gi.stays].slice(0, 40);
        added.push(stay);
      }
    } else if (asFood) {
      const food = {
        id,
        name: raw.name,
        kind: raw.kind || "eat",
        area: raw.area || "",
        tag: raw.tag || "Guide pick",
        photo: raw.photo || "",
        note: raw.note || "",
        fromGuide: true,
        guideBadge: raw.guideBadge || scan.badge || "From guide",
        guideSourceUrl: scan.sourceUrl || "",
        couple: false,
        importedAt: stamp,
      };
      if (!gi.food.some(s => s.name === food.name && s.guideBadge === food.guideBadge)) {
        gi.food = [food, ...gi.food].slice(0, 80);
        added.push(food);
      }
    } else {
      const act = {
        id,
        name: raw.name,
        area: raw.area || "",
        tag: raw.tag || "Guide pick",
        section: raw.section || "entertainment",
        photo: raw.photo || "",
        note: raw.note || "",
        fromGuide: true,
        guideBadge: raw.guideBadge || scan.badge || "From guide",
        guideSourceUrl: scan.sourceUrl || "",
        couple: false,
        importedAt: stamp,
      };
      if (!gi.activities.some(s => s.name === act.name)) {
        gi.activities = [act, ...gi.activities].slice(0, 80);
        added.push(act);
      }
    }
  }
  state.guideImports = gi;
  persistGuideImports();
  renderAll();
  return added;
}

function replyGuideImport(text, liveScan) {
  const target = detectGuideTarget(text);
  // Live trips: use server browse scan. Madrid demo keeps local stubs.
  const scan = liveScan || (live.enabled
    ? { badge: "From guide", target, sourceUrl: "", spots: [], needsInput: !extractUrls(text).length, error: extractUrls(text).length ? "Could not read this guide. Try again in a bit." : "" }
    : scanGuideInput(text, { target }));
  if (scan.needsInput) {
    return `<p class="travis-intro">Paste an Instagram, TikTok, blog, or Maps list URL, or a plain list of spots, and I’ll scan it into Activities or Stays.</p>
      ${live.enabled ? '' : '<p class="travis-hint">Try: <button type="button" class="travis-chip-inline" data-chip="add these to the list https://www.instagram.com/madridfoodies/">IG · @madridfoodies</button> or <button type="button" class="travis-chip-inline" data-chip="scan this guide and add to activities https://www.eater.com/maps/best-madrid-restaurants-38">Blog · Eater Madrid 38</button></p>'}`;
  }
  if (scan.error && !scan.spots?.length) {
    return `<p class="travis-intro">${esc(scan.error)}</p>`;
  }
  const added = commitGuideImport(scan);
  if (!added.length) {
    return `<p class="travis-intro">Those spots are already on your trip.</p>`;
  }
  const where = scan.target === "stays" ? "Stays" : "Activities";
  const filterHint = scan.target === "stays" ? "" : ` Filter <strong>From guides</strong> to see them.`;
  return `<p class="travis-intro">Added <strong>${added.length}</strong> pick${added.length === 1 ? "" : "s"} to ${where} <span class="travis-guide-pill">${esc(scan.badge || "From guide")}</span></p>
    <div class="travis-prevs">${added.slice(0, 6).map(s => guideSpotPrevHtml(s, scan.target)).join("")}</div>
    <p class="travis-hint">They’re live in Explore now.${filterHint}</p>`;
}

/** Live-trip guide scan through /api/trips/[slug]/guide-scan. */
async function scanGuideInputLive(text) {
  const target = detectGuideTarget(text);
  const urls = extractUrls(text);
  const url = urls[0] || "";
  if (!url) {
    return { badge: "From guide", target, sourceUrl: "", spots: [], needsInput: true };
  }
  if (!live.enabled || !live.slug) {
    return scanGuideInput(text, { target });
  }
  try {
    const res = await fetch(liveApi("guide-scan"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, target }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      return {
        badge: json.badge || suggestBadgeFromSource(url, text),
        target,
        sourceUrl: json.sourceUrl || url,
        spots: [],
        needsInput: false,
        error: json.error || "Travis could not read that page.",
      };
    }
    const spots = (json.places || []).map((p, i) => ({
      name: p.name,
      area: p.area || "",
      tag: p.kind === "stay" ? "Stay" : p.kind === "activity" ? "Activity" : "Guide pick",
      kind: p.kind === "stay" ? "stay" : p.kind === "activity" ? "activity" : "eat",
      note: p.note || "",
      guideBadge: json.badge || "From guide",
      fromGuide: true,
      guideSourceUrl: json.sourceUrl || url,
      _seed: i,
    }));
    return {
      badge: json.badge || "From guide",
      target: target === "stays" ? "stays" : "activities",
      sourceUrl: json.sourceUrl || url,
      spots,
      needsInput: false,
    };
  } catch {
    return {
      badge: suggestBadgeFromSource(url, text),
      target,
      sourceUrl: url,
      spots: [],
      needsInput: false,
      error: "Travis could not reach the scan service.",
    };
  }
}

function travisReply(text) {
  const q = String(text || "").toLowerCase();
  // Calendar / pre-post intents first so "add dinner" and "pre-trip flight day" don't fall through.
  const cal = replyAdaptiveCalendar(text);
  if (cal) return cal;
  if (isGuideImportIntent(text)) return replyGuideImport(text);
  if (/cheap|nonstop|flight/.test(q) && !/stay|hotel|apartment/.test(q)) return replyCheapestNonstop();
  if (/chueca|stay|hotel|apartment|best stay/.test(q)) return replyChuecaStay();
  if (/food|restaurant|eat|dinner|lunch|tapas/.test(q)) return replyFoodPicks();
  if (/activit|museum|toledo|prado|park|do next|things to do/.test(q)) return replyActivityPicks();
  if (/lead|vote|ballot|winning/.test(q) || /what'?s leading/.test(q)) return replyLeadingVote();
  if (/constraint|hard no|must-do|must do/.test(q)) return replyConstraint(text);
  if (/wedding|schedule|viñuelas|vinuelas|ceremony/.test(q)) return replyWedding();
  if (/currency|shekel|euro|dollar|₪|€|\$/.test(q)) {
    return `Showing <strong>${esc(state.currency)}</strong>. Switch in the header, or Profile → Currency.`;
  }
  if (live.enabled) return "I can dig into flights, stays, activities, votes, guides, or the schedule for this trip. Try a chip, or ask for the cheapest nonstop flight.";
  return `I can dig into flights, stays, votes, guides, the wedding schedule, pre/post-trip days, or save a constraint. Try a chip, or ask “cheapest nonstop” / “add a pre-trip dinner on May 25” / “import a guide”.`;
}
let liveTravisChips = [];
let liveTravisLoad = null;
let liveTravisBusy = false;

function liveTravisItems() {
  const out = [];
  const push = (kind, x, name, detail) => {
    if (x && x.id != null && name) out.push({ id: `${kind}:${x.id}`, kind, name: String(name), detail: detail.filter(Boolean).join(" · ") });
  };
  (FLIGHTS || []).slice(0, 8).forEach(f => push("flight", f, f.airline, [flightRouteLabel(f), f.dates, f.stops === 0 ? "nonstop" : f.stops ? `${f.stops} stop` : "", f.ppUsd ? `$${Math.round(f.ppUsd)} pp` : ""]));
  const stops = cityItinerary();
  const spread = (arr, n) => stops.length ? stops.flatMap(c => arr.filter(x => x.cityStop?.index === c.index).slice(0, Math.max(1, Math.floor(n / stops.length)))) : arr.slice(0, n);
  spread(STAYS || [], 10).forEach(s => push("stay", s, s.name, [s.cityStop?.city || s.hood || s.area, s.setup || s.categoryLabel]));
  spread(RECOMMENDATIONS || [], 10).forEach(r => push("food", r, r.name, [r.area, r.kind]));
  spread(allExploreActivities(), 12).forEach(x => push("activity", x, x.name, [x.area, x.tag]));
  return out;
}

function chatIsDateProposal(id) {
  return Boolean(live.enabled && (LIVE_EXPLORE?.dateView?.proposals || []).some(p => String(p.id) === String(id)));
}

function chatLinkedCardHtml(kind, id, c) {
  return travisPrevHtml({
    jumpAttr: `data-item-link="${esc(itemValue(kind, id))}"`,
    thumb: c?.thumb || "",
    kicker: c?.title || "",
    tag: c?.tag || (kind === "date" ? "Date option" : kind === "plan" ? "Plan" : kind === "expense" ? "Tab" : ""),
    sub: c?.sub || "",
    priceHtml: c?.price ? esc(c.price) : "",
  });
}

function chatPlanCardFromEntry(id) {
  const e = (state.calEntries || []).find(x => String(x.id) === String(id))
    || (WEDDING_EVENTS || []).find(x => String(x.id) === String(id));
  if (!e) return "";
  return chatLinkedCardHtml("plan", id, { title: e.title, sub: [e.date, e.start, e.place].filter(Boolean).join(" · "), tag: e.locked ? "Anchor" : "Plan" });
}

function chatDateProposalCardHtml(id, c) {
  const p = (LIVE_EXPLORE?.dateView?.proposals || []).find(x => String(x.id) === String(id));
  if (!p || liveDatesLocked()) return "";
  const label = c?.title || [p.depart, p.return].filter(Boolean).join(" to ");
  return chatLinkedCardHtml("date", id, { title: label, sub: c?.sub || (typeof p.proposedBy === "string" ? p.proposedBy : p.proposedBy?.name) ? "Proposed by " + (typeof p.proposedBy === "string" ? p.proposedBy : p.proposedBy.name) : "", tag: "Date option" });
}

function liveTravisRefHtml(ref) {
  const i = ref.indexOf(":");
  const kind = ref.slice(0, i), id = ref.slice(i + 1);
  const find = list => (list || []).find(x => String(x.id) === id);
  try {
    if (kind === "flight") { const f = find(FLIGHTS); return f ? flightPrevHtml(f) : ""; }
    if (kind === "stay") { const s = find(STAYS); return s ? stayPrevHtml(s) : ""; }
    if (kind === "food") { const r = find(RECOMMENDATIONS); return r ? foodPrevHtml(r) : ""; }
    if (kind === "activity") {
      if (chatIsDateProposal(id)) return chatDateProposalCardHtml(id, null);
      const x = find(allExploreActivities()); return x ? activityPrevHtml(x) : "";
    }
    if (kind === "date") return chatIsDateProposal(id) ? chatDateProposalCardHtml(id, null) : "";
    if (kind === "plan") return chatPlanCardFromEntry(id);
  } catch { /* item no longer available */ }
  return "";
}

function liveTravisCardHtml(c) {
  if (!c || !c.ref) return "";
  if (c.kind === "dates" || String(c.ref).startsWith("dates:")) {
    if (liveDatesLocked()) return "";
    return '<div class="chat-date-card" data-chat-dates>' + chatDatePillsHtml(c.options || []) + '</div>';
  }
  const i = c.ref.indexOf(":");
  const kind = c.ref.slice(0, i), id = c.ref.slice(i + 1);
  if (kind === "date" || (kind === "activity" && chatIsDateProposal(id))) return chatDateProposalCardHtml(id, c);
  if (kind === "plan" || kind === "expense" || kind === "member") return chatLinkedCardHtml(kind, id, c);
  if (!["flight", "stay", "food", "activity"].includes(kind)) return "";
  const jump = kind === "flight" ? `data-jump-flight="${esc(id)}"` : kind === "stay" ? `data-jump-stay="${esc(id)}"` : kind === "food" ? `data-jump-food="${esc(id)}"` : `data-jump-activity="${esc(id)}"`;
  return travisPrevHtml({ jumpAttr: jump, thumb: c.thumb || "", kicker: c.title || "", tag: c.tag || "", sub: c.sub || "", priceHtml: c.price ? esc(c.price) : "" });
}

function liveTravisMsg(m) {
  if (m.role === "user") return { role: "user", text: m.content };
  const live = (m.refs || []).map(liveTravisRefHtml).filter(Boolean);
  const cards = (Array.isArray(m.cards) && m.cards.length ? m.cards.map(liveTravisCardHtml) : live).filter(Boolean).join("");
  return { role: "bot", html: cards ? `<p class="travis-intro">${esc(m.content)}</p><div class="travis-prevs">${cards}</div>` : esc(m.content) };
}

function loadLiveTravisChat() {
  liveTravisLoad ||= fetchLiveTravisChat();
  return liveTravisLoad;
}

async function fetchLiveTravisChat() {
  const slug = live.slug;
  try {
    const res = await fetch(liveApi("chat"), { cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (workspaceLeft || slug !== live.slug) return;
    if (!res.ok || !json?.ok) { liveTravisLoad = null; return; }
    const msgs = json.messages || [];
    travisThread = [...msgs.map(liveTravisMsg), ...travisThread];
    if (!liveTravisBusy) liveTravisChips = msgs[msgs.length - 1]?.chips || [];
    renderTravisChips();
    renderTravisMsgs({ forceScroll: true });
  } catch { liveTravisLoad = null; }
}

async function sendLiveTravisMessage(msg) {
  if (liveTravisBusy) {
    const input = document.getElementById("travisInput");
    if (input && !input.value) input.value = msg;
    return;
  }
  liveTravisBusy = true;
  await loadLiveTravisChat();
  travisStickToBottom = true;
  liveTravisChips = [];
  renderTravisChips();
  travisThread.push({ role: "user", text: msg });
  const pending = { role: "bot", html: `<p class="travis-scanning"><span class="travis-scan-dot" aria-hidden="true"></span>…</p>` };
  travisThread.push(pending);
  renderTravisMsgs({ forceScroll: true });
  focusTravisInput();
  try {
    const plan = (state.calEntries || []).slice(0, 40).map(e => [e.date, e.start, e.title].filter(Boolean).join(" "));
    const planEntries = (state.calEntries || []).slice(0, 60).map(e => ({ id: String(e.id), date: e.date || "", start: e.start || "", title: e.title || "", locked: Boolean(e.locked || e.category === "wedding") }));
    let here = null;
    if (/\bnear me\b|\bnearby\b|\bnear us\b|\bcerca\b/i.test(msg) && navigator.geolocation) {
      here = await new Promise(resolve => navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        { timeout: 4000, maximumAge: 120000 },
      ));
    }
    const res = await fetch(liveApi("chat"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: msg, items: liveTravisItems(), plan, planEntries, tab: state.nav || "", clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(here ? { here } : {}) }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) throw new Error(json?.error || "failed");
    if (json.exploreUpdated) {
      await hydrateLiveExplore();
      try { renderAll(); } catch { /* ok */ }
      try { renderExplore(); } catch { /* ok */ }
      try { renderStays(); } catch { /* ok */ }
      try { renderExploreActivities(); } catch { /* ok */ }
    }
    if (json.exploreUpdated) {
      renderDateStrip();
      refreshChatDateCards();
    }
    pending.html = liveTravisMsg(json.reply).html;
    const planCards = [];
    for (const a of json.addToPlan || []) {
      try {
        if (a.id && (state.calEntries || []).some(e => String(e.id) === String(a.id))) {
          planCards.push(chatPlanCardFromEntry(a.id));
          continue;
        }
        const made = travisAddToAdaptiveCalendar({ date: a.date, title: a.title, start: a.time || undefined, place: a.place || "", category: a.kind === "food" ? "food" : "Activity", entryId: a.id || undefined });
        if (made?.ok && made.entryId) planCards.push(chatPlanCardFromEntry(made.entryId) || `<div class="opt-actions"><button type="button" data-jump-calendar="${esc(made.date)}" data-jump-plan="${esc(made.entryId)}">Open day</button></div>`);
      } catch { /* skip */ }
    }
    const planCardsHtml = planCards.filter(Boolean).filter(h => { const m = /data-item-link="([^"]+)"/.exec(h); return !m || !pending.html.includes(m[1]); }).join("");
    if (planCardsHtml) pending.html += `<div class="travis-prevs">${planCardsHtml}</div>`;
    liveTravisChips = json.reply.chips || [];
    renderTravisChips();
    renderTravisMsgs({ forceScroll: true });
    if (json.refreshSearch) {
      const note = { role: "bot", html: `<p class="travis-scanning"><span class="travis-scan-dot" aria-hidden="true"></span>Updating your options…</p>` };
      travisThread.push(note);
      renderTravisMsgs({ forceScroll: true });
      const r = await fetch(liveApi("chat"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh: true, clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }) }).catch(() => null);
      travisThread.splice(travisThread.indexOf(note), 1);
      renderTravisMsgs();
      if (r?.ok) {
        await hydrateLiveExplore();
        try { renderAll(); } catch { /* ok */ }
        try { renderExplore(); } catch { /* ok */ }
        try { renderStays(); } catch { /* ok */ }
        try { renderExploreActivities(); } catch { /* ok */ }
        showToast("Options updated");
      } else {
        showToast("Couldn't update the options just now");
      }
    }
  } catch {
    const i = travisThread.indexOf(pending);
    if (i >= 1) travisThread.splice(i - 1, 2);
    const input = document.getElementById("travisInput");
    if (input && !input.value) input.value = msg;
    renderTravisMsgs({ forceScroll: true });
    showToast("Can't connect right now. Check your connection and try again.");
  } finally {
    liveTravisBusy = false;
  }
}

function sendTravisMessage(text) {
  const msg = String(text || "").trim();
  if (!msg) return;
  if (live.enabled && live.slug && !(extractUrls(msg).length && isGuideImportIntent(msg))) { void sendLiveTravisMessage(msg); return; }
  travisStickToBottom = true;
  travisThread.push({ role: "user", text: msg });
  const guideIntent = isGuideImportIntent(msg);
  const localPreview = guideIntent
    ? scanGuideInput(msg, { target: detectGuideTarget(msg) })
    : null;
  const willScan = guideIntent && localPreview && !localPreview.needsInput;
  if (willScan) {
    travisThread.push({ role: "bot", html: `<p class="travis-scanning"><span class="travis-scan-dot" aria-hidden="true"></span>Travis is scanning your guide…</p>` });
    renderTravisMsgs({ forceScroll: true });
    focusTravisInput();
    const finish = (html) => {
      const last = travisThread[travisThread.length - 1];
      if (last && last.role === "bot") last.html = html;
      renderTravisMsgs({ forceScroll: true });
      focusTravisInput();
    };
    if (live.enabled && live.slug && extractUrls(msg).length) {
      scanGuideInputLive(msg).then((liveScan) => {
        finish(replyGuideImport(msg, liveScan));
      });
      return;
    }
    window.setTimeout(() => {
      finish(travisReply(msg));
    }, 700);
    return;
  }
  travisThread.push({ role: "bot", html: travisReply(msg) });
  renderTravisMsgs({ forceScroll: true });
  focusTravisInput();
}

try {
  const legacyConstraints = boundStorageTripId === MADRID_CANONICAL_TRIP_ID
    ? localStorage.getItem("travis_constraints_local")
    : null;
  const c = JSON.parse(localStorage.getItem(tripStorageKey("constraints_local")) || legacyConstraints || "[]");
  if (Array.isArray(c)) travisConstraints = c;
} catch {}

function foodMatches(r, f) {
  if (f === "all") return true;
  if (f === "guides" || f === "hosts") return isGuideSourced(r);
  if (f === "eat") return r.kind === "eat";
  if (f === "drink") return r.kind === "drink" || r.kind === "coffee" || r.kind === "bar";
  return true;
}
function allFoodItems() {
  return allFoodAndGuideRecs()
    .filter(r => isFoodKind(r.kind))
    .slice()
    .sort((a, b) => Number(isGuideSourced(b)) - Number(isGuideSourced(a)) || (a.num || 99) - (b.num || 99) || a.name.localeCompare(b.name));
}
function exploreFoodItems() {
  return allFoodItems().filter(r => foodMatches(r, state.foodFilter));
}
function pickPhotoForItem(item) {
  if (usesLiveTripData()) return tripItemPhoto(item?.photo) || tripFallbackPhoto();
  if (item?.photo) return item.photo;
  const area = String(item.area || item.tag || item.name || "").toLowerCase();
  if (/malasa|chueca|justicia|chamber|fuencarral|olavide/.test(area)) return PHOTOS.malasana;
  if (/retiro|prado|thyssen|alcalá|alcala|salamanca|serrano|col[oó]n/.test(area)) return PHOTOS.retiro;
  if (/gran\s*v[ií]a|centro|letras|tourist/.test(area)) return PHOTOS.granVia;
  if (/sol|latina|lavapi|plaza mayor|san miguel/.test(area)) return PHOTOS.sol;
  if (/[oó]pera|palace|palacio|debod|oeste/.test(area)) return PHOTOS.palacio;
  if (/ventas|vallecas|m-30/.test(area)) return PHOTOS.lasVentas;
  if (/toledo|day trip/.test(area)) return PHOTOS.travel || PHOTOS.plazaMayor;
  if (isFoodKind(item?.kind)) {
    if (item.kind === "coffee") return PHOTOS.coffee || PHOTOS.malasana;
    if (item.kind === "drink" || item.kind === "bar") return PHOTOS.cocktail || PHOTOS.malasana;
    return PHOTOS.dining || PHOTOS.centro;
  }
  return PHOTOS.centro;
}
function pickVoteAttr(item) {
  return isFoodKind(item?.kind) ? "data-foodvote" : "data-xpvote";
}
function pickCardHtml(item, voteAttr, opts = {}) {
  const myVote = state.profileId ? state.votes[state.profileId]?.[item.id]?.vote : null;
  const guideLabel = guideBadgeForItem(item);
  const friendPick = Boolean(item.friend_pick || (!usesLiveTripData() && item.discoveryTier === "friend_pick"));
  const badgeLabel = guideLabel || (friendPick ? "Friend pick" : "") || (usesLiveTripData() ? tripSourceLabel(item.tag) : item.tag) || "";
  const badgeClass = guideLabel || friendPick ? "pick-card-badge guide" : "pick-card-badge";
  const cityTag = cityTagHtml(item);
  const liveTier = item.discoveryTier && !["friend_pick"].includes(item.discoveryTier)
    ? (item.discoveryTier === "insider" ? "Local pick" : tripSourceLabel(item.discoveryTier)) : "";
  const meta = (usesLiveTripData()
    ? [cityTag, ...[cityTag ? "" : item.area, item.tag !== badgeLabel ? tripSourceLabel(item.tag) : "", liveTier !== badgeLabel ? liveTier : ""].map(v => v ? esc(v) : "")]
    : [cityTag || item.area, item.tag, item.discoveryTier && item.discoveryTier !== "friend_pick" ? item.discoveryTier : ""])
    .filter(Boolean)
    .filter((v, i, a) => !usesLiveTripData() || a.indexOf(v) === i)
    .join(" · ");
  const note = item.editorialCue || item.note || item.order || "";
  const bookingUrl = item.bookingUrl || item.maps || "";
  const bookingLabel = item.bookingChannel
    ? `Book on ${String(item.bookingChannel).replace(/_/g, " ")}`
    : usesLiveTripData() && !item.bookingUrl ? "View on Maps" : "Open booking";
  const curatorLine = curatorLinks(item);
  const scheduled = findEntryBySource(state.calEntries, item.id);
  const calTitle = scheduled
    ? `Scheduled · ${scheduleBadgeLabel(scheduled)}`
    : "Add to calendar";
  const calClass = scheduled ? "pick-card-cal-btn is-scheduled" : "pick-card-cal-btn";
  const calAttr = scheduled ? `data-cal-badge="${esc(item.id)}"` : `data-add-cal="${esc(item.id)}"`;
  const photo = pickPhotoForItem(item);
  const attr = voteAttr || pickVoteAttr(item);
  const imgLoading = opts.eager ? "eager" : "lazy";
  const dateIso = activityDateIso(item);
  const dateWin = exploreDateWindow();
  const dateActive = !dateWin.all;
  const inWindow = dateIso ? isoInExploreWindow(dateIso, dateWin) : false;
  const dateChip = dateActive
    ? (dateIso
      ? `<span class="pick-date-chip ${inWindow ? "in-window" : "out-window"}">${esc(dayMeta(dateIso).shortBadge || dateIso)}</span>`
      : `<span class="pick-date-chip anytime">Anytime</span>`)
    : (dateIso ? `<span class="pick-date-chip">${esc(dayMeta(dateIso).shortBadge || dateIso)}</span>` : "");
  const cardClass = ["pick-card", dateActive && dateIso && inWindow ? "pick-card--dated" : "", dateActive && !dateIso ? "pick-card--anytime" : ""].filter(Boolean).join(" ");
  return `
    <article class="${cardClass}" data-pick-id="${esc(item.id)}"${dateIso ? ` data-act-date="${esc(dateIso)}"` : ""}>
      <div class="pick-card-media">
        <img class="pick-card-photo" src="${esc(photo)}" alt="" loading="${imgLoading}" decoding="async" />
        ${badgeLabel ? `<span class="${badgeClass}">${esc(badgeLabel)}</span>` : ""}
      </div>
      <div class="pick-card-body">
        <div class="pick-card-head">
          <div class="pick-card-copy">
            <div class="pick-card-title">${esc(item.name)}</div>
            ${meta || dateChip ? `<div class="pick-card-meta">${[meta, dateChip].filter(Boolean).join(" · ")}</div>` : ""}
            ${note ? `<div class="pick-card-note">${esc(note)}</div>` : ""}
            ${curatorLine ? `<div class="rec-src">${curatorLine}</div>` : ""}
            ${bookingUrl ? `<a class="pick-card-book" href="${esc(bookingUrl)}" target="_blank" rel="noopener" data-stop-prop>${esc(bookingLabel)} ↗</a>` : ""}
          </div>
          <button type="button" class="${calClass}" ${calAttr} title="${esc(calTitle)}" aria-label="${esc(calTitle)}">${ICON.calendar}</button>
        </div>
        ${voteButtons(item.id, myVote, attr)}
      </div>
    </article>`;
}

/** Minimal empty Explore state with a Travis CTA to rebuild that section. */
function exploreEmptyCtaHtml(section, message) {
  const label =
    section === "stays" ? "Rebuild stays" :
    section === "food" ? "Rebuild food" :
    section === "flights" ? "Rebuild flights" :
    "Ask Travis to refresh";
  return (
    `<div class="empty explore-empty-cta" data-explore-empty="${esc(section)}">` +
      `<div>${esc(message || "Nothing here yet.")}</div>` +
      `<p class="muted" style="margin:8px 0 12px">Travis can rebuild this from live search.</p>` +
      `<button type="button" class="empty-btn" data-travis-rebuild="${esc(section)}">${esc(label)}</button>` +
    `</div>`
  );
}

async function requestExploreRebuild(section) {
  if (!live.enabled || !live.slug) {
    showToast("Open a live trip to rebuild Explore");
    return;
  }
  showToast("Travis is refreshing " + (section || "Explore") + "…");
  try {
    const res = await fetch(`/api/trips/${encodeURIComponent(live.slug)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ replan: true }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      showToast(json?.error || "Could not rebuild right now");
      return;
    }
    await hydrateLiveExplore();
    try { renderExplore(); } catch { /* tab may not be active */ }
    try { renderStays(); } catch { /* ok */ }
    try { renderExploreActivities(); } catch { /* ok */ }
    try { renderPlan(); } catch { /* ok */ }
    showToast("Explore refreshed");
  } catch {
    showToast("Rebuild failed. Try again in a bit.");
  }
}

function wireExploreEmptyCta(root) {
  if (!root) return;
  root.querySelectorAll("[data-travis-rebuild]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void requestExploreRebuild(btn.dataset.travisRebuild || "all");
    });
  });
}

function wirePickCalendarActions(root) {
  if (!root) return;
  root.querySelectorAll("[data-add-cal]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      const id = btn.dataset.addCal;
      const item = resolveCatalogItem(id, state.customActivities)
        || allFoodItems().find(r => r.id === id)
        || allExploreActivities().find(a => a.id === id);
      if (!item) return;
      openAddToCalendarSheet({
        id: item.id,
        name: item.name,
        area: item.area || "",
        note: item.note || "",
        kind: isFoodKind(item.kind) ? "food" : "activity",
      });
    });
  });
  root.querySelectorAll("[data-cal-badge]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      openScheduledBadgeMenu(btn.dataset.calBadge);
    });
  });
}

function syncActSectionPills() {
  const host = document.getElementById("actSectionPills");
  if (!host) return;
  normalizeLiveActivitySection();
  const section = ACTIVITY_SECTIONS.includes(state.actSection) ? state.actSection : "all";
  const sections = live.enabled ? liveActivitySections() : DEMO_ACTIVITY_SECTIONS;
  host.innerHTML = sections.map(id => {
    const baseMeta = ACTIVITY_SECTION_META[id];
    const meta = live.enabled && id !== "all" ? { ...baseMeta, label: LIVE_ACTIVITY_SECTIONS[id] || baseMeta.label } : baseMeta;
    const count = activitySectionCount(id);
    const icon = ICON[meta.icon] || "";
    return `<button class="cat-pill act-sec-pill${id === section ? " active" : ""}" data-actsec="${id}" type="button">${icon}<span>${esc(meta.label)}</span><span class="pill-cnt">${count}</span></button>`;
  }).join("");
}

function wireExploreActList(list) {
  if (!list) return;
  wireVotes(list, "data-xpvote");
  wireVotes(list, "data-foodvote");
  wirePickCalendarActions(list);
  list.querySelectorAll("[data-act-see]").forEach(btn => {
    btn.addEventListener("click", () => setActSection(btn.dataset.actSee, { scroll: true }));
  });
  list.querySelectorAll("[data-pick-id]").forEach(card => {
    card.setAttribute("role", "button");
    if (!card.hasAttribute("tabindex")) card.tabIndex = 0;
    const open = () => {
      const item = resolveExplorePick(card.dataset.pickId);
      if (item) openExplorePickSheet(item);
    };
    card.addEventListener("click", e => {
      if (e.target.closest("[data-stop-prop], .vote-row, .vbtn, .pick-card-cal-btn, [data-add-cal], [data-cal-badge], button, a, input, textarea, select")) return;
      open();
    });
    card.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== card) return;
      e.preventDefault();
      open();
    });
  });
}

function renderActGroupedAll() {
  const previewLimit = isDesktopLayout() ? 6 : 3;
  const order = live.enabled ? liveActivitySections().filter(id => id !== "all") : DEMO_ACTIVITY_SECTIONS.filter(id => id !== "all");
  const groups = order.map(id => {
    if (live.enabled) {
      const meta = ACTIVITY_SECTION_META[id];
      return { id, items: liveSectionItems(id), meta: { ...meta, plural: LIVE_ACTIVITY_SECTIONS[id] || meta.plural } };
    }
    const raw = id === "food" ? allFoodItems() : allExploreActivities().filter(a => activitySectionOf(a) === id);
    const items = id === "food" ? raw : partitionActivitiesByDates(raw).visible;
    return { id, items, meta: ACTIVITY_SECTION_META[id] };
  }).filter(g => g.items.length > 0);

  return `<div class="act-groups">${groups.map(g => {
    const shown = g.items.slice(0, previewLimit);
    const more = g.items.length > shown.length;
    return `<section class="act-group" data-act-group="${esc(g.id)}">
      <div class="act-group-head">
        <h3 class="act-group-title">${esc(g.meta.plural)} <span class="pill-cnt">${g.items.length}</span></h3>
        <button type="button" class="act-group-see" data-act-see="${esc(g.id)}">${more ? "See all →" : "Open →"}</button>
      </div>
      <div class="act-group-grid">
        ${shown.map((item, idx) => pickCardHtml(item, null, { eager: idx < 2 })).join("")}
      </div>
    </section>`;
  }).join("")}</div>`;
}

function renderExploreActivities() {
  const list = document.getElementById("exploreActList");
  const meta = document.getElementById("exploreActMeta");
  if (!list) return;
  syncActSectionPills();
  document.querySelectorAll("#foodFilterPills [data-foodf]").forEach(b => {
    b.classList.toggle("active", b.dataset.foodf === state.foodFilter);
  });
  document.getElementById("actFoodSubFilters")?.classList.toggle("hidden", state.actSection !== "food");

  const section = ACTIVITY_SECTIONS.includes(state.actSection) ? state.actSection : "all";
  const outside = activityOutsideCount(section);
  const outsideNote = outside > 0
    ? datesFlexNoteHtml(
      `${outside} scheduled pick${outside === 1 ? "" : "s"} fall outside these dates. Flexible picks stay available.`,
      "actDatesFlexNote"
    )
    : (!exploreDateWindow().all
      ? datesFlexNoteHtml(`Showing picks for <strong>${esc(formatStayWindowShort())}</strong>. Flexible picks stay available.`, "actDatesFlexNote")
      : "");

  const stops = cityItinerary();
  mountCityBar("explore-activities", "act", actCityIdx, true);
  if (stops.length) {
    const items = itemsForActivitySection(section);
    const groups = stops.filter(c => actCityIdx < 0 || c.index === actCityIdx).map(c => ({ c, items: items.filter(x => x.cityStop?.index === c.index) }));
    const other = actCityIdx < 0 ? items.filter(x => !x.cityStop) : [];
    const shownTotal = groups.reduce((n, g) => n + g.items.length, other.length);
    if (meta) meta.textContent = `${shownTotal} pick${shownTotal === 1 ? "" : "s"} · by city`;
    list.classList.add("pick-list--grouped");
    const limit = actCityIdx < 0 && section === "all" ? (isDesktopLayout() ? 6 : 4) : Infinity;
    const block = (title, sub, arr, idx) => {
      const mix = arr.filter((_, i) => i % 2 === 0).flatMap((_, i) => [arr[i], arr[arr.length - 1 - i]]).filter((x, i, a) => a.indexOf(x) === i);
      const shown = (limit === Infinity ? arr : mix).slice(0, limit);
      return `<section class="act-group"><div class="act-group-head"><h3 class="act-group-title">${title} <span class="pill-cnt">${esc(sub)}</span></h3>${arr.length > shown.length ? `<button type="button" class="act-group-see" data-city-see="${idx}">See all ${arr.length} →</button>` : ""}</div>
        <div class="act-group-grid">${shown.map((item, i) => pickCardHtml(item, null, { eager: i < 2 })).join("") || `<div class="empty">No picks here yet.</div>`}</div></section>`;
    };
    list.innerHTML = (outsideNote || "") + (shownTotal
      ? `<div class="act-groups">${groups.map(g => block(`<i class="city-dot city-c${g.c.index % 5}"></i>${esc(g.c.city)}`, `${cityRange(g.c)} · ${nightsLabel(g.c.nights)}`, g.items, g.c.index)).join("")}${other.length ? block("Other", `${other.length}`, other, -1) : ""}</div>`
      : exploreEmptyCtaHtml("activities", "No activities yet for this trip."));
    list.querySelectorAll("[data-city-see]").forEach(b => b.addEventListener("click", () => { actCityIdx = Number(b.dataset.citySee); renderExploreActivities(); }));
    wireDatesFlexNote(list);
    wireExploreEmptyCta(list);
    wireExploreActList(list);
    return;
  }
  if (section === "all") {
    const total = activitySectionCount("all");
    if (meta) meta.textContent = `${total} picks · grouped by type`;
    list.classList.add("pick-list--grouped");
    list.innerHTML = (outsideNote || "") + (total
      ? renderActGroupedAll()
      : exploreEmptyCtaHtml("activities", "No activities yet for this trip."));
    wireDatesFlexNote(list);
    wireExploreEmptyCta(list);
    wireExploreActList(list);
    return;
  }
  list.classList.remove("pick-list--grouped");

  const items = itemsForActivitySection(section);
  const label = ACTIVITY_SECTION_META[section]?.plural || section;
  if (meta) {
    meta.textContent = section === "food"
      ? `${items.length} food & drink pick${items.length === 1 ? "" : "s"}`
      : `${items.length} ${label.toLowerCase()} pick${items.length === 1 ? "" : "s"}`;
  }
  const emptySection = live.enabled && !items.length && !outside
    ? exploreEmptyCtaHtml(section === "food" ? "food" : "activities", `No ${label.toLowerCase()} yet for this trip.`)
    : `<div class="empty">No ${esc(label.toLowerCase())} picks yet.${outside ? `<br><button type="button" class="empty-btn" data-reset-explore-dates>Show all dates</button>` : ""}</div>`;
  list.innerHTML = (outsideNote || "") + (
    items.map((item, idx) => pickCardHtml(item, null, { eager: idx < 2 })).join("")
    || emptySection
  );
  wireDatesFlexNote(list);
  wireExploreEmptyCta(list);
  wireExploreActList(list);
}
function renderExplore() {
  syncExplorePanels();
  if (state.exploreTab === "flights") renderFlights();
  else if (state.exploreTab === "stays") { renderStays(); if (state.staysView === "map") renderMap(); }
  else if (state.exploreTab === "activities") renderExploreActivities();
}

function renderAll() {
  if (workspaceLeft) return;
  // Home owns Summary via renderHome(); avoid a second innerHTML pass that recreates images.
  if (state.nav === "home") renderHome();
  else renderSummaries();
  if (state.nav === "explore") renderExplore();
  if (state.nav === "results") renderResults();
  if (state.nav === "plan") renderPlan();
  if (state.nav === "tab") renderTab();
  if (choicesOpenFor != null && choicesItemsCache != null) {
    renderChoicesView(choicesItemsCache);
  }
  if (pendingConfirm) requestAnimationFrame(confirmVote);
  refreshSheetVotes();
  if (settingsOpen && !travelerDraft) renderSettings();
}


function keepScroll(gridId, fn) {
  const grid = document.getElementById(gridId);
  const left = grid ? grid.scrollLeft : 0;
  const before = deckSig[gridId];
  fn();
  if (grid && left && deckSig[gridId] === before) grid.scrollLeft = left;
}
function renderPackages() { /* Packages removed */ }
function renderStays() { keepScroll("staysGrid", renderStaysInner); }
function renderStaysListOnly() { renderStaysInner(); }
function renderMapAreaNote() {
  const el = document.getElementById("mapAreaNote");
  if (!el) return;
  el.classList.toggle("hidden", !state.mapArea);
}

/* ---------------- phone snap deck (packages / stays) ---------------- */
const DECKS = { staysGrid: { nav: "pkgDeck", dots: "pkgDots", pos: "pkgPos" }, staysGrid: { nav: "stayDeck", dots: "stayDots", pos: "stayPos" } };
function deckMetrics(grid) {
  const cards = [...grid.querySelectorAll(".card")];
  const pad = parseFloat(getComputedStyle(grid).paddingLeft) || 0;
  const gLeft = grid.getBoundingClientRect().left + pad;
  return { cards, pad, gLeft };
}
function deckIndex(grid) {
  const { cards, gLeft } = deckMetrics(grid);
  if (!cards.length) return { i: 0, n: 0 };
  let best = 0, bd = Infinity;
  cards.forEach((c, i) => { const d = Math.abs(c.getBoundingClientRect().left - gLeft); if (d < bd) { bd = d; best = i; } });
  return { i: best, n: cards.length };
}
function updateDeck(gridId) {
  const grid = document.getElementById(gridId);
  const d = DECKS[gridId];
  const nav = document.getElementById(d.nav);
  if (!grid || !nav) return;
  const { i, n } = deckIndex(grid);
  nav.hidden = !(n > 1 && window.innerWidth < 640);
  const maxDots = Math.min(n, 8);
  const start = Math.max(0, Math.min(i - Math.floor(maxDots / 2), n - maxDots));
  document.getElementById(d.dots).innerHTML = Array.from({ length: maxDots }, (_, k) => '<i class="' + (start + k === i ? "on" : "") + '"></i>').join("");
  document.getElementById(d.pos).innerHTML = n ? (i + 1) + ' <span>/ ' + n + '</span>' : "";
  const arrows = nav.querySelectorAll(".deck-arrow");
  if (arrows[0]) arrows[0].disabled = i <= 0;
  if (arrows[1]) arrows[1].disabled = i >= n - 1;
}
function setupDecks() {
  Object.keys(DECKS).forEach(id => {
    const grid = document.getElementById(id);
    if (!grid) return;
    let raf = 0;
    grid.addEventListener("scroll", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => updateDeck(id)); }, { passive: true });
  });
  document.querySelectorAll("[data-deck]").forEach(btn => {
    btn.addEventListener("click", () => {
      const [id, dir] = btn.dataset.deck.split(":");
      const grid = document.getElementById(id);
      const { cards, gLeft } = deckMetrics(grid);
      const { i } = deckIndex(grid);
      const t = cards[Math.max(0, Math.min(cards.length - 1, i + Number(dir)))];
      if (!t) return;
      grid.scrollBy({ left: t.getBoundingClientRect().left - gLeft, behavior: reducedMotion ? "auto" : "smooth" });
    });
  });
  window.addEventListener("resize", () => Object.keys(DECKS).forEach(updateDeck));
}
const deckSig = {};
function resetDeck(gridId, sig) {
  if (sig !== undefined) {
    if (deckSig[gridId] === sig) { requestAnimationFrame(() => updateDeck(gridId)); return; }
    deckSig[gridId] = sig;
  }
  const grid = document.getElementById(gridId);
  if (grid) grid.scrollLeft = 0;
  requestAnimationFrame(() => updateDeck(gridId));
}


/** Short trip label for the browser tab (`Madrid · Travis`). */
function tripTabLabel() {
  const id = activeTripId();
  const isMadrid = canonicalizeMadridTripId(id) === MADRID_CANONICAL_TRIP_ID;
  if (!isMadrid) {
    try {
      const trips = readDemoTrips();
      const row = trips.find((t) => t && t.id === id);
      if (row) {
        const dest = String(row.destination || row.location || row.city || "")
          .split(",")[0]
          .trim();
        if (dest) return dest;
        const name = String(row.name || "").trim();
        if (name) {
          // Prefer a trailing city segment when the name is "Friends · Lisbon".
          const parts = name.split("·").map((p) => p.trim()).filter(Boolean);
          if (parts.length > 1) return parts[parts.length - 1];
          return name;
        }
      }
    } catch {}
  }
  const trip = typeof TRIP !== "undefined" ? TRIP : null;
  const fromTrip = String(
    (trip && (trip.location || trip.city)) || "",
  ).trim();
  if (fromTrip) return fromTrip.split(",")[0].trim() || fromTrip;
  return "Trip";
}

function syncDocumentTitle(label) {
  const name = String(label || tripTabLabel() || "Trip").trim() || "Trip";
  try {
    document.title = name + " · Travis";
  } catch {}
}

function applyTripChrome() {
  const trip = TRIP || {};
  const splashCfg = trip.splash || {};
  const root = document.documentElement;
  if (splashCfg.backdrop) root.style.setProperty("--splash-backdrop", splashCfg.backdrop);
  if (splashCfg.titleColor) root.style.setProperty("--splash-title-color", splashCfg.titleColor);

  const splash = document.getElementById("splash");
  if (splash && splashCfg.ariaLabel) splash.setAttribute("aria-label", splashCfg.ariaLabel);

  const setText = (id, value, asHtml = false) => {
    const el = document.getElementById(id);
    if (!el || value == null) return;
    if (asHtml) el.innerHTML = value;
    else el.textContent = value;
  };
  setText("splashBadge", splashCfg.badge);
  setText("splashKicker", splashCfg.kicker);
  setText("splashTitle", splashCfg.titleHtml || splashCfg.title, Boolean(splashCfg.titleHtml));
  setText("splashTagline", splashCfg.tagline);

  const hasVideo = Boolean(splashCfg.video);
  document.documentElement.toggleAttribute("data-live-splash", !splashCfg.video && Boolean(splashCfg.poster));
  const wireMedia = (el) => {
    if (!el) return;
    if (hasVideo && el.tagName === "VIDEO") {
      if (splashCfg.poster) el.setAttribute("poster", splashCfg.poster);
      if (el.getAttribute("src") !== splashCfg.video) el.setAttribute("src", splashCfg.video);
      el.style.display = "";
    } else {
      try { el.pause?.(); } catch {}
      if (el.getAttribute("src")) {
        el.removeAttribute("src");
        el.load?.();
      }
      el.removeAttribute("poster");
      el.style.display = "none";
    }
  };
  wireMedia(document.getElementById("splashBgVideo"));
  wireMedia(document.getElementById("splashStageVideo"));
  const posterEl = document.getElementById("splashStagePoster");
  if (posterEl) {
    if (!hasVideo && splashCfg.poster) {
      posterEl.fetchPriority = "high";
      if (posterEl.getAttribute("src") !== splashCfg.poster) {
        posterEl.setAttribute("src", splashCfg.poster);
      }
      posterEl.style.display = "";
    } else {
      posterEl.removeAttribute("src");
      posterEl.style.display = "none";
    }
  }

  setText("pickerEyebrow", trip.inviteEyebrow || [trip.location, trip.dateLabel].filter(Boolean).join(" · "));
  setText("pickerBrand", trip.name);
  setText("pickerChoose", trip.inviteChoose || "Who’s joining?");
  if (usesLiveTripData()) {
    setText("exploreActMeta", trip.city ? "Things to do in " + trip.city : "Things to do");
  }
  syncDocumentTitle();
}

function stopSplashMedia(splash) {
  splash?.querySelectorAll("video").forEach(v => {
    try { v.pause(); } catch {}
    try { v.removeAttribute("src"); v.load(); } catch {}
  });
}

function playSplash() {
  const splash = document.getElementById("splash");
  const needsProfile = !state.profileId && !demoBrowsingRemembered();
  // Never use #pickerOverlay as a loading screen — keep it hidden until the
  // trip-specific #splash finishes (first visit) or forever (returning users).
  // Grid stays pre-populated behind the scenes.
  document.getElementById("pickerOverlay")?.classList.add("hidden");

  if (!splash) {
    if (needsProfile) showPicker();
    return;
  }

  // Returning from Keys or Wallet goes straight into the trip.
  if (window.__travisReturnFromCompanion) {
    applyTripChrome();
    splash.classList.add("hidden");
    stopSplashMedia(splash);
    if (needsProfile) showPicker();
    return;
  }

  // Trip/project splash (cover, title, branding via applyTripChrome) — not a blank overlay.
  applyTripChrome();
  // Kick iOS autoplay after user gesture isn't required for muted+playsinline,
  // but ensure play() is attempted once the element is ready.
  splash.querySelectorAll("video").forEach(v => {
    const tryPlay = () => { v.play?.().catch(() => {}); };
    if (v.readyState >= 2) tryPlay();
    else v.addEventListener("loadeddata", tryPlay, { once: true });
  });

  let closed = false;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const close = () => {
    if (closed) return;
    closed = true;
    splash.classList.add("leaving");
    const hideMs = reduced ? 180 : 420;
    setTimeout(() => {
      splash.classList.add("hidden");
      stopSplashMedia(splash);
      // Reveal dark Netflix picker only after trip splash when a profile is still needed.
      if (needsProfile) showPicker();
    }, hideMs);
  };
  splash.addEventListener("pointerup", close, { once: true });
  splash.addEventListener("click", close, { once: true });
  splash.addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); close(); }
  });
  // Returning users: trip splash covers hydrate (picker stays hidden). First visit: longer beat.
  const wait = needsProfile ? (reduced ? 900 : 2800) : (reduced ? 500 : 1100);
  // The workspace rewrites its URL during hydration, so use the hydrated trip.
  if (!live.enabled) {
    setTimeout(close, wait);
    return;
  }

  // Give the destination image its full viewing time only after it has loaded.
  // The user can still dismiss the splash at any point.
  const startedAt = Date.now();
  const maxWait = 15000;
  const visibleFor = reduced ? 900 : 2200;
  let loadedSrc = "";
  let displayedAt = 0;
  let failedSrc = "";
  const poster = document.getElementById("splashStagePoster");
  const onError = () => { failedSrc = poster?.getAttribute("src") || ""; };
  poster?.addEventListener("error", onError);

  const tick = () => {
    if (closed) {
      poster?.removeEventListener("error", onError);
      return;
    }
    const now = Date.now();
    const src = TRIP.splash?.poster || "";
    if (src && poster && poster.getAttribute("src") === src) {
      if (poster.complete && poster.naturalWidth > 0) {
        if (loadedSrc !== src) {
          loadedSrc = src;
          displayedAt = now;
        }
      } else if (poster.complete && !poster.naturalWidth) {
        failedSrc = src;
      }
    }
    const waitingForGenerated = liveCoverPending && src.startsWith("/");
    if (loadedSrc && loadedSrc === src && !waitingForGenerated) {
      if (now - displayedAt >= Math.max(wait, visibleFor)) return close();
    } else if (src && failedSrc === src) {
      if (now - startedAt >= wait) return close();
    } else if (!src && !liveCoverPending) {
      if (now - startedAt >= wait) return close();
    } else if (now - startedAt >= maxWait) {
      return close();
    }
    setTimeout(tick, 100);
  };
  tick();
}

/* ---------------- Share Trip ---------------- */
const shareTrip = createShareTripController({
  getProfiles: () => PROFILES,
  getTripMeta: () => {
    const id = state.tripId || activeTripId();
    const trips = readDemoTrips();
    const row = trips.find((t) => t && t.id === id);
    const isMadrid = canonicalizeMadridTripId(id) === MADRID_CANONICAL_TRIP_ID;
    const shareCode =
      (row && row.shareCode) ||
      window.__TRAVIS_TRIP_SHARE_CODE ||
      (isMadrid ? MADRID_SHARE_CODE : activeShareCode());
    if (row && !isMadrid) {
      const dest = String(row.destination || "")
        .split(",")[0]
        .trim();
      const dates =
        row.startDate && row.endDate
          ? `${row.startDate} – ${row.endDate}`
          : "Dates TBD";
      return {
        title: row.name || dest || "Trip",
        meta: `${dates}${dest ? ` · ${dest}` : ""}`,
        coverUrl: row.coverImageUrl || liveCoverUrl(null, row.destination || row.name),
        shareCode,
      };
    }
    if (live.enabled) {
      return {
        title: (TRIP && TRIP.name) || "Trip",
        meta:
          ((TRIP && TRIP.dateLabel) || "Dates TBD") +
          " · " +
          ((TRIP && TRIP.location) || "Trip"),
        coverUrl: TRIP.coverUrl || liveCoverUrl(null, TRIP.location || TRIP.city),
        shareCode: shareCode || live.slug || "",
      };
    }
    return {
      title: (TRIP && TRIP.name) || "Rafa & Maia · Madrid",
      meta: ((TRIP && TRIP.dateLabel) || "May 2027") + " · " + ((TRIP && TRIP.location) || "Madrid"),
      coverUrl: liveCoverUrl(TRIP.coverUrl, TRIP.location || TRIP.city),
      shareCode: shareCode || MADRID_SHARE_CODE,
    };
  },
  showToast,
  anim,
  M,
  SPRING,
});

const tripSwitcher = createTripSwitcherController(TRIP || {
  id: "rafa-maia-madrid-2027",
  name: "Rafa & Maia · Madrid",
  location: "Madrid",
  city: "Madrid",
  dateLabel: "May 2027",
  splash: { poster: "/plan/splash/madrid-group.jpg" },
}, {
  // Tapping the current trip in the switcher → Summary (not a no-op close).
  onSelectActive: () => {
    if (state.nav !== "home") homeReturnNav = state.nav;
    setNav("home");
    // Always scroll/reveal chrome even when Summary was already open.
    resetChromeForTabSwitch();
  },
});

/* History-backed overlay wrappers (share + trip switcher live in modules). */
(function wireOverlayHistoryControllers() {
  const shareOpen = shareTrip.open.bind(shareTrip);
  const shareClose = shareTrip.close.bind(shareTrip);
  shareTrip.open = (...args) => {
    const wasOpen = shareTrip.isOpen();
    shareOpen(...args);
    if (!wasOpen && shareTrip.isOpen()) pushTripOverlay("share");
  };
  shareTrip.close = (...args) => {
    if (!shareTrip.isOpen()) return;
    if (!isApplyingHistory() && dismissOverlayViaHistory("share")) return;
    noteOverlayClosed("share");
    shareClose(...args);
  };

  let pendingTripSwAfter = null;
  const swOpen = tripSwitcher.open.bind(tripSwitcher);
  const swClose = tripSwitcher.close.bind(tripSwitcher);
  tripSwitcher.open = (...args) => {
    const wasOpen = tripSwitcher.isOpen();
    swOpen(...args);
    if (!wasOpen && tripSwitcher.isOpen()) pushTripOverlay("trip-switcher");
  };
  tripSwitcher.close = (after) => {
    if (typeof after === "function") pendingTripSwAfter = after;
    if (!tripSwitcher.isOpen()) {
      const cb = pendingTripSwAfter;
      pendingTripSwAfter = null;
      if (cb) cb();
      return;
    }
    if (!isApplyingHistory() && dismissOverlayViaHistory("trip-switcher")) return;
    noteOverlayClosed("trip-switcher");
    const cb = pendingTripSwAfter;
    pendingTripSwAfter = null;
    swClose(cb);
  };
})();

function applyWorkspaceLocationFromHistory(travis) {
  // Close overlays that are no longer on the restored history entry.
  const wantOverlay = travis?.overlay || null;
  const overlayClosers = [
    ["travis", () => travisOpen && closeTravisAssistant({ fromPopstate: true })],
    ["sheet", () => {
      const bd = document.getElementById("sheetBackdrop");
      if (bd && !bd.classList.contains("hidden")) {
        settingsOpen = false;
        travelerDraft = null;
        currencyEditOpen = false;
        currencyEditQuery = "";
        closeSheet({ fromPopstate: true });
      }
    }],
    ["noti", () => closeNotiPanel({ fromPopstate: true })],
    ["picker", () => {
      const ov = document.getElementById("pickerOverlay");
      if (ov && !ov.classList.contains("hidden")) hidePicker({ fromPopstate: true });
    }],
    ["choices", () => closeChoicesView({ fromPopstate: true })],
    ["currency", () => {
      if (currencyPickerOpen) closeCurrencyPicker({ fromPopstate: true });
    }],
    ["share", () => {
      if (shareTrip.isOpen()) {
        noteOverlayClosed("share");
        shareTrip.close();
      }
    }],
    ["trip-switcher", () => {
      if (tripSwitcher.isOpen()) {
        noteOverlayClosed("trip-switcher");
        tripSwitcher.close();
      }
    }],
    ["join-code", () => {
      if (isJoinCodeOpen()) {
        noteOverlayClosed("join-code");
        closeJoinCodeModal();
      }
    }],
  ];
  for (const [id, close] of overlayClosers) {
    if (wantOverlay === id) continue;
    try { close(); } catch { /* ignore */ }
  }

  // Map, Keys and Wallet screens opened above the trip follow their history entry.
  try { window.__travisScreenHistory?.sync(travis); } catch { /* ignore */ }

  const parsed = parseWorkspaceLocation(canonicalizeShareCodeLocal);
  const nextNav = (travis && travis.nav && VIEWS.includes(travis.nav))
    ? travis.nav
    : parsed.nav;
  let nextExplore = travis?.exploreTab || parsed.exploreTab || state.exploreTab;
  if (!EXPLORE_TABS.includes(nextExplore)) nextExplore = "flights";

  if (nextNav === "explore") {
    if (state.nav !== "explore" || state.exploreTab !== nextExplore) {
      setExploreTab(nextExplore, { historyMode: "none" });
    }
  } else if (nextNav !== state.nav) {
    setNav(nextNav, 0, { historyMode: "none" });
  }
}

installNavHistory();

/* ---------------- Map / Keys / Wallet / side menu history ---------------- */
(function installScreenHistory() {
  const mapOverlay = document.getElementById("homeMapOverlay");
  const menuPanel = document.getElementById("mobileNavPanel");
  const companionOpen = () => !!document.getElementById("tripCompanionOverlay");
  const companionSection = () => {
    const frame = document.getElementById("tripCompanionFrame");
    try {
      const path = new URL(frame.contentWindow.location.href).pathname.replace(/\/+$/, "");
      const m = path.match(/\/(keys|wallet)$/);
      if (m) return m[1];
    } catch { /* not loaded yet */ }
    const src = frame?.getAttribute("src") || "";
    return /wallet/.test(src) ? "wallet" : "keys";
  };
  const mapOpen = () => !!mapOverlay && !mapOverlay.hidden;
  const menuOpen = () => !!menuPanel && menuPanel.classList.contains("is-open");

  function closeMapSilently() {
    if (mapOpen()) document.getElementById("homeMapClose")?.click();
  }
  function closeCompanionSilently() {
    const host = window.__travisCompanionOverlay;
    if (host) (host.hide || host.close)();
  }

  // Map overlay: opening pushes /<trip>/map, closing from the UI pops it.
  if (mapOverlay) {
    let wasOpen = mapOpen();
    new MutationObserver(() => {
      const open = mapOpen();
      if (open === wasOpen) return;
      wasOpen = open;
      if (isApplyingHistory()) return;
      if (open) {
        if (currentOverlayId() !== "map") pushTripScreenOverlay("map", "map");
      } else if (currentOverlayId() === "map" && tripScreenSectionFromHref(currentHistoryHref()) === "map") {
        // Only when the UI closed it; a Back step has already left the map URL.
        dismissOverlayViaHistory("map");
      }
    }).observe(mapOverlay, { attributes: true, attributeFilter: ["hidden"] });
  }

  // Side menu: opening pushes an entry so Back closes it.
  window.__travisMenuHistory = {
    opened() {
      if (isApplyingHistory()) return;
      if (currentOverlayId() !== "menu") pushTripOverlay("menu");
    },
    closed(navigating) {
      if (isApplyingHistory()) return;
      if (currentOverlayId() !== "menu") return;
      // Picking a destination: drop the menu marker in place so Back skips the menu.
      if (navigating) {
        clearOverlayMarker("menu");
        reuseCurrentEntryOnNextPush();
      }
      else dismissOverlayViaHistory("menu");
    },
  };

  window.__travisScreenHistory = {
    companionOpened(section) {
      if (isApplyingHistory()) return;
      pushTripScreenOverlay("companion", section === "wallet" ? "wallet" : "keys", { companion: section === "wallet" ? "wallet" : "keys" });
    },
    companionSwitched(section) {
      if (isApplyingHistory()) return;
      pushTripScreenOverlay("companion", section === "wallet" ? "wallet" : "keys");
    },
    companionLoaded(section) {
      if (isApplyingHistory() || !companionOpen()) return;
      const win = historyWindow();
      const st = win.history.state && win.history.state.travis;
      if (!st || st.overlay !== "companion") return;
      const want = section === "wallet" ? "wallet" : "keys";
      if (tripScreenSectionFromHref(currentHistoryHref()) === want) return;
      if (!/\/(keys|wallet)$/.test(currentHistoryHref().split("?")[0].replace(/\/+$/, ""))) return;
      // Keys <-> Wallet inside the overlay: a new entry for the other screen.
      pushTripScreenOverlay("companion", want, { companion: want });
    },
    companionLeaving() {
      if (currentOverlayId() !== "companion") return;
      const base = tripShellBase(canonicalizeShareCodeLocal);
      const parsed = parseWorkspaceLocation(canonicalizeShareCodeLocal);
      const sec = parsed.section ? "/" + parsed.section : "";
      const params = new URLSearchParams(historyWindow().location.search);
      for (const key of [...params.keys()]) if (isItemParam(key)) params.delete(key);
      if (!(parsed.section === "explore" && parsed.exploreTab && parsed.exploreTab !== "flights")) params.delete("sub");
      const qs = params.toString();
      replaceCurrentHref(base + sec + (qs ? "?" + qs : ""), null);
      noteOverlayClosed("companion");
    },
    /** UI close of Keys/Wallet. Returns true when history.back() will close it. */
    companionClosed() {
      if (isApplyingHistory()) return false;
      return currentOverlayId() === "companion" && dismissOverlayViaHistory("companion");
    },
    sync(travis) {
      const overlay = travis?.overlay || null;
      const section = tripScreenSectionFromHref(currentHistoryHref());
      const wantMap = overlay === "map" || (!overlay && section === "map");
      const wantCompanion = overlay === "companion" ? (travis.companion || section || "keys")
        : (!overlay && (section === "keys" || section === "wallet") ? section : null);
      if (wantMap) {
        closeCompanionSilently();
        if (!mapOpen()) document.dispatchEvent(new Event("travis:open-home-map"));
      } else {
        closeMapSilently();
      }
      if (wantCompanion) {
        const host = window.__travisCompanionOverlay;
        const base = tripShellBase(canonicalizeShareCodeLocal);
        if (!companionOpen()) {
          window.__travisOpenCompanion?.(`${base}/${wantCompanion}`);
        } else if (host && companionSection() !== wantCompanion) {
          host.show?.(`${base}/${wantCompanion}`);
        }
      } else if (companionOpen()) {
        closeCompanionSilently();
      }
      if (menuPanel) {
        if (overlay === "menu") {
          if (!menuOpen()) mobileNav?.open();
        } else if (menuOpen()) {
          mobileNav?.close();
        }
      }
    },
  };

})();

function syncWorkspaceTripAddress() {
  if (workspaceLeft) return;
  const stale = workspaceTripIsStale();
  const embedded = (() => {
    try { return window.top !== window; } catch { return true; }
  })();
  if (stale) {
    if (!embedded) {
      leaveWorkspaceTrip();
      location.reload();
    } else {
      workspaceMissedRefresh = true;
      window.__travisTripLoading?.show();
    }
    return;
  }
  if (embedded && workspaceMissedRefresh && !workspaceRecovering) {
    workspaceRecovering = true;
    workspaceMissedRefresh = false;
    void (async () => {
      try {
        await liveHydration;
        if (workspaceTripIsStale()) {
          workspaceMissedRefresh = true;
          return;
        }
        if (isBootingLiveTrip()) await hydrateLiveExplore();
        if (workspaceTripIsStale()) {
          workspaceMissedRefresh = true;
          return;
        }
        if (!workspaceInitialSplashDone) {
          workspaceInitialSplashDone = true;
          afterLiveHydrate();
          playSplash();
        } else {
          try { renderAll(); } catch {}
          void refreshLiveTrip();
        }
        window.__travisTripLoading?.finish();
      } finally {
        workspaceRecovering = false;
      }
    })();
  }
}

let workspaceRecovering = false;
let workspaceInitialSplashDone = !isBootingLiveTrip();
workspaceTripIsStale();
try {
  const tripHistoryWindow = window.top || window;
  tripHistoryWindow.navigation?.addEventListener("currententrychange", () => {
    syncWorkspaceTripAddress();
  });
  if (tripHistoryWindow !== window) {
    tripHistoryWindow.addEventListener("popstate", syncWorkspaceTripAddress);
  }
} catch {}
window.addEventListener("focus", syncWorkspaceTripAddress);
document.addEventListener("visibilitychange", syncWorkspaceTripAddress);

onHistoryChange(({ travis }) => {
  if (workspaceTripIsStale()) {
    syncWorkspaceTripAddress();
    return;
  }
  workspaceTripIsStale();
  applyWorkspaceLocationFromHistory(travis);
});

/* ---------------- boot ---------------- */
/* Live Postgres trips: scrub Madrid seed chrome BEFORE first splash paint. */
primeLiveTripSplashFromBoot();
applyTripChrome();
preloadAllProfileAvatars();
renderPicker(); // populate #profileGrid while overlay stays .hidden
renderDateStrip();
loadCurrency(state.profileId);
updateProfileBtn();
wireSignInNudge();
/* Overlay starts with .hidden in HTML. Splash covers load/hydrate for everyone.
   showPicker() runs only after splash (no saved profile) or Switch profile,
   never as an empty/loading screen. */
const liveHydration = hydrateLiveExplore();
const afterLiveHydrate = () => {
  if (LIVE_EXPLORE) {
    try {
      loadCurrency(state.profileId);
      syncCurrencyUI(false);
      tripSwitcher.render();
      renderDateStrip();
      renderFlights();
      renderStays();
      renderAll();
    } catch { /* early boot: renderers may still wire later */ }
    startLiveTrip();
  }
  // Guard: live splash must never still say Rafa / Maia / Madrid.
  if (live.enabled && splashConfigLeaksMadridDemo(TRIP.splash)) {
    TRIP.splash = buildLiveSplashConfig({
      name: TRIP.name,
      location: TRIP.location,
      dateLabel: TRIP.dateLabel,
      coverUrl: TRIP.coverUrl,
    });
    applyTripChrome();
  }
};
/* Boot finished scheduling the splash: the watchdog must not treat this as stuck. */
const markWorkspaceBooted = () => { window.__travisBooted = true; };
/* Live trips await hydrate so Rio never plays the Madrid wedding splash. */
if (isBootingLiveTrip()) {
  if (!workspaceLeft) window.__travisTripLoading?.show();
  void liveHydration.then(() => {
    if (workspaceTripIsStale()) {
      workspaceMissedRefresh = true;
      window.__travisTripLoading?.show();
      return;
    }
    try {
      if (!workspaceInitialSplashDone) {
        workspaceInitialSplashDone = true;
        afterLiveHydrate();
        playSplash();
      }
    } catch (err) {
      console.warn("[travis] live splash", err);
      try { playSplash(); } catch {}
    } finally {
      markWorkspaceBooted();
      window.__travisTripLoading?.finish();
    }
  }, () => {
    // Hydration failed or timed out: still open the trip instead of staying on the skeleton.
    try {
      if (!workspaceInitialSplashDone && !workspaceTripIsStale()) {
        workspaceInitialSplashDone = true;
        playSplash();
      }
    } catch {}
    markWorkspaceBooted();
    window.__travisTripLoading?.finish();
  });
} else {
  void liveHydration.then(afterLiveHydrate);
  try {
    playSplash();
  } finally {
    markWorkspaceBooted();
    if (!workspaceLeft) window.__travisTripLoading?.finish();
  }
}

document.getElementById("pickerSkip").addEventListener("click", () => {
  if (window.__TRAVIS_LOCAL_DEMO) {
    try { sessionStorage.setItem(DEMO_BROWSE_KEY, "1"); } catch {}
  }
  if (!state.profileId) selectProfile(null);
  else hidePicker();
});
document.getElementById("pickerShareBtn")?.addEventListener("click", e => {
  e.preventDefault();
  e.stopPropagation();
  shareTrip.open();
});
document.getElementById("openPickerBtn").addEventListener("click", () => { if (state.profileId && getProfile(state.profileId)) openSettings(); else showPicker(); });
document.getElementById("notiBellBtn")?.addEventListener("click", openNotiPanel);
document.getElementById("notiCloseBtn")?.addEventListener("click", closeNotiPanel);
document.getElementById("notiBackdrop")?.addEventListener("click", closeNotiPanel);
document.getElementById("notiMarkAllBtn")?.addEventListener("click", markAllFeedRead);
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeTravisAssistant(); closeNotiPanel(); } });
document.querySelectorAll("[data-trip-sw-trigger]").forEach(btn => {
  btn.addEventListener("click", e => {
    e.preventDefault();
    e.stopPropagation();
    if (tripSwitcher.isOpen()) tripSwitcher.close();
    else tripSwitcher.open(btn);
  });
});
document.getElementById("tripSwBackdrop")?.addEventListener("click", e => {
  if (e.target.id === "tripSwBackdrop") tripSwitcher.close();
});
document.querySelectorAll("[data-home-go]").forEach(b => b.addEventListener("click", () => setNav(b.dataset.homeGo)));
document.querySelectorAll("[data-open-travis]").forEach(b => b.addEventListener("click", e => { e.preventDefault(); openTravisAssistant(); }));
document.getElementById("travisCloseBtn")?.addEventListener("click", closeTravisAssistant);
document.getElementById("travisBackdrop")?.addEventListener("click", closeTravisAssistant);
(function wireTravisComposeKeepFocus() {
  const sendBtn = document.getElementById("travisSendBtn");
  const keepFocus = (e) => {
    // Prevent the send control from stealing focus so the iOS keyboard stays open
    e.preventDefault();
  };
  sendBtn?.addEventListener("pointerdown", keepFocus);
  sendBtn?.addEventListener("mousedown", keepFocus);
})();
document.getElementById("travisCompose")?.addEventListener("submit", e => {
  e.preventDefault();
  const input = document.getElementById("travisInput");
  const text = input?.value || "";
  if (input) input.value = "";
  sendTravisMessage(text);
  focusTravisInput();
});
document.getElementById("sheetBackdrop").addEventListener("click", e => {
  if (e.target.id === "sheetBackdrop") {
    settingsOpen = false;
    travelerDraft = null;
    currencyEditOpen = false;
    currencyEditQuery = "";
    closeSheet();
  }
});
document.getElementById("shareBackdrop")?.addEventListener("click", e => {
  if (e.target.id === "shareBackdrop") shareTrip.close();
});
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const replaceBd = document.getElementById("currReplaceBackdrop");
  if (replaceBd && !replaceBd.classList.contains("hidden")) { closeCurrencyReplace(); return; }
  if (typeof currencyPickerOpen !== "undefined" && currencyPickerOpen) { closeCurrencyPicker(); return; }
  if (typeof tripSwitcher !== "undefined" && tripSwitcher.isOpen()) { tripSwitcher.close(); return; }
  if (isJoinCodeOpen()) { closeJoinCodeModal(); return; }
  if (shareTrip.isOpen()) { shareTrip.close(); return; }
  if (!document.getElementById("travisSheet")?.classList.contains("hidden")) closeTravisAssistant();
  else if (!document.getElementById("choicesBackdrop")?.classList.contains("hidden")) closeChoicesView();
  else if (settingsOpen && travelerDraft?.host === "settings") {
    closeTravelerForm();
  } else if (settingsOpen && currencyEditOpen) {
    currencyEditOpen = false;
    currencyEditQuery = "";
    renderSettings();
  } else {
    settingsOpen = false;
    travelerDraft = null;
    currencyEditOpen = false;
    currencyEditQuery = "";
    closeSheet();
  }
});
document.getElementById("choicesBackdrop")?.addEventListener("click", e => {
  if (e.target.id === "choicesBackdrop") closeChoicesView();
});
document.getElementById("choicesCloseBtn")?.addEventListener("click", closeChoicesView);
// Profile pictures open the choices view. Do not change who is voting (picker stays separate).
document.addEventListener("click", e => {
  const hit = e.target.closest?.("[data-open-choices]");
  if (!hit) return;
  e.preventDefault();
  e.stopPropagation();
  openChoicesView(hit.getAttribute("data-open-choices"));
}, true);
enableSheetDrag();
shareTrip.enableDrag();
tripSwitcher.enableDrag();
tripSwitcher.syncTriggers();
installOverlayScrollLockObserver();
setupDecks();

document.getElementById("votesBackBtn")?.addEventListener("click", () => {
  const win = historyWindow();
  if (win.history.state?.travis?.votesFromOverview) {
    win.history.back();
    return;
  }
  setNav("home", 0, { historyMode: "replace" });
});

document.querySelectorAll("[data-nav]").forEach(btn => {
  btn.addEventListener("click", () => {
    const dir = Math.sign(NAVS.indexOf(btn.dataset.nav) - NAVS.indexOf(state.nav));
    setNav(btn.dataset.nav, dir);
  });
});

/* Carry the current trip into Map, Keys and the other subpages. */
const tripSubpageLinks = (function initTripSubpageLinks() {
  function topWindow() {
    try {
      if (window.top && window.top.location.origin === location.origin) return window.top;
    } catch {}
    return window;
  }
  const demo = /^(mad-?9k4x7p2q|madr27|rafa-maia-madrid-2027|demo-madrid)$/i;
  function context() {
    const path = workspacePathname();
    const match = path.match(/^\/t\/([A-Za-z0-9_-]+)(?:\/|$)/);
    const liveCode = embeddedLiveSlug();
    const code = liveCode || live.slug || (match ? match[1] : "");
    if (code && !demo.test(code)) return code;
    return "rafa-maia-madrid-2027";
  }
  function sync(anchor) {
    const links = anchor ? [anchor] : document.querySelectorAll('a[href="/keys"], a[href^="/keys?"], a[href="/terms"], a[href^="/terms?"], a[href="/privacy"], a[href^="/privacy?"], a[href="/map"], a[href^="/map?"], a[href="/wallet"], a[href^="/wallet?"]');
    const trip = context();
    for (const link of links) {
      const href = link.getAttribute("href") || "";
      const m = href.match(/^\/(keys|terms|privacy|map|wallet)(?:\?.*)?$/);
      if (!m) continue;
      const url = new URL(href, location.origin);
      if (m[1] === "map" || m[1] === "keys" || m[1] === "wallet") {
        // Companion screens are nested under their trip.
        const home = trip === "rafa-maia-madrid-2027" ? "/demo/madrid" : "/t/" + encodeURIComponent(trip);
        url.searchParams.delete("trip");
        link.setAttribute("href", home + "/" + m[1] + url.search + url.hash);
        continue;
      }
      url.searchParams.set("trip", trip);
      link.setAttribute("href", url.pathname + url.search + url.hash);
    }
  }
  for (const type of ["click", "auxclick", "contextmenu"]) {
    document.addEventListener(type, e => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (link) sync(link);
    }, true);
  }
  sync();
  return { context, sync, topWindow };
})();

/* Mobile: the header Travis icon opens a side panel with the desktop rail options. */
const mobileNav = (function initMobileNav() {
  const panel = document.getElementById("mobileNavPanel");
  const backdrop = document.getElementById("mobileNavBackdrop");
  const body = document.getElementById("mobileNavBody");
  const trigger = document.getElementById("brandHomeBtn");
  const rail = document.getElementById("deskRail");
  if (!panel || !backdrop || !body || !trigger || !rail) return null;
  const desktop = window.matchMedia("(min-width: 1024px)");
  let open = false;
  let lastFocus = null;

  function build() {
    body.innerHTML = "";
    tripSubpageLinks.sync();
    const nav = rail.querySelector(".desk-rail-nav");
    const more = rail.querySelector(".desk-rail-more");
    if (nav) {
      const clone = nav.cloneNode(true);
      const overview = clone.querySelector('[data-nav="home"] .desk-rail-label');
      if (overview) overview.textContent = "Trip";
      body.appendChild(clone);
    }
    const extra = document.createElement("div");
    extra.className = "desk-rail-more";
    extra.innerHTML = '<a class="desk-rail-link" href="/app" target="_top">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/></svg>' +
      "All my trips</a>";
    body.appendChild(extra);
    if (more) body.appendChild(more.cloneNode(true));
    body.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
    const mapOverlay = document.getElementById("homeMapOverlay");
    if (mapOverlay && !mapOverlay.hidden) {
      body.querySelectorAll(".desk-rail-nav .desk-rail-item").forEach(el => {
        const isMap = el.getAttribute("aria-label") === "Map";
        el.classList.toggle("active", isMap);
        if (isMap) el.setAttribute("aria-current", "page");
        else el.removeAttribute("aria-current");
      });
    }
    body.querySelectorAll("[aria-current]").forEach(el => { if (!el.classList.contains("active")) el.removeAttribute("aria-current"); });
  }

  function setOpen(next) {
    if (next === open) return;
    open = next;
    if (open) window.__travisMenuHistory?.opened();
    else window.__travisMenuHistory?.closed(!!panel.__travisMenuNavigating);
    panel.__travisMenuNavigating = false;
    if (open) {
      build();
      lastFocus = document.activeElement;
      panel.hidden = false;
      backdrop.hidden = false;
      panel.setAttribute("aria-hidden", "false");
      trigger.setAttribute("aria-expanded", "true");
      requestAnimationFrame(() => {
        panel.classList.add("is-open");
        backdrop.classList.add("is-open");
      });
      document.getElementById("mobileNavClose")?.focus({ preventScroll: true });
    } else {
      panel.classList.remove("is-open");
      backdrop.classList.remove("is-open");
      panel.setAttribute("aria-hidden", "true");
      trigger.setAttribute("aria-expanded", "false");
      window.setTimeout(() => {
        if (open) return;
        panel.hidden = true;
        backdrop.hidden = true;
      }, 260);
      if (lastFocus && typeof lastFocus.focus === "function" && lastFocus !== document.body) lastFocus.focus({ preventScroll: true });
      else trigger.focus({ preventScroll: true });
    }
  }

  function sourceFor(el) {
    if (el.dataset.nav) return rail.querySelector('.desk-rail-item[data-nav="' + el.dataset.nav + '"]');
    if (el.getAttribute("aria-label") === "Map") return document.getElementById("deskRailMap");
    if (el.dataset.railAction) return rail.querySelector('[data-rail-action="' + el.dataset.railAction + '"]');
    return null;
  }

  body.addEventListener("click", e => {
    const item = e.target.closest(".desk-rail-item, .desk-rail-link");
    if (!item || !body.contains(item)) return;
    const source = sourceFor(item);
    if (source) {
      e.preventDefault();
      panel.__travisMenuNavigating = true;
      setOpen(false);
      const mapOverlay = document.getElementById("homeMapOverlay");
      if (mapOverlay && !mapOverlay.hidden && item.getAttribute("aria-label") !== "Map") {
        document.getElementById("homeMapClose")?.click();
      }
      source.click();
      return;
    }
    // Plain links (Keys, All my trips, Terms, Privacy) navigate on their own.
    panel.__travisMenuNavigating = true;
    setOpen(false);
  });
  backdrop.addEventListener("click", () => setOpen(false));
  document.getElementById("mobileNavClose")?.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }, true);
  const onDesktop = () => { if (desktop.matches && open) setOpen(false); };
  if (typeof desktop.addEventListener === "function") desktop.addEventListener("change", onDesktop);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-controls", "mobileNavPanel");
  trigger.setAttribute("aria-expanded", "false");
  return { isDesktop: () => desktop.matches, open: () => setOpen(true), close: () => setOpen(false), isOpen: () => open };
})();

window.__travisTripNavigation = {
  context: () => tripSubpageLinks.context(),
  openMenu: () => {
    if (!mobileNav || mobileNav.isDesktop()) return false;
    mobileNav.open();
    return true;
  },
};

// Escape closes the side panel first when it is open over the trip map.
window.addEventListener("keydown", e => {
  if (e.key === "Escape" && mobileNav?.isOpen()) {
    e.preventDefault();
    e.stopImmediatePropagation();
    mobileNav.close();
  }
}, true);

/* Open the requested trip dialog when returning from a subpage. */
(function openSubpageReturnAction() {
  const top = tripSubpageLinks.topWindow();
  const params = new URLSearchParams(top.location.search);
  const action = params.get("tripMenu") || new URLSearchParams(location.search).get("tripMenu");
  if (!["invite", "settings", "help"].includes(action)) return;
  const visible = el => {
    if (!el || el.hidden || el.classList.contains("hidden")) return false;
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  };
  const timer = window.setInterval(() => {
    if (embeddedLiveSlug() && !live.enabled) return;
    if (visible(document.getElementById("splash"))) return;
    if (document.getElementById("tripLoadingSkeleton")) return;
    if (visible(document.getElementById("pickerOverlay"))) return;
    window.clearInterval(timer);
    for (const win of new Set([top, window])) {
      const url = new URL(win.location.href);
      if (!url.searchParams.has("tripMenu")) continue;
      url.searchParams.delete("tripMenu");
      win.history.replaceState(win.history.state, "", url.pathname + url.search + url.hash);
    }
    document.querySelector('#deskRail [data-rail-action="' + action + '"]')?.click();
  }, 200);
})();

/* Direct desktop map links open the same in-trip map and sidebar. */
(function openLinkedDesktopMap() {
  const top = tripSubpageLinks.topWindow();
  const windows = [...new Set([top, window])];
  if (!windows.some(win => new URLSearchParams(win.location.search).get("openMap") === "1")) return;
  const visible = el => {
    if (!el || el.hidden || el.classList.contains("hidden")) return false;
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  };
  const timer = window.setInterval(() => {
    if (embeddedLiveSlug() && !live.enabled) return;
    if (visible(document.getElementById("splash"))) return;
    if (document.getElementById("tripLoadingSkeleton")) return;
    if (visible(document.getElementById("pickerOverlay"))) return;
    window.clearInterval(timer);
    for (const win of windows) {
      const url = new URL(win.location.href);
      if (!url.searchParams.has("openMap")) continue;
      url.searchParams.delete("openMap");
      win.history.replaceState(win.history.state, "", url.pathname + url.search + url.hash);
    }
    document.getElementById("deskRailMap")?.click();
  }, 200);
})();

document.getElementById("brandHomeBtn")?.addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (mobileNav && !mobileNav.isDesktop()) {
    if (mobileNav.isOpen()) mobileNav.close();
    else mobileNav.open();
    return;
  }
  toggleHomeFromBrand();
});

/* ================= Desktop left rail (Store.fun) ================= */
(function initDeskRail() {
  const body = document.body;
  const mq = window.matchMedia("(min-width: 1024px)");
  const STORAGE_KEY = "travis.deskRail";
  function isExpanded() { return body.dataset.rail === "expanded"; }
  function syncRailLabels() {
    document.querySelectorAll(".desk-rail-label[data-label-long]").forEach(el => {
      const long = el.getAttribute("data-label-long");
      const short = el.getAttribute("data-label-short") || el.textContent;
      el.textContent = isExpanded() ? long : short;
    });
  }
  function setRailExpanded(on, { persist = true } = {}) {
    if (on) body.dataset.rail = "expanded";
    else delete body.dataset.rail;
    syncRailLabels();
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, on ? "expanded" : "collapsed"); } catch (_) {}
    }
  }
  function applyDeskRailReady() {
    if (mq.matches) {
      body.classList.add("desk-rail-ready");
      let pref = "collapsed";
      try { pref = localStorage.getItem(STORAGE_KEY) || "collapsed"; } catch (_) {}
      setRailExpanded(pref === "expanded", { persist: false });
    } else {
      body.classList.remove("desk-rail-ready");
      delete body.dataset.rail;
    }
  }
  applyDeskRailReady();
  if (typeof mq.addEventListener === "function") mq.addEventListener("change", applyDeskRailReady);
  else if (typeof mq.addListener === "function") mq.addListener(applyDeskRailReady);

  document.getElementById("deskRailCollapse")?.addEventListener("click", e => {
    e.preventDefault();
    setRailExpanded(false);
  });
  // Hover the rail head / trip switcher to open the full sidebar when collapsed
  const railHead = document.querySelector(".desk-rail-head");
  let hoverTimer = null;
  railHead?.addEventListener("mouseenter", () => {
    if (!mq.matches || isExpanded()) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => setRailExpanded(true), 280);
  });
  railHead?.addEventListener("mouseleave", () => { clearTimeout(hoverTimer); });

  document.querySelectorAll("[data-rail-action]").forEach(btn => {
    btn.addEventListener("click", e => {
      e.preventDefault();
      const action = btn.getAttribute("data-rail-action");
      if (action === "invite") shareTrip.open();
      else if (action === "settings") openSettings();
      else if (action === "help") {
        openTravisAssistant();
        const input = document.getElementById("travisInput");
        if (input) {
          input.value = "How does Travis work for this trip?";
          input.focus();
        }
      }
    });
  });
})();


document.querySelectorAll("#tierPills .cat-pill").forEach(btn => {
  btn.addEventListener("click", () => {
    state.tier = btn.dataset.tier;
    document.querySelectorAll("#tierPills .cat-pill").forEach(b => b.classList.toggle("active", b === btn));
    renderPackages();
  });
});
document.getElementById("pkgSort")?.addEventListener("change", e => {
  state.pkgSort = e.target.value;
  renderPackages();
});
document.querySelectorAll("#stopPills [data-stops]").forEach(btn => {
  btn.addEventListener("click", () => {
    state.fltStops = btn.dataset.stops;
    document.querySelectorAll("#stopPills [data-stops]").forEach(b => b.classList.toggle("active", b === btn));
    renderFlights();
  });
});
document.getElementById("fltMostVotedBtn")?.addEventListener("click", () => {
  state.fltSort = state.fltSort === "votes-desc" ? "recommended" : "votes-desc";
  renderFlights();
});
document.getElementById("fltVotedOnlyBtn")?.addEventListener("click", () => {
  state.fltVotedOnly = !state.fltVotedOnly;
  renderFlights();
});
document.getElementById("fltSort")?.addEventListener("change", e => {
  state.fltSort = e.target.value;
  renderFlights();
});
document.querySelectorAll("#stayCatPills [data-scat]").forEach(btn => {
  btn.addEventListener("click", () => {
    state.stayCat = btn.dataset.scat;
    document.querySelectorAll("#stayCatPills [data-scat]").forEach(b => b.classList.toggle("active", b === btn));
    renderStays();
    if (state.staysView === "map") { refreshMapData(false); renderMapChips(); }
  });
});
document.getElementById("stayMostVotedBtn")?.addEventListener("click", () => {
  state.staySort = state.staySort === "votes-desc" ? "recommended" : "votes-desc";
  renderStays();
});
document.getElementById("stayVotedOnlyBtn")?.addEventListener("click", () => {
  state.stayVotedOnly = !state.stayVotedOnly;
  renderStays();
  if (state.staysView === "map") { refreshMapData(false); renderMapChips(); }
});
document.getElementById("stayHoodPills").addEventListener("click", e => {
  const btn = e.target.closest("[data-hood]");
  if (!btn) return;
  toggleArea(btn.dataset.hood);
  state.mapArea = false;
  renderStays();
  if (state.staysView === "map") { refreshMapData(false); fitSelectedAreas(true); renderMapChips(); }
});
document.getElementById("staysViewFab").addEventListener("click", () => setStaysView(state.staysView === "map" ? "list" : "map"));
let staysDesktopMq = null;
try {
  staysDesktopMq = window.matchMedia("(min-width: 1024px)");
  staysDesktopMq.addEventListener("change", () => {
    if (state.nav === "explore" && state.exploreTab === "stays") setStaysView(state.staysView);
    if (state.nav === "results") renderResults();
  });
} catch {}
document.getElementById("clearMapArea").addEventListener("click", () => { state.mapArea = false; renderStays(); renderMapFoot(); });
// Early stays paint must never abort the rest of boot (chrome metrics, flights, votes hydrate).
try { setStaysView("list"); } catch (err) { console.error("setStaysView boot failed", err); }
if (planParam === "map") { state.staysView = "map"; }
document.querySelectorAll("#planTabs .plan-tab").forEach(btn => {
  btn.addEventListener("click", () => { if (btn.dataset.plan !== state.planTab) setPlanTab(btn.dataset.plan); });
});
document.querySelectorAll("#exploreTabs .explore-tab").forEach(btn => {
  btn.addEventListener("click", () => {
    if (btn.dataset.explore !== state.exploreTab || state.nav !== "explore") setExploreTab(btn.dataset.explore);
  });
});
document.getElementById("actSectionPills")?.addEventListener("click", e => {
  const btn = e.target.closest("[data-actsec]");
  if (!btn || !document.getElementById("actSectionPills")?.contains(btn)) return;
  if (btn.dataset.actsec !== state.actSection) setActSection(btn.dataset.actsec);
});
document.querySelectorAll("#foodFilterPills [data-foodf]").forEach(btn => {
  btn.addEventListener("click", () => {
    state.foodFilter = btn.dataset.foodf;
    renderExploreActivities();
  });
});
if (PLAN_TABS.includes(planParam)) state.planTab = planParam;
document.getElementById("staySort")?.addEventListener("change", e => {
  state.staySort = e.target.value;
  renderStays();
});
document.querySelectorAll("#resTabPills .cat-pill").forEach(btn => {
  btn.addEventListener("click", () => {
    state.resTab = btn.dataset.rtab;
    document.querySelectorAll("#resTabPills .cat-pill").forEach(b => b.classList.toggle("active", b === btn));
    renderResults();
    syncSegThumb(true);
  });
});
document.getElementById("resVotedOnlyBtn")?.addEventListener("click", () => {
  state.resVotedOnly = !state.resVotedOnly;
  renderResults();
});
document.getElementById("resNoVetoBtn")?.addEventListener("click", () => {
  state.resNoVeto = !state.resNoVeto;
  renderResults();
});
document.getElementById("resSort")?.addEventListener("change", e => {
  state.resSort = e.target.value;
  renderResults();
});
document.getElementById("shareSummaryBtn").addEventListener("click", copyGroupSummary);
window.addEventListener("resize", () => { syncCurrencyUI(false); syncSegThumb(false); });
if (document.fonts?.ready) document.fonts.ready.then(() => { syncCurrencyUI(false); syncSegThumb(false); });
mountAllTravisSelects(document);

hydrateCalendar();
hydrateGuideImports();
applySavedUiState();
// Re-render after restore so chips / More / active window match persisted dates
// (earlier boot renderDateStrip ran before applySavedUiState).
renderDateStrip();
if (state.foodFilter === "hosts") state.foodFilter = "guides";
if (state.recFilter === "couple") state.recFilter = "guides";
if (state.calDay && typeof state.calDay === "string" && !/^\d{4}-\d{2}-\d{2}$/.test(state.calDay)) state.calDay = null;
syncFilterControls();
setNav(state.nav, 0, { historyMode: "none" });
// Seed the landing entry (Summary or deep-linked section) without pushing.
pushTripViewHistory("replace");
requestAnimationFrame(() => warmVisiblePlanImages());
saveUiState();
document.addEventListener("click", () => { setTimeout(saveUiState, 0); });
document.addEventListener("change", () => { setTimeout(saveUiState, 0); });
window.addEventListener("pagehide", saveUiState);

requestAnimationFrame(() => syncCurrencyUI(false));
fetchPrices(false);
setInterval(() => fetchPrices(false), 3 * 60 * 60 * 1000); // refresh prices & availability every 3 hours while open
fetchVotes().then(() => { if (state.profileId) markJoined(state.profileId); });
if (state.nav === "plan") setPlanTab(state.planTab);

installPullToRefresh({
  onRefresh: refreshPlanData,
  isBlocked: () => isScrollLockRestoring() || getBodyScrollLockCount() > 0,
  getTopInset: () => {
    const pad = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad"),
    );
    return Number.isFinite(pad) ? pad + 6 : 56;
  },
});

if (planParam === "map") { setExploreTab("stays"); setStaysView("map"); }

/* ================= Explore pick detail modal (food + activities) ================= */
/** Day chips for Add to Plan: always mirrors the adaptive Plan calendar. */
function pickPlanDays() {
  const days = tripDaysVisible();
  if (days.length) {
    return days.map(d => {
      const m = dayMeta(d.date);
      return { date: d.date, label: m.shortBadge, role: d.role };
    });
  }
  return (TRIP_DAYS || []).slice(0, 4).map(d => ({
    date: d.date,
    label: dayMeta(d.date).shortBadge,
    role: "core",
  }));
}
const FOOD_SLOTS = ["20:00", "20:30", "21:15", "22:00"];
const ACTIVITY_SLOTS_UI = ["10:00", "11:30", "14:00", "16:30"];
const AREA_COORDS = {
  salesas: [40.4245, -3.6955],
  retiro: [40.4155, -3.6845],
  salamanca: [40.425, -3.683],
  chueca: [40.4225, -3.6975],
  chamberí: [40.43896, -3.7053],
  chamberi: [40.43896, -3.7053],
  almagro: [40.4335, -3.693],
  sol: [40.4169, -3.7035],
  malasaña: [40.42671, -3.70423],
  malasana: [40.42671, -3.70423],
  "conde duque": [40.4285, -3.7085],
  "las letras": [40.4145, -3.6995],
  letras: [40.4145, -3.6995],
  "la latina": [40.4115, -3.7085],
  lavapiés: [40.4095, -3.7005],
  lavapies: [40.4095, -3.7005],
  justicia: [40.4255, -3.6965],
  centro: [40.4168, -3.7038],
  ópera: [40.4182, -3.7125],
  opera: [40.4182, -3.7125],
  toledo: [39.8628, -4.0273],
  "paseo del prado": [40.415, -3.694],
  "parque del oeste": [40.42407, -3.71761],
  trafalgar: [40.431, -3.701],
  ponzano: [40.4385, -3.698],
  vallehermoso: [40.43414, -3.70873],
};
let pickModalMap = null;
let pickSheetState = null;

function destroyPickModalMap() {
  if (pickModalMap) { pickModalMap.remove(); pickModalMap = null; }
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s || "").length; i++) {
    h ^= String(s).charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function resolveExplorePick(id) {
  if (!id) return null;
  return allFoodItems().find(r => r.id === id)
    || (EXPLORE_ACTIVITIES || []).find(a => a.id === id)
    || allExploreActivities().find(a => a.id === id)
    || null;
}

function pickIsFood(item) {
  if (!item) return false;
  if (isFoodKind(item.kind)) return true;
  return RECOMMENDATIONS.some(r => r.id === item.id);
}

function pickCoords(item) {
  if (item?.lat != null && item?.lng != null) return { lat: item.lat, lng: item.lng };
  if (usesLiveTripData()) {
    const c = liveMapCenter();
    return c ? { lat: c[0], lng: c[1] } : null;
  }
  const area = String(item?.area || "").toLowerCase();
  for (const [key, coords] of Object.entries(AREA_COORDS)) {
    if (area.includes(key)) return { lat: coords[0], lng: coords[1] };
  }
  const name = String(item?.name || "").toLowerCase();
  if (/toledo/.test(name)) return { lat: 39.8628, lng: -4.0273 };
  if (/prado|thyssen/.test(name)) return { lat: 40.41379, lng: -3.69204 };
  if (/retiro/.test(name)) return { lat: 40.41495, lng: -3.68328 };
  if (/debod/.test(name)) return { lat: 40.42407, lng: -3.71761 };
  if (/palace|palacio/.test(name)) return { lat: 40.41674, lng: -3.71362 };
  return { lat: 40.4168, lng: -3.7038 };
}

function explorePickPhotos(item) {
  const primary = pickPhotoForItem(item);
  if (usesLiveTripData()) {
    const own = Array.isArray(item.photos) ? item.photos.map(tripItemPhoto).filter(Boolean) : [];
    return [...new Set([primary, ...own].filter(Boolean))].slice(0, 3);
  }
  const foodPool = [PHOTOS.dining, PHOTOS.plated, PHOTOS.restaurant, PHOTOS.seafood, PHOTOS.steakPlate, PHOTOS.pasta, PHOTOS.sushi, PHOTOS.cocktail, PHOTOS.wine, PHOTOS.coffee, PHOTOS.dessert, PHOTOS.salad];
  const actPool = [PHOTOS.centro, PHOTOS.park, PHOTOS.museum, PHOTOS.sunset, PHOTOS.walkCity, PHOTOS.madridStreet, PHOTOS.palacio, PHOTOS.retiro, PHOTOS.granVia, PHOTOS.cultureShow, PHOTOS.travel];
  const pool = (pickIsFood(item) ? foodPool : actPool).filter(Boolean);
  const h = hashStr(item.id);
  const extras = [];
  for (let i = 0; extras.length < 2 && i < pool.length; i++) {
    const u = pool[(h + i * 3) % pool.length];
    if (u && u !== primary && !extras.includes(u)) extras.push(u);
  }
  if (extras.length < 2) {
    for (const u of Object.values(PHOTOS)) {
      if (u && u !== primary && !extras.includes(u)) extras.push(u);
      if (extras.length >= 2) break;
    }
  }
  return [primary, ...extras].filter(Boolean).slice(0, 3);
}

function livePickDetailMeta(item) {
  const food = pickIsFood(item);
  const destination = LIVE_EXPLORE?.trip?.destination || TRIP.location || "";
  const neighborhood = String(item.area || TRIP.city || "").split("·")[0].trim();
  const address = item.address || [...new Set([neighborhood, destination].filter(Boolean))].join(", ");
  const rating = Number(item.rating) > 0 ? Number(item.rating) : null;
  const reviews = Number(item.reviews ?? item.reviewCount) > 0 ? Number(item.reviews ?? item.reviewCount) : null;
  const price = Number(item.priceUsd);
  const maps = item.maps || "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([item.name, address].filter(Boolean).join(" "));
  const tag = tripSourceLabel(item.tag || (food ? "Food" : "Activity"));
  return {
    live: true, food, rating, reviews, category: tag, tag,
    priceUsd: Number.isFinite(price) && item.priceUsd != null ? price : null,
    hours: typeof item.hours === "string" ? item.hours : null,
    duration: item.duration || null,
    address, highlights: [], reviewBlurb: "",
    desc: String(item.note || item.order || item.description || ""),
    maps, reviewsUrl: maps, neighborhood,
  };
}

function pickDetailMeta(item) {
  if (usesLiveTripData()) return livePickDetailMeta(item);
  const food = pickIsFood(item);
  const h = hashStr(item.id);
  const stars = Number(item.linStars) || 0;
  const rating = food
    ? (stars >= 3 ? 4.8 : stars === 2 ? 4.6 : stars === 1 ? 4.4 : 4.2 + (h % 6) / 10)
    : (4.3 + (h % 7) / 10);
  const reviews = 120 + (h % 1800);
  const tag = item.tag || (food ? "Food" : "Activity");
  // Prefer cuisine/category tag; curated couple picks show a generic guide label (not Hosts).
  const category = tag || (item.couple ? "From guide" : "Curated");
  const priceUsd = food
    ? (item.kind === "coffee" ? 9 + (h % 6)
      : item.kind === "drink" || item.kind === "bar" ? 14 + (h % 10)
      : /seafood|steak|japanese|grill|fusion|creative/i.test(tag) ? 45 + (h % 25)
      : /tapas|tortilla|vermouth|market/i.test(tag) ? 18 + (h % 12)
      : 28 + (h % 18))
    : (/museum|palace|flamenco|day trip/i.test(tag) ? 14 + (h % 16) : (h % 3 === 0 ? 0 : 8 + (h % 12)));
  const hours = food
    ? (item.kind === "coffee" ? "08:30 to 18:00"
      : item.kind === "drink" || item.kind === "bar" ? "18:00 to 01:30"
      : "13:00 to 16:00 · 20:00 to 23:30")
    : null;
  const duration = food ? null
    : (/day trip/i.test(tag) ? "Full day" : /museum|palace/i.test(tag) ? "About 2 hours" : /park|walk|neighborhood/i.test(tag) ? "1 to 2 hours" : "About 90 min");
  const addrBase = String(item.area || "Madrid").split("·")[0].trim();
  const streets = ["Calle de Hortaleza", "Calle de Ponzano", "Calle de Serrano", "Calle de Fuencarral", "Plaza de Olavide", "Calle de Prim", "Calle de Alcalá"];
  const address = food
    ? `${streets[h % streets.length]} · ${addrBase}, Madrid`
    : `${addrBase}, Madrid`;
  const highlightPool = food
    ? ["Great for groups", "Book ahead on weekends", "Share plates work well", "Walk-in friendly off-peak", "From guide", "Good for a party of 7"]
    : ["Great for groups", "Go early for lighter crowds", "Easy meetup point", "Photo stop built in", "Curated", "Simple to slot in"];
  const highlights = [highlightPool[h % highlightPool.length], highlightPool[(h + 2) % highlightPool.length], highlightPool[(h + 4) % highlightPool.length]]
    .filter((v, i, a) => a.indexOf(v) === i)
    .slice(0, 3);
  const reviewBlurb = food
    ? `Loved for ${tag.toLowerCase()} and easy group pacing - reserve May weekends if you can.`
    : `Loved as a ${tag.toLowerCase()} stop with an easy meetup - go earlier for lighter crowds.`;
  const cleanCopy = (s) => String(s || "")
    .replace(/[\u2014\u2013\u2212]/g, "-")
    .replace(/\s*-\s*/g, " - ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const note = cleanCopy(item.note);
  const order = cleanCopy(item.order);
  let desc = note;
  if (order && (!desc || desc.length < 40)) desc = desc ? `${desc} ${order}` : order;
  if (!desc) desc = food
    ? `${item.name} in ${addrBase}. Solid pick for a group night out.`
    : `${item.name} around ${addrBase}. Easy to slot into the Madrid days.`;
  const sentences = desc.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 2);
  desc = sentences.join(" ");
  const mapsQuery = encodeURIComponent(`${item.name} ${addrBase} Madrid`);
  const maps = item.maps || `https://www.google.com/maps/search/?api=1&query=${mapsQuery}`;
  const reviewsUrl = item.maps || `https://www.google.com/maps/search/?api=1&query=${mapsQuery}`;
  return {
    food,
    rating: Math.round(rating * 10) / 10,
    reviews,
    category,
    tag,
    priceUsd,
    hours,
    duration,
    address,
    highlights,
    reviewBlurb,
    desc,
    maps,
    reviewsUrl,
    neighborhood: addrBase,
  };
}

function pickGalleryHtml(item, photos) {
  const n = photos.length;
  const fallback = photos[0] || "";
  return '<div class="gal gal-sheet" data-gal data-pick-gal>' +
    '<div class="gal-track" data-gal-track>' +
    photos.map((u, i) => '<div class="gal-slide"><img src="' + esc(u) + '" alt="' + esc(item.name) + ' photo ' + (i + 1) + '" loading="' + (i === 0 ? "eager" : "lazy") + '" decoding="async" draggable="false"' + (fallback && fallback !== u ? ' data-fallback="' + esc(fallback) + '"' : "") + " /></div>").join("") +
    "</div>" +
    (n > 1 ? '<button type="button" class="gal-arrow gal-prev" data-gal-prev aria-label="Previous photo">‹</button><button type="button" class="gal-arrow gal-next" data-gal-next aria-label="Next photo">›</button>' +
      '<div class="gal-dots" aria-hidden="true">' + photos.map((_, i) => '<span class="' + (i === 0 ? "on" : "") + '"></span>').join("") + "</div>" +
      '<div class="gal-count">1 / ' + n + "</div>" : "") +
    "</div>";
}

async function renderPickModalMap(item) {
  const el = document.getElementById("pickModalMap");
  if (!el) return;
  const c = pickCoords(item);
  if (!c) { el.classList.add("hidden"); return; }
  try {
    const m = await loadSharedMaps();
    await m.whenMapVisible(el);
    await loadLeaflet();
  } catch { return; }
  const L = window.L;
  if (!el.isConnected || document.getElementById("pickModalMap") !== el || openSheetStayId !== item.id) return;
  destroyPickModalMap();
  const map = L.map(el, { scrollWheelZoom: false, zoomControl: false, attributionControl: true, maxZoom: 19, zoomSnap: 0.5 });
  pickModalMap = map;
  map.setView([c.lat, c.lng], 13);
  sharedMaps.attachBasemap(L, map);
  const pin = L.divIcon({ className: "stay-map-pin", html: '<span>' + sharedMaps.mapIconSvg(pickDetailMeta(item).food ? "food" : "activities") + '<b>' + esc(item.name) + '</b></span>', iconSize: [0, 0] });
  L.marker([c.lat, c.lng], { icon: pin, zIndexOffset: 600, title: item.name }).addTo(map);
  const fit = () => sharedMaps.fitMapPoints(map, [[Number(c.lat), Number(c.lng)]], el, false, 13);
  fit();
  sharedMaps.watchMapResize(map, fit);
}

function updatePickCta() {
  const btn = document.getElementById("pickSheetCta");
  if (!btn || !pickSheetState) return;
  const t = pickSheetState.time;
  btn.textContent = t ? `Add ${t} to Plan` : "Add to Plan";
}

function openExplorePickSheet(item) {
  if (!item?.id) return;
  const meta = pickDetailMeta(item);
  const photos = explorePickPhotos(item);
  const t = getTally(item.id);
  const existing = findEntryBySource(state.calEntries, item.id);
  const slots = meta.food ? FOOD_SLOTS : ACTIVITY_SLOTS_UI;
  const planDays = pickPlanDays();
  const defDay = existing?.date && planDays.some(d => d.date === existing.date)
    ? existing.date
    : (planDays.find(d => d.role === "core") || planDays[0])?.date;
  const defTime = existing?.start && slots.includes(existing.start) ? existing.start : "";
  const content = prepDetailSheet("pick-sheet");
  // pickSheetState set after prepDetailSheet (prep clears it)
  pickSheetState = { id: item.id, food: meta.food, day: defDay, time: defTime, item, meta };
  const subBits = [
    meta.category,
    meta.neighborhood,
    meta.rating != null ? "★ " + meta.rating + (meta.reviews != null ? " (" + meta.reviews.toLocaleString("en-US") + ")" : "") : "",
  ].filter(Boolean);
  const ctaLabel = defTime ? `Add ${defTime} to Plan` : "Add to Plan";
  content.innerHTML = `
    ${HERO_CLOSE_BTN}
    <div class="sheet-body">
      ${SHEET_TOP}
      ${sheetHeroHtml(pickGalleryHtml(item, photos))}
      <div class="sheet-head">
        <div>
          <div class="sheet-title">${esc(item.name)}</div>
          <div class="sheet-sub">${subBits.map(esc).join(" · ")}</div>
        </div>
      </div>
      ${sheetAvsRow(item.id)}

      <div class="split-grid">
        <div class="split-box">
          <div class="lbl">${meta.food ? "Typical spend" : "Entry"}</div>
          <div class="val">${meta.priceUsd == null ? "Not listed" : meta.priceUsd > 0 ? `~${fmt(meta.priceUsd)}` : "Free"}</div>
        </div>
        <div class="split-box">
          <div class="lbl">${meta.hours ? "Hours" : "Duration"}</div>
          <div class="val" style="font-size:15px">${esc(meta.hours || meta.duration || (meta.live ? "Not listed" : "Flexible"))}</div>
        </div>
      </div>

      <div class="sheet-sec">
        <h4>About</h4>
        <div>${esc(meta.desc)}</div>
        <div class="muted" style="margin-top:4px">${esc(meta.address)}</div>
      </div>

      <div class="sheet-sec ${meta.live && meta.rating == null ? "hidden" : ""}">
        <h4>Review summary</h4>
        <div class="pick-review-line">${meta.rating}${meta.reviews != null ? " · " + meta.reviews.toLocaleString("en-US") + " reviews" : ""}</div>
        <p class="pick-review-blurb">${esc(meta.reviewBlurb)}</p>
        <ul class="pick-review-points">${meta.highlights.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
        <a class="pick-reviews-link" href="${esc(meta.reviewsUrl)}" target="_blank" rel="noopener">Read all reviews on Google ↗</a>
      </div>

      <div class="sheet-sec">
        <h4>Location</h4>
        <div class="stay-modal-map ${meta.live && (item.lat == null || item.lng == null) ? "hidden" : ""}" id="pickModalMap" aria-label="Map showing ${esc(item.name)}"></div>
        <div style="margin-top:8px"><a href="${esc(meta.maps)}" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:600">Open in Maps ↗</a></div>
      </div>

      <div class="sheet-sec">
        <h4>Booking slots</h4>
        <div class="cal-sheet-section" style="margin:0">
          <div class="cal-sheet-label">Day</div>
          <div class="cal-chip-row" data-pick-days>
            ${planDays.map(d => `<button type="button" class="cal-chip${d.date === defDay ? " active" : ""}" data-pick-day="${esc(d.date)}">${esc(d.label)}</button>`).join("")}
          </div>
        </div>
        <div class="cal-sheet-section" style="margin:12px 0 0">
          <div class="cal-sheet-label">Time</div>
          <div class="cal-chip-row" data-pick-slots>
            ${slots.map(s => `<button type="button" class="cal-chip${s === defTime ? " active" : ""}" data-pick-slot="${esc(s)}">${esc(s)}</button>`).join("")}
          </div>
        </div>
      </div>

      ${commentsBlock(item.id, t)}
    </div>
    ${sheetFootHtml(item.id, `<button type="button" class="sheet-foot-cta" id="pickSheetCta">${esc(ctaLabel)}</button>`)}
  `;
  openSheetStayId = item.id;
  showSheet();
  wireGalleries(content);
  wireVotes(content, "data-sheetvote");
  wireSheetClose(item.id);

  content.querySelectorAll("[data-pick-day]").forEach(btn => {
    btn.addEventListener("click", () => {
      pickSheetState.day = btn.dataset.pickDay;
      content.querySelectorAll("[data-pick-day]").forEach(b => b.classList.toggle("active", b === btn));
      updatePickCta();
    });
  });
  content.querySelectorAll("[data-pick-slot]").forEach(btn => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.pickSlot;
      pickSheetState.time = pickSheetState.time === val ? "" : val;
      content.querySelectorAll("[data-pick-slot]").forEach(b => b.classList.toggle("active", b.dataset.pickSlot === pickSheetState.time));
      updatePickCta();
    });
  });
  document.getElementById("pickSheetCta")?.addEventListener("click", () => {
    if (!pickSheetState) return;
    const time = pickSheetState.time || (meta.food ? "20:30" : "11:30");
    const day = pickSheetState.day || pickPlanDays()[0]?.date;
    scheduleSourceOnCalendar({
      sourceId: item.id,
      title: item.name,
      place: item.area || meta.neighborhood || "",
      notes: item.note || "",
      category: meta.food ? "food" : "activity",
      date: day,
      start: time,
      durationMin: meta.food ? 90 : (/day trip/i.test(meta.tag) ? 360 : 90),
    });
    closeSheet();
    setNav("plan");
    setPlanTab("calendar");
    requestAnimationFrame(() => openCalDay(day));
  });

  renderPickModalMap(item);
}

function openOption(itemId) {
  if (!itemId) return;
  if (getStay(itemId)) return openStaySheet(itemId);
  if (getFlight(itemId)) return openFlightSheet(itemId);
  if (String(itemId).startsWith("act-")) return openActivitySheet(itemId);
  const pick = resolveExplorePick(itemId);
  if (pick) return openExplorePickSheet(pick);
}

/* ---------------- flight fare, bags & class ---------------- */
// Rules below come from each airline's published fare pages (checked Dec 23, 2026) and are shown as
// "typical" because the stored fare does not confirm them for this specific ticket.
const FARE_RULES = {
  "air europa|lite": {
    cabin: "Economy",
    personal: "Included: 1 under-seat bag (40×30×15 cm)",
    carry: "Included: 1 cabin bag up to 10 kg (55×35×25 cm)",
    checked: "Not included, can be added for a fee",
    changes: "Allowed with a penalty (€/$100 on the Tel Aviv route)",
    refunds: "Not permitted; on flights from Israel, permitted with a €/$100 penalty",
    src: "Air Europa's published Lite fare"
  },
  "iberia|basic": {
    cabin: "Economy",
    personal: "Included: 1 personal accessory",
    carry: "Included: 1 carry-on",
    checked: "Not included, can be added for a fee",
    changes: "Allowed with a fee",
    refunds: "Not allowed",
    src: "Iberia's published Basic fare"
  },
  "ita airways|economy light": {
    cabin: "Economy",
    carry: "Included: 1 hand luggage up to 8 kg",
    src: "ITA Airways' published baggage allowance"
  },
  "lufthansa|economy light": {
    cabin: "Economy",
    personal: "Included: 1 personal item (40×30×15 cm)",
    carry: "Included: 1 carry-on up to 8 kg",
    checked: "Not included",
    src: "Lufthansa's published Economy Light allowance"
  },
  "aegean|light": {
    cabin: "Economy",
    personal: "1 carry-on up to 8 kg or 1 personal item (one piece on board)",
    carry: "1 carry-on up to 8 kg or 1 personal item (one piece on board)",
    changes: "Allowed with a rebooking fee",
    refunds: "Non-refundable (taxes refundable)",
    src: "Aegean's published Light fare"
  }
};

function fareAirlineKey(name) {
  const n = String(name || "").toLowerCase();
  if (n.includes("air europa")) return "air europa";
  if (n.includes("iberia")) return "iberia";
  if (n.includes("ita")) return "ita airways";
  if (n.includes("lufthansa")) return "lufthansa";
  if (n.includes("aegean")) return "aegean";
  if (n.includes("el al")) return "el al";
  if (n.includes("wizz")) return "wizz air";
  if (n.includes("ryanair")) return "ryanair";
  return n.trim();
}

function fareFamilyFromNote(note) {
  const m = String(note || "").match(/^\s*(Economy Light|Lite|Basic|Light)\s*:/i);
  return m ? m[1].replace(/\b\w/g, c => c.toUpperCase()).replace("Economy Light", "Economy Light") : null;
}

// Pull bag / refund statements out of the stored fareNote.
function fareFactsFromNote(note) {
  const n = String(note || "").toLowerCase();
  const out = {};
  if (/personal item only/.test(n)) { out.personal = "Included (personal item only)"; out.carry = "Not included, extra cost"; out.checked = "Not included, extra cost"; }
  if (/carry-on only/.test(n)) { out.carry = "Included"; out.checked = "Not included"; }
  if (/(\d\s*)?carry-on included|\d carry-on/.test(n) && !out.carry) out.carry = "Included";
  if (/no checked bag|checked bag extra/.test(n)) out.checked = /extra/.test(n) ? "Not included, extra cost" : "Not included";
  if (/non-refundable/.test(n)) out.refunds = "Non-refundable";
  return out;
}

function fareRow(label, stored, typical, src) {
  let val, tag = "";
  if (stored) val = stored;
  else if (typical) { val = typical; tag = `<span class="fare-tag">typical</span>`; }
  else { val = "Not confirmed"; tag = `<span class="fare-tag unk">check at booking</span>`; }
  return `<div class="fare-row"><span class="fare-k">${esc(label)}</span><span class="fare-v">${esc(val)} ${tag}</span></div>`;
}

function fareBlockFor(airlineLabel, family, note, facts, showNote, ruleAirline) {
  const rules = family ? FARE_RULES[fareAirlineKey(ruleAirline || airlineLabel) + "|" + family.toLowerCase()] : null;
  const cabinStored = family && /^economy\b/i.test(family) ? "Economy" : null;
  const rows = [
    fareRow("Cabin class", cabinStored, rules?.cabin),
    fareRow("Fare", family, null),
    fareRow("Personal item", facts.personal, rules?.personal),
    fareRow("Carry-on", facts.carry, rules?.carry),
    fareRow("Checked bag", facts.checked, rules?.checked),
    fareRow("Changes", facts.changes, rules?.changes),
    fareRow("Refunds", facts.refunds, rules?.refunds)
  ].join("");
  const usedTypical = !!rules && (!cabinStored && !!rules.cabin || ["personal", "carry", "checked", "changes", "refunds"].some(k => !facts[k] && rules[k]));
  return `<div class="fare-airline">${airlineLabel ? `<div class="fare-airline-name">${esc(airlineLabel)}</div>` : ""}${rows}
    ${showNote && note ? `<div class="fare-note muted">Listing note: ${esc(note)}</div>` : ""}
    ${usedTypical ? `<div class="fare-note muted">“Typical” = ${esc(rules.src)}, not confirmed for this ticket.</div>` : ""}</div>`;
}

// Fare, bags & class per flight, researched Dec 23, 2026 from Kiwi.com searches (live today and saved),
// saved Kayak notes and the saved fare-search results. Missing fields stay "Not confirmed".
const FLIGHT_FARE_DATA = {
  "flt-ux-25-1-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "refunds": "Non-refundable", "src": "Kiwi.com live search (Dec 23); Kayak & saved fare search, Dec 23"},
  "flt-ux-26-2-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "refunds": "Non-refundable", "src": "Kiwi.com live search (Dec 23); Kayak & saved fare search, Dec 23"},
  "flt-ux-25-1-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "refunds": "Non-refundable", "changes": "Fee differs by source; check at booking", "src": "Kiwi.com live search (Dec 23); listing note on this card; Kayak & saved fare search, Dec 23"},
  "flt-ib-26-2": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Basic", "changes": "$1,680 fee (saved fare rules)", "refunds": "Allowed for a €1,400 fee (saved fare rules)", "src": "Kiwi.com live search (Dec 23); listing note on this card; Saved fare search, Dec 23"},
  "flt-ux-25-1-1605": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "src": "Kiwi.com live search (Dec 23); listing note on this card; Saved fare search, Dec 23"},
  "flt-az-24-31": {"fare": "Economy Light", "cabin": "Economy", "carry": "Included", "checked": "Not included", "src": "listing note on this card"},
  "flt-ly-25-1": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "fare": "Lite", "src": "Kiwi.com live search (Dec 23); listing note on this card"},
  "flt-ux-24-31-clash": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "refunds": "Non-refundable", "src": "Kiwi.com live search (Dec 23); Kayak & saved fare search, Dec 23"},
  "flt-w4-6d": {"personal": "Included (personal item only)", "carry": "Not included, extra cost", "checked": "Not included, extra cost", "src": "listing note on this card"},
  "flt-ib-6d": {"fare": "Basic", "cabin": "Economy", "carry": "Included", "src": "listing note on this card"},
  "flt-a3-6d": {"cabin": "Economy", "personal": "Not listed separately (Kiwi counts 1 cabin bag)", "carry": "Included (1 per person)", "checked": "Not included", "fare": "Light", "src": "Kiwi.com live search (Dec 23); listing note on this card"},
  "flt-ux-8d": {"fare": "Economy Lite", "cabin": "Economy", "carry": "Included", "changes": "Fee differs by source; check at booking", "src": "listing note on this card; Air Europa's published Lite rules"},
  "flt-lh-8d": {"fare": "Economy Light", "cabin": "Economy", "carry": "Included", "src": "listing note on this card"},
  "flt-ly-8d": {"fare": "Lite", "cabin": "Economy", "carry": "Included", "src": "listing note on this card"},
  "flt-api-air-europa-0525-0531-0805-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-tarom-0526-0601-0020-1230": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "fare": "Economy Light", "refunds": "Non-refundable", "src": "Kiwi.com search saved Dec 23; Saved fare search, Dec 23"},
  "flt-api-air-europa-0526-0601-0805-1215": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0601-0805-1215": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-2205-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-0805-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0603-0805-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-0805-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0601-0805-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0601-1835-1215": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0525-0602-1645-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-1215": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-0805-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0531-0805-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0526-0601-1835-1215": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0601-0805-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0601-1835-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0601-1835-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0531-1835-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-0526-0601-0910-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "refunds": "Non-refundable", "src": "Kiwi.com live search (Dec 23); Saved fare search, Dec 23"},
  "flt-api-wizz-air-malta-0525-0602-1050-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0601-0805-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-1730": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-0805-1730": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0526-0601-1835-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0526-0601-1835-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0526-0602-1835-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0601-1835-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0531-1835-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0601-0805-1420": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0531-0805-1420": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0601-0805-1420": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-aegean-0524-0601-0500-0830": {"cabin": "Economy", "personal": "Not listed separately (Kiwi counts 1 cabin bag)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-aegean-0524-0531-0500-0115": {"cabin": "Economy", "personal": "Not listed separately (Kiwi counts 1 cabin bag)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-aegean-0525-0602-0500-0115": {"cabin": "Economy", "personal": "Not listed separately (Kiwi counts 1 cabin bag)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-1605-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0531-0805-0925": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-0920-0600": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0526-0602-1835-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-0920-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0524-0531-1835-1420": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-2155-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-1140": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-0805-1140": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-1605-1215": {"src": ""},
  "flt-api-air-europa-0524-0531-1605-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "refunds": "Non-refundable", "src": "Kiwi.com live search (Dec 23); Saved fare search, Dec 23"},
  "flt-api-air-europa-0526-0601-0805-1035": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0601-0805-1035": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-iberia-0526-0602-1835-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0525-0602-1715-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0525-0602-1605-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0526-0601-1715-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0526-0601-1715-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0526-0602-1715-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0524-0531-0500-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0524-0531-1715-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0524-0601-0500-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0524-0601-0500-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0524-0531-1105-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-1255-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0601-1605-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0601-1605-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-1605-0115": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Economy Lite", "changes": "Fee differs by source; check at booking", "refunds": "Non-refundable", "src": "Kiwi.com live search (Dec 23); Saved fare search, Dec 23"},
  "flt-api-iberia-0526-0602-1835-1140": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included: 1 carry-on", "checked": "Not included", "fare": "Basic", "src": "Kiwi.com live search (Dec 23); Saved fare search, Dec 23"},
  "flt-api-air-europa-0525-0602-1605-1730": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0524-0531-0805-0830": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-air-europa-0526-0602-0805-1035": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0524-0531-1715-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-el-al-0524-0531-0500-1805": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-1105-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-wizz-air-malta-0526-0601-1050-0935": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Not included", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-api-aegean-0525-0531-0500-1300": {"cabin": "Economy", "personal": "Not listed separately (Kiwi counts 1 cabin bag)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-4n-ly-ita": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com search saved Dec 23"},
  "flt-4n-ly-sky": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com search saved Dec 23"},
  "flt-4n-ly": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com search saved Dec 23"},
  "flt-4n-ux-clash-late": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-4n-ux-clash-night": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-5a-ux-ita": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-5a-ux-sky": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-5a-ux": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-5a-ux-clash-night": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-5b-ly-ux": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com search saved Dec 23"},
  "flt-5b-ly-ux-night": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com search saved Dec 23"},
  "flt-5b-ly": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
  "flt-5b-ux-clash-late": {"cabin": "Economy", "personal": "Included (1 per person)", "carry": "Included (1 per person)", "checked": "Not included", "src": "Kiwi.com live search (Dec 23)"},
};

function researchedFareSection(f, d) {
  const rows = [
    ["Cabin class", d.cabin], ["Fare", d.fare], ["Personal item", d.personal], ["Carry-on", d.carry],
    ["Checked bag", d.checked], ["Changes", d.changes], ["Refunds", d.refunds]
  ].map(([k, v]) => v
    ? `<div class="fare-row"><span class="fare-k">${esc(k)}</span><span class="fare-v">${esc(v)}</span></div>`
    : `<div class="fare-row"><span class="fare-k">${esc(k)}</span><span class="fare-v">Not confirmed <span class="fare-tag unk">check at booking</span></span></div>`).join("");
  const airlines = String(f.airline || "").split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean);
  const multi = new Set(airlines.map(fareAirlineKey)).size > 1;
  const names = airlines.filter((a, i) => airlines.findIndex(x => fareAirlineKey(x) === fareAirlineKey(a)) === i);
  const note = f.fareNote || "";
  return `<div class="sheet-sec fare-sec">
    <h4>Fare, bags &amp; class</h4>
    <div class="fare-airline">${multi ? `<div class="fare-airline-name">${esc(names.join(" · "))}</div>` : ""}${rows}
    ${note ? `<div class="fare-note muted">Listing note: ${esc(note)}</div>` : ""}
    ${d.src ? `<div class="fare-note muted">Source: ${esc(d.src)}.</div>` : ""}</div>
    ${/self-transfer/i.test(note) ? `<div class="fare-note muted">Self-transfer: separate tickets, so bags usually need to be collected and re-checked. Check each airline's rules.</div>` : ""}
  </div>`;
}

function flightFareSection(f) {
  const researched = FLIGHT_FARE_DATA[f.id];
  if (researched && Object.keys(researched).some(k => k !== "src")) return researchedFareSection(f, researched);
  const note = f.fareNote || "";
  const family = fareFamilyFromNote(note);
  const facts = fareFactsFromNote(note);
  const airlines = String(f.airline || "").split(/\s*\+\s*/).map(s => s.trim()).filter(Boolean);
  const distinct = [...new Set(airlines.map(fareAirlineKey))];
  let body;
  if (distinct.length > 1 && !family) {
    // Several airlines and no fare family stored: show each airline, nothing assumed.
    const names = airlines.filter((a, i) => airlines.findIndex(x => fareAirlineKey(x) === fareAirlineKey(a)) === i);
    body = `<div class="fare-airline-name">${esc(names.join(" · "))}</div>` + fareBlockFor("", null, note, {}, false) +
      `<div class="fare-note muted">This trip uses more than one airline, and the fare type isn't stored, so each airline's bags and terms need checking at booking.</div>` +
      `<div class="fare-note muted">Listing note: ${esc(note)}</div>`;
  } else {
    body = fareBlockFor(distinct.length > 1 ? airlines.join(" + ") : "", family, note, facts, true, airlines[0]);
  }
  const selfTransfer = /self-transfer/i.test(note);
  return `<div class="sheet-sec fare-sec">
    <h4>Fare, bags &amp; class</h4>
    ${body}
    ${selfTransfer ? `<div class="fare-note muted">Self-transfer: separate tickets, so bags usually need to be collected and re-checked. Check each airline's rules.</div>` : ""}
  </div>`;
}

function openFlightSheet(flightId) {
  const f = getFlight(flightId);
  if (!f) return;
  const t = getTally(f.id);
  const content = prepDetailSheet();
  const route = activeFlightRoute();
  const airport = v => typeof v === "string" ? v : (v?.iataCode || v?.iata_code || "");
  const actualLegs = live.enabled && Array.isArray(f.legs) ? f.legs : [];
  const ORIGIN = airport(actualLegs[0]?.from) || route.origin;
  const DEST = airport(actualLegs[0]?.to) || route.dest;
  const hub = f.stops > 0 ? (f.hub || (live.enabled ? "" : "FCO")) : null;
  const leg = (label, from, dep, to, arr, dur, stops, stopHub) => `
    <div class="sheet-sec" style="margin-top:10px">
      <h4>${label}</h4>
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center">
        <div><strong>${esc(dep)}</strong> ${esc(from)}</div>
        <div class="muted" style="text-align:center;font-size:12.5px">${esc(dur)}<br>${stops === 0 ? '<span class="f-stop direct">Nonstop</span>' : live.enabled && !stopHub ? esc(stops + (stops === 1 ? " stop" : " stops")) : "via " + esc(stopHub)}</div>
        <div style="text-align:right"><strong>${esc(arr)}</strong> ${esc(to)}</div>
      </div>
    </div>`;
  content.innerHTML = `
    <div class="sheet-body">
      ${SHEET_TOP}
      <div class="sheet-head">
        <div class="flt-sheet-hero">
          ${airlineLogos(f.airline)}
          <div>
            <div class="sheet-title">${esc(f.airline)}</div>
            <div class="sheet-sub">${esc(f.dates)}${f.weddingClash ? ' · <span class="f-status clash">Timing conflict</span>' : ""}</div>
          </div>
        </div>
        ${CLOSE_BTN}
      </div>
      ${sheetAvsRow(f.id)}
      <div class="split-grid">
        <div class="split-box"><div class="lbl">Per person</div><div class="val">${fmt(f.ppUsd)}</div></div>
        <div class="split-box"><div class="lbl">Stops</div><div class="val" style="font-size:15px">${f.stops === 0 ? "Nonstop" : live.enabled ? esc(f.stops + (f.stops === 1 ? " stop" : " stops")) : "1 stop"}</div></div>
      </div>
      ${customFlightLegs(f)
        ? customFlightLegs(f).map(l => leg(l.label, l.from, l.dep, l.to, l.arr, l.dur, l.stops, l.hub)).join("")
        : leg("Outbound", ORIGIN, f.outDep, DEST, f.outArr, f.outDur, f.stops, hub) + (f.oneWay ? "" : leg("Return", airport(actualLegs[1]?.from) || DEST, f.retDep, airport(actualLegs[1]?.to) || ORIGIN, f.retArr, f.retDur, actualLegs[1] && typeof actualLegs[1].stops === "number" ? actualLegs[1].stops : f.stops, actualLegs[1] ? airport(actualLegs[1].hub) : hub))}
      ${live.enabled && f.arrivalNote ? `<div class="sheet-sec muted">${esc(f.arrivalNote)}</div>` : ""}
      ${f.clashNote || f.clashReason ? `<div class="sheet-sec"><div class="muted">${esc(f.clashNote || f.clashReason)}</div></div>` : ""}
      ${flightFareSection(f)}
      ${f.splitBooking && Array.isArray(f.splitBooking.parties) && f.splitBooking.parties.length > 1
        ? `<div class="sheet-sec"><h4>Booked as ${f.splitBooking.parties.length} tickets</h4>${f.splitBooking.parties.map(p => `<div class="fare-row"><span class="fare-k">${esc(p.label)} · ${esc(p.passengers)} travelers</span><span class="fare-v">${fmt(p.amount)}</span></div>`).join("")}</div>`
        : ""}
      ${commentsBlock(f.id, t)}
    </div>
    ${sheetFootHtml(f.id, sheetFootCtaFlight(f))}
  `;
  openSheetStayId = f.id;
  showSheet();
  wireVotes(content, "data-sheetvote");
  wireSheetClose(f.id);
}

function findActivity(itemId) {
  for (const slot of ACTIVITY_SLOTS) {
    const hit = getSlotItems(slot).find(x => x.id === itemId);
    if (hit) return { item: hit, slot };
  }
  return null;
}

function openActivitySheet(itemId) {
  const found = findActivity(itemId);
  if (!found) return;
  const { item, slot } = found;
  const t = getTally(item.id);
  const proposer = item.proposedBy ? getProfile(item.proposedBy) : null;
  const content = prepDetailSheet();
  content.innerHTML = `
    <div class="sheet-body">
      ${SHEET_TOP}
      <div class="sheet-head">
        <div>
          <div class="sheet-title">${esc(item.name)}</div>
          <div class="sheet-sub">${esc(slot.label)}${slot.when ? " · " + esc(slot.when) : ""}</div>
        </div>
        ${CLOSE_BTN}
      </div>
      ${sheetAvsRow(item.id)}
      ${proposer ? `<div class="act-by">${smallAvHtml(proposer, "act-by-av")}Proposed by ${esc(proposer.label)}</div>` : ""}
      ${item.meta ? `<div class="sheet-sec"><div>${esc(item.meta)}</div></div>` : ""}
      ${item.note ? `<div class="sheet-sec"><div class="muted">${esc(item.note)}</div></div>` : ""}
      <div class="sheet-sec">${renderTimeChips(t, item.id, false) || '<div class="muted">No times proposed yet.</div>'}</div>
      ${commentsBlock(item.id, t)}
    </div>
    ${sheetFootHtml(item.id, `<button type="button" class="sheet-foot-cta" id="actGoPlan">Open in Plan</button>`)}
  `;
  openSheetStayId = item.id;
  showSheet();
  wireVotes(content, "data-sheetvote");
  wireSheetClose(item.id);
  document.getElementById("actGoPlan")?.addEventListener("click", () => {
    closeSheet();
    setNav("plan");
    setPlanTab("activities");
    requestAnimationFrame(() => document.getElementById("slot-" + slot.id)?.scrollIntoView({ block: "start", behavior: reducedMotion ? "auto" : "smooth" }));
  });
}

function rankThumb(item) {
  if (item.kind === "stay") {
    const st = getStay(item.id);
    const ph = st ? (stayPhotos(st)[0] || "") : "";
    return ph ? `<span class="rank-thumb"><img src="${esc(ph)}" alt="" loading="lazy" /></span>` : '<span class="rank-thumb" aria-hidden="true">🏠</span>';
  }
  if (item.kind === "flight") {
    const f = getFlight(item.id);
    return `<span class="rank-thumb logo">${airlineLogos(f ? f.airline : "")}</span>`;
  }
  const found = findActivity(item.id);
  return `<span class="rank-thumb act" aria-hidden="true">${found?.item?.official ? "💍" : "📍"}</span>`;
}

/* ================= Notification bell + drawer ================= */
function feedSeenAt() { try { return Date.parse(localStorage.getItem("travis_feed_seen_at") || "") || 0; } catch { return 0; } }
function feedEntryKey(ev) {
  if (!ev) return "";
  return [ev.voter || "", ev.itemId || "", ev.at || "", ev.action || "", ev.vote || ""].join("|");
}
function feedReadKeysStorageKey() {
  return tripStorageKey("feed_read_" + (state.profileId || "guest"));
}
function loadFeedReadKeys() {
  try {
    const raw = localStorage.getItem(feedReadKeysStorageKey());
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.map(String).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}
function saveFeedReadKeys(keys) {
  try {
    const list = [...(keys || [])].slice(0, 200);
    localStorage.setItem(feedReadKeysStorageKey(), JSON.stringify(list));
  } catch {}
}
function clearFeedReadKeys() {
  try { localStorage.removeItem(feedReadKeysStorageKey()); } catch {}
}
function isFeedEntryUnread(ev, seen = feedSeenAt(), readKeys = loadFeedReadKeys()) {
  if (ev?.action === "server") return Boolean(ev.serverUnread);
  if (!ev?.at) return false;
  const ts = Date.parse(ev.at);
  if (!Number.isFinite(ts) || ts <= seen) return false;
  return !readKeys.has(feedEntryKey(ev));
}
function countUnreadFeed() {
  const seen = feedSeenAt();
  const readKeys = loadFeedReadKeys();
  return getActivityFeedEntries().filter(e => isFeedEntryUnread(e, seen, readKeys)).length;
}
function markFeedEntryReadByKey(key) {
  if (!key) return;
  const keys = loadFeedReadKeys();
  if (keys.has(key)) return;
  keys.add(key);
  saveFeedReadKeys(keys);
}
async function markAllFeedRead() {
  try { localStorage.setItem("travis_feed_seen_at", new Date().toISOString()); } catch {}
  clearFeedReadKeys();
  if (live.enabled && live.slug) {
    try {
      const r = await fetch(liveApi("notifications"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllRead: true }),
      });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.ok) applyLiveNotifications(j);
    } catch { /* keep local read state */ }
  }
  renderActivityFeed();
  updateBellBadge();
}
function syncNotiMarkAllBtn(unreadCount = countUnreadFeed()) {
  document.getElementById("notiMarkAllBtn")?.classList.toggle("hidden", unreadCount === 0);
}
function updateBellBadge() {
  const badge = document.getElementById("notiBadge");
  if (!badge) return;
  const n = countUnreadFeed();
  badge.textContent = n > 99 ? "99+" : String(n);
  badge.classList.toggle("hidden", n === 0);
  syncNotiMarkAllBtn(n);
}
function openNotiPanel() {
  const panel = document.getElementById("notiPanel");
  const bd = document.getElementById("notiBackdrop");
  if (!panel) return;
  const wasHidden = panel.classList.contains("hidden");
  renderActivityFeed();
  panel.classList.remove("hidden");
  bd?.classList.remove("hidden");
  document.getElementById("notiBellBtn")?.setAttribute("aria-expanded", "true");
  if (wasHidden) pushTripOverlay("noti");
}
function closeNotiPanel(opts = {}) {
  const panel = document.getElementById("notiPanel");
  if (!panel || panel.classList.contains("hidden")) return;
  if (!opts.fromPopstate && !isApplyingHistory()) {
    if (dismissOverlayViaHistory("noti")) return;
  }
  noteOverlayClosed("noti");
  panel.classList.add("hidden");
  document.getElementById("notiBackdrop")?.classList.add("hidden");
  document.getElementById("notiBellBtn")?.setAttribute("aria-expanded", "false");
}

/* ================= Cartoon-style avatar conversion (client-side) ================= */
function boxBlurArr(src, w, h, r, ch) {
  if (r < 1) return src;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[(y * w + Math.min(w - 1, Math.max(0, x))) * ch + c];
    for (let x = 0; x < w; x++) {
      tmp[(y * w + x) * ch + c] = acc / k;
      const add = Math.min(w - 1, x + r + 1), sub = Math.max(0, x - r);
      acc += src[(y * w + add) * ch + c] - src[(y * w + sub) * ch + c];
    }
  }
  for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[(Math.min(h - 1, Math.max(0, y)) * w + x) * ch + c];
    for (let y = 0; y < h; y++) {
      out[(y * w + x) * ch + c] = acc / k;
      const add = Math.min(h - 1, y + r + 1), sub = Math.max(0, y - r);
      acc += tmp[(add * w + x) * ch + c] - tmp[(sub * w + x) * ch + c];
    }
  }
  return out;
}

// Client-side treatment that pushes an uploaded photo toward the illustrated avatar look:
// center square crop, edge-preserving smoothing, warmer/more saturated color, gentle tonal banding,
// soft dark outlines. It is a filter, not an AI redraw: composition and background stay as in the photo.
async function cartoonizePhoto(file, out = 320) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => new Promise((res, rej) => {
    const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = URL.createObjectURL(file);
  }));
  const w0 = bmp.width, h0 = bmp.height, side = Math.min(w0, h0);
  const cv = document.createElement("canvas");
  cv.width = out; cv.height = out;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (w0 - side) / 2, (h0 - side) / 2, side, side, 0, 0, out, out);
  const id = ctx.getImageData(0, 0, out, out);
  const px = id.data, n = out * out;
  let a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = px[i * 4]; a[i * 3 + 1] = px[i * 4 + 1]; a[i * 3 + 2] = px[i * 4 + 2]; }
  for (let it = 0; it < 10; it++) {
    const b = boxBlurArr(a, out, out, 2, 3);
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const d = (Math.abs(b[j] - a[j]) + Math.abs(b[j + 1] - a[j + 1]) + Math.abs(b[j + 2] - a[j + 2])) / 3;
      const wgt = Math.pow(Math.max(0, Math.min(1, 1 - d / 18)), 2);
      a[j] = a[j] * (1 - wgt) + b[j] * wgt;
      a[j + 1] = a[j + 1] * (1 - wgt) + b[j + 1] * wgt;
      a[j + 2] = a[j + 2] * (1 - wgt) + b[j + 2] * wgt;
    }
  }
  for (let i = 0; i < n; i++) {
    const j = i * 3;
    const l = 0.299 * a[j] + 0.587 * a[j + 1] + 0.114 * a[j + 2];
    for (let c = 0; c < 3; c++) {
      let v = l + (a[j + c] - l) * 1.35;
      v = (v - 128) * 1.08 + 128;
      a[j + c] = v * 1.04;
    }
  }
  const band = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) band[i] = Math.round(a[i] / 6) * 6;
  const bandS = boxBlurArr(band, out, out, 1, 3);
  for (let i = 0; i < a.length; i++) a[i] = 0.45 * a[i] + 0.55 * bandS[i];
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * a[i * 3] + 0.587 * a[i * 3 + 1] + 0.114 * a[i * 3 + 2];
  const mask = new Float32Array(n);
  for (let y = 1; y < out - 1; y++) for (let x = 1; x < out - 1; x++) {
    const gx = g[y * out + x + 1] - g[y * out + x - 1];
    const gy = g[(y + 1) * out + x] - g[(y - 1) * out + x];
    mask[y * out + x] = Math.max(0, Math.min(1, (Math.hypot(gx, gy) - 22) / 40));
  }
  const maskS = boxBlurArr(mask, out, out, 1, 1);
  for (let i = 0; i < n; i++) {
    const j = i * 3, k = 1 - 0.55 * maskS[i];
    px[i * 4] = Math.max(0, Math.min(255, a[j] * k * 1.03 + 4));
    px[i * 4 + 1] = Math.max(0, Math.min(255, a[j + 1] * k + 2));
    px[i * 4 + 2] = Math.max(0, Math.min(255, a[j + 2] * k * 0.95));
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  return cv.toDataURL("image/jpeg", 0.86);
}

/* ================= Traveler add / edit form ================= */
var PENCIL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
var travelerDraft = null; // { mode, id, name, type, avatar, busy, host }

function travelerFormHtml() {
  const d = travelerDraft;
  const types = [["solo", "Solo", "1 person"], ["shared", "Shared", "shares a room"], ["couple", "Couple", "counts as 2"]];
  const settingsStep = d.host === "settings";
  const title = settingsStep ? "" : `<h3>${d.mode === "add" ? "Add traveler" : "Edit traveler"}</h3>`;
  return `
    <form class="traveler-form${settingsStep ? " traveler-form-step" : ""}" id="travelerFormEl">
      ${title}
      <div class="tf-photo">
        <div class="tf-preview" id="tfPreview">${d.busy ? "Processing photo…" : (d.avatar ? `<img src="${esc(d.avatar)}" alt="Avatar preview" />` : "Photo<br>avatar")}</div>
        <div class="tf-photo-actions">
          <label class="propose-cancel" style="cursor:pointer">${d.avatar ? "Change photo" : "Add photo"}<input type="file" accept="image/*" id="tfPhoto" hidden /></label>
          <span class="tf-hint">The photo turns into a cartoon-style avatar automatically.</span>
        </div>
      </div>
      <label class="set-label">Name
        <input class="propose-input" name="name" maxlength="32" placeholder="Name" value="${esc(d.name)}" autocomplete="name" />
      </label>
      <div>
        <div class="set-label" style="margin-bottom:6px">Type</div>
        <div class="tf-types">
          ${types.map(([k, lbl, sub]) => `<button type="button" data-tf-type="${k}" class="${d.type === k ? "active" : ""}">${lbl}<small>${sub}</small></button>`).join("")}
        </div>
      </div>
      <div class="set-actions">
        <span class="tf-hint">Saved on this device only.</span>
        <div class="set-row-btns">
          <button type="button" class="propose-cancel" id="tfCancel">Cancel</button>
          <button type="submit" class="propose-submit" ${d.busy ? "disabled" : ""}>${d.mode === "add" ? "Add traveler" : "Save"}</button>
        </div>
      </div>
    </form>`;
}

function travelerHostEl() {
  return travelerDraft?.host === "settings" ? document.getElementById("settingsTravelerForm") : document.getElementById("pickerTravelerForm");
}

function bindTravelerFormControls(host) {
  if (!host) return;
  host.querySelectorAll("[data-tf-type]").forEach(b => b.addEventListener("click", () => {
    travelerDraft.name = host.querySelector('[name="name"]').value;
    travelerDraft.type = b.dataset.tfType;
    renderTravelerForm();
  }));
  host.querySelector("#tfPhoto")?.addEventListener("change", async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    travelerDraft.name = host.querySelector('[name="name"]').value;
    travelerDraft.busy = true;
    renderTravelerForm();
    try {
      // Autorun: conversion starts as soon as a photo is chosen.
      travelerDraft.avatar = await cartoonizePhoto(file);
    } catch {
      showToast("Could not read that photo");
    }
    travelerDraft.busy = false;
    renderTravelerForm();
  });
  host.querySelector("#tfCancel")?.addEventListener("click", closeTravelerForm);
  host.querySelector("#travelerFormEl")?.addEventListener("submit", e => {
    e.preventDefault();
    saveTravelerDraft(String(new FormData(e.currentTarget).get("name") || "").trim());
  });
}

function renderTravelerForm() {
  const host = travelerHostEl();
  if (!host) return;
  if (!travelerDraft) { host.innerHTML = ""; host.classList.add("hidden"); return; }
  host.classList.remove("hidden");
  const prevName = host.querySelector('[name="name"]')?.value;
  if (prevName != null) travelerDraft.name = prevName;
  host.innerHTML = travelerFormHtml();
  bindTravelerFormControls(host);
}

function openTravelerForm(mode, id, host) {
  const p = id ? getProfile(id) : null;
  travelerDraft = { mode, id: id || null, name: p ? p.label : "", type: p ? (p.roomType || "solo") : "solo", avatar: p ? (p.avatar || "") : "", busy: false, host: host || "picker" };
  if (travelerDraft.host === "picker") {
    document.getElementById("profileGrid")?.classList.add("hidden");
    document.getElementById("pickerSkip")?.classList.add("hidden");
    document.querySelector("#pickerOverlay .picker-choose-row")?.classList.add("hidden");
    document.querySelector("#pickerOverlay .picker-choose")?.classList.add("hidden");
  } else {
    renderSettings();
    return;
  }
  renderTravelerForm();
}

function closeTravelerForm() {
  const wasSettings = travelerDraft?.host === "settings";
  if (travelerDraft) { const h = travelerHostEl(); if (h) { h.innerHTML = ""; h.classList.add("hidden"); } }
  travelerDraft = null;
  document.getElementById("profileGrid")?.classList.remove("hidden");
  document.getElementById("pickerSkip")?.classList.remove("hidden");
  document.querySelector("#pickerOverlay .picker-choose-row")?.classList.remove("hidden");
  document.querySelector("#pickerOverlay .picker-choose")?.classList.remove("hidden");
  if (wasSettings) {
    renderSettings();
    requestAnimationFrame(() => {
      resetSheetScroll();
      document.getElementById("setTravelersSec")?.scrollIntoView({ block: "nearest", behavior: "auto" });
    });
  }
}

function closeSettingsSheet() {
  settingsOpen = false;
  travelerDraft = null;
  currencyEditOpen = false;
  currencyEditQuery = "";
  closeSheet();
}

function initialsOf(name) {
  const parts = String(name).split(/\s*&\s*|\s+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + "&" + parts[1][0] : String(name).slice(0, 2)).toUpperCase();
}

function saveTravelerDraft(name) {
  const d = travelerDraft;
  if (!d) return;
  if (!name) { showToast("Add a name"); return; }
  const r = loadRoster();
  const type = ROOM_TYPES[d.type] ? d.type : "solo";
  const mode = d.mode;
  if (mode === "add") {
    if (PROFILES.some(p => p.label.toLowerCase() === name.toLowerCase())) { showToast("That name is already on the list"); return; }
    const id = "traveler-" + (name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "new") + "-" + Date.now().toString(36);
    r.added.push({ id, label: name, initials: initialsOf(name), roomType: type, avatar: d.avatar || "", color: ROSTER_COLORS[r.added.length % ROSTER_COLORS.length] });
  } else {
    const isAdded = r.added.find(a => a.id === d.id);
    if (isAdded) {
      isAdded.label = name; isAdded.initials = initialsOf(name); isAdded.roomType = type;
      if (d.avatar) isAdded.avatar = d.avatar;
    } else {
      r.types[d.id] = type;
      const base = BASE_PROFILES.find(b => b.id === d.id);
      r.edits[d.id] = { ...(r.edits[d.id] || {}), label: name };
      if (d.avatar && d.avatar !== (r.edits[d.id].avatar || base?.avatar)) r.edits[d.id].avatar = d.avatar;
    }
  }
  if (!saveRoster(r)) return;
  applyRoster();
  closeTravelerForm();
  renderPicker();
  renderAll();
  updateProfileBtn();
  showToast(mode === "add" ? "Traveler added on this device" : "Traveler updated on this device", "check");
}

function setTravelerType(id, type) {
  if (!ROOM_TYPES[type]) return;
  const r = loadRoster();
  const added = r.added.find(a => a.id === id);
  if (added) added.roomType = type; else r.types[id] = type;
  if (!saveRoster(r)) return;
  applyRoster();
  renderPicker();
  renderAll();
  renderSettings();
}

/* ================= Settings / profile sheet ================= */
var settingsOpen = false;
const PFP_STUB_COVERS = [
  "/images/trips/destination-coast.jpg",
  "/images/trips/destination-madrid.jpg",
  "/images/trips/destination-garden.jpg",
  "/plan/avatars/arik.jpg",
];
function saveProfileAvatar(profileId, dataUrl) {
  const r = loadRoster();
  const added = r.added.find(a => a.id === profileId);
  if (added) added.avatar = dataUrl;
  else {
    r.edits = r.edits || {};
    r.edits[profileId] = { ...(r.edits[profileId] || {}), avatar: dataUrl };
  }
  if (!saveRoster(r)) return false;
  applyRoster();
  if (dataUrl) preloadAvatar(dataUrl);
  updateProfileBtn();
  return true;
}
function bindSettingsProfilePhoto(p) {
  const file = document.getElementById("setPfpFile");
  const upload = document.getElementById("setPfpUpload");
  const create = document.getElementById("setPfpCreate");
  const avBtn = document.getElementById("setPfpAvBtn");
  if (!file) return;
  const openPicker = () => file.click();
  upload?.addEventListener("click", openPicker);
  avBtn?.addEventListener("click", openPicker);
  file.addEventListener("change", () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (!f || !/^image\//.test(f.type)) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      if (!saveProfileAvatar(p.id, reader.result)) return;
      renderSettings();
    };
    reader.readAsDataURL(f);
  });
  create?.addEventListener("click", () => {
    if (create.dataset.busy === "1") return;
    create.dataset.busy = "1";
    create.disabled = true;
    const av = document.querySelector("#setProfilePhotoSec .set-pfp-av");
    if (av) av.classList.add("is-skel");
    window.setTimeout(() => {
      let h = 0;
      const seed = String(p.id || p.label || "");
      for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
      const url = PFP_STUB_COVERS[h % PFP_STUB_COVERS.length];
      saveProfileAvatar(p.id, url);
      renderSettings();
    }, 600);
  });
}
async function openSettings() {
  if (!state.profileId || !getProfile(state.profileId)) { showPicker(); return; }
  settingsOpen = true;
  travelerDraft = null;
  currencyEditOpen = false;
  currencyEditQuery = "";
  state.myContact = loadLocalMyContact(state.profileId);
  const p = getProfile(state.profileId);
  // Decode before first paint so large + preview avatars are crisp on frame 1.
  if (p?.avatar) await preloadAvatar(p.avatar);
  if (!settingsOpen) return;
  renderSettings();
  showSheet();
}
function renderSettingsTravelerStep(content) {
  const d = travelerDraft;
  if (!d) return;
  const title = d.mode === "add" ? "Add traveler" : (String(d.name || "").trim() || "Edit traveler");
  content.innerHTML = `
    ${SHEET_TOP}
    <div class="sheet-head sheet-head-step">
      <div class="set-step-head">
        <button type="button" class="set-step-back" id="tfBack" aria-label="Back to travelers">← Back</button>
        <div class="sheet-title" id="tfStepTitle">${esc(title)}</div>
      </div>
      ${CLOSE_BTN}
    </div>
    <div id="settingsTravelerForm" class="settings-traveler-host"></div>
  `;
  document.getElementById("closeSheetBtn")?.addEventListener("click", closeSettingsSheet);
  document.getElementById("tfBack")?.addEventListener("click", closeTravelerForm);
  renderTravelerForm();
  resetSheetScroll();
}

function renderSettings() {
  if (!settingsOpen) return;
  const p = getProfile(state.profileId);
  if (!p) return;
  if (p.avatar) preloadAvatar(p.avatar);
  const content = document.getElementById("sheetContent");
  openSheetStayId = null;

  // Dedicated Add / Edit traveler step inside the settings sheet.
  if (travelerDraft?.host === "settings") {
    renderSettingsTravelerStep(content);
    return;
  }

  const c = state.myContact || { email: "", whatsapp: "" };
  const headAv = p.avatar ? avatarImgHtml(p.avatar) : esc(p.initials);
  const pfpAv = p.avatar ? avatarImgHtml(p.avatar) : esc(p.initials);
  content.innerHTML = `
    ${SHEET_TOP}
    <div class="sheet-head">
      <div class="set-head">
        <button type="button" class="set-av" data-open-choices="${esc(p.id)}" style="background:${p.color}" aria-label="${esc("View " + p.label + "'s choices")}">${headAv}</button>
        <div>
          <div class="set-title">${esc(p.label)}</div>
          <div class="set-sub">${esc(p.tag)} · ${groupSize()} people · ${roomCount()} rooms</div>
        </div>
      </div>
      ${CLOSE_BTN}
    </div>
    <div class="set-row-btns">
      <p class="set-note" id="setVotingAs">Voting as ${esc(p.label)}</p>
      <button type="button" class="fp-cta" id="setSwitch"${live.enabled ? ' style="display:none"' : ""}>Switch profile</button>
      <button type="button" class="roster-edit" id="setEditMe" aria-label="Edit my name and photo">${PENCIL_SVG}</button>
    </div>

    <div class="set-sec" id="setProfilePhotoSec">
      <h4>Profile photo</h4>
      <div class="set-pfp-row">
        <button type="button" class="set-pfp-av" id="setPfpAvBtn" style="background:${p.color}" aria-label="Upload profile photo">${pfpAv}</button>
        <div class="set-pfp-actions">
          <button type="button" class="set-pfp-link" id="setPfpUpload">Upload photo</button>
          <button type="button" class="set-pfp-link muted" id="setPfpCreate">Create avatar</button>
          <input type="file" id="setPfpFile" accept="image/*" class="hidden" />
        </div>
      </div>
    </div>

    <div class="set-sec">
      <h4>Appearance</h4>

      <div class="appear-seg" id="appearSeg" role="group" aria-label="Appearance">
        <button type="button" data-theme-pref="system" aria-pressed="false">System</button>
        <button type="button" data-theme-pref="light" aria-pressed="false">Light</button>
        <button type="button" data-theme-pref="dark" aria-pressed="false">Dark</button>
      </div>
    </div>

    ${renderSettingsCurrencySection()}

    <div class="set-sec">
      <h4>Notifications</h4>
      <form class="set-fields" id="settingsContactForm">
        <div class="ios-group">
          <div class="ios-row">
            <label class="set-label">Email
              <input class="propose-input" type="email" name="email" maxlength="120" placeholder="you@example.com" value="${esc(c.email || "")}" />
            </label>
          </div>
          <div class="ios-row">
            <label class="set-label">WhatsApp
              <input class="propose-input" type="tel" name="whatsapp" maxlength="40" placeholder="+52 55 1234 5678" value="${esc(c.whatsapp || "")}" />
            </label>
          </div>
        </div>
        <div class="set-actions">
          <button type="submit" class="propose-submit">Save</button>
        </div>
      </form>
    </div>

    <div class="set-sec" id="setTravelersSec">
      <h4>Travelers</h4>
      <div class="roster-list">
        ${PROFILES.map(x => `
          <div class="roster-row">
            <button type="button" class="roster-av" data-open-choices="${esc(x.id)}" style="background:${x.color}" aria-label="${esc("View " + x.label + "'s choices")}">${x.avatar ? avatarImgHtml(x.avatar) : esc(x.initials)}</button>
            <div class="roster-name">${esc(x.label)}<small>${esc(x.tag)}</small></div>
            <button type="button" class="roster-edit" data-roster-edit="${esc(x.id)}" aria-label="Edit ${esc(x.label)}">${PENCIL_SVG}</button>
          </div>`).join("")}
      </div>
      <button type="button" class="empty-btn" id="setAddTraveler">+ Add traveler</button>
    </div>
  `;
  document.getElementById("closeSheetBtn").addEventListener("click", closeSettingsSheet);
  document.getElementById("setSwitch").addEventListener("click", () => {
    closeSettingsSheet();
    setTimeout(showPicker, 260);
  });
  document.getElementById("setEditMe").addEventListener("click", () => openTravelerForm("edit", p.id, "settings"));
  bindSettingsProfilePhoto(p);
  document.getElementById("settingsContactForm").addEventListener("submit", e => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    saveContact(String(fd.get("email") || "").trim(), String(fd.get("whatsapp") || "").trim());
  });
  bindAppearanceSeg(content.querySelector("#appearSeg"));
  bindSettingsCurrency(content.querySelector("#setCurrencySec"));
  content.querySelectorAll("[data-roster-type]").forEach(b => b.addEventListener("click", () => {
    const idx = b.dataset.rosterType.lastIndexOf(":");
    setTravelerType(b.dataset.rosterType.slice(0, idx), b.dataset.rosterType.slice(idx + 1));
  }));
  content.querySelectorAll("[data-roster-edit]").forEach(b => b.addEventListener("click", () => openTravelerForm("edit", b.dataset.rosterEdit, "settings")));
  document.getElementById("setAddTraveler").addEventListener("click", () => openTravelerForm("add", null, "settings"));
}

function readThemePref() {
  try {
    const v = localStorage.getItem("travis_theme");
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {}
  return "system";
}
function applyThemePref(pref) {
  if (window.TravisTheme?.apply) return window.TravisTheme.apply(pref);
  try { localStorage.setItem("travis_theme", pref); } catch {}
  const dark =
    pref === "dark" ||
    (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const resolved = dark ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", resolved);
  document.documentElement.style.colorScheme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#171921" : "#073B30");
  return { preference: pref, resolved };
}
function bindAppearanceSeg(root) {
  if (!root) return;
  const sync = () => {
    const pref = readThemePref();
    root.querySelectorAll("[data-theme-pref]").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.themePref === pref ? "true" : "false");
    });
  };
  root.querySelectorAll("[data-theme-pref]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applyThemePref(btn.dataset.themePref);
      sync();
    });
  });
  sync();
}


/* ---------- Flight search engine links (same route + dates) ---------- */
function flightDatesIso(f) {
  const parts = String(f.dates || "").split(/\s+[–-]\s+/);
  if (parts.length !== 2) return null;
  const b = parts[1].match(/(\d+)\s+([A-Z][a-z]{2})/);
  const a = parts[0].match(/(\d+)(?:\s+([A-Z][a-z]{2}))?/);
  if (!a || !b || !FLIGHT_MONTHS[b[2]]) return null;
  const am = FLIGHT_MONTHS[a[2] || b[2]];
  return { out: `2027-${am}-${a[1].padStart(2, "0")}`, ret: `2027-${FLIGHT_MONTHS[b[2]]}-${b[1].padStart(2, "0")}` };
}
function flightEngineLinks(f) {
  const d = flightDatesIso(f);
  if (!d) return "";
  const gq = `Flights from ${activeFlightRoute().origin} to ${activeFlightRoute().dest} on ${d.out} through ${d.ret}`;
  const google = `https://www.google.com/travel/flights?q=${encodeURIComponent(gq)}&hl=en&curr=USD`;
  const fmtD = s => new Date(s + "T12:00:00Z").toLocaleDateString("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
  return `<div class="f-engines" data-stop-prop>
    <div class="f-engines-lbl">Cheapest fares · ${esc(activeFlightRoute().origin)} ⇄ ${esc(activeFlightRoute().dest)} · ${fmtD(d.out)} – ${fmtD(d.ret)}</div>
    <div class="f-engines-row"><a class="f-engine" href="${esc(google)}" target="_blank" rel="noopener noreferrer" data-engine-link>Google Flights <span aria-hidden="true">↗</span></a></div>
  </div>`;
}

/* ---------- Fixed header chrome: GPU translate3d collapse (iOS Safari safe) ---------- */
(function initPlanFixedChrome() {
  const header = document.getElementById("planChrome") || document.querySelector(".header");
  const collapseEl = document.getElementById("planChromeCollapse");
  if (!header || !collapseEl) return;

  const HIDE_AFTER_Y = 72;
  const TOP_KEEP_VISIBLE = 12;
  const ACC_HIDE = 18;
  const ACC_SHOW = 14;
  const EDGE_SLACK = 12;

  let lastY = window.scrollY || 0;
  let accDown = 0;
  let accUp = 0;
  let hidden = false;
  let ticking = false;

  function syncStickyTop(padPx, collapsePx) {
    // Plan day-strip sticky offset: under full chrome when visible; when the top
    // bar is translated away, sit flush with whatever pin/remnant remains (0 on
    // Plan/Votes/Tab where pin bands are empty) so cards never bleed above it.
    const pad = padPx != null ? padPx : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--plan-chrome-pad")) || 0);
    const collapse = collapsePx != null ? collapsePx : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--collapse-h")) || 0);
    const sticky = hidden ? Math.max(0, Math.round(pad - collapse)) : Math.round(pad);
    document.documentElement.style.setProperty("--plan-sticky-top", `${sticky}px`);
  }

  function measure() {
    // collapse-h = top chrome + dates (when dates open). Pin stays flush at y=0 when translated.
    // offsetHeight ignores translateY so scroll-hide never shrinks --collapse-h / pad mid-fling.
    const ch = Math.max(0, Math.round(collapseEl.offsetHeight || collapseEl.getBoundingClientRect().height));
    document.documentElement.style.setProperty("--collapse-h", `${ch}px`);
    // Content padding always matches the full expanded shell (no reflow on scroll hide).
    // Prefer offsetHeight: getBoundingClientRect().bottom shrinks while chrome is translated away,
    // and iOS Safari fires resize as the URL bar collapses — that must not retarget --plan-chrome-pad.
    const full = Math.max(0, Math.round(header.offsetHeight || header.getBoundingClientRect().height));
    document.documentElement.style.setProperty("--plan-chrome-pad", `${full}px`);
    syncStickyTop(full, ch);
  }
  let measureRaf = 0;
  let scrollMeasureQuietTimer = 0;
  let scrollMeasureDeferred = false;
  function measureSoon() {
    if (measureRaf) return;
    measureRaf = requestAnimationFrame(() => {
      measureRaf = 0;
      measure();
      requestAnimationFrame(measure);
    });
  }
  function measureSoonUnlessScrolling() {
    // iOS URL-bar show/hide fires resize during Summary scroll; defer until scroll settles.
    if (scrollMeasureQuietTimer) {
      scrollMeasureDeferred = true;
      return;
    }
    measureSoon();
  }

  function setChromeHidden(next) {
    if (hidden === next) return;
    hidden = next;
    header.classList.toggle("is-chrome-hidden", hidden);
    header.setAttribute("data-chrome", hidden ? "hidden" : "visible");
    syncStickyTop();
  }
  window.__setPlanChromeHidden = setChromeHidden;

  function onScroll() {
    // Mark active scroll so resize/URL-bar measure cannot mutate --plan-chrome-pad mid-fling.
    if (scrollMeasureQuietTimer) clearTimeout(scrollMeasureQuietTimer);
    scrollMeasureQuietTimer = setTimeout(() => {
      scrollMeasureQuietTimer = 0;
      if (scrollMeasureDeferred) {
        scrollMeasureDeferred = false;
        measureSoon();
      }
    }, 140);

    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      // Desktop keeps chrome always accessible — skip scroll-away hide.
      if (isDesktopLayout()) {
        if (hidden) setChromeHidden(false);
        lastY = y;
        accDown = 0;
        accUp = 0;
        return;
      }
      // Ignore scroll while Travis (or other) body lock is active / restoring —
      // otherwise unlocking position:fixed → scrollTo jumps hide the header.
      if (isScrollLockRestoring() || getBodyScrollLockCount() > 0) {
        lastY = y;
        accDown = 0;
        accUp = 0;
        return;
      }
      const dy = y - lastY;
      const docH = document.documentElement.scrollHeight || 0;
      const viewH = window.innerHeight || 0;

      // iOS rubber-band: ignore top bounce and bottom overscroll
      if (y <= 0) {
        setChromeHidden(false);
        accDown = 0;
        accUp = 0;
        lastY = 0;
        return;
      }
      if (y + viewH >= docH - EDGE_SLACK) {
        lastY = y;
        accDown = 0;
        accUp = 0;
        return;
      }

      if (y <= TOP_KEEP_VISIBLE) {
        setChromeHidden(false);
        accDown = 0;
        accUp = 0;
        lastY = y;
        return;
      }

      if (dy > 0) {
        accDown += dy;
        accUp = 0;
        if (!hidden && y > HIDE_AFTER_Y && accDown >= ACC_HIDE) {
          setChromeHidden(true);
          accDown = 0;
        }
      } else if (dy < 0) {
        accUp += -dy;
        accDown = 0;
        if (hidden && accUp >= ACC_SHOW) {
          setChromeHidden(false);
          accUp = 0;
        }
      }
      lastY = y;
    });
  }

  window.__syncPlanChromeMetrics = measureSoon;
  window.addEventListener("scroll", onScroll, { passive: true });
  function onChromeResize() {
    // syncDatesChromeForNav also measures — skip the whole path while a fling is active
    // so iOS URL-bar resize cannot reflow Summary padding under scrolling images.
    if (scrollMeasureQuietTimer) {
      scrollMeasureDeferred = true;
      return;
    }
    syncDatesChromeForNav({ animate: false });
  }
  window.addEventListener("resize", onChromeResize, { passive: true });
  try {
    const datesMq = window.matchMedia("(min-width: 1024px)");
    const onDatesMq = () => {
      // Breakpoint changes are rare and intentional — always apply.
      syncDatesChromeForNav({ animate: false });
    };
    if (typeof datesMq.addEventListener === "function") datesMq.addEventListener("change", onDatesMq);
    else if (typeof datesMq.addListener === "function") datesMq.addListener(onDatesMq);
  } catch {}
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => measureSoonUnlessScrolling());
    ro.observe(header);
    ro.observe(collapseEl);
  }

  document.getElementById("datesToggleBtn")?.addEventListener("click", () => {
    if (state.nav !== "explore") return;
    setDatesOpen(!(state.datesOpen !== false));
  });

  // Restore dates open/collapsed from saved UI state (Explore-only strip/toggle)
  syncDatesChromePlacement();
  setDatesOpen(state.datesOpen !== false, { persist: false });
  syncPlanChromePin();
  measureSoon();
  setChromeHidden(false);
})();


/* ================= Item deep links ================= */
let dlInitialWaiting = false;
let dlSeq = 0;
let dlPending = false;
let dlInternalHistory = false;
let dlHighlight = null;
let dlHighlightTimer = null;
const dlDelay = ms => new Promise(resolve => setTimeout(resolve, ms));
const dlShown = id => {
  const el = document.getElementById(id);
  return !!el && !el.classList.contains("hidden");
};

function dlAliases(id) {
  const ids = [String(id)];
  const add = v => {
    if (v != null && v !== "" && !ids.includes(String(v))) ids.push(String(v));
  };
  if (live.enabled) {
    add(live.idMap?.toUi?.get(String(id)));
    const row = (LIVE_EXPLORE?.exploreItems || []).find(x => String(x.id) === String(id));
    if (row) {
      for (const x of [...FLIGHTS, ...STAYS]) if (String(x?.exploreItemId || "") === String(id)) add(x.id);
      const m = row.metadata || {};
      if (m.locked || m.kind === "anchor" || m.kind === "wish") {
        const ui = m.ui || m.itinerary || {};
        add(ui.id || row.externalId || row.id);
      }
    }
  }
  return ids;
}

function dlResolve(link) {
  if (!link || link.id == null || link.id === "") return null;
  if (isBootingLiveTrip() && !live.enabled) return null;
  const ids = dlAliases(link.id);
  const find = list => (list || []).find(x => x && ids.includes(String(x.id))) || null;
  const want = link.kind || null;
  const allows = (...kinds) => !want || kinds.includes(want);

  if (allows("date") && live.enabled) {
    const p = !liveDatesLocked() ? find(LIVE_EXPLORE?.dateView?.proposals) : null;
    if (p) return { kind: "date", id: String(p.id), data: p, open: null };
    if (want) return null;
  }
  if (allows("flight")) {
    const f = find(FLIGHTS);
    if (f) return { kind: "flight", id: String(f.id), data: f, open: () => openFlightSheet(f.id) };
  }
  if (allows("stay")) {
    const s = find(STAYS);
    if (s) return { kind: "stay", id: String(s.id), data: s, open: () => openStaySheet(s.id) };
  }
  if (allows("activity", "food")) {
    for (const id of ids) {
      const pick = resolveExplorePick(id) || [...allFoodItems(), ...allExploreActivities()].find(x => String(x.id) === id);
      if (pick) return {
        kind: pickIsFood(pick) ? "food" : "activity",
        id: String(pick.id), data: pick, open: () => openExplorePickSheet(pick),
      };
      const slot = findActivity(id);
      if (slot) return { kind: "activity", id: String(slot.item.id), data: slot.item, planFallback: slot.slot.date || null, open: () => openActivitySheet(slot.item.id) };
    }
  }
  if (allows("expense")) {
    const e = find(tabExpenses);
    if (e) {
      const row = normalizeTabExpense(e);
      return { kind: "expense", id: String(row.id), data: e, open: () => openTabExpenseDetail(e.id) };
    }
  }
  if (allows("plan", "activity", "food", "flight", "stay")) {
    let entry = null;
    for (const id of ids) {
      entry = findEntryById(state.calEntries, id, calendarSystemEntries());
      if (entry) break;
    }
    if (!entry && want === "plan") {
      for (const id of ids) {
        entry = findEntryBySource(state.calEntries, id, calendarSystemEntries());
        if (entry) break;
      }
    }
    if (entry && entry.date) {
      const found = entry;
      return { kind: "plan", id: String(found.id), data: found, open: () => openCalEntrySheet(found.id) };
    }
  }
  if (want === "member") {
    const p = PROFILES.find(x => String(x.id) === String(link.id));
    if (p) return { kind: "member", id: String(p.id), data: p, open: () => openChoicesView(p.id) };
  }
  return null;
}

async function dlRefresh(link) {
  try {
    if (!live.enabled && isBootingLiveTrip()) {
      await hydrateLiveExplore();
      if (live.enabled) {
        startLiveTrip();
        await refreshLiveTrip();
      }
      return;
    }
    if (!live.enabled) return;
    if (link.kind === "expense") {
      const ledger = await liveGet("ledger");
      applyLiveLedger(ledger);
      return;
    }
    const slug = live.slug;
    const res = await fetch("/api/trips/" + encodeURIComponent(slug), { cache: "no-store", signal: tripFetchSignal(10000) });
    const j = res.ok ? await res.json().catch(() => null) : null;
    if (j?.ok && !j.demo && j.trip && slug === live.slug) {
      if ((j.trip.id && live.tripId && j.trip.id !== live.tripId)) return;
      LIVE_EXPLORE = j;
      FLIGHTS = Array.isArray(j.flights) ? j.flights : [];
      STAYS = (Array.isArray(j.stays) ? j.stays : []).filter(Boolean).map(st => ({ ...st, categoryLabel: liveStayCategoryLabel(st) }));
      STAYS = STAYS.concat((state.guideImports && state.guideImports.stays) || []);
      live.idMap = buildExploreIdMap(j);
      applyLiveCatalog(j);
    }
    if (!link.kind) applyLiveLedger(await liveGet("ledger"));
  } catch {
    /* The caller falls back to the list if the item still cannot be found. */
  }
}

function dlOpenOverlay() {
  if (travisOpen) return "travis";
  if (dlShown("notiPanel")) return "noti";
  if (dlShown("choicesBackdrop")) return "choices";
  if (dlShown("sheetBackdrop")) return "sheet";
  return null;
}

async function dlCloseOverlays() {
  const win = historyWindow();
  dlInternalHistory = true;
  try {
    for (let i = 0; i < 6; i++) {
      for (let n = 0; sheetClosing && n < 20; n++) await dlDelay(50);
      const top = win.history.state?.travis?.overlay;
      const visible = {
        travis: travisOpen,
        noti: dlShown("notiPanel"),
        choices: dlShown("choicesBackdrop"),
        sheet: dlShown("sheetBackdrop"),
      };
      const id = top && visible[top] ? top : dlOpenOverlay();
      if (!id) return;
      let popped = false;
      const onPop = () => { popped = true; };
      win.addEventListener("popstate", onPop);
      try {
        const viaHistory = dismissOverlayViaHistory(id);
        if (viaHistory) {
          for (let n = 0; !popped && n < 20; n++) await dlDelay(25);
        }
        await dlDelay(0);
        // If history could not close it, close the visible panel directly.
        const still = {
          travis: travisOpen,
          noti: dlShown("notiPanel"),
          choices: dlShown("choicesBackdrop"),
          sheet: dlShown("sheetBackdrop") && !sheetClosing,
        };
        if (still[id]) {
          if (id === "travis") closeTravisAssistant({ fromPopstate: true });
          else if (id === "noti") closeNotiPanel({ fromPopstate: true });
          else if (id === "choices") closeChoicesView({ fromPopstate: true });
          else closeSheet({ fromPopstate: true });
        }
      } finally {
        win.removeEventListener("popstate", onPop);
      }
    }
  } finally {
    for (let n = 0; sheetClosing && n < 20; n++) await dlDelay(50);
    dlInternalHistory = false;
  }
}

function dlGo(kind, mode) {
  if (kind === "flight" || kind === "stay" || kind === "activity" || kind === "food") {
    const tab = kind === "flight" ? "flights" : kind === "stay" ? "stays" : "activities";
    if (state.nav === "explore" && state.exploreTab === tab) {
      if (mode === "replace") pushTripViewHistory("replace");
      return;
    }
    setExploreTab(tab, { scroll: false, historyMode: mode });
    return;
  }
  const nav = kind === "expense" ? "tab" : kind === "plan" ? "plan" : kind === "member" ? state.nav : "results";
  if (state.nav !== nav) setNav(nav, 0, { historyMode: mode });
  else if (mode === "replace") pushTripViewHistory("replace");
  if (nav === "plan") setPlanTab("calendar");
}

function dlElement(rootId, attrs, ids) {
  const root = document.getElementById(rootId);
  if (!root) return null;
  const nodes = root.querySelectorAll(attrs.map(a => "[" + a + "]").join(","));
  for (const el of nodes) {
    if (!el.getClientRects().length) continue;
    if (attrs.some(a => el.hasAttribute(a) && ids.includes(el.getAttribute(a)))) return el;
  }
  return null;
}

function dlTargetElement(item) {
  const ids = [String(item.id)];
  switch (item.kind) {
    case "flight": return dlElement("explore-flights", ["data-open-flight"], ids);
    case "stay": return dlElement("staysGrid", ["data-open-stay"], ids);
    case "food":
    case "activity": return dlElement("explore-activities", ["data-pick-id"], ids) || dlElement("rankList", ["data-ropen"], ids);
    case "expense": return dlElement("view-tab", ["data-expense-id"], ids);
    case "date": return dlElement("dateProposals", ["data-date-proposal"], ids);
    case "plan": return dlElement("plan-calendar", ["data-cal-entry"], ids);
    default: return null;
  }
}

function dlReveal(item) {
  let el = dlTargetElement(item);
  if (el && item.kind !== "plan") return el;
  if (item.kind === "flight") {
    state.fltStops = "all";
    state.fltVotedOnly = false;
    state.fltHub = null;
    if (!filterFlightsByDates([{ f: item.data }]).list.length && !isMadridWeddingDemo()) {
      state.dates = "all";
      renderDateStrip();
    }
    renderFlights();
    // Wedding dates stay fixed; still show the specifically linked flight.
    if (!dlTargetElement(item) && isMadridWeddingDemo()) {
      const wrap = document.getElementById("flightsList");
      if (wrap) {
        wrap.insertAdjacentHTML("afterbegin", flightCardHtml({ f: item.data, t: getTally(item.data.id) }));
        finishFlightsRender(wrap);
      }
    }
  } else if (item.kind === "stay") {
    if (item.data.cityStop) stayCityIdx = item.data.cityStop.index;
    state.stayCat = "all";
    state.stayVotedOnly = false;
    state.areas = [];
    state.mapArea = false;
    if (state.staysView === "map") setStaysView("list");
    renderStays();
  } else if (item.kind === "food" || item.kind === "activity") {
    const pick = resolveExplorePick(item.id);
    if (pick) {
      actCityIdx = pick.cityStop ? pick.cityStop.index : -1;
      state.foodFilter = "all";
      state.actVotedOnly = false;
      state.actMostVoted = false;
      const section = pickIsFood(pick) ? "food" : activitySectionOf(pick);
      if (live.enabled && !liveActivitySectionsForLink(section)) state.actSection = "all";
      else state.actSection = ACTIVITY_SECTIONS.includes(section) ? section : "all";
      renderExploreActivities();
    }
    if (!dlTargetElement(item)) {
      const scheduled = findEntryBySource(state.calEntries, item.id, calendarSystemEntries());
      const date = scheduled?.date || item.planFallback;
      if (date) {
        openCalDay(date);
        return scheduled ? dlElement("plan-calendar", ["data-cal-entry"], [String(scheduled.id)]) : document.getElementById("plan-calendar");
      }
    }
  }
  syncFilterControls();
  return dlTargetElement(item);
}

function liveActivitySectionsForLink(section) {
  if (section === "food") return liveSectionItems("food").length > 0;
  return LIVE_ACTIVITY_SECTIONS[section] ? liveSectionItems(section).length > 0 : section === "all";
}

function dlPaintHighlight(item, scroll = false) {
  const el = dlTargetElement(item) || (dlHighlight && dlHighlight.fallback);
  if (el && el.isConnected) {
    if (scroll && !positionLockedBodyOn(el)) el.scrollIntoView({ block: "center", inline: "center", behavior: "auto" });
    el.classList.add("is-chat-target");
  }
}

function dlHighlightItem(item, fallback) {
  if (dlHighlightTimer) clearInterval(dlHighlightTimer);
  document.querySelectorAll(".is-chat-target").forEach(el => el.classList.remove("is-chat-target"));
  document.querySelectorAll("[data-deep-link]").forEach(el => el.removeAttribute("data-deep-link"));
  dlHighlight = { item, fallback };
  dlPaintHighlight(item, true);
  if (item.open) {
    const sheet = document.getElementById(item.kind === "member" ? "choicesBackdrop" : "sheetContent");
    if (sheet) {
      sheet.setAttribute("data-deep-link", itemValue(item.kind, item.id));
      sheet.classList.add("is-deep-link-target");
    }
  }
  const started = Date.now();
  dlHighlightTimer = setInterval(() => {
    if (Date.now() - started >= 2600 || workspaceLeft) {
      clearInterval(dlHighlightTimer);
      dlHighlightTimer = null;
      document.querySelectorAll(".is-chat-target").forEach(el => {
        if (el.getClientRects) el.classList.remove("is-chat-target");
      });
      document.querySelectorAll(".is-deep-link-target").forEach(el => el.classList.remove("is-deep-link-target"));
      dlHighlight = null;
      return;
    }
    dlPaintHighlight(item, false);
  }, 200);
}

function replaceItemAddress(win, u) {
  // Let the parent Next.js router record the new address. Passing its internal
  // history state back would let a later router update restore the old URL.
  const current = win.history.state;
  const next = current && (current.__NA || current._N)
    ? (current.travis ? { travis: current.travis } : {})
    : current;
  win.history.replaceState(next, "", u.pathname + u.search + u.hash);
}

function dlWriteUrl(item) {
  try {
    const win = historyWindow();
    const u = new URL(win.location.href);
    for (const key of [...u.searchParams.keys()]) if (isItemParam(key)) u.searchParams.delete(key);
    u.searchParams.set("item", itemValue(item.kind, item.id));
    replaceItemAddress(win, u);
  } catch { /* Keep the item open even if the address cannot be updated. */ }
}

async function openItemLink(id, kind = null, { initial = false } = {}) {
  if (id == null || id === "") return;
  const link = { id: String(id), kind: kind || null };
  const seq = ++dlSeq;
  dlPending = true;
  const current = () => seq === dlSeq && !workspaceLeft;
  try {
    if (initial) {
      dlInitialWaiting = true;
      await liveHydration.catch(() => null);
      while (current()) {
        if (!dlShown("splash") && !dlShown("pickerOverlay") && window.__travisBooted) break;
        await dlDelay(100);
      }
      // The profile picker can close through an asynchronous history step.
      await dlDelay(50);
      dlInitialWaiting = false;
    } else if (!dlResolve(link) && isBootingLiveTrip()) {
      await liveHydration.catch(() => null);
    }
    if (!current()) return;

    let item = dlResolve(link);
    if (!item) {
      await Promise.race([dlRefresh(link), dlDelay(12000)]);
      if (!current()) return;
      item = dlResolve(link);
    }
    if (!item && (link.kind === "flight" || !link.kind) && live.enabled && flightRecoveryBusy) {
      for (let n = 0; n < 100 && current() && !item; n++) {
        await dlDelay(100);
        item = dlResolve(link);
        if (!flightRecoveryBusy) break;
      }
      item = item || dlResolve(link);
    }
    if (!current()) return;

    await dlCloseOverlays();
    if (!current()) return;
    const mode = initial ? "replace" : "push";
    if (!item) {
      dlGo(link.kind, mode);
      if (initial) {
        const win = historyWindow();
        const u = new URL(win.location.href);
        for (const key of [...u.searchParams.keys()]) if (isItemParam(key)) u.searchParams.delete(key);
        replaceItemAddress(win, u);
      }
      showToast(isBootingLiveTrip() && !live.enabled
        ? "Couldn't load this item. Try again."
        : "This item is no longer available.");
      return;
    }

    if (item.kind === "plan") {
      if (state.nav !== "plan") setNav("plan", 0, { historyMode: mode });
      else if (initial) pushTripViewHistory("replace");
      openCalDay(item.data.date);
    } else {
      if (item.kind === "stay" && item.data.cityStop) stayCityIdx = item.data.cityStop.index;
      dlGo(item.kind, mode);
    }
    if (item.kind === "date") renderResults();
    if (item.kind === "expense") renderTab();

    let target = dlReveal(item);
    if (!target && item.kind === "plan") {
      state.calExpandEarly = true;
      state.calExpandLate = true;
      renderCalendar();
      target = dlTargetElement(item);
    }
    // Scroll the list before the detail sheet locks background scrolling.
    dlHighlightItem(item, target);
    if (item.open) {
      item.open();
      const sheet = document.getElementById(item.kind === "member" ? "choicesBackdrop" : "sheetContent");
      if (sheet) {
        sheet.setAttribute("data-deep-link", itemValue(item.kind, item.id));
        sheet.classList.add("is-deep-link-target");
      }
    }
    const opened = item.kind === "member"
      ? dlShown("choicesBackdrop")
      : item.open ? dlShown("sheetBackdrop") && !sheetClosing : true;
    if (opened) dlWriteUrl(item);
    // Navigation animations can reset page scrolling on the next frame.
    setTimeout(() => {
      if (seq !== dlSeq || workspaceLeft) return;
      dlPaintHighlight(item, true);
    }, 350);
  } catch (err) {
    console.warn("[travis] item link", err);
    if (current()) showToast("Couldn't open this item. Try again.");
  } finally {
    if (seq === dlSeq) {
      dlPending = false;
      dlInitialWaiting = false;
    }
  }
}

document.addEventListener("click", e => {
  if (!dlPending || !e.isTrusted) return;
  const target = e.target instanceof Element ? e.target : null;
  if (target?.closest("[data-nav], #exploreTabs [data-explore], [data-home-go]")) {
    dlSeq++;
    dlPending = false;
  }
}, true);
onHistoryChange(() => {
  if (dlPending && !dlInternalHistory && !dlShown("pickerOverlay")) {
    // Closing the profile picker is not a reason to abandon an initial link.
    if (!dlInitialWaiting) {
      dlSeq++;
      dlPending = false;
    }
  }
});

function clearItemAddress() {
  try {
    const win = historyWindow();
    const u = new URL(win.location.href);
    let changed = false;
    for (const key of [...u.searchParams.keys()]) {
      if (isItemParam(key)) { u.searchParams.delete(key); changed = true; }
    }
    if (changed) replaceItemAddress(win, u);
  } catch { /* ignore */ }
}

function legacyServerNotificationTarget(ev) {
  const id = String(ev.serverId || "");
  if (id.startsWith("member:")) return { kind: "member", id: id.slice(7) };
  if (id.startsWith("tab:")) return { kind: "expense", id: id.slice(4) };
  return null;
}

function openHomeAction(action) {
  if (!action) return false;
  if (action.id === "tab-settle") {
    setNav("tab");
    requestAnimationFrame(() => {
      const el = document.querySelector("#tabSummary .tab-settle") || document.getElementById("tabSummary");
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "auto" });
      el.classList.add("is-chat-target");
      setTimeout(() => el.classList.remove("is-chat-target"), 2600);
    });
    return true;
  }
  if (String(action.id || "").startsWith("event-")) {
    void openItemLink(String(action.id).slice(6), "plan");
    return true;
  }
  return false;
}

function homeRowTarget(button) {
  const b = button;
  const todos = [...b.parentElement.querySelectorAll(".home-next-row")].filter(row => row.querySelector(".home-next-ico.act"));
  const index = todos.indexOf(b);
  if (index < 0) return false;
  const actions = [...homePersonalTodos(), ...homePendingActions().filter(a => !String(a.id || "").startsWith("event-"))].slice(0, 2);
  return openHomeAction(actions[index]);
}

document.addEventListener("click", e => {
  const target = e.target instanceof Element ? e.target : null;
  const hit = target?.closest("[data-item-link]");
  if (!hit) return;
  const control = target.closest("a, button");
  if (control && control !== hit) return;
  const linked = parseItemValue(hit.getAttribute("data-item-link"));
  if (!linked) return;
  e.preventDefault();
  e.stopPropagation();
  void openItemLink(linked.id, linked.kind);
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const hit = e.target instanceof Element && e.target.matches("[data-item-link]") ? e.target : null;
  if (!hit) return;
  e.preventDefault();
  hit.click();
});

if (initialItemLink) void openItemLink(initialItemLink.id, initialItemLink.kind, { initial: true });
