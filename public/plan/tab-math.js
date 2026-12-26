/**
 * Tab money math — integer minor units (cents) only.
 * No FX round-trips inside split allocation. Used by /plan/app.js and
 * scripts/verify-tab-math.mjs so browser + Node share one source of truth.
 */

/** Parse a major-unit amount (string or number) into exact integer cents. */
export function majorToMinor(major) {
  if (major == null || major === "") return 0;
  const raw = String(major).trim().replace(/,/g, "");
  if (!raw) return 0;
  const neg = raw.startsWith("-");
  const unsigned = neg ? raw.slice(1) : raw;
  const m = /^(\d*)(?:\.(\d*))?$/.exec(unsigned);
  if (!m) {
    const n = Number(major);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100);
  }
  const whole = m[1] || "0";
  const frac = ((m[2] || "") + "00").slice(0, 2);
  const cents = Number(whole) * 100 + Number(frac);
  return neg ? -cents : cents;
}

/** Integer cents → major units (number with at most 2 decimals). */
export function minorToMajor(minor) {
  return (Number(minor) || 0) / 100;
}

/**
 * Hamilton / largest-remainder allocation.
 * Each row gets floor(total * weight / sumW); leftover pennies go +1 to the
 * rows with the largest fractional remainders. Ties break by lower index
 * (deterministic, stable across runs).
 *
 * @param {number} totalCents integer ≥ 0
 * @param {{ id: string, weight: number }[]} items
 * @returns {{ id: string, amountMinor: number }[]}
 */
export function allocateByWeights(totalCents, items) {
  const total = Math.trunc(Number(totalCents) || 0);
  const rows = (items || []).map((it, index) => ({
    id: it.id,
    weight: Math.max(0, Number(it.weight) || 0),
    index,
  }));
  if (!rows.length) return [];
  if (total <= 0) return rows.map(r => ({ id: r.id, amountMinor: 0 }));

  let sumW = 0;
  for (const r of rows) sumW += r.weight;
  if (!(sumW > 0)) {
    // Zero weights → equal 1-weight split so the total is still conserved.
    for (const r of rows) r.weight = 1;
    sumW = rows.length;
  }

  const parts = rows.map(r => {
    const exact = (total * r.weight) / sumW;
    const floor = Math.floor(exact);
    return { id: r.id, index: r.index, floor, frac: exact - floor };
  });

  let allocated = 0;
  for (const p of parts) allocated += p.floor;
  let rem = total - allocated;

  const order = parts
    .map((p, i) => ({ i, frac: p.frac, index: p.index }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);

  const out = parts.map(p => p.floor);
  for (let k = 0; k < rem; k++) out[order[k % order.length].i] += 1;

  return rows.map((r, i) => ({ id: r.id, amountMinor: out[i] }));
}

/**
 * Compute per-person shares in the expense's own minor units.
 * @param {object} e expense-like
 * @param {(id: string) => number} [peopleWeightOf] equal-mode couple weights
 */
export function computeExpenseShares(e, peopleWeightOf) {
  const mode = e?.splitMode || "equal";
  const ids = (e?.splitIds || []).filter(Boolean);
  const total = Math.trunc(Number(e?.amountMinor) || 0);
  if (!ids.length || total <= 0) return [];

  if (mode === "exact" && e.exactMinors) {
    return ids.map(id => ({
      id,
      amountMinor: Math.trunc(Number(e.exactMinors[id]) || 0),
    }));
  }

  if (mode === "shares") {
    const weights = ids.map(id => ({
      id,
      weight: Math.max(0, Number(e.shareWeights?.[id]) || 0),
    }));
    return allocateByWeights(total, weights);
  }

  if (mode === "percent") {
    const weights = ids.map(id => ({
      id,
      weight: Math.max(0, Number(e.percents?.[id]) || 0),
    }));
    return allocateByWeights(total, weights);
  }

  // equal — couple / headcount weighted when a peopleWeightOf is provided
  const weights = ids.map(id => {
    const w = typeof peopleWeightOf === "function"
      ? peopleWeightOf(id)
      : 1;
    return { id, weight: Math.max(1, Number(w) || 1) };
  });
  return allocateByWeights(total, weights);
}

/**
 * Convert integer minor units between currencies using USD-pivot rates
 * (catalog: units of currency per 1 USD). Single-amount rounding only —
 * never use this inside a per-row split loop.
 */
export function convertMinor(amountMinor, fromCurrency, toCurrency, rates) {
  const amt = Math.trunc(Number(amountMinor) || 0);
  const from = String(fromCurrency || "USD").toUpperCase();
  const to = String(toCurrency || "USD").toUpperCase();
  if (from === to) return amt;
  const fromRate = Number(rates?.[from]?.rate ?? rates?.[from]) || 1;
  const toRate = Number(rates?.[to]?.rate ?? rates?.[to]) || 1;
  // major_from / fromRate = USD; * toRate = major_to; * 100 = minor_to
  const usdMajor = (amt / 100) / (fromRate || 1);
  return Math.round(usdMajor * (toRate || 1) * 100);
}

/**
 * Convert a full set of native-currency shares into a base currency while
 * conserving the converted total (Hamilton on native share weights).
 * Guarantees sum(out) === convertMinor(nativeTotal, …).
 */
export function convertSharesToBase(nativeShares, nativeTotal, fromCurrency, toCurrency, rates) {
  const baseTotal = convertMinor(nativeTotal, fromCurrency, toCurrency, rates);
  const weights = (nativeShares || []).map(s => ({
    id: s.id,
    weight: Math.max(0, Math.trunc(Number(s.amountMinor) || 0)),
  }));
  if (!weights.length) return { baseTotal, shares: [] };
  // If native shares were all zero but total isn't, fall back to equal.
  const sumW = weights.reduce((s, w) => s + w.weight, 0);
  if (sumW <= 0 && baseTotal > 0) {
    for (const w of weights) w.weight = 1;
  }
  return { baseTotal, shares: allocateByWeights(baseTotal, weights) };
}

/**
 * Greedy debt simplification. Balances are integer minors in one currency.
 * Transfers always exhaust each debtor's exact debt and each creditor's
 * exact credit (within the same integer space).
 *
 * @param {Record<string, number>} bal
 * @param {number} [eps=0] ignore |bal| <= eps (use 0 for exact cents)
 */
export function simplifyDebts(bal, eps = 0) {
  const creditors = [];
  const debtors = [];
  for (const [id, vRaw] of Object.entries(bal || {})) {
    const v = Math.trunc(Number(vRaw) || 0);
    if (v > eps) creditors.push({ id, amt: v });
    else if (v < -eps) debtors.push({ id, amt: -v });
  }
  creditors.sort((a, b) => b.amt - a.amt || a.id.localeCompare(b.id));
  debtors.sort((a, b) => b.amt - a.amt || a.id.localeCompare(b.id));
  const out = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > eps) {
      out.push({ from: debtors[i].id, to: creditors[j].id, amountMinor: pay });
      debtors[i].amt -= pay;
      creditors[j].amt -= pay;
    }
    if (debtors[i].amt <= eps) i++;
    if (creditors[j].amt <= eps) j++;
  }
  return out;
}

