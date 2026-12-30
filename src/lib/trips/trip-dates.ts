import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { logGate } from "@/lib/ai/query-gate";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { runSearchOrchestrator, type OrchestratorResult } from "@/lib/ai/search-orchestrator";
import {
  TripQueryPlanSchema,
  perPersonAmount,
  type DateMatrixRow,
} from "@/lib/ai/trip-planner";
import { isMultiCity, type CityStop } from "@/lib/ai/multi-city";
import type { FlightLeg } from "@/lib/ai/flight-intent";
import { bookedKinds } from "@/lib/ai/trip-chat-search";
import { recommendationsToExploreItems, type ExploreItemInsert } from "@/lib/trips/explore-persist";
import {
  addDaysIso,
  isIsoDate,
  tripDateFloor,
  bestTripDateSaving,
  buildTripDateCard,
  buildTripDateState,
  customTripDate,
  dateStateFromTrip,
  makeTripDatePair,
  shiftTripRoute,
  tripDateMatrix,
  tripDateOptions,
  tripDateShortLabel,
  type TripDatePair,
  type TripDateState,
} from "@/lib/brain/dates";
import {
  changeTripDateAnchor,
  createDateSearchRound,
  dateSearchSignature,
  debouncedDateAction,
} from "@/lib/brain/query-planner";
import { computeConsensus, type VoteInput } from "@/lib/brain/feedback";

type Obj = Record<string, any>;
type Trip = typeof schema.trips.$inferSelect;
type Plan = ReturnType<typeof TripQueryPlanSchema.parse> & {
  flightType?: string;
  flightLegs?: FlightLeg[];
  cityItinerary?: CityStop[];
};

export type DateActor = { id: string; displayName: string; role: string };

export class DateActionError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const same = (a: { depart: string; return: string } | null | undefined, b: { depart: string; return: string } | null | undefined) =>
  Boolean(a && b && a.depart === b.depart && a.return === b.return);
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export async function tripDatesLocked(db: TravisDb, trip: Trip): Promise<boolean> {
  const state = dateStateFromTrip(trip.metadata as Obj, trip);
  if (state.unlockedByCaptain) return false;
  if (state.lockedByBooking) return true;
  return (await bookedKinds(db, trip.id)).flight;
}

function storedPlan(meta: Obj): Plan {
  if (!meta.plan) throw new DateActionError("This trip has no saved plan yet.");
  // Keep multi-city fields that are stored alongside the base plan.
  return structuredClone(meta.plan) as Plan;
}

function pairForItem(item: { category: string; metadata: unknown }, state: TripDateState): { depart: string; return: string } | null {
  const meta = (item.metadata || {}) as Obj;
  const ui = (meta.ui || {}) as Obj;
  if (meta.datePair?.depart && meta.datePair?.return) return meta.datePair;
  if (meta.dateOption?.depart && meta.dateOption?.ret) return { depart: meta.dateOption.depart, return: meta.dateOption.ret };
  const options = [state.anchor, ...state.candidates, ...state.customPicks].filter(Boolean) as TripDatePair[];
  const key = String(ui.dateKey || "");
  const shift = meta.flightLeg?.shiftDays ?? ui.flightLeg?.shiftDays ?? (item.category === "flight" ? meta.shiftDays : undefined);
  if (state.anchor && typeof shift === "number") {
    const depart = addDaysIso(state.anchor.depart, shift);
    return { depart, return: addDaysIso(state.anchor.return, shift) };
  }
  const byKey = options.find((p) => p.id === key || (key === "anchor" && same(p, state.anchor)));
  if (item.category === "stay") {
    if (ui.cityStop) {
      if (byKey) return byKey;
      const offset = key.startsWith("alt-") ? options.find((p) => "alt-" + p.depart === key) : null;
      if (offset) return offset;
      // Legacy multi-city stays belong to the anchor dates and have no date key.
      if (!key && state.anchor) return state.anchor;
      return null;
    }
    if (ui.checkIn && ui.checkOut) return { depart: ui.checkIn, return: ui.checkOut };
  }
  if (byKey) return byKey;
  if (key.startsWith("alt-")) {
    const depart = key.slice(4);
    if (/^\d{4}-\d{2}-\d{2}$/.test(depart) && Number(ui.nights) > 0) {
      return { depart, return: addDaysIso(depart, Number(ui.nights)) };
    }
  }
  if (!key && item.category === "stay") return state.anchor;
  return null;
}

function tagItem(
  item: ExploreItemInsert,
  pair: { depart: string; return: string },
  next: TripDateState,
): ExploreItemInsert {
  const meta = (item.metadata || {}) as Obj;
  const ui = (meta.ui || {}) as Obj;
  const isAnchor = same(pair, next.anchor);
  const key = isAnchor ? "d0" : "alt-" + pair.depart;
  const offset = next.anchor ? days(next.anchor.depart, pair.depart) : 0;
  const nextUi: Obj = { ...ui, dateKey: key };
  const nextMeta: Obj = { ...meta, datePair: { depart: pair.depart, return: pair.return }, ui: nextUi };
  if (meta.flightLeg) {
    nextMeta.flightLeg = { ...meta.flightLeg, shiftDays: offset };
    nextUi.flightLeg = { ...meta.flightLeg, shiftDays: offset };
  }
  if (typeof meta.shiftDays === "number") nextMeta.shiftDays = offset;
  return { ...item, metadata: nextMeta };
}

function priceMin(values: unknown[]): number | null {
  const nums = values.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return nums.length ? Math.min(...nums) : null;
}

