import { beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/lib/cache/intake-prefetch-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/cache/intake-prefetch-cache")>()),
  readPrefetch: async (key: string) => cache.get(key) ?? null,
  writePrefetch: async (key: string, value: unknown) => { cache.set(key, value); },
  withPrefetchContext: async (_id: string, _mode: string, fn: () => unknown) => fn(),
}));

import {
  buildTripDateState,
  customTripDate,
  dateStateFromTrip,
  shiftTripRoute,
  tripDateFloor,
  tripDateOptions,
  compareTripDatePrices,
} from "./dates";
import {
  changeTripDateAnchor,
  createDateSearchRound,
  datePairCacheKey,
  dateSearchSignature,
  needsDateSearch,
  searchDatePair,
  selectStayDatePairs,
} from "./query-planner";
import { calendarDayState, selectDateView, stayMatchesDateView, perPersonDateComparisons } from "../../../public/plan/trip-dates.js";

const today = "2026-12-29";
const base = () => buildTripDateState({
  anchorDepart: "2027-01-15",
  anchorReturn: "2027-01-29",
  mode: "flexible",
  explicit: true,
  today,
});

describe("trip date system", () => {
  beforeEach(() => cache.clear());

  it("generates up to four spread-out pairs of the same length", () => {
    const s = base();
    expect(s.candidates).toHaveLength(4);
    const options = tripDateOptions(s);
    expect(options[0]?.depart).toBe("2027-01-15");
    expect(new Set(options.map((p) => p.depart)).size).toBe(5);
    for (const p of options) {
      expect(p.nights).toBe(14);
      expect(p.depart >= s.window!.start && p.depart <= s.window!.end).toBe(true);
    }
    expect(s.candidates.map((p) => p.depart)).toEqual([...s.candidates.map((p) => p.depart)].sort());
    expect(buildTripDateState({ today }).mode).toBe("unset");
  });

  it("keeps strict dates and booked dates on the anchor", () => {
    const input = { anchorDepart: "2027-05-25", anchorReturn: "2027-06-01", today, explicit: true };
    expect(tripDateOptions(buildTripDateState({ ...input, mode: "strict" }))).toHaveLength(1);
    expect(tripDateOptions(buildTripDateState({ ...input, mode: "strict", unlockedByCaptain: true })).length).toBeGreaterThan(1);
    expect(tripDateOptions(buildTripDateState({ ...input, lockedByBooking: true }))).toHaveLength(1);
  });

  it("keeps dated events inside every candidate", () => {
    const s = buildTripDateState({
      anchorDepart: "2027-05-27",
      anchorReturn: "2027-05-31",
      mode: "window",
      window: { start: "2027-05-20", end: "2027-06-05" },
      events: [{ date: "2027-05-30", title: "Wedding" }],
      explicit: true,
      today,
    });
    expect(s.candidates.length).toBeGreaterThan(0);
    for (const p of s.candidates) {
      expect(p.depart <= "2027-05-30" && p.return >= "2027-05-30").toBe(true);
      expect(p.nights).toBe(4);
    }
  });

  it("clamps proposed dates to the guard floor and preserves explicit last-minute dates", () => {
    const floor = tripDateFloor(null, false, today);
    expect(floor > today).toBe(true);
    const s = buildTripDateState({
      anchorDepart: "2026-12-31",
      anchorReturn: "2027-01-07",
      mode: "flexible",
      explicit: false,
      today,
    });
    expect(s.anchor!.depart >= floor).toBe(true);
    for (const p of tripDateOptions(s)) {
      expect(p.depart >= floor).toBe(true);
      expect(p.nights).toBe(7);
    }
    const explicit = buildTripDateState({
      anchorDepart: "2026-12-31",
      anchorReturn: "2027-01-07",
      explicit: true,
      today,
    });
    expect(explicit.anchor!.depart).toBe("2026-12-31");
    const window = buildTripDateState({
      anchorDepart: floor,
      anchorReturn: new Date(Date.parse(floor) + 5 * 86400000).toISOString().slice(0, 10),
      mode: "window",
      window: { start: "2026-12-20", end: "2027-01-31" },
      explicit: false,
      today,
    });
    expect(window.window!.start).toBe(floor);
    expect(() => customTripDate(s, "2026-12-31", { memberId: "a", name: "A" }, today)).toThrow();
    const custom = customTripDate(s, "2027-02-03", { memberId: "a", name: "Ana" }, today);
    expect(custom.addedBy).toEqual({ memberId: "a", name: "Ana" });
    expect(custom.return).toBe("2027-02-10");
    expect(calendarDayState("2026-12-28", { today, floor }).disabled).toBe(true);
    expect(calendarDayState("2027-02-03", { today, floor })).toMatchObject({ disabled: false, heat: null, price: null });
    expect(dateStateFromTrip({ plan: { dates: { system: explicit } } }, { startDate: "2026-12-31", endDate: "2027-01-07" }, today)).toEqual(explicit);
  });

  it("caps parallel searches and caches per trip, date pair and input", async () => {
    const round = createDateSearchRound("trip-a");
    const fetcher = vi.fn(async () => [{ totalAmount: 100 }]);
    const pairs = Array.from({ length: 6 }, (_, i) => ({
      depart: "2027-02-" + String(i + 10),
      return: "2027-02-" + String(i + 17),
    }));
    const flights = await Promise.allSettled(pairs.map((p) => searchDatePair(round, "flights", p, { travelers: 2 }, fetcher)));
    expect(flights.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    expect(flights[5]!.status).toBe("rejected");
    expect(round.flightCalls).toBe(5);

    await searchDatePair(round, "flights", pairs[0]!, { travelers: 2 }, fetcher);
    expect(round.cacheHits).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(5);

    const stayRound = createDateSearchRound("trip-a");
    for (const p of pairs.slice(0, 3)) await searchDatePair(stayRound, "stays", p, {}, async () => []);
    await expect(searchDatePair(stayRound, "stays", pairs[3]!, {}, async () => [])).rejects.toThrow(/limit/);
    expect(stayRound.stayCalls).toBe(3);

    const other = createDateSearchRound("trip-b");
    await searchDatePair(other, "flights", pairs[0]!, { travelers: 2 }, fetcher);
    expect(other.flightCalls).toBe(1);
    const keys = new Set([
      datePairCacheKey("a", "flights", pairs[0]!, { n: 1 }),
      datePairCacheKey("b", "flights", pairs[0]!, { n: 1 }),
      datePairCacheKey("a", "flights", pairs[1]!, { n: 1 }),
      datePairCacheKey("a", "flights", pairs[0]!, { n: 2 }),
    ]);
    expect(keys.size).toBe(4);

    const choices = [
      { id: "d0", isAnchor: true },
      { id: "a", isAnchor: false },
      { id: "b", isAnchor: false },
      { id: "c", isAnchor: false },
    ];
    expect(selectStayDatePairs(choices, { a: 500, b: 200, c: 300 }).map((p) => p.id)).toEqual(["d0", "b", "c"]);

    const s = base();
    const plan = { dates: { anchorDepart: s.anchor!.depart, anchorReturn: s.anchor!.return, system: s }, party: { travelers: 2 } };
    const sig = dateSearchSignature(plan);
    expect(needsDateSearch(sig, dateSearchSignature(plan))).toBe(false);
    expect(needsDateSearch(sig, dateSearchSignature({ ...plan, party: { travelers: 3 } }))).toBe(true);
    expect(needsDateSearch(sig, "different", "view")).toBe(false);
  });

  it("changes only the view when a date pill is selected", () => {
    const trip = base();
    const before = structuredClone(trip);
    const windows = tripDateOptions(trip).map((p) => ({ key: p.id, arrive: p.depart, depart: p.return }));
    const view = { dates: "d0" };
    const target = windows[1]!;
    expect(selectDateView(view, target.key, windows)).toBe(true);
    expect(view.dates).toBe(target.key);
    expect(trip).toEqual(before);
    expect(selectDateView(view, "missing", windows)).toBe(false);
    expect(stayMatchesDateView({ checkIn: target.arrive, checkOut: target.depart }, target, windows[0])).toBe(true);
    expect(stayMatchesDateView({ checkIn: windows[0]!.arrive, checkOut: windows[0]!.depart }, target, windows[0])).toBe(false);

    const rows = [
      { depart: trip.anchor!.depart, return: trip.anchor!.return, flightTotal: 2000, stayTotal: 1000 },
      { depart: target.arrive, return: target.depart, flightTotal: 1500, stayTotal: 1000 },
    ];
    expect(compareTripDatePrices(trip.anchor, rows, 5)[1]!.deltaPerPerson).toBe(-100);
    const values = new Map([
      ["d0", { trip: 3000, flight: 2000, stay: 1000 }],
      [target.key, { trip: 2500, flight: 1500, stay: 1000 }],
    ]);
    expect(perPersonDateComparisons(windows, values, 5).get(target.key).delta).toBe(-100);

    const changed = changeTripDateAnchor(trip, target.arrive, target.depart);
    expect(changed.anchor!.depart).toBe(target.arrive);
    expect(trip).toEqual(before);
  });

  it("shifts every city and flight leg while preserving city nights", () => {
    const route = {
      cityItinerary: [
        { city: "Tokyo", checkIn: "2027-03-01", checkOut: "2027-03-04", nights: 3 },
        { city: "Kyoto", checkIn: "2027-03-04", checkOut: "2027-03-08", nights: 4 },
      ],
      flightLegs: [
        { origin: "MEX", destination: "Tokyo", date: "2027-03-01" },
        { origin: "Tokyo", destination: "Kyoto", date: "2027-03-04" },
        { origin: "Kyoto", destination: "MEX", date: "2027-03-08" },
      ],
    };
    const shifted = shiftTripRoute(route, 3);
    expect(shifted.cityItinerary).toEqual([
      { city: "Tokyo", checkIn: "2027-03-04", checkOut: "2027-03-07", nights: 3 },
      { city: "Kyoto", checkIn: "2027-03-07", checkOut: "2027-03-11", nights: 4 },
    ]);
    expect(shifted.flightLegs.map((l) => l.date)).toEqual(["2027-03-04", "2027-03-07", "2027-03-11"]);
    expect(shiftTripRoute(shifted, -3)).toEqual(route);
    expect(route.cityItinerary[0]!.checkIn).toBe("2027-03-01");
  });
});
