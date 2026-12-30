/**
 * Map plan-from-chat ranked recommendations into Postgres explore_items rows
 * and back into Explore UI shapes (FLIGHTS / STAYS compatible).
 */
import type {
  AdvocacyHighlight,
  DateMatrixRow,
  RankedStayOption,
  TripQueryPlan,
} from "@/lib/ai/trip-planner";
import type { OrchestratorRecommendations } from "@/lib/ai/search-orchestrator";
import { isFreeCancel, type NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption } from "@/lib/providers/nuitee";
import { flightHubLabel, flightHubsFor } from "@/lib/providers/flight-hubs";
import { isGenericInterest } from "@/lib/trips/activity-interests";
import { exclusiveFlightBadges, flightBadgeFacts, showTestFlightInventory } from "@/lib/trips/flight-badges";


function isVaguePlacePhrase(title: string): boolean {
  const raw = String(title || "").trim();
  const t = raw.toLowerCase();
  if (!t) return true;
  if (/\blike\b/.test(t)) return true;
  if (
    /^(nightlife|food|foodie|art|culture|museums?|art museums?|shopping|beach|beaches|nature|history|music|bars?|restaurants?|tapas|local food|street food|sightseeing|adventure|relaxing|party|parties|clubs?|cafes?|markets?)$/.test(
      t,
    )
  ) {
    return true;
  }
  const words = raw.split(/\s+/);
  const hasProperNoun = words.slice(1).some((w) => /^[A-ZÀ-Þ]/.test(w));
  return /\band\b/.test(t) && !hasProperNoun;
}


export type FlightBucketKey =
  | "best_overall"
  | "cheapest"
  | "fastest_nonstop"
  | "best_refundable_value";

export type StayBucketKey = "best_overall" | "cheapest" | "best_refundable_value";

export type ExploreItemInsert = {
  category: "flight" | "stay" | "activity" | "food";
  provider?: string | null;
  externalId?: string | null;
  title: string;
  priceMinor?: number | null;
  currency?: string | null;
  cancellationPolicy?: Record<string, unknown> | null;
  location?: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
};

/** Intake-seeded anchors / wish-list items must survive plan hydration. */
export function isItinerarySeedExploreItem(item: {
  provider?: string | null;
  metadata?: Record<string, unknown> | null;
}): boolean {
  if (item.provider === "intake") return true;
  const meta = item.metadata || {};
  if (meta.itinerary && typeof meta.itinerary === "object") return true;
  if (meta.kind === "anchor" || meta.kind === "wish") return true;
  if (meta.locked === true) return true;
  return false;
}

export type TripPlanSnapshot = {
  plan: TripQueryPlan;
  recommendations: OrchestratorRecommendations;
  dateMatrix: DateMatrixRow[];
  advocacyHighlights: AdvocacyHighlight[];
};

function toMinor(amount: number | string | null | undefined): number | null {
  if (amount == null) return null;
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

function formatIsoDuration(iso: string | null | undefined): string {
  if (!iso) return "";
  const match = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/i);
  if (!match) return iso;
  const h = Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0);
  const m = Number(match[3] ?? 0);
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  if (m) return `${m}m`;
  return iso;
}

function clockFromIso(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = iso.includes("T") ? iso.split("T")[1] : iso;
  return (t || "").slice(0, 5);
}

function formatDateLabel(depart: string, ret: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };
  return `${fmt(depart)} – ${fmt(ret)}`;
}

function planNights(plan: TripQueryPlan): number {
  const anchor = plan.dates.matrix.find((d) => d.isAnchor) || plan.dates.matrix[0];
  return Math.max(1, anchor?.nights || 1);
}

/** AI fit rank and one short grounded reason, present only when the analysis picked this option. */
function aiFit(option: unknown): { aiRank?: number; aiReason?: string } {
  const o = (option || {}) as { aiRank?: unknown; aiReason?: unknown };
  if (typeof o.aiRank !== "number" || !Number.isFinite(o.aiRank)) return {};
  const reason = typeof o.aiReason === "string" ? o.aiReason.replace(/\u2014/g, ",").replace(/\s+/g, " ").trim().slice(0, 140) : "";
  return { aiRank: o.aiRank, ...(reason ? { aiReason: reason } : {}) };
}