/** Real totals for a multi-city result, grouped by whole-route offset. */
function multiCityRows(result: OrchestratorResult): DateMatrixRow[] {
  const system = result.plan.dates.system;
  if (!system?.anchor) return result.dateMatrix;
  const plan = result.plan;
  const flights = result.recommendations.legFlights || [];
  const all = recommendationsToExploreItems({
    plan,
    recommendations: result.recommendations,
    dateMatrix: result.dateMatrix,
    advocacyHighlights: result.advocacyHighlights,
  });
  return tripDateOptions(system).map((pair) => {
    const offset = days(system.anchor!.depart, pair.depart);
    const mine = flights.filter((f) => {
      const m = f.metadata as Obj;
      const shift = m.flightLeg?.shiftDays ?? m.shiftDays ?? ((m.ui as Obj)?.dateKey === "d0" ? 0 : null);
      return shift === offset;
    });
    const singles = mine.filter((f) => (f.metadata as Obj).oneTicket).map((f) => Number((f.metadata as Obj).offer?.totalAmount));
    const legGroups = new Map<number, number[]>();
    for (const f of mine) {
      const leg = (f.metadata as Obj).flightLeg;
      if (!leg) continue;
      const arr = legGroups.get(leg.index) || [];
      arr.push(Number((f.metadata as Obj).offer?.totalAmount));
      legGroups.set(leg.index, arr);
    }
    let flightTotal = priceMin(singles);
    const expectedLegs = ((plan as Plan).flightLegs || []).length;
    if (legGroups.size && (!expectedLegs || legGroups.size >= expectedLegs || legGroups.size === 2)) {
      const parts = [...legGroups.values()].map(priceMin);
      if (parts.every((p) => p != null)) {
        const split = parts.reduce<number>((s, p) => s + (p || 0), 0);
        flightTotal = flightTotal == null ? split : Math.min(flightTotal, split);
      }
    }
    let stayTotal: number | null = null;
    if (offset === 0) {
      const cities = result.recommendations.cities || [];
      const parts = cities.map((c) => priceMin(Object.values(c.stays || {}).flat().flatMap((s: any) => (s.rates || []).map((r: any) => r.totalAmount))));
      if (parts.length && parts.every((p) => p != null)) stayTotal = parts.reduce<number>((s, p) => s + (p || 0), 0);
    }
    void all;
    const complete = flightTotal != null && stayTotal != null;
    return {
      datePairId: offset === 0 ? "d0" : "alt-" + pair.depart,
      depart: pair.depart,
      return: pair.return,
      isAnchor: offset === 0,
      flightTotal,
      stayTotal,
      tripTotal: complete ? flightTotal! + stayTotal! : null,
      savingsVsAnchor: null,
      savingsPerPerson: null,
      complete,
    };
  });
}

function normalizeRows(rows: DateMatrixRow[], state: TripDateState, travelers: number): DateMatrixRow[] {
  const anchor = rows.find((r) => same(r, state.anchor));
  const seen = new Set<string>();
  const out: DateMatrixRow[] = [];
  for (const r of rows) {
    const key = r.depart + "|" + r.return;
    if (seen.has(key)) continue;
    seen.add(key);
    const isAnchor = same(r, state.anchor);
    let savings: number | null = null;
    if (anchor?.complete && r.complete && anchor.tripTotal != null && r.tripTotal != null) {
      savings = Math.round((anchor.tripTotal - r.tripTotal) * 100) / 100;
    }
    out.push({
      ...r,
      datePairId: isAnchor ? "d0" : "alt-" + r.depart,
      isAnchor,
      savingsVsAnchor: savings,
      savingsPerPerson: savings == null ? null : perPersonAmount(savings, travelers),
    });
  }
  return out;
}

function saveState(meta: Obj, plan: Plan, state: TripDateState): Obj {
  plan.dates = {
    ...plan.dates,
    anchorDepart: state.anchor?.depart || plan.dates.anchorDepart,
    anchorReturn: state.anchor?.return || plan.dates.anchorReturn,
    matrix: tripDateMatrix(state),
    system: state,
  };
  state.searchSignature = dateSearchSignature(plan);
  return { ...meta, plan, tripDateState: state };
}

async function freshTrip(db: TravisDb, id: string): Promise<Trip> {
  const [trip] = await db.select().from(schema.trips).where(eq(schema.trips.id, id)).limit(1);
  if (!trip) throw new DateActionError("Trip not found", 404);
  return trip;
}

async function commit(
  db: TravisDb,
  before: Trip,
  update: (meta: Obj, tx: any) => Promise<{ meta: Obj; startDate?: string; endDate?: string }>,
) {
  await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(schema.trips).where(eq(schema.trips.id, before.id)).for("update");
    if (!locked) throw new DateActionError("Trip not found", 404);
    if (locked.startDate !== before.startDate || locked.endDate !== before.endDate) {
      throw new DateActionError("The trip dates changed while searching. Try again.", 409);
    }
    const result = await update((locked.metadata || {}) as Obj, tx);
    await tx.update(schema.trips).set({
      metadata: result.meta,
      ...(result.startDate ? { startDate: result.startDate } : {}),
      ...(result.endDate ? { endDate: result.endDate } : {}),
      updatedAt: new Date(),
    }).where(eq(schema.trips.id, before.id));
  });
}

async function insertItems(tx: any, tripId: string, memberId: string, items: ExploreItemInsert[]) {
  if (!items.length) return;
  await tx.insert(schema.exploreItems).values(items.map((item) => ({
    tripId,
    category: item.category,
    provider: item.provider ?? null,
    externalId: item.externalId ?? null,
    title: item.title,
    priceMinor: item.priceMinor ?? null,
    currency: item.currency ?? null,
    cancellationPolicy: item.cancellationPolicy ?? null,
    location: item.location ?? null,
    metadata: item.metadata || {},
    createdByMemberId: memberId,
  })));
}