/** True iff every member net sums to exactly 0. */
export function balancesNetZero(bal) {
  let sum = 0;
  for (const v of Object.values(bal || {})) sum += Math.trunc(Number(v) || 0);
  return sum === 0;
}

/**
 * Apply one expense into a running base-currency balance map.
 * Uses balanced FX conversion so the expense never injects a penny.
 */
export function applyExpenseToBalances(bal, expense, rates, baseCurrency, peopleWeightOf) {
  const currency = expense?.currency || expense?.entryCurrency || baseCurrency || "EUR";
  const nativeTotal = Math.trunc(Number(expense?.amountMinor) || 0);
  if (nativeTotal <= 0) return bal;

  const nativeShares = computeExpenseShares(expense, peopleWeightOf);
  // Always distribute the full converted total by native share weights so
  // sum(debits) === payer credit (net-zero). Exact rows that don't sum to the
  // total are rejected at save time; if any slip through, relative weights
  // still conserve the penny.
  const { baseTotal, shares } = convertSharesToBase(
    nativeShares,
    nativeTotal,
    currency,
    baseCurrency,
    rates,
  );

  const payer = expense.payerId;
  if (payer != null && bal[payer] != null) bal[payer] += baseTotal;
  for (const s of shares) {
    if (bal[s.id] != null) bal[s.id] -= s.amountMinor;
  }
  return bal;
}

/**
 * Build member balances in baseCurrency from a list of expenses.
 * Declined travelers may remain in `memberIds` with historical rows; they
 * simply do not appear on new splits when the UI excludes them.
 */
export function computeBalances(expenses, memberIds, rates, baseCurrency = "EUR", peopleWeightOf) {
  const bal = {};
  for (const id of memberIds || []) bal[id] = 0;
  for (const e of expenses || []) {
    applyExpenseToBalances(bal, e, rates, baseCurrency, peopleWeightOf);
  }
  return bal;
}

/** Apply settlement transfers into balances (mark settled → zero nets). */
export function applySettlements(bal, transfers) {
  const next = { ...bal };
  for (const t of transfers || []) {
    const amt = Math.trunc(Number(t.amountMinor) || 0);
    if (!amt) continue;
    if (next[t.from] != null) next[t.from] += amt;
    if (next[t.to] != null) next[t.to] -= amt;
  }
  return next;
}