function arrivalAirportNote(offer: NormalizedFlightOffer, plan: TripQueryPlan): { arrivalNote?: string } {
  const out = offer.slices[0];
  const actual = out?.segments?.[out.segments.length - 1]?.destination || out?.destination;
  if (!actual) return {};
  const dest = plan.destination;
  const place = (dest?.raw || dest?.label || "").split(",")[0]!.trim();
  const nearby = dest?.duffel?.nearby;
  if (nearby && actual === dest.duffel?.iataCode) {
    return { arrivalNote: "Lands at " + nearby.airportName + " (" + actual + "), about " + nearby.distanceKm + " km from " + place };
  }
  if (dest?.duffel?.iataCode && actual !== dest.duffel.iataCode) {
    const fallback = nearby?.alternatives.includes(actual) || flightHubsFor(dest.duffel.iataCode).includes(actual);
    if (fallback) {
      const label = flightHubLabel(actual);
      return { arrivalNote: "Lands at " + label + (place ? ", then ground transfer to " + place : "") };
    }
  }
  return {};
}

function flightUiShape(
  offer: NormalizedFlightOffer,
  plan: TripQueryPlan,
  buckets: FlightBucketKey[],
): Record<string, unknown> {
  const out = offer.slices[0];
  const ret = offer.slices[1];
  const outSeg = out?.segments?.[0];
  const retSeg = ret?.segments?.[0];
  const outLast = out?.segments?.[out.segments.length - 1];
  const retLast = ret?.segments?.[ret.segments.length - 1];
  const partyCount =
    plan.party.travelers ||
    (plan.party.adults ?? 0) + (plan.party.childrenAges?.length ?? 0);
  const travelers = Math.max(1, partyCount || 1);
  const total = Number(offer.totalAmount);
  const pp = Number.isFinite(total) ? Math.round((total / travelers) * 100) / 100 : null;
  const currency = (offer.totalCurrency || plan.currency || "USD").toUpperCase();
  const freeCancel = isFreeCancel(offer.conditions.refundBeforeDeparture);
  const hub =
    out && out.stops > 0
      ? out.segments?.[0]?.destination || out.segments?.[1]?.origin || null
      : null;
  const nights = planNights(plan);

  return {
    id: offer.id,
    airline: offer.airline.name || offer.airline.iataCode || "Flight",
    code: offer.airline.iataCode || "",
    dateKey: plan.dates.matrix.find((d) => d.isAnchor)?.id || "anchor",
    dates: formatDateLabel(plan.dates.anchorDepart, plan.dates.anchorReturn),
    nights,
    stops: offer.stops,
    hub,
    outDep: clockFromIso(outSeg?.departingAt),
    outArr: clockFromIso(outLast?.arrivingAt),
    outDur: formatIsoDuration(out?.duration || offer.duration),
    retDep: clockFromIso(retSeg?.departingAt),
    retArr: clockFromIso(retLast?.arrivingAt),
    retDur: formatIsoDuration(ret?.duration),
    weddingClash: false,
    oneWay: offer.slices.length < 2,
    sliceCount: offer.slices.length,
    flightType: (plan as TripQueryPlan & { flightType?: string }).flightType || "round_trip",
    legs: offer.slices.map((sl) => {
      const first = sl.segments?.[0];
      const last = sl.segments?.[sl.segments.length - 1];
      return {
        from: sl.origin || first?.origin || "",
        to: sl.destination || last?.destination || "",
        dep: clockFromIso(first?.departingAt),
        arr: clockFromIso(last?.arrivingAt),
        dur: formatIsoDuration(sl.duration),
        stops: sl.stops,
        hub: sl.stops > 0 ? first?.destination || "" : "",
        date: (first?.departingAt || "").slice(0, 10),
      };
    }),
    ...(offer.isTestInventory ? { isTestInventory: true } : {}),
    fareNote: buckets.includes("best_refundable_value")
      ? (freeCancel ? "Free cancel friendly" : "Refundable with fee")
      : buckets.includes("cheapest")
        ? "Cheapest pick"
        : buckets.includes("fastest_nonstop")
          ? "Fastest nonstop"
          : "Best overall",
    currency,
    ppAmount: pp,
    groupAmount: Number.isFinite(total) ? Math.round(total) : null,
    ppUsd: pp,
    groupUsd: Number.isFinite(total) ? Math.round(total) : null,
    ...(offer.splitBooking && offer.splitBooking.parties.length > 1
      ? {
          splitBooking: {
            ticketCount: offer.splitBooking.ticketCount,
            parties: offer.splitBooking.parties.map((party, i) => ({
              label: "Ticket " + String(i + 1),
              passengers: party.passengers,
              amount: Math.round(Number(party.totalAmount)),
              currency: party.currency,
            })),
          },
        }
      : {}),
    ...(offer.departureHub ? { departureHub: offer.departureHub } : {}),
    ...arrivalAirportNote(offer, plan),
    ...aiFit(offer),
    confirmed: true,
    statusLabel: "Live fare",
    freeCancel,
    buckets,
    rankBadges: buckets.map((b) => {
      if (b === "best_overall") return "Best";
      if (b === "cheapest") return "Cheapest";
      if (b === "fastest_nonstop") return "Fastest";
      return freeCancel ? "Free Cancel" : "Refundable";
    }),
  };
}

