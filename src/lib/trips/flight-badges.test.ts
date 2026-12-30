import { afterEach, describe, expect, it, vi } from "vitest";
import { exclusiveFlightBadges } from "./flight-badges";
import { exploreItemsToLivePayload, type LiveExplorePayload, type TripPlanSnapshot, recommendationsToExploreItems } from "./explore-persist";
import { computeFlightBadges } from "../../../public/plan/flight-badges.js";

afterEach(() => vi.unstubAllEnvs());

type Spec = {
  price: number;
  hours: number;
  dateKey?: string;
  aiRank?: number;
  buckets?: string[];
  test?: boolean;
  refund?: { allowed: boolean; penaltyAmount: string | null } | null;
  leg?: number;
  currency?: string;
};

function item(id: string, spec: Spec): LiveExplorePayload["exploreItems"][number] {
  const currency = spec.currency || "USD";
  const refund = spec.refund === undefined ? { allowed: false, penaltyAmount: null } : spec.refund;
  const flightLeg = spec.leg == null ? undefined : { index: spec.leg, origin: "MEX", destination: "CTS" };
  return {
    id,
    category: "flight",
    provider: "duffel",
    externalId: id,
    title: spec.test ? "Duffel Airways" : "ANA",
    priceMinor: spec.price * 100,
    currency,
    cancellationPolicy: refund,
    location: {},
    metadata: {
      buckets: spec.buckets || [],
      ...(flightLeg ? { flightLeg } : {}),
      offer: {
        totalAmount: String(spec.price),
        totalCurrency: currency,
        slices: [{ duration: `PT${spec.hours}H` }],
        conditions: { refundBeforeDeparture: refund },
        isTestInventory: Boolean(spec.test),
      },
      ui: {
        id,
        airline: spec.test ? "Duffel Airways" : "ANA",
        code: spec.test ? "ZZ" : "NH",
        dateKey: spec.dateKey || "d0",
        currency,
        ppAmount: spec.price / 2,
        ppUsd: spec.price / 2,
        outDur: `${spec.hours}h`,
        ...(flightLeg ? { flightLeg } : {}),
        ...(spec.aiRank != null ? { aiRank: spec.aiRank } : {}),
        // Stale tags saved before the offers were merged.
        rankBadges: ["Best", "Cheapest", "Fastest", "Refundable"],
        freeCancel: true,
      },
    },
  };
}

const trip = {
  id: "trip", slug: "niseko", title: "Niseko", destination: "Niseko",
  startDate: "2027-01-15", endDate: "2027-01-29", currency: "USD", status: "planning",
  metadata: { plan: { dates: { anchorDepart: "2027-01-15", anchorReturn: "2027-01-29", matrix: [] } } },
} as LiveExplorePayload["trip"];