async function assertEditable(db: TravisDb, trip: Trip) {
  if (await tripDatesLocked(db, trip)) {
    throw new DateActionError("Flights are booked. Only the captain can unlock these dates.", 409);
  }
}

export async function addCustomTripDate(db: TravisDb, trip: Trip, actor: DateActor, depart: string) {
  return debouncedDateAction(trip.id + ":custom:" + depart, async () => {
    const current = await freshTrip(db, trip.id);
    await assertEditable(db, current);
    const meta = (current.metadata || {}) as Obj;
    const plan = storedPlan(meta);
    const state = dateStateFromTrip(meta, current);
    if (!state.anchor) throw new DateActionError("This trip has no dates yet.");
    let pick;
    try {
      pick = customTripDate(state, depart, { memberId: actor.id, name: actor.displayName });
    } catch (e) {
      throw new DateActionError(e instanceof Error ? e.message : "Choose a valid date.");
    }
    const existing = tripDateOptions(state).find((p) => same(p, pick));
    const oldRows: DateMatrixRow[] = Array.isArray(meta.dateMatrix) ? meta.dateMatrix : [];
    const existingRow = oldRows.find((r) => same(r, pick));
    if (existing && existingRow && (existingRow.flightTotal != null || existingRow.stayTotal != null)) {
      return { depart: existing.depart, return: existing.return, searched: false };
    }
    if (!existing && state.customPicks.length >= 8) {
      throw new DateActionError("This trip already has 8 custom dates.", 409);
    }

    const offset = days(state.anchor.depart, pick.depart);
    const shifted = shiftTripRoute({ cityItinerary: plan.cityItinerary, flightLegs: plan.flightLegs }, offset);
    const sub = structuredClone(plan) as Plan;
    sub.dates = {
      ...sub.dates,
      anchorDepart: pick.depart,
      anchorReturn: pick.return,
      flexibilityDays: 0,
      matrix: [{ id: "d0", depart: pick.depart, return: pick.return, nights: pick.nights, offsetDays: 0, isAnchor: true }],
      system: undefined,
    };
    if (plan.cityItinerary) sub.cityItinerary = shifted.cityItinerary;
    if (plan.flightLegs) sub.flightLegs = shifted.flightLegs;
    const skipped: string[] = meta.intakeProfile?.skippedCategories || [];
    const result = await runSearchOrchestrator(sub, {
      dateOnly: true,
      dateExplicit: true,
      dateRound: createDateSearchRound("trip-" + (plan.tripId || current.id)),
      skipActivities: true,
      skipFlights: skipped.includes("flights"),
      skipStays: skipped.includes("stays"),
      hideTestInventory: process.env.NODE_ENV === "production",
    });

    const next: TripDateState = structuredClone(state);
    if (!existing) next.customPicks.push(pick);
    const found = recommendationsToExploreItems({
      plan: result.plan,
      recommendations: result.recommendations,
      dateMatrix: result.dateMatrix,
      advocacyHighlights: result.advocacyHighlights,
    }).filter((i) => i.category === "flight" || i.category === "stay");
    const items = found.map((item) => {
      const tagged = tagItem(item, pick, next);
      const ui = (tagged.metadata.ui || {}) as Obj;
      return {
        ...tagged,
        externalId: String(item.externalId || "") + ":" + pick.depart + ":" + pick.return,
        metadata: {
          ...tagged.metadata,
          ui: { ...ui, id: String(ui.id || item.externalId) + "-date-" + pick.depart },
        },
      };
    });

    let row: DateMatrixRow | undefined;
    if (isMultiCity((plan.flightType || "") as never)) {
      const multiState = { ...buildTripDateState({ anchorDepart: pick.depart, anchorReturn: pick.return, mode: "strict", explicit: true }) };
      row = multiCityRows({ ...result, plan: { ...result.plan, dates: { ...result.plan.dates, system: multiState } } })[0];
    } else {
      row = result.dateMatrix.find((r) => same(r, pick));
    }
    const finalRow: DateMatrixRow = row || {
      datePairId: "alt-" + pick.depart,
      depart: pick.depart,
      return: pick.return,
      isAnchor: false,
      flightTotal: null,
      stayTotal: null,
      tripTotal: null,
      savingsVsAnchor: null,
      savingsPerPerson: null,
      complete: false,
    };

    await commit(db, current, async (latest, tx) => {
      const latestState = dateStateFromTrip(latest, current);
      const latestPlan = storedPlan(latest);
      if (
        (latestState.lockedByBooking && !latestState.unlockedByCaptain) ||
        (latestState.mode === "strict" && !latestState.unlockedByCaptain)
      ) throw new DateActionError("The trip dates are now locked.", 409);
      if (!tripDateOptions(latestState).some((p) => same(p, pick))) latestState.customPicks.push(pick);
      const rows = (Array.isArray(latest.dateMatrix) ? latest.dateMatrix : []) as DateMatrixRow[];
      const merged = [finalRow, ...rows.filter((r) => !same(r, pick))];
      const saved = saveState(latest, latestPlan, latestState);
      saved.dateMatrix = normalizeRows(merged, latestState, latestPlan.party?.travelers || 1);
      await insertItems(tx, current.id, actor.id, items);
      return { meta: saved };
    });
    return { depart: pick.depart, return: pick.return, searched: true };
  });
}

export type SetTripDateOptions = { custom?: boolean; undoToken?: string };

function mergeDatePrices(fresh: DateMatrixRow[], old: DateMatrixRow[]): DateMatrixRow[] {
  const merged = fresh.map((r) => {
    const previous = old.find((o) => same(o, r));
    if (!previous) return r;
    const flightTotal = r.flightTotal ?? previous.flightTotal;
    const stayTotal = r.stayTotal ?? previous.stayTotal;
    const complete = flightTotal != null && stayTotal != null;
    return {
      ...previous,
      ...r,
      flightTotal,
      stayTotal,
      tripTotal: complete ? flightTotal! + stayTotal! : null,
      complete,
    };
  });
  return [...merged, ...old.filter((o) => !merged.some((m) => same(m, o)))];
}

