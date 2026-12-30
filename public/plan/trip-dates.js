const DAY = 86400000;
export const shiftDay = (iso, n) => new Date(Date.parse(String(iso).slice(0, 10) + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
const valid = n => typeof n === "number" && Number.isFinite(n) && n > 0;

/** Selecting dates only changes local viewing state. */
export function selectDateView(view, key, windows) {
  if (key !== "all" && !windows.some(w => w.key === key)) return false;
  view.dates = key;
  return true;
}

export function stayMatchesDateView(stay, window, anchor) {
  if (!window || window.key === "all") return true;
  if (!stay) return false;
  if (stay.datePair?.depart && stay.datePair?.return) {
    return stay.datePair.depart === window.arrive && stay.datePair.return === window.depart;
  }
  const city = stay.cityStop;
  if (city && anchor) {
    const offset = dayDiff(anchor.arrive, window.arrive);
    if (stay.dateKey) {
      if (stay.dateKey === window.key) return true;
      if (stay.dateKey === "anchor" || stay.dateKey === "d0") return window.key === "d0";
      if (String(stay.dateKey).startsWith("alt-")) {
        const value = String(stay.dateKey).slice(4);
        return value === window.arrive || value === shiftDay(city.checkIn, 0) && value === shiftDay(window.arrive, dayDiff(anchor.arrive, city.checkIn));
      }
    }
    if (city.index === 0 || !anchor.cities) {
      const base = Array.isArray(anchor.cities) ? anchor.cities.find(c => c.index === city.index) : null;
      if (base) return city.checkIn === shiftDay(base.checkIn, offset);
    }
    if (Array.isArray(anchor.cities)) {
      const base = anchor.cities.find(c => c.index === city.index);
      if (base) return city.checkIn === shiftDay(base.checkIn, offset);
    }
    return window.key === "d0";
  }
  const start = stay.checkIn ? String(stay.checkIn).slice(0, 10) : null;
  const end = stay.checkOut ? String(stay.checkOut).slice(0, 10) : null;
  if (start && end) return start === window.arrive && end === window.depart;
  if (stay.dateKey) return stay.dateKey === window.key || (stay.dateKey === "anchor" && window.key === "d0");
  return window.key === "d0";
}

/**
 * @param {string} iso
 * @param {{today: string, floor?: string | null, window?: {start: string, end: string} | null, anchor?: {depart: string, return: string} | null, events?: {date: string, title: string}[], prices?: Record<string, number | null>, min?: number | null, max?: number | null}} [options]
 */
export function calendarDayState(iso, { today, floor, window, anchor, events = [], prices = {}, min = null, max = null } = { today: "" }) {
  const disabled = iso < today || Boolean(floor && iso < floor);
  const price = valid(prices[iso]) ? prices[iso] : null;
  let heat = null;
  let mix = 0;
  if (price != null && valid(min) && valid(max)) {
    mix = max === min ? 0 : (price - min) / (max - min);
    heat = mix <= 0.5 ? "cheap" : "warm";
  }
  return {
    disabled,
    price,
    heat,
    mix,
    inWindow: Boolean(window && iso >= window.start && iso <= window.end),
    anchor: Boolean(anchor && (iso === anchor.depart || iso === anchor.return)),
    events: events.filter(e => e.date === iso).map(e => e.title),
  };
}

export function perPersonDateComparisons(windows, values, travelers) {
  const people = Number(travelers);
  const result = new Map();
  if (!Number.isFinite(people) || people < 1) return result;
  const base = values.get("d0");
  if (!base) return result;
  const basis = ["trip", "flight", "stay"].find(k =>
    valid(base[k]) && [...values].some(([key, v]) => key !== "d0" && key !== "all" && valid(v[k]))
  ) || ["trip", "flight", "stay"].find(k => valid(base[k]));
  if (!basis) return result;
  const rows = windows.flatMap(w => {
    const value = values.get(w.key)?.[basis];
    return w.key !== "all" && valid(value) ? [{ key: w.key, value }] : [];
  });
  if (!rows.length) return result;
  const cheapest = Math.min(...rows.map(r => r.value));
  for (const r of rows) {
    result.set(r.key, {
      basis,
      total: r.value,
      perPerson: r.value / people,
      delta: Math.round((r.value - base[basis]) / people),
      cheapest: rows.length > 1 && r.value === cheapest && rows.some(x => x.value > cheapest),
    });
  }
  return result;
}
