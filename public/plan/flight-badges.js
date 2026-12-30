// Shared by the Explore renderer and the server payload.
/** @typedef {Record<string, any>} Obj */

const competitive = new Set(["Best", "Cheapest", "Fastest", "Refundable", "Free Cancel"]);

/** @param {any} v @returns {Obj} */
function obj(v) {
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

/** @param {any} v */
function num(v) {
  if (v == null || v === "") return Number.POSITIVE_INFINITY;
  const n = Number(v);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/** @param {any} value */
export function flightDurationMinutes(value) {
  if (typeof value !== "string" || !value) return Number.POSITIVE_INFINITY;
  const v = value.trim().replace(/^~/, "");
  if (/^P/i.test(v)) {
    return v.split("+").reduce((sum, part) => {
      const m = part.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i);
      return m ? sum + Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0) : Number.POSITIVE_INFINITY;
    }, 0);
  }
  const m = v.match(/^(?:(\d+)\s*d\s*)?(?:(\d+)\s*h\s*)?(?:(\d+)\s*m)?$/i);
  return m && (m[1] || m[2] || m[3])
    ? Number(m[1] || 0) * 1440 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
    : Number.POSITIVE_INFINITY;
}

/** @param {any} condition */
export function isPenaltyFreeRefund(condition) {
  const c = obj(condition);
  if (c.allowed !== true) return false;
  // Duffel reports no penalty as null.
  const p = c.penaltyAmount ?? c.penalty_amount;
  if (p == null || p === "") return true;
  return (typeof p === "number" || typeof p === "string") && Number.isFinite(Number(p)) && Number(p) === 0;
}

/**
 * @template T
 * @param {T[]} rows
 * @param {...((row: T) => number)} scores
 * @returns {T | undefined}
 */
function pick(rows, ...scores) {
  let best;
  let found = false;
  for (const row of rows) {
    if (!found) { best = row; found = true; continue; }
    for (const score of scores) {
      const a = score(row), b = score(/** @type {T} */ (best));
      if (a === b) continue;
      if (a < b) best = row;
      break;
    }
  }
  return best;
}

/** @param {Obj} f */
export function flightBadgeLeg(f) {
  const leg = obj(f.flightLeg);
  if (Object.keys(leg).length) return "leg:" + String(leg.index ?? (String(leg.origin || "") + "-" + String(leg.destination || "")));
  return f.oneTicket ? "one-ticket" : "trip";
}

/**
 * Normalize an Explore flight card. The server supplies badgeFacts with exact
 * offer values; cached or older cards fall back to the displayed fields.
 * @param {Obj} f
 */
function facts(f) {
  const saved = obj(f.badgeFacts);
  let price = num(saved.price);
  let currency = String(saved.currency || f.currency || "").toUpperCase();
  if (!Number.isFinite(price)) {
    price = num(f.groupAmount ?? f.groupUsd ?? f.ppAmount ?? f.ppUsd);
    currency = String(f.currency || "").toUpperCase();
  }
  // Compare what the card displays: the per-person fare, when available.
  let perPerson = num(saved.perPerson);
  if (!Number.isFinite(perPerson)) perPerson = num(f.ppAmount);
  if (!Number.isFinite(perPerson) && !f.currency) perPerson = num(f.ppUsd);

  let time = num(saved.duration);
  if (!Number.isFinite(time) && Array.isArray(f.legs) && f.legs.length) {
    time = f.legs.reduce((/** @type {number} */ s, /** @type {any} */ l) => s + flightDurationMinutes(l?.dur), 0);
  }
  if (!Number.isFinite(time)) time = flightDurationMinutes(f.outDur) + (f.retDur ? flightDurationMinutes(f.retDur) : 0);
  const rank = num(typeof f.aiRank === "number" ? f.aiRank : saved.aiRank);
  const buckets = Array.isArray(f.buckets) ? f.buckets : [];
  const curated = typeof saved.curated === "boolean" ? saved.curated : buckets.includes("best_overall");
  const test = saved.test === true || f.isTestInventory === true || f.showTestBadge === true ||
    (f.code === "ZZ" && f.statusLabel === "Live fare") || f.airline === "Duffel Airways";
  let refundable;
  if (typeof saved.refundable === "boolean") refundable = saved.refundable;
  else if (f.refundBeforeDeparture && typeof f.refundBeforeDeparture === "object") refundable = isPenaltyFreeRefund(f.refundBeforeDeparture);
  else refundable = f.freeCancel === true;
  return { price, perPerson, currency, time, rank, curated, test, refundable };
}

/**
 * Assign tags once over the complete set, separately for each leg and date option.
 * @param {Obj[]} flights
 * @param {{includeTestInventory?: boolean, dateKey?: (f: Obj) => string, rates?: Record<string, number>}} [options]
 * @returns {Map<Obj, string[]>}
 */
