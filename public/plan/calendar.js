/**
 * Interactive trip calendar — day-by-day overview, hourly schedule,
 * and Activity ↔ Calendar two-way sync helpers for /plan.
 */
import { WEDDING_EVENTS, TRIP_DAYS, EXPLORE_ACTIVITIES, RECOMMENDATIONS } from "/plan/data.js";

export const CAL_STORAGE_KEY = "travis_calendar_v1";
export const HOUR_START = 8;
export const HOUR_END = 23;
export const DEFAULT_DURATION_MIN = 60;

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function emptyCalendarStore() {
  return { version: 1, entries: [], customActivities: [] };
}

export function loadCalendarStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(CAL_STORAGE_KEY) || "null");
    if (!raw || typeof raw !== "object") return emptyCalendarStore();
    return {
      version: 1,
      entries: Array.isArray(raw.entries) ? raw.entries.filter(validEntry).slice(0, 200) : [],
      customActivities: Array.isArray(raw.customActivities)
        ? raw.customActivities.filter(a => a && a.id && a.name).slice(0, 100)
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
      }),
    );
  } catch {
    /* storage full */
  }
}

function validEntry(e) {
  return e && typeof e === "object" && e.id && e.date && e.start && e.title;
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
  return {
    iso,
    dow: DOW[d.getUTCDay()],
    day: Number(String(iso).slice(8, 10)),
    month: MONTH_SHORT[Number(String(iso).slice(5, 7)) - 1] || "",
    label: DOW[d.getUTCDay()] + " " + Number(String(iso).slice(8, 10)) + " " + (MONTH_SHORT[Number(String(iso).slice(5, 7)) - 1] || ""),
    shortBadge: DOW[d.getUTCDay()] + " " + Number(String(iso).slice(8, 10)),
  };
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

export function mergeEntries(userEntries) {
  const wed = weddingEntries();
  const user = (userEntries || []).filter(e => e && !e.locked && !String(e.id).startsWith("ev-"));
  return [...wed, ...user].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (parseTimeToMinutes(a.start) ?? 0) - (parseTimeToMinutes(b.start) ?? 0);
  });
}

export function entriesForDate(userEntries, date) {
  return mergeEntries(userEntries).filter(e => e.date === date);
}

export function findEntryBySource(userEntries, sourceId) {
  if (!sourceId) return null;
  return mergeEntries(userEntries).find(e => e.sourceId === sourceId) || null;
}

export function findEntryById(userEntries, id) {
  return mergeEntries(userEntries).find(e => e.id === id) || null;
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
