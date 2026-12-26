
function calendarStorageKey() {
  try {
    const aliases = new Set([
      "rafa-maia-madrid-2027",
      "trip_demo_madrid",
      "madrid-2027",
      "mad-9k4x7p2q",
      "madr27",
    ]);
    let raw =
      (typeof window !== "undefined" && window.__TRAVIS_ACTIVE_TRIP_ID) ||
      new URLSearchParams(location.search).get("trip") ||
      (typeof TRIP !== "undefined" && TRIP.id) ||
      "rafa-maia-madrid-2027";
    try {
      const pathCode = location.pathname.match(/^\/t\/([A-Za-z0-9_-]+)\/?$/i);
      if (pathCode?.[1] && /mad-?9k4x7p2q|madr27/i.test(pathCode[1])) {
        raw = "rafa-maia-madrid-2027";
      }
    } catch {}
    const tid =
      aliases.has(String(raw)) || aliases.has(String(raw).toLowerCase())
        ? "rafa-maia-madrid-2027"
        : raw;
    return "travis_trip_" + tid + "_calendar_v1";
  } catch {
    // Never recurse — a throw inside the try must not stack-overflow.
    return "travis_trip_rafa-maia-madrid-2027_calendar_v1";
  }
}
/**
 * Interactive trip calendar: day-by-day overview, hourly schedule,
 * adaptive date range, and Activity <-> Calendar two-way sync for /plan.
 */
import { WEDDING_EVENTS, TRIP_DAYS, EXPLORE_ACTIVITIES, RECOMMENDATIONS } from "/plan/data.js";

export const CAL_STORAGE_KEY = calendarStorageKey();
export const HOUR_START = 8;
export const HOUR_END = 23;
export const DEFAULT_DURATION_MIN = 60;

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_PARSE = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export function emptyCalendarStore() {
  return { version: 1, entries: [], customActivities: [], extraDates: [], seedMarks: [] };
}

export function loadCalendarStore() {
  try {
    let text = localStorage.getItem(CAL_STORAGE_KEY);
    // Migrate pre-#48 unscoped calendar once into the trip-scoped key.
    if (text == null) {
      const legacy = localStorage.getItem("travis_calendar_v1");
      if (legacy != null) {
        try { localStorage.setItem(CAL_STORAGE_KEY, legacy); } catch {}
        text = legacy;
      }
    }
    const raw = JSON.parse(text || "null");
    if (!raw || typeof raw !== "object") return emptyCalendarStore();
    return {
      version: 1,
      entries: Array.isArray(raw.entries) ? raw.entries.filter(validEntry).slice(0, 200) : [],
      customActivities: Array.isArray(raw.customActivities)
        ? raw.customActivities.filter(a => a && a.id && a.name).slice(0, 100)
        : [],
      extraDates: Array.isArray(raw.extraDates)
        ? uniqueSortedIsos(raw.extraDates.map(normalizeIsoDate).filter(Boolean)).slice(0, 60)
        : [],
      seedMarks: Array.isArray(raw.seedMarks)
        ? raw.seedMarks.filter(m => typeof m === "string").slice(0, 40)
        : [],
    };
  } catch {
    return emptyCalendarStore();
  }
}

export function saveCalendarStore(store) {
  try {
    localStorage.setItem(
      CAL_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        entries: (store.entries || []).filter(validEntry).slice(0, 200),
        customActivities: (store.customActivities || []).filter(a => a && a.id && a.name).slice(0, 100),
        extraDates: uniqueSortedIsos((store.extraDates || []).map(normalizeIsoDate).filter(Boolean)).slice(0, 60),
        seedMarks: Array.isArray(store.seedMarks)
          ? store.seedMarks.filter(m => typeof m === "string").slice(0, 40)
          : [],
      }),
    );
  } catch {
    /* storage full */
  }
}

function validEntry(e) {
  return e && typeof e === "object" && e.id && e.date && e.start && e.title;
}

export function normalizeIsoDate(value) {
  const s = String(value || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s + "T12:00:00Z");
    if (Number.isNaN(d.getTime())) return null;
    return s;
  }
  return null;
}