export function computeFlightBadges(flights, options = {}) {
  /** @type {Map<string, Obj[]>} */
  const groups = new Map();
  /** @type {Map<Obj, string[]>} */
  const result = new Map();
  const visible = new Set(flights.filter(Boolean));
  const includeTests = options.includeTestInventory !== false;
  for (const f of visible) {
    const fact = facts(f);
    if (fact.test && !includeTests) {
      result.set(f, []);
      continue;
    }
    let date;
    if (options.dateKey) date = options.dateKey(f);
    else if (f.datePair?.depart && f.datePair?.return) date = f.datePair.depart + "/" + f.datePair.return;
    else {
      const key = String(f.dateKey || "");
      date = key === "" || key === "anchor" || key === "d0" ? "d0" : key;
    }
    const groupKey = JSON.stringify([flightBadgeLeg(f), date]);
    const group = groups.get(groupKey);
    if (group) group.push(f);
    else groups.set(groupKey, [f]);
  }

  for (const group of groups.values()) {
    const initial = group.map(f => ({ f, ...facts(f) }));
    const usePerPerson = initial.every(r => Number.isFinite(r.perPerson) && r.perPerson > 0);
    const rows = initial.map(r => {
      let amount = usePerPerson ? r.perPerson : r.price;
      if (!Number.isFinite(amount)) amount = r.perPerson;
      const mixed = new Set(initial.map(x => x.currency)).size > 1;
      const rate = r.currency && options.rates ? options.rates[r.currency] : undefined;
      if (mixed && rate) amount = amount / rate;
      return { ...r, amount: amount > 0 ? amount : Number.POSITIVE_INFINITY };
    });
    /** @typedef {typeof rows[number]} Row */
    /** @param {Row} r */
    const price = r => r.amount;
    /** @param {Row} r */
    const time = r => r.time;
    const ai = rows.filter(r => Number.isFinite(r.rank));
    const curated = rows.filter(r => r.curated);
    const best = ai.length ? pick(ai, r => r.rank) : curated.length ? pick(curated, r => r.curated ? 0 : 1) : undefined;
    const cheapest = pick(rows.filter(r => Number.isFinite(r.amount)), price, time);
    const fastest = pick(rows.filter(r => Number.isFinite(r.time)), time, price);
    for (const r of rows) {
      const old = Array.isArray(r.f.rankBadges) ? r.f.rankBadges : [];
      const badges = old.filter((/** @type {string} */ b) => !competitive.has(b));
      if (r === best) badges.push("Best");
      if (r === cheapest) badges.push("Cheapest");
      if (r === fastest) badges.push("Fastest");
      if (r.refundable) badges.push("Free Cancel");
      result.set(r.f, [...new Set(badges)]);
    }
  }
  return result;
}

/** 
 * @param {Obj} item
 * @returns {Obj}
 */
export function flightBadgeFacts(item) {
  const meta = obj(item.metadata);
  const ui = obj(meta.ui);
  const offer = obj(meta.offer);
  let price = num(offer.totalAmount);
  let currency = String(offer.totalCurrency || ui.currency || item.currency || "").toUpperCase();
  if (!Number.isFinite(price) && item.priceMinor != null) {
    price = num(item.priceMinor) / 100;
    currency = String(item.currency || ui.currency || "").toUpperCase();
  }
  if (!Number.isFinite(price)) {
    price = num(ui.groupAmount ?? ui.groupUsd ?? ui.ppAmount ?? ui.ppUsd);
    currency = String(ui.currency || item.currency || "").toUpperCase();
  }
  let time = Array.isArray(offer.slices) && offer.slices.length
    ? offer.slices.reduce((/** @type {number} */ s, /** @type {any} */ sl) => s + flightDurationMinutes(sl?.duration), 0)
    : Number.POSITIVE_INFINITY;
  if (!Number.isFinite(time) && Array.isArray(ui.legs) && ui.legs.length) {
    time = ui.legs.reduce((/** @type {number} */ s, /** @type {any} */ l) => s + flightDurationMinutes(l?.dur), 0);
  }
  if (!Number.isFinite(time)) time = flightDurationMinutes(ui.outDur) + (ui.retDur ? flightDurationMinutes(ui.retDur) : 0);
  if (!Number.isFinite(time)) time = flightDurationMinutes(offer.duration);

  const conditions = obj(offer.conditions);
  /** @type {boolean} */
  let refundable;
  if (conditions.refundBeforeDeparture && typeof conditions.refundBeforeDeparture === "object") {
    refundable = isPenaltyFreeRefund(conditions.refundBeforeDeparture);
  } else if (item.cancellationPolicy && typeof obj(item.cancellationPolicy).allowed === "boolean") {
    refundable = isPenaltyFreeRefund(item.cancellationPolicy);
  } else if ("refundBeforeDeparture" in conditions) {
    refundable = false;
  } else {
    refundable = ui.freeCancel === true;
  }
  const ranks = [ui.aiRank, meta.aiRank, offer.aiRank];
  const rank = ranks.find(r => typeof r === "number" && Number.isFinite(r));
  const test = ui.isTestInventory === true || offer.isTestInventory === true ||
    (item.provider === "duffel" && (ui.code === "ZZ" || obj(offer.airline).iataCode === "ZZ")) ||
    ui.airline === "Duffel Airways";
  const buckets = Array.isArray(meta.buckets) ? meta.buckets : Array.isArray(ui.buckets) ? ui.buckets : null;
  const old = Array.isArray(ui.rankBadges) ? ui.rankBadges : [];
  const curated = buckets ? buckets.includes("best_overall") : old.includes("Best");
  let perPerson = num(ui.ppAmount ?? ui.ppUsd);
  const uiCurrency = String(ui.currency || item.currency || currency).toUpperCase();
  if (uiCurrency !== currency) {
    // Use totals when the displayed fields describe a different currency.
    perPerson = Number.POSITIVE_INFINITY;
  }
  /** @param {number} n */
  const finite = n => Number.isFinite(n) ? n : null;
  return {
    price: finite(price),
    perPerson: finite(perPerson),
    currency,
    duration: finite(time),
    aiRank: typeof rank === "number" ? rank : null,
    curated,
    test,
    refundable,
  };
}