function inventoryPair(item: { category: string; metadata: unknown }): string {
  const p = (item.metadata as Obj | null)?.datePair;
  return p ? item.category + "|" + p.depart + "|" + p.return : "";
}

export async function setTripDateAnchor(
  db: TravisDb,
  trip: Trip,
  actor: DateActor,
  depart: string,
  ret: string,
  viaConsensus = false,
  options: SetTripDateOptions = {},
) {
  if (!viaConsensus && actor.role !== "captain") throw new DateActionError("Only the captain can change the trip dates.", 403);
  return debouncedDateAction(trip.id + ":anchor:" + depart + ":" + ret + ":" + (options.undoToken || "") + ":" + Boolean(options.custom), async () => {
    const current = await freshTrip(db, trip.id);
    await assertEditable(db, current);
    const meta = (current.metadata || {}) as Obj;
    const plan = storedPlan(meta);
    const state = dateStateFromTrip(meta, current);
    if (!state.anchor) throw new DateActionError("This trip has no dates yet.");
    if (state.mode === "strict" && !state.unlockedByCaptain) {
      throw new DateActionError("These dates are fixed. Unlock them first.", 409);
    }
    if (!isIsoDate(depart) || !isIsoDate(ret) || ret <= depart) throw new DateActionError("Choose a valid date range.");
    const multi = isMultiCity((plan.flightType || "") as never);
    let restored: TripDateState | null = null;
    if (options.undoToken) {
      const undo = meta.tripDateUndo as { token?: string; anchor?: TripDatePair; previous?: TripDateState } | undefined;
      if (!undo || undo.token !== options.undoToken || !same(undo.anchor, state.anchor) || !same(undo.previous?.anchor, { depart, return: ret })) {
        throw new DateActionError("The trip dates have changed since then. Choose the dates again.", 409);
      }
      restored = structuredClone(undo.previous!);
      restored.lockedByBooking = state.lockedByBooking;
      restored.unlockedByCaptain = state.unlockedByCaptain;
      restored.explicit = true;
    }
    if (same(state.anchor, { depart, return: ret })) return { changed: false };

    let next: TripDateState;
    try {
      if (restored) {
        next = restored;
      } else {
        const base = structuredClone(state);
        if (options.custom && !tripDateOptions(base).some((p) => same(p, { depart, return: ret }))) {
          const pick = customTripDate(base, depart, { memberId: actor.id, name: actor.displayName });
          if (multi && days(depart, ret) !== state.anchor.nights) {
            throw new DateActionError("Keep the same trip length for a multi-city route.");
          }
          if (days(depart, ret) > 90) throw new DateActionError("Choose a trip of 90 nights or fewer.");
          base.customPicks = base.customPicks.slice(-7);
          base.customPicks.push({
            ...pick,
            ...makeTripDatePair(depart, ret, state.anchor.depart, "alt-" + depart),
          });
        }
        next = changeTripDateAnchor(base, depart, ret);
      }
    } catch (e) {
      throw new DateActionError(e instanceof Error ? e.message : "Choose a valid date.");
    }
    next.floor = tripDateFloor(depart, true);
    const offset = days(state.anchor.depart, depart);
    const nextPlan = structuredClone(plan) as Plan;
    const shifted = shiftTripRoute({ cityItinerary: plan.cityItinerary, flightLegs: plan.flightLegs }, offset);
    if (plan.cityItinerary) nextPlan.cityItinerary = shifted.cityItinerary;
    if (plan.flightLegs) nextPlan.flightLegs = shifted.flightLegs;
    saveState(meta, nextPlan, next);

    const skipped: string[] = meta.intakeProfile?.skippedCategories || [];
    const existing = await db.select().from(schema.exploreItems).where(
      and(eq(schema.exploreItems.tripId, current.id), inArray(schema.exploreItems.category, ["flight", "stay"])),
    );
    const target = { depart, return: ret };
    const savedForTarget = existing.filter((row) => same(pairForItem(row, state), target) && row.provider !== "date_proposal");
    // Reuse the inventory already saved and displayed for this pair.
    // Switching dates should not trigger another search for existing results.
    const haveFlights = savedForTarget.some((row) => row.category === "flight");
    const savedStays = savedForTarget.filter((row) => row.category === "stay");
    const haveStays = multi && nextPlan.cityItinerary?.length
      ? nextPlan.cityItinerary.every((city) => savedStays.some((row) => {
          const m = (row.metadata || {}) as Obj;
          return (m.ui?.cityStop || m.cityStop)?.index === city.index;
        }))
      : savedStays.length > 0;

    // Only the selected pair is searched, and only for categories without saved results.
    const skipFlights = skipped.includes("flights") || haveFlights;
    const skipStays = skipped.includes("stays") || haveStays;
    let result: OrchestratorResult | null = null;
    if (!skipFlights || !skipStays) {
      logGate("dates " + current.id, "fired", "selected " + depart + " to " + ret);
      const searchPlan = structuredClone(nextPlan) as Plan;
      searchPlan.dates = {
        ...searchPlan.dates,
        flexibilityDays: 0,
        matrix: [{ id: "d0", depart, return: ret, nights: days(depart, ret), offsetDays: 0, isAnchor: true }],
      };
      result = await runSearchOrchestrator(multi ? nextPlan : searchPlan, {
        dateOnly: true,
        dateExplicit: true,
        dateRound: createDateSearchRound("trip-" + (plan.tripId || current.id)),
        skipActivities: true,
        skipFlights,
        skipStays,
        hideTestInventory: process.env.NODE_ENV === "production",
      });
    } else {
      logGate("dates " + current.id, "cache-hit", "saved results for " + depart + " to " + ret);
    }

    const newItems = result
      ? recommendationsToExploreItems({
          plan: result.plan,
          recommendations: result.recommendations,
          dateMatrix: result.dateMatrix,
          advocacyHighlights: result.advocacyHighlights,
        }).filter((i) => (i.category === "flight" && !skipFlights) || (i.category === "stay" && !skipStays))
      : [];
    const taggedNew: ExploreItemInsert[] = newItems.map((item) => {
      const tagged = tagItem(item, target, next);
      const m = tagged.metadata as Obj;
      const baseId = String(item.externalId || "").replace(/:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/, "");
      return {
        ...tagged,
        externalId: item.externalId ? baseId + ":" + depart + ":" + ret : item.externalId,
        metadata: m,
      };
    });
    // Ensure UI ids remain unique across the dates whose inventory is kept.
    for (const item of taggedNew) {
      const m = item.metadata as Obj;
      const ui = (m.ui || {}) as Obj;
      const id = String(ui.id || item.externalId || "");
      if (id && item.category === "stay" && !id.endsWith(depart) && !id.includes(depart)) {
        m.ui = { ...ui, id: id + "-date-" + depart };
      }
    }

    const flightFailed = Boolean(result && !skipFlights && !newItems.some((i) => i.category === "flight") &&
      result.providerStatus.some((s) => (s.provider === "duffel") && s.status === "error"));
    const haveAnyFlights = savedForTarget.some((row) => row.category === "flight");
    if (flightFailed && !haveAnyFlights && !savedStays.length && !newItems.some((i) => i.category === "stay")) {
      throw new DateActionError("Flight search failed. The trip dates were not changed.", 502);
    }
    if (result && !taggedNew.length && !savedForTarget.length && !(skipped.includes("flights") && skipped.includes("stays"))) {
      throw new DateActionError("No flights or stays were found for these dates. The trip dates were not changed.", 502);
    }

    let freshRows: DateMatrixRow[] = [];
    if (result) {
      if (multi) {
        const multiState = buildTripDateState({ anchorDepart: depart, anchorReturn: ret, mode: "strict", explicit: true });
        freshRows = multiCityRows({ ...result, plan: { ...result.plan, dates: { ...result.plan.dates, system: multiState } } });
      } else {
        freshRows = result.dateMatrix.filter((r) => same(r, target));
      }
    }
    const undoToken = options.undoToken ? null : randomUUID();
    const searchResult = result;

    await commit(db, current, async (latest, tx) => {
      const latestState = dateStateFromTrip(latest, current);
      if (latestState.lockedByBooking && !latestState.unlockedByCaptain) {
        throw new DateActionError("The trip dates are now locked.", 409);
      }
      if (latestState.mode === "strict" && !latestState.unlockedByCaptain) {
        throw new DateActionError("The trip dates are now locked.", 409);
      }
      if (!restored) {
        for (const p of latestState.customPicks) {
          if (!same(p, next.anchor) && !tripDateOptions(next).some((q) => same(q, p))) {
            next.customPicks.push({ ...p, ...makeTripDatePair(p.depart, p.return, depart, "alt-" + p.depart) });
          }
        }
      }
      const rows = await tx.select().from(schema.exploreItems).where(
        and(eq(schema.exploreItems.tripId, current.id), inArray(schema.exploreItems.category, ["flight", "stay"])),
      );
      const votes = await tx.select({ id: schema.votes.exploreItemId }).from(schema.votes).where(eq(schema.votes.tripId, current.id));
      const linked = await tx.select({ id: schema.planItems.exploreItemId }).from(schema.planItems).where(eq(schema.planItems.tripId, current.id));
      const protectedIds = new Set<string>([...votes, ...linked].map((v: any) => v.id).filter(Boolean));
      const searchedPairs = new Set(taggedNew.map(inventoryPair));
      const identity = (category: string, externalId: unknown, pair: { depart: string; return: string } | null | undefined) =>
        category + ":" + String(externalId || "").replace(/:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/, "") + ":" + String(pair?.depart || "") + ":" + String(pair?.return || "");

      const remove: string[] = [];
      const protectedKeys = new Set<string>();
      const retags: { id: string; metadata: unknown }[] = [];
      for (const row of rows) {
        if (row.provider === "date_proposal") continue;
        const pair = pairForItem(row, state);
        const key = pair ? row.category + "|" + pair.depart + "|" + pair.return : "";
        if (!protectedIds.has(row.id) && key && searchedPairs.has(key)) {
          remove.push(row.id);
          continue;
        }
        if (pair) {
          if (protectedIds.has(row.id)) protectedKeys.add(identity(row.category, row.externalId, pair));
          const tagged = tagItem(row, pair, next);
          if (JSON.stringify(tagged.metadata) !== JSON.stringify(row.metadata)) {
            retags.push({ id: row.id, metadata: tagged.metadata });
          }
        }
      }
      // Save retagged inventory together so switching dates stays responsive.
      for (let i = 0; i < retags.length; i += 200) {
        const chunk = retags.slice(i, i + 200);
        await tx.update(schema.exploreItems).set({
          metadata: sql`(select x.metadata from jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) as x(id uuid, metadata jsonb) where x.id = ${schema.exploreItems.id})`,
        }).where(and(
          eq(schema.exploreItems.tripId, current.id),
          inArray(schema.exploreItems.id, chunk.map((item) => item.id)),
        ));
      }
      if (remove.length) await tx.delete(schema.exploreItems).where(and(eq(schema.exploreItems.tripId, current.id), inArray(schema.exploreItems.id, remove)));

      const keepNew = taggedNew.filter((item) => {
        const m = item.metadata as Obj;
        return !protectedKeys.has(identity(item.category, item.externalId, m.datePair));
      });
      await insertItems(tx, current.id, actor.id, keepNew);

      const oldRows = (Array.isArray(latest.dateMatrix) ? latest.dateMatrix : []) as DateMatrixRow[];
      const usable = freshRows.filter((r) => r.flightTotal != null || r.stayTotal != null);
      const mergedRows = mergeDatePrices(usable, oldRows);

      // Preserve concurrent edits to the plan; change only the date-dependent fields.
      const latestPlan = storedPlan(latest);
      const finalPlan: Plan = {
        ...latestPlan,
        dates: { ...latestPlan.dates, ...nextPlan.dates },
        ...(nextPlan.cityItinerary ? { cityItinerary: nextPlan.cityItinerary } : {}),
        ...(nextPlan.flightLegs ? { flightLegs: nextPlan.flightLegs } : {}),
      };
      for (const p of Object.values((latest.dateProposals || {}) as Record<string, Obj>)) {
        if (p.status === "open" && p.depart === depart && p.return === ret) p.status = "accepted";
      }
      const saved = saveState({ ...latest }, finalPlan, next);
      saved.dateMatrix = normalizeRows(mergedRows, next, finalPlan.party?.travelers || 1);
      if (searchResult && !skipFlights && searchResult.recommendations.flightSearchStatus) {
        saved.flightSearchStatus = searchResult.recommendations.flightSearchStatus;
      } else if (haveFlights) {
        saved.flightSearchStatus = { status: "ok", message: null };
      }
      if (searchResult) {
        const perPerson = searchResult.recommendations.perPerson;
        if (perPerson) {
          saved.perPerson = {
            ...(latest.perPerson || {}),
            ...(!skipFlights ? { cheapestFlight: perPerson.cheapestFlight } : {}),
            ...(!skipStays ? { cheapestStay: perPerson.cheapestStay } : {}),
          };
          const f = saved.perPerson.cheapestFlight;
          const s = saved.perPerson.cheapestStay;
          saved.perPerson.tripEstimate = typeof f === "number" && typeof s === "number" ? f + s : null;
        }
      }
      // Derive the displayed estimate from this date pair's real totals.
      const anchorRow = (saved.dateMatrix as DateMatrixRow[]).find((r) => same(r, target));
      const travelers = finalPlan.party?.travelers || 1;
      if (anchorRow) {
        const cheapestFlight = anchorRow.flightTotal != null ? perPersonAmount(anchorRow.flightTotal, travelers) : null;
        const cheapestStay = anchorRow.stayTotal != null ? perPersonAmount(anchorRow.stayTotal, travelers) : null;
        saved.perPerson = {
          ...(saved.perPerson || {}),
          cheapestFlight,
          cheapestStay,
          tripEstimate: cheapestFlight != null && cheapestStay != null ? cheapestFlight + cheapestStay : null,
        };
      }
      saved.tripDateUndo = undoToken
        ? { token: undoToken, anchor: next.anchor, previous: state }
        : null;

      if (latest.intakeProfile) {
        saved.intakeProfile = {
          ...latest.intakeProfile,
          dates: {
            ...(latest.intakeProfile.dates || {}),
            start: depart,
            end: ret,
            label: tripDateShortLabel(depart, ret),
            nights: days(depart, ret),
          },
          ...(latest.intakeProfile.flightLegs ? { flightLegs: shiftTripRoute({ flightLegs: latest.intakeProfile.flightLegs }, offset).flightLegs } : {}),
        };
      }
      if (latest.tripBrief) {
        saved.tripBrief = {
          ...latest.tripBrief,
          startDate: depart,
          endDate: ret,
          nights: days(depart, ret),
          datesLabel: tripDateShortLabel(depart, ret),
          ...(latest.tripBrief.profile ? {
            profile: {
              ...latest.tripBrief.profile,
              ...(saved.intakeProfile ? { dates: saved.intakeProfile.dates } : {
                dates: { ...(latest.tripBrief.profile.dates || {}), start: depart, end: ret, nights: days(depart, ret), label: tripDateShortLabel(depart, ret) },
              }),
              ...(latest.tripBrief.profile.flightLegs ? { flightLegs: shiftTripRoute({ flightLegs: latest.tripBrief.profile.flightLegs }, offset).flightLegs } : {}),
            },
          } : {}),
        };
      }
      return { meta: saved, startDate: depart, endDate: ret };
    });
    return { changed: true, depart, return: ret, searched: Boolean(result), ...(undoToken ? { undoToken } : {}) };
  });
}