export function uniqueSortedIsos(list) {
  return [...new Set((list || []).filter(Boolean))].sort();
}

export function shiftIso(iso, deltaDays) {
  const base = normalizeIsoDate(iso);
  if (!base) return null;
  const d = new Date(base + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + Number(deltaDays || 0));
  return d.toISOString().slice(0, 10);
}

export function eachIsoInclusive(from, to) {
  const a = normalizeIsoDate(from);
  const b = normalizeIsoDate(to);
  if (!a || !b) return [];
  const start = a <= b ? a : b;
  const end = a <= b ? b : a;
  const out = [];
  let cur = start;
  while (cur <= end) {
    out.push(cur);
    cur = shiftIso(cur, 1);
    if (!cur) break;
  }
  return out;
}

/** Parse free text like "May 25", "25 May", "June 2", "2027-06-02" into ISO (default year 2027). */
export function parseLooseDate(text, defaultYear = 2027) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const iso = normalizeIsoDate(raw);
  if (iso) return iso;

  let m = raw.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) {
    return normalizeIsoDate(
      m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0"),
    );
  }

  m = raw.match(/\b(\d{1,2})\s+([A-Za-z]{3,9})\b/);
  if (m && MONTH_PARSE[m[2].toLowerCase()]) {
    const month = MONTH_PARSE[m[2].toLowerCase()];
    return normalizeIsoDate(
      defaultYear + "-" + String(month).padStart(2, "0") + "-" + String(m[1]).padStart(2, "0"),
    );
  }

  m = raw.match(/\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (m && MONTH_PARSE[m[1].toLowerCase()]) {
    const month = MONTH_PARSE[m[1].toLowerCase()];
    return normalizeIsoDate(
      defaultYear + "-" + String(month).padStart(2, "0") + "-" + String(m[2]).padStart(2, "0"),
    );
  }

  return null;
}

