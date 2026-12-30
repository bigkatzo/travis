import { and, eq } from "drizzle-orm";
import { schema, type TravisDb } from "@/db";
import { resolveLocation, runSearchOrchestrator } from "@/lib/ai/search-orchestrator";
import { perPersonAmount, type DateMatrixRow, type TripQueryPlan } from "@/lib/ai/trip-planner";
import { isMultiCity } from "@/lib/ai/multi-city";
import { bookedKinds } from "@/lib/ai/trip-chat-search";
import { dateStateFromTrip } from "@/lib/brain/dates";
import { sameCityName, sameFlightPlace, statedDeparture } from "@/lib/ai/origin-intent";
import { recommendationsToExploreItems } from "@/lib/trips/explore-persist";
import { tripOrigins } from "@/lib/trips/edit-trip-origins";
import { MISSING_DEPARTURE_MESSAGE, type FlightSearchStatus } from "@/lib/trips/flight-search-status";

// Stored plans contain additional multi-city fields outside the base plan schema.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;
type Trip = typeof schema.trips.$inferSelect;

export class FlightRecoveryError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const inflight = new Map<string, Promise<FlightRecoveryResult>>();
type FlightRecoveryResult = { recovered: boolean; flightSearchStatus: FlightSearchStatus | null };

function firstDestination(plan: Obj): Obj {
  if (isMultiCity(plan.flightType) && plan.cityStops?.[0]?.city) {
    const city = String(plan.cityStops[0].city);
    return { raw: city, label: city };
  }
  return plan.destination || {};
}

export function needsDepartureCity(meta: Obj): boolean {
  const plan = meta.plan;
  if (!plan?.origin || !plan?.destination) return false;
  const dest = firstDestination(plan);
  return sameFlightPlace(plan.origin, dest) ||
    (sameCityName(plan.origin.raw, "Flexible departure") &&
      meta.flightSearchStatus?.message === MISSING_DEPARTURE_MESSAGE);
}

function unresolved(city: string, countryCode: string | null = null): TripQueryPlan["origin"] {
  return { raw: city, label: city, countryCode, duffel: null, nuitee: null, confidence: 0, alternatives: [] };
}

/** Keep the displayed route and saved profiles in step with a corrected departure city. */
export function syncRecoveredOrigin(meta: Obj, origin: TripQueryPlan["origin"]): Obj {
  const next: Obj = { ...meta };
  const city = origin.raw;
  const old = meta.plan?.origin?.raw || "";
  const previous = tripOrigins(meta);
  next.plan = { ...meta.plan, origin };
  const others = previous.filter((o) => !sameCityName(o, old) && !sameCityName(o, city));
  if (meta.plan?.origins?.length) next.plan.origins = [city, ...others];
  if (Array.isArray(meta.plan?.flightLegs)) {
    const legs = meta.plan.flightLegs as Obj[];
    next.plan.flightLegs = legs.map((leg, i) => ({
      ...leg,
      ...(i === 0 && sameCityName(leg.origin, old) ? { origin: city } : {}),
      ...(i === legs.length - 1 && i > 0 && sameCityName(leg.destination, old) ? { destination: city } : {}),
    }));
  }
  if (typeof meta.origin === "string") next.origin = city;
  if (origin.countryCode) next.originCountryCode = origin.countryCode;
  const profile = (p: Obj): Obj => ({ ...p, origin: city, origins: [city, ...others], originFlexible: false });
  if (meta.intakeProfile) next.intakeProfile = profile(meta.intakeProfile);
  if (meta.tripBrief) {
    const brief = meta.tripBrief;
    const dest = String(brief.destination || meta.plan?.destination?.raw || "");
    const from = city.split(",")[0]!.trim();
    const to = dest.split(",")[0]!.trim();
    next.tripBrief = {
      ...brief,
      origin: city,
      ...(typeof brief.route === "string" && !isMultiCity(meta.plan?.flightType)
        ? { route: from + " → " + to + (brief.route.includes(" · ") ? brief.route.slice(brief.route.indexOf(" · ")) : "") }
        : {}),
      ...(typeof brief.summary === "string" && old
        ? { summary: brief.summary.replace(old.split(",")[0]!.trim() + " to " + to, from + " to " + to) }
        : {}),
      ...(brief.profile ? { profile: profile(brief.profile) } : {}),
    };
  }
  return next;
}

function signature(trip: Trip): string {
  const m = (trip.metadata || {}) as Obj;
  return JSON.stringify([
    trip.startDate, trip.endDate, m.plan?.origin?.raw, m.plan?.origin?.duffel?.iataCode,
    m.plan?.origins || null, m.plan?.destination?.raw, m.plan?.party,
    m.plan?.flightType, m.plan?.dates?.anchorDepart, m.plan?.dates?.anchorReturn,
  ]);
}