export async function proposeTripDate(db: TravisDb, trip: Trip, actor: DateActor, depart: string, ret: string) {
  const current = await freshTrip(db, trip.id);
  await assertEditable(db, current);
  const state = dateStateFromTrip(current.metadata as Obj, current);
  const pair = tripDateOptions(state).find((p) => p.depart === depart && p.return === ret);
  if (!pair) throw new DateActionError("Choose one of the trip's date options.");
  if (same(pair, state.anchor)) throw new DateActionError("These are already the trip dates.");

  return await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(schema.trips).where(eq(schema.trips.id, current.id)).for("update");
    const meta = (locked!.metadata || {}) as Obj;
    const proposals = { ...((meta.dateProposals || {}) as Record<string, Obj>) };
    const existing = Object.values(proposals).find((p) => p.status === "open" && p.depart === depart && p.return === ret);
    if (existing) return { proposalId: existing.id as string };

    const [item] = await tx.insert(schema.exploreItems).values({
      tripId: current.id,
      category: "activity",
      provider: "date_proposal",
      externalId: "date-proposal:" + depart + ":" + ret,
      title: tripDateShortLabel(depart, ret),
      metadata: { kind: "date_proposal", dateProposal: { depart, return: ret, memberId: actor.id, name: actor.displayName } },
      createdByMemberId: actor.id,
    }).returning({ id: schema.exploreItems.id });
    await tx.insert(schema.votes).values({ tripId: current.id, exploreItemId: item!.id, memberId: actor.id, value: "yes" });
    proposals[item!.id] = {
      id: item!.id,
      depart,
      return: ret,
      proposedBy: { memberId: actor.id, name: actor.displayName },
      createdAt: new Date().toISOString(),
      status: "open",
    };
    await tx.update(schema.trips).set({ metadata: { ...meta, dateProposals: proposals }, updatedAt: new Date() }).where(eq(schema.trips.id, current.id));
    return { proposalId: item!.id };
  });
}