export function parseTimeToMinutes(hhmm) {
  const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function minutesToTime(mins) {
  const m = ((mins % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return String(h).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
}

export function hourOptions(from = HOUR_START, to = HOUR_END) {
  const out = [];
  for (let h = from; h <= to; h++) out.push(minutesToTime(h * 60));
  return out;
}

/** Timeline hour bounds that include early/late travel blocks on a day. */
export function timelineHourBounds(entries, fallbackStart = HOUR_START, fallbackEnd = HOUR_END) {
  let start = fallbackStart;
  let end = fallbackEnd;
  for (const e of entries || []) {
    const startMin = parseTimeToMinutes(e.start);
    if (startMin == null) continue;
    const dur = Number(e.durationMin) || DEFAULT_DURATION_MIN;
    const endMin = startMin + Math.max(30, dur);
    start = Math.min(start, Math.floor(startMin / 60));
    end = Math.max(end, Math.max(Math.ceil(endMin / 60) - 1, Math.floor(startMin / 60)));
  }
  return {
    start: Math.max(0, Math.min(23, start)),
    end: Math.max(0, Math.min(23, end)),
  };
}

export function durationOptions() {
  return [
    { value: 30, label: "30 min" },
    { value: 60, label: "1 hour" },
    { value: 90, label: "1.5 hours" },
    { value: 120, label: "2 hours" },
    { value: 180, label: "3 hours" },
    { value: 240, label: "4 hours" },
  ];
}

export function dayMeta(iso) {
  const d = new Date(iso + "T12:00:00Z");
  const dow = DOW[d.getUTCDay()];
  return {
    iso,
    dow,
    letter: dow ? dow.charAt(0) : "",
    day: Number(String(iso).slice(8, 10)),
    month: MONTH_SHORT[Number(String(iso).slice(5, 7)) - 1] || "",
    label: DOW[d.getUTCDay()] + " " + Number(String(iso).slice(8, 10)) + " " + (MONTH_SHORT[Number(String(iso).slice(5, 7)) - 1] || ""),
    shortBadge: DOW[d.getUTCDay()] + " " + Number(String(iso).slice(8, 10)),
  };
}

export function dayRole(iso, coreArrive, coreDepart) {
  const date = normalizeIsoDate(iso);
  if (!date || !coreArrive || !coreDepart) return "core";
  if (date < coreArrive) return "pre";
  if (date > coreDepart) return "post";
  return "core";
}

export function weddingEntries() {
  return (WEDDING_EVENTS || []).map(ev => {
    const startMin = parseTimeToMinutes(ev.start) ?? 12 * 60;
    let durationMin = DEFAULT_DURATION_MIN;
    if (ev.end) {
      const endMin = parseTimeToMinutes(ev.end);
      if (endMin != null && endMin > startMin) durationMin = endMin - startMin;
    } else if (ev.id === "ev-wedding") {
      durationMin = 300;
    } else if (ev.id === "ev-previa" || ev.id === "ev-shabbat") {
      durationMin = 150;
    }
    return {
      id: ev.id,
      date: ev.date,
      start: ev.start || "12:00",
      durationMin,
      title: ev.title,
      place: ev.place || "",
      notes: ev.note || "",
      category: "wedding",
      sourceId: null,
      locked: true,
    };
  });
}

export function mergeEntries(userEntries, systemExtras = []) {
  const wed = weddingEntries();
  const user = (userEntries || []).filter(e => e && !e.locked && !String(e.id).startsWith("ev-") && !String(e.id).startsWith("sys-"));
  const sys = (systemExtras || []).filter(e => e && e.id && e.date && e.start && e.title);
  return [...wed, ...sys, ...user].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (parseTimeToMinutes(a.start) ?? 0) - (parseTimeToMinutes(b.start) ?? 0);
  });
}

export function entriesForDate(userEntries, date, systemExtras = []) {
  return mergeEntries(userEntries, systemExtras).filter(e => e.date === date);
}

export function findEntryBySource(userEntries, sourceId, systemExtras = []) {
  if (!sourceId) return null;
  return mergeEntries(userEntries, systemExtras).find(e => e.sourceId === sourceId) || null;
}

export function findEntryById(userEntries, id, systemExtras = []) {
  return mergeEntries(userEntries, systemExtras).find(e => e.id === id) || null;
}

/** User entries already proposed for an exact day + start time (competing options). */
export function entriesAtSlot(userEntries, date, start) {
  const d = normalizeIsoDate(date);
  const t = String(start || "");
  if (!d || !t) return [];
  return (userEntries || []).filter(e =>
    e && !e.locked && e.date === d && e.start === t && !String(e.id || "").startsWith("ev-") && !String(e.id || "").startsWith("sys-")
  );
}

/** Same catalog item already sitting in this exact day + time slot. */
export function findSlotDuplicate(userEntries, { sourceId, date, start, title }) {
  const at = entriesAtSlot(userEntries, date, start);
  if (sourceId) return at.find(e => e.sourceId === sourceId) || null;
  const name = String(title || "").trim().toLowerCase();
  if (!name) return null;
  return at.find(e => String(e.title || "").trim().toLowerCase() === name) || null;
}

export function catalogItems(customActivities = []) {
  const acts = [
    ...(EXPLORE_ACTIVITIES || []).map(a => ({
      id: a.id,
      name: a.name,
      area: a.area || "",
      tag: a.tag || "Activity",
      note: a.note || "",
      kind: "activity",
      couple: !!a.couple,
    })),
    ...(customActivities || []).map(a => ({
      id: a.id,
      name: a.name,
      area: a.area || "",
      tag: a.tag || a.category || "Activity",
      note: a.note || "",
      kind: "activity",
      couple: false,
      custom: true,
      fromGuide: !!a.fromGuide,
      guideBadge: a.guideBadge || "",
    })),
  ];
  const food = (RECOMMENDATIONS || [])
    .filter(r => r.kind === "eat" || r.kind === "drink" || r.kind === "coffee" || r.kind === "bar")
    .map(r => ({
      id: r.id,
      name: r.name,
      area: r.area || "",
      tag: r.tag || r.kind,
      note: r.note || "",
      kind: "food",
      couple: !!r.couple,
      fromGuide: !!r.fromGuide,
      guideBadge: r.guideBadge || "",
      curators: r.curators || [],
    }));
  return { activities: acts, food, all: [...acts, ...food] };
}

export function resolveCatalogItem(sourceId, customActivities = []) {
  if (!sourceId) return null;
  return catalogItems(customActivities).all.find(i => i.id === sourceId) || null;
}

export function visibleTripDays(arrive, depart, all) {
  return TRIP_DAYS.filter(d => all || (d.date >= arrive && d.date <= depart));
}

/**
 * Build the adaptive visible day list from the core window, travel anchors,
 * scheduled entries, and user/Travis extra pre/post dates.
 */
export function computeAdaptiveDays({
  coreArrive,
  coreDepart,
  all = false,
  anchorDates = [],
  entryDates = [],
  extraDates = [],
}) {
  const coreDates = all
    ? (TRIP_DAYS || []).map(d => d.date)
    : eachIsoInclusive(coreArrive, coreDepart);

  const merged = uniqueSortedIsos([
    ...coreDates,
    ...(anchorDates || []),
    ...(entryDates || []),
    ...(extraDates || []),
  ].map(normalizeIsoDate).filter(Boolean));

  if (!merged.length) {
    return (TRIP_DAYS || []).map(d => ({ date: d.date, label: d.label, role: "core" }));
  }

  return merged.map(date => ({
    date,
    label: dayMeta(date).label,
    role: dayRole(date, coreArrive, coreDepart),
  }));
}

export function defaultScheduleSlot(days, preferHour = "14:00") {
  const open = days.find(d => d.date === "2027-05-29") || days.find(d => d.date === "2027-05-28") || days[Math.floor(days.length / 2)] || days[0];
  return {
    date: open?.date || (TRIP_DAYS[0]?.date || "2027-05-29"),
    start: preferHour,
  };
}

export function nextId(prefix) {
  return prefix + "-" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}

export function endTimeFor(entry) {
  const start = parseTimeToMinutes(entry.start) ?? 0;
  const dur = Number(entry.durationMin) || DEFAULT_DURATION_MIN;
  return minutesToTime(start + dur);
}

export function timeRangeLabel(entry) {
  const end = endTimeFor(entry);
  if (entry.end) return entry.start + "–" + entry.end;
  if ((Number(entry.durationMin) || DEFAULT_DURATION_MIN) >= 60) return entry.start + "–" + end;
  return entry.start;
}

export function scheduleBadgeLabel(entry) {
  if (!entry) return "";
  const meta = dayMeta(entry.date);
  return meta.shortBadge + " · " + entry.start;
}

/** Occupied hour starts for an entry (for timeline placement). */
export function entryHourSpan(entry) {
  const startMin = parseTimeToMinutes(entry.start) ?? HOUR_START * 60;
  const dur = Number(entry.durationMin) || DEFAULT_DURATION_MIN;
  const endMin = startMin + Math.max(30, dur);
  const startHour = Math.floor(startMin / 60);
  const endHour = Math.max(startHour + 1, Math.ceil(endMin / 60));
  return { startHour, endHour, startMin, endMin };
}

export function isHourCovered(entry, hour) {
  const { startHour, endHour } = entryHourSpan(entry);
  return hour >= startHour && hour < endHour;
}

export function entryStartsInHour(entry, hour) {
  const startMin = parseTimeToMinutes(entry.start) ?? 0;
  return Math.floor(startMin / 60) === hour;
}

export function parseDurationToMinutes(label, fallback = DEFAULT_DURATION_MIN) {
  const s = String(label || "");
  const h = s.match(/(\d+)\s*h/i);
  const m = s.match(/(\d+)\s*m/i);
  const hours = h ? Number(h[1]) : 0;
  const mins = m ? Number(m[1]) : 0;
  const total = hours * 60 + mins;
  return total > 0 ? total : fallback;
}

export function normalizeClockLabel(value, fallback = "10:00") {
  const raw = String(value || "").trim();
  const m = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      return String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0");
    }
  }
  if (/morning/i.test(raw)) return "09:00";
  if (/midday|noon/i.test(raw)) return "12:00";
  if (/afternoon/i.test(raw)) return "14:00";
  if (/daytime/i.test(raw)) return "11:00";
  if (/evening/i.test(raw)) return "19:00";
  if (/night/i.test(raw)) return "21:00";
  return fallback;
}