describe("Explore flight tags", () => {
  const mixed = () => {
    const test = item("test", {
      price: 1200, hours: 22, test: true, aiRank: 3,
      buckets: ["best_overall", "cheapest", "fastest_nonstop", "best_refundable_value"],
      refund: { allowed: true, penaltyAmount: "380.00" },
    });
    const ana = item("ana", { price: 1000, hours: 20, aiRank: 0, refund: { allowed: true, penaltyAmount: "0.00" } });
    const second = item("second", { price: 1100, hours: 18, aiRank: 1, refund: { allowed: true, penaltyAmount: null } });
    return { test, ana, second };
  };

  it("replaces stale per-card tags using every offer and keeps refunds only at zero penalty", () => {
    vi.stubEnv("NODE_ENV", "development");
    const { test, ana, second } = mixed();
    const payload = exploreItemsToLivePayload({ trip, members: [], exploreItems: [test, ana, second] });
    const tags = Object.fromEntries(payload.flights.map(f => [f.id, f.rankBadges]));
    expect(tags).toEqual({
      test: [],
      ana: ["Best", "Cheapest", "Free Cancel"],
      second: ["Fastest", "Free Cancel"],
    });
    expect(computeFlightBadges(payload.flights).get(payload.flights[1]!)).toEqual(tags.ana);
  });

  it("includes test inventory only when it is shown", () => {
    const test = item("test", { price: 100, hours: 5, test: true, aiRank: 0 });
    const real = item("real", { price: 900, hours: 15, aiRank: 1 });
    expect(exclusiveFlightBadges([test, real], { includeTestInventory: true }).get(test)).toEqual(["Best", "Cheapest", "Fastest"]);
    const hidden = exclusiveFlightBadges([test, real], { includeTestInventory: false });
    expect(hidden.get(test)).toEqual([]);
    expect(hidden.get(real)).toEqual(["Best", "Cheapest", "Fastest"]);

    vi.stubEnv("NODE_ENV", "production");
    const payload = exploreItemsToLivePayload({ trip, members: [], exploreItems: [test, real] });
    expect(payload.flights.map(f => f.id)).toEqual(["real"]);
    expect(payload.flights[0]!.rankBadges).toEqual(["Best", "Cheapest", "Fastest"]);
  });

  it("assigns one winner per leg and date option, merging date aliases", () => {
    vi.stubEnv("NODE_ENV", "development");
    const a = item("a", { price: 500, hours: 10, dateKey: "anchor" });
    const b = item("b", { price: 400, hours: 12, dateKey: "d0" });
    const c = item("c", { price: 450, hours: 11, dateKey: "custom" });
    c.metadata.datePair = { depart: "2027-01-15", return: "2027-01-29" };
    const alt = item("alt", { price: 800, hours: 16, dateKey: "alt-2027-01-20" });
    const leg1 = item("leg1", { price: 300, hours: 4, leg: 1 });
    const leg1b = item("leg1b", { price: 350, hours: 3, leg: 1 });
    const badges = exclusiveFlightBadges([a, b, c, alt, leg1, leg1b], { trip });
    expect(badges.get(a)).toEqual(["Fastest"]);
    expect(badges.get(b)).toEqual(["Cheapest"]);
    expect(badges.get(c)).toEqual([]);
    expect(badges.get(alt)).toEqual(["Cheapest", "Fastest"]);
    expect(badges.get(leg1)).toEqual(["Cheapest"]);
    expect(badges.get(leg1b)).toEqual(["Fastest"]);
  });

  it("gives Best to the top AI pick, otherwise the first curated pick, and breaks ties once", () => {
    vi.stubEnv("NODE_ENV", "development");
    const curated1 = item("c1", { price: 600, hours: 10, buckets: ["best_overall"] });
    const curated2 = item("c2", { price: 600, hours: 10, buckets: ["best_overall"] });
    expect(exclusiveFlightBadges([curated1, curated2]).get(curated1)).toEqual(["Best", "Cheapest", "Fastest"]);
    expect(exclusiveFlightBadges([curated1, curated2]).get(curated2)).toEqual([]);
    const ai = item("ai", { price: 700, hours: 12, aiRank: 0 });
    const all = exclusiveFlightBadges([curated1, curated2, ai]);
    expect([...all.values()].filter(b => b.includes("Best"))).toHaveLength(1);
    expect(all.get(ai)).toEqual(["Best"]);
  });

  it("computes persisted tags after adding alternative date options", () => {
    vi.stubEnv("NODE_ENV", "development");
    const first = item("first", { price: 300, hours: 8 });
    const second = item("second", { price: 200, hours: 9 });
    const snapshot = {
      plan: {},
      recommendations: {
        cities: [],
        flights: { best_overall: [], cheapest: [], fastest_nonstop: [], best_refundable_value: [] },
        stays: { best_overall: [], cheapest: [], best_refundable_value: [] },
        places: [], friendPicks: [],
        dateOptionFlights: [
          { depart: "2027-01-15", ret: "2027-01-29", items: [first] },
          { depart: "2027-01-15", ret: "2027-01-29", items: [second] },
        ],
      },
      dateMatrix: [], advocacyHighlights: [],
    } as unknown as TripPlanSnapshot;
    const saved = recommendationsToExploreItems(snapshot);
    expect(saved.map(i => (i.metadata.ui as { rankBadges: string[] }).rankBadges)).toEqual([["Fastest"], ["Cheapest"]]);
  });

  it("recomputes the browser tags for a filtered visible set", () => {
    const { test, ana, second } = mixed();
    const payload = exploreItemsToLivePayload({ trip, members: [], exploreItems: [test, ana, second] });
    const visible = payload.flights.filter(f => f.id !== "ana");
    const tags = computeFlightBadges(visible);
    expect(tags.get(visible[0]!)).toEqual([]);
    expect(tags.get(visible[1]!)).toEqual(["Best", "Cheapest", "Fastest", "Free Cancel"]);
  });
});