export async function listTripDateProposals(db: TravisDb, tripId: string, meta: Obj, viewerId?: string) {
  const proposals = Object.values((meta.dateProposals || {}) as Record<string, Obj>).filter((p) => p.status === "open");
  if (!proposals.length) return [];
  const ids = proposals.map((p) => String(p.id));
  const [votes, members] = await Promise.all([
    db.select().from(schema.votes).where(and(eq(schema.votes.tripId, tripId), inArray(schema.votes.exploreItemId, ids))),
    db.select({ id: schema.tripMembers.id }).from(schema.tripMembers).where(eq(schema.tripMembers.tripId, tripId)),
  ]);
  const input: VoteInput[] = votes.map((v) => ({
    exploreItemId: v.exploreItemId,
    memberId: v.memberId,
    value: v.value,
    category: "dates",
  }));
  const consensus = computeConsensus(input, members.length);
  return proposals.map((p) => {
    const c = consensus.find((x) => x.exploreItemId === p.id);
    return {
      id: String(p.id),
      depart: String(p.depart),
      return: String(p.return),
      proposedBy: p.proposedBy,
      upvotes: c?.upvotes || 0,
      downvotes: c?.downvotes || 0,
      totalMembers: members.length,
      consensus: c?.status || "neutral",
      myVote: votes.find((v) => v.exploreItemId === p.id && v.memberId === viewerId)?.value || null,
    };
  });
}

