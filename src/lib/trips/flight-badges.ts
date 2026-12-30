import { FALLBACK_RATES } from "@/lib/fx-currencies";
import { computeFlightBadges, flightBadgeFacts } from "../../../public/plan/flight-badges.js";

export { flightBadgeFacts };

type Obj = Record<string, any>;
type Item = {
  category: string;
  provider?: string | null;
  priceMinor?: number | null;
  currency?: string | null;
  cancellationPolicy?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
};
type TripDates = {
  startDate?: string | null;
  endDate?: string | null;
  metadata?: Record<string, unknown> | null;
};
type Options = {
  includeTestInventory?: boolean;
  trip?: TripDates;
};

function obj(v: unknown): Obj {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
}

function shift(iso: string, days: number): string {
  const t = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(t)) return iso;
  return new Date(t + days * 86400000).toISOString().slice(0, 10);
}

export function showTestFlightInventory(): boolean {
  return process.env.NODE_ENV !== "production";
}

/** Normalize aliases such as "anchor", "d0" and a saved date pair to the same date option. */
function dateResolver(trip?: TripDates) {
  const meta = obj(trip?.metadata);
  const plan = obj(meta.plan);
  const dates = obj(plan.dates);
  const system = obj(dates.system || meta.tripDateState);
  const pairs = new Map<string, string>();
  const anchorDepart = trip?.startDate || dates.anchorDepart;
  const anchorReturn = trip?.endDate || dates.anchorReturn;
  const anchor = anchorDepart && anchorReturn ? `${anchorDepart}/${anchorReturn}` : null;
  const add = (d: unknown) => {
    const row = obj(d);
    if (!row.depart || !row.return) return;
    const pair = `${row.depart}/${row.return}`;
    const key = row.id || row.datePairId;
    if (key && !pairs.has(String(key))) pairs.set(String(key), pair);
  };
  if (anchor) {
    pairs.set("d0", anchor);
    pairs.set("anchor", anchor);
  }
  for (const list of [dates.matrix, system.candidates, system.customPicks, meta.dateMatrix]) {
    if (Array.isArray(list)) list.forEach(add);
  }
  return (item: Item): string => {
    const m = obj(item.metadata);
    const ui = obj(m.ui);
    const pair = obj(m.datePair || ui.datePair);
    if (pair.depart && pair.return) return `${pair.depart}/${pair.return}`;
    const option = obj(m.dateOption);
    if (option.depart && option.ret) return `${option.depart}/${option.ret}`;
    const leg = obj(ui.flightLeg || m.flightLeg);
    const offset = leg.shiftDays ?? m.shiftDays;
    if (anchor && typeof offset === "number") {
      return `${shift(String(anchorDepart), offset)}/${shift(String(anchorReturn), offset)}`;
    }
    const key = String(ui.dateKey || "");
    if (pairs.has(key)) return pairs.get(key)!;
    if (!key || key === "d0" || key === "anchor") {
      // Without a trip context, keep distinct displayed date labels separate only for legacy data.
      if (!key && !anchor && ui.dates) return String(ui.dates);
      return anchor || "d0";
    }
    if (key.startsWith("alt-") && /^\d{4}-\d{2}-\d{2}$/.test(key.slice(4))) {
      const depart = key.slice(4);
      if (typeof offset === "number") return "shift:" + offset;
      if (!Object.keys(leg).length && Number(ui.nights) > 0) return `${depart}/${shift(depart, Number(ui.nights))}`;
    }
    return key;
  };
}

/** Assign each ranking badge once across all flights for the same leg and date option. */
export function exclusiveFlightBadges(items: Item[], options: Options = {}): Map<Item, string[]> {
  const byCard = new Map<Obj, Item>();
  const resolveDate = dateResolver(options.trip);
  const cards: Obj[] = [];
  for (const item of items) {
    if (item.category !== "flight") continue;
    const meta = obj(item.metadata);
    const ui = obj(meta.ui);
    const badgeFacts = flightBadgeFacts(item);
    const card: Obj = {
      ...ui,
      flightLeg: ui.flightLeg || meta.flightLeg,
      oneTicket: ui.oneTicket || meta.oneTicket,
      aiRank: badgeFacts.aiRank,
      badgeFacts,
      _date: resolveDate(item),
    };
    cards.push(card);
    byCard.set(card, item);
  }
  const computed = computeFlightBadges(cards, {
    includeTestInventory: options.includeTestInventory ?? showTestFlightInventory(),
    dateKey: (card: Obj) => card._date,
    rates: FALLBACK_RATES,
  });
  const result = new Map<Item, string[]>();
  for (const [card, badges] of computed) {
    const item = byCard.get(card);
    if (item) result.set(item, badges);
  }
  return result;
}