function stayUiShape(
  stay: RankedStayOption | NormalizedStayOption,
  plan: TripQueryPlan,
  buckets: StayBucketKey[],
): Record<string, unknown> {
  const amounts = stay.rates
    .map((r) => r.totalAmount)
    .filter((n): n is number => typeof n === "number");
  const cheapest = amounts.length ? Math.min(...amounts) : null;
  const cheapestRate = stay.rates
    .filter((r) => typeof r.totalAmount === "number")
    .sort((a, b) => (a.totalAmount ?? Infinity) - (b.totalAmount ?? Infinity))[0];
  const payableAtProperty = cheapestRate?.payableAtProperty ?? stay.rates.find((r) => r.payableAtProperty)?.payableAtProperty ?? null;
  const nights = planNights(plan);
  const travelers = Math.max(1, plan.party.travelers || 1);
  const hasRfn = stay.rates.some((r) => r.cancellationPolicies.refundableTag === "RFN");
  const perNight =
    cheapest != null ? Math.round((cheapest / nights) * 100) / 100 : null;
  const pp =
    cheapest != null
      ? Math.round((cheapest / travelers) * 100) / 100
      : null;

  const nightly =
    cheapest != null ? Math.round((cheapest / nights) * 100) / 100 : null;
  const whyThisPick =
    "whyThisPick" in stay && typeof stay.whyThisPick === "string"
      ? stay.whyThisPick
      : null;

  return {
    id: `stay-${stay.hotelId}`,
    hotelId: stay.hotelId,
    checkIn: plan.dates.anchorDepart,
    checkOut: plan.dates.anchorReturn,
    name: stay.name || "Stay",
    area: stay.city || plan.destination.label || "",
    hood: stay.city || plan.destination.label || "",
    category: "hotel",
    nights,
    currency: (stay.currency || plan.currency || "USD").toUpperCase(),
    priceUsd: cheapest,
    nightUsd: perNight,
    ...(payableAtProperty ? { payableAtProperty } : {}),
    nightlyTotalUsd: nightly,
    sevenNightUsd: cheapest,
    ppUsd: pp,
    lat: stay.latitude,
    lng: stay.longitude,
    photo: stay.mainPhoto || "",
    img: stay.mainPhoto || "",
    photos: stay.mainPhoto ? [stay.mainPhoto] : [],
    rating: stay.rating,
    stars: stay.starRating,
    freeCancel: hasRfn,
    refundableDelta: stay.refundableDelta,
    confirmed: false,
    whyThisPick: aiFit(stay).aiReason || whyThisPick,
    note: aiFit(stay).aiReason || whyThisPick,
    ...aiFit(stay),
    editorialCue: aiFit(stay).aiReason || whyThisPick,
    buckets,
    rankBadges: buckets.map((b) => {
      if (b === "best_overall") return "Best";
      if (b === "cheapest") return "Cheapest";
      return "Free Cancel";
    }),
  };
}

/**
 * Flatten ranked buckets into unique explore_items, preserving bucket tags.
 */
export function recommendationsToExploreItems(
  snapshot: TripPlanSnapshot,
): ExploreItemInsert[] {
  const items = buildExploreItems(snapshot);
  const badges = exclusiveFlightBadges(items);
  return items.map((item) => {
    const rankBadges = badges.get(item);
    if (!rankBadges) return item;
    return {
      ...item,
      metadata: {
        ...item.metadata,
        ui: { ...((item.metadata.ui || {}) as Record<string, unknown>), rankBadges },
      },
    };
  });
}