/** Applying a proposal once the existing consensus rules are met. */
export async function applyDateConsensus(db: TravisDb, tripId: string, proposalId: string) {
  const trip = await freshTrip(db, tripId);
  const meta = (trip.metadata || {}) as Obj;
  const proposal = (meta.dateProposals || {})[proposalId] as Obj | undefined;
  if (!proposal || proposal.status !== "open") return false;
  const list = await listTripDateProposals(db, tripId, meta);
  const current = list.find((p) => p.id === proposalId);
  if (!current || current.consensus !== "consensus") return false;
  const state = dateStateFromTrip(meta, trip);
  if (state.mode === "strict" && !state.unlockedByCaptain) return false;
  if (await tripDatesLocked(db, trip)) return false;
  await setTripDateAnchor(
    db,
    trip,
    { id: String(proposal.proposedBy?.memberId || ""), name: String(proposal.proposedBy?.name || ""), displayName: String(proposal.proposedBy?.name || ""), role: "member" } as DateActor,
    String(proposal.depart),
    String(proposal.return),
    true,
  );
  return true;
}

export async function unlockTripDates(db: TravisDb, trip: Trip, actor: DateActor) {
  if (actor.role !== "captain") throw new DateActionError("Only the captain can unlock dates.", 403);
  const current = await freshTrip(db, trip.id);
  const booked = (await bookedKinds(db, current.id)).flight;
  await commit(db, current, async (meta) => {
    const plan = storedPlan(meta);
    const state = dateStateFromTrip(meta, current);
    if (!state.anchor) throw new DateActionError("This trip has no dates yet.");
    const next = buildTripDateState({
      anchorDepart: state.anchor.depart,
      anchorReturn: state.anchor.return,
      mode: state.mode === "strict" ? "flexible" : state.mode,
      window: state.mode === "strict" ? null : state.window,
      customPicks: state.customPicks,
      explicit: true,
      events: plan.activities?.lockedAnchors || [],
      vibe: plan.vibe || [],
      countryCode: plan.destination?.countryCode,
      unlockedByCaptain: true,
      lockedByBooking: false,
    });
    if (booked) next.unlockedByCaptain = true;
    return { meta: saveState(meta, plan, next) };
  });
  return { unlocked: true };
}


export async function tripDateView(db: TravisDb, payload: {
  trip: { id: string; startDate: string | null; endDate: string | null; metadata: Record<string, unknown> };
  exploreItems: Array<{ category: string; provider: string | null; title: string; metadata: Record<string, unknown> }>;
}, viewerId?: string) {
  const meta = payload.trip.metadata || {};
  const state = dateStateFromTrip(meta, payload.trip);
  const booked = await bookedKinds(db, payload.trip.id);
  if (booked.flight) state.lockedByBooking = true;
  if (state.anchor) state.floor = tripDateFloor(state.anchor.depart, state.explicit || state.mode === "strict");

  const events: Array<{ date: string; title: string }> = [];
  const add = (date: unknown, title: unknown) => {
    const d = typeof date === "string" ? date.slice(0, 10) : "";
    if (!isIsoDate(d)) return;
    const name = String(title || "Event");
    if (!events.some((e) => e.date === d && e.title === name)) events.push({ date: d, title: name });
  };
  const stored = meta as Obj;
  for (const e of [...(stored.plan?.activities?.lockedAnchors || []), ...(stored.intakeProfile?.anchorEvents || [])] as Obj[]) {
    if (e) add(e.date || e.start || e.startDate, e.title || e.name || e.label);
  }
  for (const item of payload.exploreItems) {
    const m = item.metadata || {} as Obj;
    if (m.kind === "anchor" || m.locked === true) {
      const it = (m.itinerary || m.ui || {}) as Obj;
      add(m.date || it.date || it.startDate, item.title);
    }
  }
  return {
    state,
    locked: Boolean(state.lockedByBooking && !state.unlockedByCaptain),
    events,
    proposals: await listTripDateProposals(db, payload.trip.id, meta, viewerId),
  };
}