export async function recoverTripFlights(
  db: TravisDb,
  tripId: string,
  memberId: string,
  options: {
    automatic?: boolean;
    origin?: string;
    hint?: { city: string; countryCode?: string } | null;
  } = {},
): Promise<FlightRecoveryResult> {
  const pending = inflight.get(tripId);
  if (pending) {
    const result = await pending;
    if (!options.origin) return result;
    // A captain-selected origin must not be lost behind an automatic search.
    return recoverTripFlights(db, tripId, memberId, options);
  }
  const run = recover(db, tripId, memberId, options).finally(() => inflight.delete(tripId));
  inflight.set(tripId, run);
  return run;
}

async function recover(
  db: TravisDb,
  tripId: string,
  memberId: string,
  options: { automatic?: boolean; origin?: string; hint?: { city: string; countryCode?: string } | null },
): Promise<FlightRecoveryResult> {
  const [trip] = await db.select().from(schema.trips).where(eq(schema.trips.id, tripId)).limit(1);
  if (!trip) throw new FlightRecoveryError("Trip not found", 404);
  const meta = (trip.metadata || {}) as Obj;
  const currentStatus = (meta.flightSearchStatus || null) as FlightSearchStatus | null;
  if (!meta.plan) throw new FlightRecoveryError("This trip has no saved plan yet.", 409);
  if ((await bookedKinds(db, trip.id)).flight) {
    if (options.automatic) return { recovered: false, flightSearchStatus: currentStatus };
    throw new FlightRecoveryError("This trip already has booked flights.", 409);
  }
  const existing = await db.select({ id: schema.exploreItems.id }).from(schema.exploreItems)
    .where(and(eq(schema.exploreItems.tripId, trip.id), eq(schema.exploreItems.category, "flight"))).limit(1);
  if (existing.length) return { recovered: true, flightSearchStatus: currentStatus };

  const plan = structuredClone(meta.plan) as Obj;
  const dest = firstDestination(plan);
  const missing = needsDepartureCity(meta);
  const origins = tripOrigins(meta);
  const other = origins.find((o) => !sameFlightPlace({ raw: o, label: o }, dest));
  let nextOrigin: TripQueryPlan["origin"] | null = null;

  if (options.origin) {
    const resolved = await resolveLocation(options.origin, "flight_origin");
    if (!resolved.duffel?.iataCode) throw new FlightRecoveryError("Couldn't find an airport for that city.");
    if (sameFlightPlace(resolved, dest)) throw new FlightRecoveryError("Choose a departure city different from the destination.");
    nextOrigin = resolved;
  } else if (missing) {
    const chat = Array.isArray(meta.travisChat) ? meta.travisChat : [];
    const oldName = String(plan.origin?.raw || "");
    if (other) {
      nextOrigin = unresolved(other);
    } else {
      // The existing build flow uses the captain's location when no departure city was given.
      const hint = options.hint;
      const explicit = statedDeparture(chat, oldName);
      if (hint?.city && !explicit && !sameCityName(hint.city, dest.raw) && !sameCityName(hint.city, dest.label)) {
        const resolved = await resolveLocation(hint.city, "flight_origin", hint.countryCode);
        if (resolved.duffel?.iataCode && !sameFlightPlace(resolved, dest)) nextOrigin = resolved;
      }
    }
    if (!nextOrigin) {
      return { recovered: false, flightSearchStatus: { status: "skipped", message: MISSING_DEPARTURE_MESSAGE } };
    }
  }

  if (options.automatic) {
    if (meta.flightRecoveryAttempted || meta.intakeProfile?.skippedCategories?.includes("flights")) {
      return { recovered: false, flightSearchStatus: currentStatus };
    }
    if (currentStatus?.status !== "error" && !missing) {
      return { recovered: false, flightSearchStatus: currentStatus };
    }
    if (currentStatus?.message === "Flight search isn't set up right now." ||
        currentStatus?.message === "The flight provider refused the search. Access to flights may not be enabled.") {
      return { recovered: false, flightSearchStatus: currentStatus };
    }
    // Save the attempt before calling the provider so reloads and other tabs don't repeat it.
    const claimed = await db.transaction(async (tx) => {
      const [locked] = await tx.select().from(schema.trips).where(eq(schema.trips.id, trip.id)).for("update");
      if (!locked) throw new FlightRecoveryError("Trip not found", 404);
      const latest = (locked.metadata || {}) as Obj;
      if (latest.flightRecoveryAttempted) return false;
      await tx.update(schema.trips).set({
        metadata: { ...latest, flightRecoveryAttempted: new Date().toISOString() },
      }).where(eq(schema.trips.id, trip.id));
      return true;
    });
    if (!claimed) return { recovered: false, flightSearchStatus: currentStatus };
  }

  const prepared = nextOrigin ? syncRecoveredOrigin(meta, nextOrigin) : meta;
  const searchPlan = structuredClone(prepared.plan) as TripQueryPlan;
  const result = await runSearchOrchestrator(searchPlan, {
    skipStays: true,
    skipActivities: true,
    enableCurationBrowse: false,
    hideTestInventory: process.env.NODE_ENV === "production",
    ...(nextOrigin ? { origins: [nextOrigin.raw, ...origins.filter((o) =>
      !sameCityName(o, nextOrigin!.raw) && !sameCityName(o, plan.origin?.raw))] } : {}),
  });
  const flights = recommendationsToExploreItems({
    plan: result.plan,
    recommendations: result.recommendations,
    dateMatrix: result.dateMatrix,
    advocacyHighlights: result.advocacyHighlights,
  }).filter((item) => item.category === "flight");
  const flightStatus: FlightSearchStatus = result.recommendations.flightSearchStatus || {
    status: flights.length ? "ok" : "empty",
    message: flights.length ? null : "No flights were found for this route and these dates.",
  };

  return await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(schema.trips).where(eq(schema.trips.id, trip.id)).for("update");
    if (!locked) throw new FlightRecoveryError("Trip not found", 404);
    if (signature(locked) !== signature(trip)) {
      throw new FlightRecoveryError("The trip changed while searching. Try again.", 409);
    }
    let latest = (locked.metadata || {}) as Obj;
    const already = await tx.select({ id: schema.exploreItems.id }).from(schema.exploreItems)
      .where(and(eq(schema.exploreItems.tripId, trip.id), eq(schema.exploreItems.category, "flight"))).limit(1);
    if (already.length) return { recovered: true, flightSearchStatus: latest.flightSearchStatus || null };

    if (nextOrigin) {
      latest = syncRecoveredOrigin(latest, result.plan.origin?.duffel ? result.plan.origin : nextOrigin);
    }
    if (flights.length) {
      await tx.insert(schema.exploreItems).values(flights.map((item) => ({
        tripId: trip.id,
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

    const saved = { ...latest, flightSearchStatus: flightStatus } as Obj;
    if (flights.length) {
      const oldRows: DateMatrixRow[] = Array.isArray(latest.dateMatrix) ? latest.dateMatrix : [];
      const state = dateStateFromTrip(latest, locked);
      const multi = isMultiCity(plan.flightType);
      const rows = oldRows.map((row) => {
        let flightTotal = result.dateMatrix.find((r) => r.depart === row.depart && r.return === row.return)?.flightTotal ?? null;
        if (multi) {
          const shift = state.anchor
            ? Math.round((Date.parse(row.depart) - Date.parse(state.anchor.depart)) / 86400000)
            : 0;
          const mine = flights.filter((f) => {
            const m = f.metadata as Obj;
            return (m.flightLeg?.shiftDays ?? m.shiftDays ?? (m.ui?.dateKey === "d0" ? 0 : null)) === shift;
          });
          const singles = mine.filter((f) => (f.metadata as Obj).oneTicket)
            .map((f) => Number((f.metadata as Obj).offer?.totalAmount)).filter((n) => n > 0);
          const legs = new Map<number, number>();
          for (const f of mine) {
            const m = f.metadata as Obj;
            const price = Number(m.offer?.totalAmount);
            if (m.flightLeg && price > 0) legs.set(m.flightLeg.index, Math.min(legs.get(m.flightLeg.index) ?? Infinity, price));
          }
          const expected = Array.isArray(plan.flightLegs) ? plan.flightLegs.length : 0;
          const split = legs.size && (!expected || legs.size >= expected || legs.size === 2)
            ? [...legs.values()].reduce((a, b) => a + b, 0) : null;
          const candidates = [...singles, ...(split != null ? [split] : [])];
          flightTotal = candidates.length ? Math.min(...candidates) : (shift === 0 ? flightTotal : null);
        }
        if (flightTotal == null) return row;
        const tripTotal = row.stayTotal != null ? flightTotal + row.stayTotal : null;
        return { ...row, flightTotal, tripTotal, complete: tripTotal != null, savingsVsAnchor: null, savingsPerPerson: null };
      });
      const anchor = rows.find((r) => state.anchor && r.depart === state.anchor.depart && r.return === state.anchor.return)
        || rows.find((r) => r.isAnchor);
      const travelers = latest.plan?.party?.travelers || 1;
      saved.dateMatrix = rows.map((r) => {
        if (!anchor?.complete || !r.complete || anchor.tripTotal == null || r.tripTotal == null) return r;
        const savings = Math.round((anchor.tripTotal - r.tripTotal) * 100) / 100;
        return { ...r, savingsVsAnchor: savings, savingsPerPerson: Math.round(savings / Math.max(1, travelers) * 100) / 100 };
      });
      const cheapestFlight = anchor?.flightTotal != null
        ? perPersonAmount(anchor.flightTotal, travelers)
        : result.recommendations.perPerson?.cheapestFlight ?? null;
      const cheapestStay = latest.perPerson?.cheapestStay ?? null;
      saved.perPerson = {
        ...(latest.perPerson || {}),
        cheapestFlight,
        tripEstimate: cheapestFlight != null && cheapestStay != null ? cheapestFlight + cheapestStay : null,
      };
    }
    await tx.update(schema.trips).set({ metadata: saved, updatedAt: new Date() }).where(eq(schema.trips.id, trip.id));
    return { recovered: flights.length > 0, flightSearchStatus: flightStatus };
  });
}