function buildExploreItems(
  snapshot: TripPlanSnapshot,
): ExploreItemInsert[] {
  const cities = snapshot.recommendations.cities;
  if (!Array.isArray(cities) || cities.length < 2) return singleCityExploreItems(snapshot);
  const out: ExploreItemInsert[] = [];
  const seen = new Set<string>();
  for (const [i, c] of cities.entries()) {
    const items = singleCityExploreItems({
      ...snapshot,
      plan: { ...c.plan, dates: c.plan.dates },
      recommendations: {
        ...snapshot.recommendations,
        flights: { best_overall: [], cheapest: [], fastest_nonstop: [], best_refundable_value: [] } as unknown as TripPlanSnapshot["recommendations"]["flights"],
        stays: c.stays,
        places: c.places,
        friendPicks: c.friendPicks,
      },
    });
    const cityStop = { index: c.index ?? i, city: c.city, checkIn: c.checkIn, checkOut: c.checkOut, nights: c.nights };
    for (const item of items) {
      const key = `${item.category}:${item.externalId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ui = (item.metadata.ui || {}) as Record<string, unknown>;
      item.metadata = { ...item.metadata, cityStop, ui: { ...ui, cityStop } };
      out.push(item);
    }
  }
  const legFlights = snapshot.recommendations.legFlights;
  if (Array.isArray(legFlights) && legFlights.length) {
    // Per-leg multi-city flights replace the round-trip and date-option flights.
    const seenLegs = new Set<string>();
    const legs: ExploreItemInsert[] = [];
    for (const item of legFlights) {
      const tag = item.metadata.flightLeg as { index?: number; date?: string } | undefined;
      const key = `${tag?.index ?? ""}:${tag?.date ?? ""}:${item.externalId}`;
      if (item.category !== "flight" || seenLegs.has(key)) continue;
      seenLegs.add(key);
      legs.push(item);
    }
    return [...legs, ...out.filter((item) => item.category !== "flight")];
  }
  const flights = singleCityExploreItems({
    ...snapshot,
    recommendations: {
      ...snapshot.recommendations,
      stays: { best_overall: [], cheapest: [], best_refundable_value: [] } as unknown as TripPlanSnapshot["recommendations"]["stays"],
      places: [],
      friendPicks: [],
    },
  });
  // Date-option flights added inside each city pass are already in `flights`; keep one copy of each.
  const flightKeys = new Set(flights.filter((f) => f.category === "flight").map((f) => `${f.externalId}:${String(((f.metadata.ui || {}) as Record<string, unknown>).dateKey || "")}`));
  const rest = out.filter((item) => {
    if (item.category !== "flight") return true;
    const key = `${item.externalId}:${String(((item.metadata.ui || {}) as Record<string, unknown>).dateKey || "")}`;
    if (flightKeys.has(key)) return false;
    flightKeys.add(key);
    return true;
  });
  return [...flights, ...rest];
}

function singleCityExploreItems(
  snapshot: TripPlanSnapshot,
): ExploreItemInsert[] {
  const { plan, recommendations } = snapshot;
  const flightBuckets: Record<string, FlightBucketKey[]> = {};
  const flightOffers: Record<string, NormalizedFlightOffer> = {};

  const addFlight = (bucket: FlightBucketKey, offers: NormalizedFlightOffer[]) => {
    for (const offer of offers) {
      if (!offer?.id) continue;
      flightOffers[offer.id] = offer;
      const prev = flightBuckets[offer.id] || [];
      if (!prev.includes(bucket)) prev.push(bucket);
      flightBuckets[offer.id] = prev;
    }
  };

  addFlight("best_overall", recommendations.flights.best_overall);
  addFlight("cheapest", recommendations.flights.cheapest);
  addFlight("fastest_nonstop", recommendations.flights.fastest_nonstop);
  addFlight("best_refundable_value", recommendations.flights.best_refundable_value);

  const stayBuckets: Record<string, StayBucketKey[]> = {};
  const stayOffers: Record<string, RankedStayOption> = {};

  const addStay = (bucket: StayBucketKey, stays: RankedStayOption[]) => {
    for (const stay of stays) {
      if (!stay?.hotelId) continue;
      const prevStay = stayOffers[stay.hotelId];
      stayOffers[stay.hotelId] = {
        ...stay,
        whyThisPick: stay.whyThisPick || prevStay?.whyThisPick,
      };
      const prev = stayBuckets[stay.hotelId] || [];
      if (!prev.includes(bucket)) prev.push(bucket);
      stayBuckets[stay.hotelId] = prev;
    }
  };

  addStay("best_overall", recommendations.stays.best_overall);
  addStay("cheapest", recommendations.stays.cheapest);
  addStay("best_refundable_value", recommendations.stays.best_refundable_value);

  const items: ExploreItemInsert[] = [];

  const placeCategory = (types: string[] | undefined): "activity" | "food" => {
    const hay = (types || []).join(" ").toLowerCase();
    if (
      /restaurant|cafe|coffee|bar|bakery|food|meal|dining|night_club|wine|brewery/.test(
        hay,
      )
    ) {
      return "food";
    }
    return "activity";
  };

  const seenPlaces = new Set<string>();
  const addPlacePin = (
    pin: {
      placeId?: string;
      name?: string;
      address?: string | null;
      lat?: number | null;
      lng?: number | null;
      rating?: number | null;
      types?: string[];
      exploreCategory?: "activity" | "food";
      source?: string;
      discoveryTier?: string;
      editorialCue?: string;
      sourceUrl?: string;
      curatedFromBrowse?: boolean;
      consensusScore?: number;
      bookingUrl?: string;
      bookingChannel?: string;
    },
    kind: "place" | "friend_pick",
  ) => {
    // Lodging pins (stay fallback when Places is unavailable, curated hotels)
    // belong in Stays, never in Activities or Food.
    const pinTypes = (pin.types || []).join(" ").toLowerCase();
    if (
      pin.source === "stay" ||
      String(pin.placeId || "").startsWith("stay:") ||
      /\blodging\b|\bhotel\b/.test(pinTypes)
    ) {
      return;
    }
    const externalId =
      pin.placeId ||
      `place:${(pin.name || "place").toLowerCase().replace(/\s+/g, "-")}`;
    if (!pin.name || seenPlaces.has(externalId)) return;
    // Vague interest phrases with no coordinates are not places.
    if (pin.lat == null && pin.lng == null && (isVaguePlacePhrase(pin.name) ||
      isGenericInterest(pin.name, { destination: plan.destination?.label || plan.destination?.raw, interests: plan.activities?.interests || [] }))) return;
    seenPlaces.add(externalId);
    const category = pin.exploreCategory === "activity" || pin.exploreCategory === "food"
      ? pin.exploreCategory
      : placeCategory(pin.types);
    // Curated badge / guide provider only when a real browsed citation backs it.
    const curated = Boolean(pin.curatedFromBrowse && pin.sourceUrl);
    items.push({
      category,
      provider: pin.source === "google_places"
        ? "google_places"
        : curated
          ? "curated"
          : pin.source === "engine"
            ? "google_places"
            : "curated",
      externalId,
      title: pin.name,
      priceMinor: null,
      currency: plan.currency || "USD",
      cancellationPolicy: null,
      location: {
        lat: pin.lat ?? null,
        lng: pin.lng ?? null,
        address: pin.address ?? null,
      },
      metadata: {
        buckets: kind === "friend_pick"
          ? ["friend_pick"]
          : curated
            ? ["curated"]
            : ["places"],
        pin,
        ui: {
          id: externalId,
          name: pin.name,
          category,
          rating: pin.rating ?? null,
          discoveryTier: pin.discoveryTier || null,
          editorialCue: curated ? pin.editorialCue || null : pin.editorialCue || null,
          sourceUrl: curated ? pin.sourceUrl || null : null,
          curatedFromBrowse: curated,
          consensusScore: pin.consensusScore ?? null,
          bookingUrl: pin.bookingUrl || null,
          bookingChannel: pin.bookingChannel || null,
          friendPick: kind === "friend_pick",
          // Guide badge only for real browse citations (or friend picks).
          fromGuide: curated,
          guideBadge: curated ? pin.editorialCue || "From guide" : null,
          guideSourceUrl: curated ? pin.sourceUrl || null : null,
        },
      },
    });
  };

  for (const [id, offer] of Object.entries(flightOffers)) {
    const buckets = flightBuckets[id] || [];
    const refund = offer.conditions.refundBeforeDeparture;
    items.push({
      category: "flight",
      provider: "duffel",
      externalId: id,
      title:
        offer.airline.name ||
        offer.airline.iataCode ||
        `${plan.origin.duffel?.iataCode || plan.origin.label} → ${plan.destination.duffel?.iataCode || plan.destination.label}`,
      priceMinor: toMinor(offer.totalAmount),
      currency: offer.totalCurrency || plan.currency || "USD",
      cancellationPolicy: refund
        ? {
            allowed: refund.allowed,
            penaltyAmount: refund.penaltyAmount,
            penaltyCurrency: refund.penaltyCurrency,
          }
        : null,
      location: {
        origin: plan.origin,
        destination: plan.destination,
      },
      metadata: {
        buckets,
        offer,
        ui: flightUiShape(offer, plan, buckets),
      },
    });
  }

  for (const alt of recommendations.dateOptionFlights || []) {
    for (const item of alt.items || []) {
      if (item.category !== "flight") continue;
      if (items.some((x) => x.category === "flight" && x.externalId === item.externalId)) continue;
      items.push(item);
    }
  }
  for (const item of recommendations.dateOptionStays || []) {
    if (item.category === "stay" && !items.some((x) => x.category === "stay" && x.externalId === item.externalId)) {
      items.push(item);
    }
  }

  for (const [hotelId, stay] of Object.entries(stayOffers)) {
    const buckets = stayBuckets[hotelId] || [];
    const amounts = stay.rates
      .map((r) => r.totalAmount)
      .filter((n): n is number => typeof n === "number");
    const cheapest = amounts.length ? Math.min(...amounts) : null;
    items.push({
      category: "stay",
      provider: "nuitee",
      externalId: hotelId,
      title: stay.name || "Stay",
      priceMinor: toMinor(cheapest),
      currency: stay.currency || plan.currency || "USD",
      cancellationPolicy: {
        refundableDelta: stay.refundableDelta,
        hasFreeCancel: stay.rates.some(
          (r) => r.cancellationPolicies.refundableTag === "RFN",
        ),
      },
      location: {
        lat: stay.latitude,
        lng: stay.longitude,
        city: stay.city,
        country: stay.country,
        address: stay.address,
      },
      metadata: {
        buckets,
        stay,
        ui: stayUiShape(stay, plan, buckets),
      },
    });
  }

  for (const pin of recommendations.friendPicks || []) {
    addPlacePin(pin, "friend_pick");
  }
  for (const pin of recommendations.places || []) {
    addPlacePin(pin, "place");
  }

  return items;
}

/**
 * C3: Explore sections are never blank without an explicit Travis rebuild CTA.
 * Returns per-section state for create / hydrate tests and UI wiring.
 */
export function exploreSectionPresence(input: {
  stays?: number;
  food?: number;
  activities?: number;
  flights?: number;
}): Record<"stays" | "food" | "activities" | "flights", "ready" | "empty_cta"> {
  return {
    stays: (input.stays || 0) > 0 ? "ready" : "empty_cta",
    food: (input.food || 0) > 0 ? "ready" : "empty_cta",
    activities: (input.activities || 0) > 0 ? "ready" : "empty_cta",
    flights: (input.flights || 0) > 0 ? "ready" : "empty_cta",
  };
}

/** Trip-level metadata saved next to the explore_items. */
export function planSnapshotMetadata(snapshot: TripPlanSnapshot): Record<string, unknown> {
  return {
    plan: snapshot.plan,
    dateMatrix: snapshot.dateMatrix || [],
    advocacyHighlights: snapshot.advocacyHighlights || [],
    perPerson: snapshot.recommendations.perPerson ?? null,
  };
}

export type LiveExplorePayload = {
  trip: {
    id: string;
    slug: string;
    title: string;
    destination: string | null;
    startDate: string | null;
    endDate: string | null;
    currency: string;
    status: string;
    metadata: Record<string, unknown>;
  };
  members: Array<{
    id: string;
    displayName: string;
    role: string;
    avatarUrl: string | null;
    userId: string | null;
  }>;
  exploreItems: Array<{
    id: string;
    category: string;
    provider: string | null;
    externalId: string | null;
    title: string;
    priceMinor: number | null;
    currency: string | null;
    cancellationPolicy: Record<string, unknown> | null;
    location: Record<string, unknown> | null;
    metadata: Record<string, unknown>;
  }>;
  flights: Record<string, unknown>[];
  stays: Record<string, unknown>[];
  dateMatrix: DateMatrixRow[];
  advocacyHighlights: AdvocacyHighlight[];
  buckets: {
    flights: Record<FlightBucketKey, string[]>;
    stays: Record<StayBucketKey, string[]>;
  };
};

export function exploreItemsToLivePayload(input: {
  trip: LiveExplorePayload["trip"];
  members: LiveExplorePayload["members"];
  exploreItems: LiveExplorePayload["exploreItems"];
}): LiveExplorePayload {
  const flights: Record<string, unknown>[] = [];
  const stays: Record<string, unknown>[] = [];
  const flightBuckets: Record<FlightBucketKey, string[]> = {
    best_overall: [],
    cheapest: [],
    fastest_nonstop: [],
    best_refundable_value: [],
  };
  const stayBuckets: Record<StayBucketKey, string[]> = {
    best_overall: [],
    cheapest: [],
    best_refundable_value: [],
  };

  // Always recompute after merging every leg and date option, including saved trips.
  const flightBadges = exclusiveFlightBadges(input.exploreItems, { trip: input.trip });
  const showTests = showTestFlightInventory();
  for (const item of input.exploreItems) {
    const meta = item.metadata || {};
    if (item.category === "flight") {
      const ui = (meta.ui as Record<string, unknown> | undefined) || {
        id: item.externalId || item.id,
        airline: item.title,
        ppUsd:
          item.priceMinor != null
            ? Math.round(item.priceMinor) / 100
            : null,
        freeCancel: Boolean(
          (item.cancellationPolicy as { allowed?: boolean } | null)?.allowed,
        ),
        buckets: meta.buckets || [],
      };
      const badgeFacts = flightBadgeFacts(item);
      const testInventory = Boolean(badgeFacts.test);
      if (testInventory && !showTests) continue;
      flights.push({
        ...ui,
        ...(meta.flightLeg && !ui.flightLeg ? { flightLeg: meta.flightLeg } : {}),
        ...(meta.oneTicket && !ui.oneTicket ? { oneTicket: true } : {}),
        ...(badgeFacts.aiRank != null ? { aiRank: badgeFacts.aiRank } : {}),
        ...(testInventory ? { isTestInventory: true } : {}),
        ...(meta.datePair ? { datePair: meta.datePair } : {}),
        ...(typeof meta.shiftDays === "number" ? { shiftDays: meta.shiftDays } : {}),
        freeCancel: badgeFacts.refundable,
        badgeFacts,
        rankBadges: flightBadges.get(item) || [],
        showTestBadge: process.env.NODE_ENV === "development" && testInventory,
        exploreItemId: item.id,
      });
      const buckets = (meta.buckets as FlightBucketKey[] | undefined) || [];
      for (const b of buckets) {
        if (flightBuckets[b] && ui.id) flightBuckets[b].push(String(ui.id));
      }
    } else if (item.category === "stay") {
      const ui = (meta.ui as Record<string, unknown> | undefined) || {
        id: item.externalId ? `stay-${item.externalId}` : item.id,
        name: item.title,
        priceUsd:
          item.priceMinor != null
            ? Math.round(item.priceMinor) / 100
            : null,
        freeCancel: Boolean(
          (item.cancellationPolicy as { hasFreeCancel?: boolean } | null)
            ?.hasFreeCancel,
        ),
        buckets: meta.buckets || [],
      };
      stays.push({ ...ui, ...(meta.datePair ? { datePair: meta.datePair } : {}), exploreItemId: item.id });
      const buckets = (meta.buckets as StayBucketKey[] | undefined) || [];
      for (const b of buckets) {
        if (stayBuckets[b] && ui.id) stayBuckets[b].push(String(ui.id));
      }
    }
  }

  const metadata = input.trip.metadata || {};
  return {
    trip: input.trip,
    members: input.members,
    exploreItems: input.exploreItems,
    flights,
    stays,
    dateMatrix: Array.isArray(metadata.dateMatrix)
      ? (metadata.dateMatrix as DateMatrixRow[])
      : [],
    advocacyHighlights: Array.isArray(metadata.advocacyHighlights)
      ? (metadata.advocacyHighlights as AdvocacyHighlight[])
      : [],
    buckets: { flights: flightBuckets, stays: stayBuckets },
  };
}