export async function getTripChatDates(db: TravisDb, tripId: string, actor: DateActor, searchIfMissing = true) {
  return debouncedDateAction(tripId + ":chat-dates", async () => {
    let current = await freshTrip(db, tripId);
    let meta = (current.metadata || {}) as Obj;
    let state = dateStateFromTrip(meta, current);
    if (await tripDatesLocked(db, current)) {
      return { locked: true, updated: false, state, card: null, bestSaving: null };
    }
    let updated = false;
    const rows: DateMatrixRow[] = Array.isArray(meta.dateMatrix) ? meta.dateMatrix : [];
    const alternatives = tripDateOptions(state).slice(1);
    const hasAlternativePrices = alternatives.some((p) =>
      rows.some((r) => same(r, p) && (r.flightTotal != null || r.stayTotal != null)));
    const alreadySearched = meta.dateSearchCompleted === dateSearchSignature({
      ...((meta.plan || {}) as Plan),
      dates: { anchorDepart: state.anchor?.depart || "", anchorReturn: state.anchor?.return || "", system: state },
      party: meta.plan?.party,
    });

    if (searchIfMissing && meta.plan && alternatives.length && !hasAlternativePrices && !alreadySearched) {
      const plan = storedPlan(meta);
      saveState(meta, plan, state);
      const skipped: string[] = meta.intakeProfile?.skippedCategories || [];
      const result = await runSearchOrchestrator(plan, {
        dateExplicit: true,
        dateRound: createDateSearchRound("trip-" + (plan.tripId || current.id)),
        skipActivities: true,
        skipFlights: skipped.includes("flights"),
        skipStays: skipped.includes("stays"),
        hideTestInventory: process.env.NODE_ENV === "production",
      });
      const found = recommendationsToExploreItems({
        plan: result.plan,
        recommendations: result.recommendations,
        dateMatrix: result.dateMatrix,
        advocacyHighlights: result.advocacyHighlights,
      }).filter((i) => i.category === "flight" || i.category === "stay");
      const newRows = isMultiCity((plan.flightType || "") as never)
        ? multiCityRows({ ...result, plan: { ...result.plan, dates: { ...result.plan.dates, system: state } } })
        : result.dateMatrix;
      await commit(db, current, async (latest, tx) => {
        const latestState = dateStateFromTrip(latest, current);
        if (latestState.lockedByBooking && !latestState.unlockedByCaptain) {
          throw new DateActionError("The trip dates are now locked.", 409);
        }
        const existing = await tx.select().from(schema.exploreItems).where(
          and(eq(schema.exploreItems.tripId, current.id), inArray(schema.exploreItems.category, ["flight", "stay"])),
        );
        const identity = (item: any) => {
          const p = pairForItem(item, latestState);
          const base = String(item.externalId || "").replace(/:\d{4}-\d{2}-\d{2}:\d{4}-\d{2}-\d{2}$/, "");
          return item.category + "|" + base + "|" + (p?.depart || "") + "|" + (p?.return || "");
        };
        const seen = new Set(existing.map(identity));
        const additions: ExploreItemInsert[] = [];
        for (const raw of found) {
          const pair = pairForItem(raw, latestState);
          if (!pair) continue;
          const item = tagItem(raw, pair, latestState);
          const id = identity(item);
          if (seen.has(id)) continue;
          seen.add(id);
          additions.push(item);
        }
        await insertItems(tx, current.id, actor.id, additions);
        const oldRows: DateMatrixRow[] = Array.isArray(latest.dateMatrix) ? latest.dateMatrix : [];
        const usable = newRows.filter((r) => r.flightTotal != null || r.stayTotal != null);
        const merged = usable.map((r) => {
          const old = oldRows.find((o) => same(o, r));
          if (!old) return r;
          const flightTotal = r.flightTotal ?? old.flightTotal;
          const stayTotal = r.stayTotal ?? old.stayTotal;
          const complete = flightTotal != null && stayTotal != null;
          return { ...r, flightTotal, stayTotal, complete, tripTotal: complete ? flightTotal + stayTotal : null };
        });
        const saved = saveState(latest, storedPlan(latest), latestState);
        saved.dateMatrix = normalizeRows(
          [...merged, ...oldRows.filter((o) => !merged.some((m) => same(m, o)))],
          latestState,
          saved.plan.party?.travelers || 1,
        );
        saved.dateSearchCompleted = dateSearchSignature(saved.plan);
        updated = additions.length > 0;
        return { meta: saved };
      });
    } else if (meta.plan && !meta.plan.dates?.system) {
      await commit(db, current, async (latest) => {
        const latestState = dateStateFromTrip(latest, current);
        return { meta: saveState(latest, storedPlan(latest), latestState) };
      });
    }
    current = await freshTrip(db, tripId);
    meta = (current.metadata || {}) as Obj;
    state = dateStateFromTrip(meta, current);
    const finalRows: DateMatrixRow[] = Array.isArray(meta.dateMatrix) ? meta.dateMatrix : [];
    const people = meta.plan?.party?.travelers || meta.travelerCount || 1;
    const currency = String(meta.plan?.currency || current.currency || "USD");
    return {
      locked: false,
      updated,
      state,
      card: buildTripDateCard(state, finalRows, people, currency),
      bestSaving: bestTripDateSaving(state, finalRows, people, currency),
    };
  });
}
