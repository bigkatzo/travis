/**
 * Map plan-from-chat ranked recommendations into Postgres explore_items rows
 * and back into Explore UI shapes (FLIGHTS / STAYS compatible).
 * Type-only imports keep this module safe for the browser bundle.
 */
import type { AdvocacyHighlight, DateMatrixRow, TripQueryPlan } from "@/lib/ai/trip-planner";
import type { OrchestratorRecommendations } from "@/lib/ai/search-orchestrator";
import type { NormalizedFlightOffer } from "@/lib/providers/duffel";
import type { NormalizedStayOption, NormalizedStayRate } from "@/lib/providers/nuitee";

export const FLIGHT_BUCKETS = [
  "best_overall",
  "cheapest",
  "fastest_nonstop",
  "best_refundable_value",
] as const;
export const STAY_BUCKETS = ["best_overall", "cheapest", "best_refundable_value"] as const;

export type FlightBucketKey = (typeof FLIGHT_BUCKETS)[number];
export type StayBucketKey = (typeof STAY_BUCKETS)[number];

const BUCKET_LABELS: Record<FlightBucketKey, string> = {
  best_overall: "Best",
  cheapest: "Cheapest",
  fastest_nonstop: "Fastest",
  best_refundable_value: "Free Cancel",
};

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

export type TripPlanSnapshot = {
  plan: TripQueryPlan;
  recommendations: OrchestratorRecommendations;
  dateMatrix: DateMatrixRow[];
  advocacyHighlights: AdvocacyHighlight[];
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toMinor(amount: number | string | null | undefined): number | null {
  const n = num(amount);
  return n == null || n < 0 ? null : Math.round(n * 100);
}

function currencyCode(value: string | null | undefined, fallback = "USD"): string {
  const code = String(value || "").toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : fallback;
}

/** Vote buttons split on ":", so UI ids stay URL and attribute safe. */
function uiId(prefix: string, raw: string): string {
  return `${prefix}-${raw.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 96)}`;
}

function httpUrl(value: unknown): string {
  return typeof value === "string" && /^https:\/\//i.test(value) ? value : "";
}

function formatIsoDuration(iso: string | null | undefined): string {
  if (!iso) return "";
  const match = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/i);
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

function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAYS[dt.getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

function planNights(plan: TripQueryPlan): number {
  const anchor = plan.dates.matrix.find((d) => d.isAnchor) || plan.dates.matrix[0];
  return Math.max(1, anchor?.nights || 1);
}

function anchorKey(plan: TripQueryPlan): string {
  return plan.dates.matrix.find((d) => d.isAnchor)?.id || "anchor";
}

function cityOf(label: string | null | undefined): string {
  return String(label || "").split(",")[0]!.trim();
}

function rankBadges(buckets: readonly FlightBucketKey[], freeCancel: boolean): string[] {
  const badges = buckets.filter((b) => b !== "best_refundable_value").map((b) => BUCKET_LABELS[b]);
  if (freeCancel) badges.push("Free Cancel");
  return badges;
}

function flightFreeCancel(offer: NormalizedFlightOffer): boolean {
  const refund = offer.conditions?.refundBeforeDeparture;
  if (!refund?.allowed) return false;
  return (num(refund.penaltyAmount) ?? 0) <= 0;
}

function flightUiShape(
  offer: NormalizedFlightOffer,
  plan: TripQueryPlan,
  buckets: FlightBucketKey[],
): Record<string, unknown> {
  const slices = offer.slices || [];
  const out = slices[0];
  const ret = slices[1];
  const outSegs = out?.segments || [];
  const retSegs = ret?.segments || [];
  const travelers = Math.max(1, plan.party.travelers || 1);
  const total = num(offer.totalAmount);
  const stops = Math.max(0, out?.stops ?? offer.stops ?? 0);
  const retStops = Math.max(0, ret?.stops ?? stops);
  const freeCancel = flightFreeCancel(offer);
  const refund = offer.conditions?.refundBeforeDeparture;
  const fare = [
    out?.fareBrandName || offer.cabinClassMarketingName || offer.cabinClass,
    offer.baggage?.summary,
    freeCancel ? "Free cancellation" : refund?.allowed ? "Refundable with a fee" : null,
  ].filter(Boolean);

  return {
    id: uiId("flt", offer.id.replace(/^flt-/, "")),
    airline: offer.airline?.name || offer.airline?.iataCode || "Flight",
    code: offer.airline?.iataCode || "",
    logoUrl: httpUrl(offer.airline?.logoSymbolUrl),
    origin: out?.origin || outSegs[0]?.origin || plan.origin.duffel?.iataCode || "",
    destination:
      out?.destination ||
      outSegs[outSegs.length - 1]?.destination ||
      plan.destination.duffel?.iataCode ||
      "",
    dateKey: anchorKey(plan),
    outDate: plan.dates.anchorDepart,
    retDate: plan.dates.anchorReturn,
    dates: `${dayLabel(plan.dates.anchorDepart)} – ${dayLabel(plan.dates.anchorReturn)}`,
    nights: planNights(plan),
    stops,
    retStops,
    hub: stops > 0 ? outSegs[0]?.destination || null : null,
    retHub: retStops > 0 ? retSegs[0]?.destination || null : null,
    outDep: clockFromIso(outSegs[0]?.departingAt),
    outArr: clockFromIso(outSegs[outSegs.length - 1]?.arrivingAt),
    outDur: formatIsoDuration(out?.duration || offer.duration),
    retDep: clockFromIso(retSegs[0]?.departingAt),
    retArr: clockFromIso(retSegs[retSegs.length - 1]?.arrivingAt),
    retDur: formatIsoDuration(ret?.duration),
    retDateNote: dayLabel(plan.dates.anchorReturn),
    weddingClash: false,
    fareNote: fare.join(" · "),
    currency: currencyCode(offer.totalCurrency, plan.currency),
    ppUsd: total != null ? round2(total / travelers) : null,
    groupUsd: total != null ? round2(total) : null,
    confirmed: true,
    statusLabel: "Live fare",
    freeCancel,
    buckets,
    rankBadges: rankBadges(buckets, freeCancel),
  };
}

function cheapestRate(rates: NormalizedStayRate[]): NormalizedStayRate | null {
  return (
    rates
      .filter((r) => typeof r.totalAmount === "number" && Number.isFinite(r.totalAmount))
      .sort((a, b) => a.totalAmount! - b.totalAmount!)[0] ?? null
  );
}

function isRfn(rate: NormalizedStayRate): boolean {
  return rate.cancellationPolicies?.refundableTag === "RFN";
}

function stayUiShape(
  stay: NormalizedStayOption,
  plan: TripQueryPlan,
  buckets: StayBucketKey[],
  advocacy: AdvocacyHighlight | undefined,
): Record<string, unknown> {
  const rates = stay.rates || [];
  const cheapest = cheapestRate(rates);
  const rfn = cheapestRate(rates.filter(isRfn));
  const total = cheapest?.totalAmount ?? null;
  const nights = planNights(plan);
  const travelers = Math.max(1, plan.party.travelers || 1);
  const rooms = Math.max(1, plan.party.rooms?.length || 1);
  const city = stay.city || cityOf(plan.destination.label) || "Stay";
  const photo = httpUrl(stay.mainPhoto);
  const freeCancel = Boolean(rfn);
  const delta = advocacy?.delta ?? stay.refundableDelta ?? null;
  const until = advocacy?.freeCancellationUntilGmt || rfn?.cancellationPolicies?.cancelTime || null;
  const stars = num(stay.starRating);
  const rating = num(stay.rating);
  const setup = [
    `${rooms} room${rooms === 1 ? "" : "s"}`,
    cheapest?.name,
    cheapest?.boardName,
  ].filter(Boolean);

  return {
    id: uiId("stay", stay.hotelId),
    hotelId: stay.hotelId,
    name: stay.name || "Stay",
    area: city,
    hood: city,
    zone: "other",
    address: stay.address || city,
    category: "hotel",
    categoryLabel: stars ? `${Math.round(stars)}★ hotel` : "Hotel",
    rating: rating != null ? `${rating.toFixed(1)}/10` : "",
    reviews: "",
    nights,
    currency: currencyCode(cheapest?.currency || stay.currency, plan.currency),
    priceUsd: total,
    nightlyTotalUsd: total != null ? round2(total / nights) : null,
    sevenNightUsd: total,
    ppUsd: total != null ? round2(total / travelers) : null,
    lat: num(stay.latitude),
    lng: num(stay.longitude),
    photo,
    photos: photo ? [photo] : [],
    stars,
    setup: setup.join(" · "),
    vinuelas: "",
    pros: [
      rating != null ? `${rating.toFixed(1)}/10 guest rating` : null,
      freeCancel ? "Free cancellation available" : null,
    ].filter(Boolean),
    cons: freeCancel ? [] : ["Non-refundable rate"],
    freeCancel,
    refundableDelta: delta,
    refundableDeltaPerPerson:
      advocacy?.deltaPerPerson ?? (delta != null ? round2(delta / travelers) : null),
    freeCancelUntil: until,
    confirmed: false,
    statusLabel: "",
    buckets,
    rankBadges: rankBadges(buckets, freeCancel),
  };
}

type Ranked<T, K extends string> = { item: T; buckets: K[]; ranks: Partial<Record<K, number>> };

function collectBuckets<T, K extends string>(
  keys: readonly K[],
  source: Partial<Record<K, T[]>> | undefined,
  idOf: (item: T) => string | undefined,
): Map<string, Ranked<T, K>> {
  const out = new Map<string, Ranked<T, K>>();
  for (const key of keys) {
    const list = Array.isArray(source?.[key]) ? source![key]! : [];
    list.forEach((item, index) => {
      const id = item ? idOf(item) : undefined;
      if (!id) return;
      const entry: Ranked<T, K> = out.get(id) ?? { item, buckets: [], ranks: {} };
      if (!entry.buckets.includes(key)) {
        entry.buckets.push(key);
        entry.ranks[key] = index;
      }
      out.set(id, entry);
    });
  }
  return out;
}

const FOOD_TYPES = /restaurant|cafe|bar|bakery|food|meal|coffee/;

function placeSection(types: string[]): string {
  const t = types.join(" ");
  if (/museum|art_gallery|church|landmark|tourist_attraction|historical/.test(t)) return "culture";
  if (/park|beach|garden|hiking|natural/.test(t)) return "outdoors";
  if (/store|shopping|mall/.test(t)) return "business";
  return "entertainment";
}

/**
 * Flatten ranked buckets into unique explore_items, preserving bucket order.
 */
export function recommendationsToExploreItems(snapshot: TripPlanSnapshot): ExploreItemInsert[] {
  const { plan, recommendations } = snapshot;
  const items: ExploreItemInsert[] = [];
  const advocacy = new Map((snapshot.advocacyHighlights || []).map((a) => [a.hotelId, a]));

  const flights = collectBuckets<NormalizedFlightOffer, FlightBucketKey>(
    FLIGHT_BUCKETS,
    recommendations.flights,
    (o) => o.id,
  );
  for (const [id, { item: offer, buckets, ranks }] of flights) {
    const refund = offer.conditions?.refundBeforeDeparture;
    const ui = flightUiShape(offer, plan, buckets);
    items.push({
      category: "flight",
      provider: "duffel",
      externalId: id,
      title: String(ui.airline),
      priceMinor: toMinor(offer.totalAmount),
      currency: currencyCode(offer.totalCurrency, plan.currency),
      cancellationPolicy: refund
        ? {
            allowed: refund.allowed,
            freeCancel: ui.freeCancel,
            penaltyAmount: refund.penaltyAmount,
            penaltyCurrency: refund.penaltyCurrency,
          }
        : null,
      location: { origin: ui.origin, destination: ui.destination },
      metadata: { order: items.length, buckets, ranks, offer, ui },
    });
  }

  const stays = collectBuckets<NormalizedStayOption, StayBucketKey>(
    STAY_BUCKETS,
    recommendations.stays,
    (s) => s.hotelId,
  );
  for (const [hotelId, { item: stay, buckets, ranks }] of stays) {
    const highlight = advocacy.get(hotelId);
    const ui = stayUiShape(stay, plan, buckets, highlight);
    items.push({
      category: "stay",
      provider: "nuitee",
      externalId: hotelId,
      title: stay.name || "Stay",
      priceMinor: toMinor(ui.priceUsd as number | null),
      currency: String(ui.currency),
      cancellationPolicy: {
        refundableDelta: ui.refundableDelta,
        refundableDeltaPerPerson: ui.refundableDeltaPerPerson,
        freeCancellationUntilGmt: ui.freeCancelUntil,
        hasFreeCancel: ui.freeCancel,
        recommendRefundable: highlight?.recommendRefundable ?? false,
      },
      location: {
        lat: stay.latitude,
        lng: stay.longitude,
        city: stay.city,
        country: stay.country,
        address: stay.address,
      },
      metadata: { order: items.length, buckets, ranks, stay, ui },
    });
  }

  const seenPlaces = new Set<string>();
  for (const place of recommendations.places || []) {
    if (!place?.placeId || !place.name || place.source !== "google_places") continue;
    if (seenPlaces.has(place.placeId)) continue;
    seenPlaces.add(place.placeId);
    const types = Array.isArray(place.types) ? place.types : [];
    const food = FOOD_TYPES.test(types.join(" "));
    const city = cityOf(plan.destination.label);
    items.push({
      category: food ? "food" : "activity",
      provider: "google_places",
      externalId: place.placeId,
      title: place.name,
      priceMinor: null,
      currency: null,
      cancellationPolicy: null,
      location: { lat: place.lat, lng: place.lng, address: place.address },
      metadata: {
        order: items.length,
        ui: {
          id: uiId(food ? "rec" : "xp", place.placeId),
          name: place.name,
          area: city,
          address: place.address || city,
          tag: food ? "Food" : "Sight",
          kind: !food
            ? "activity"
            : /cafe|coffee/.test(types.join(" "))
              ? "coffee"
              : /bar/.test(types.join(" "))
                ? "drink"
                : "eat",
          section: placeSection(types),
          note: place.rating != null ? `${place.rating} rating` : place.address || "",
          lat: place.lat,
          lng: place.lng,
          couple: false,
        },
      },
    });
  }

  return items;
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
    shareCode: string;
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
    partySize: number;
  }>;
  viewerMemberId: string | null;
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
  activities: Record<string, unknown>[];
  food: Record<string, unknown>[];
  dateMatrix: DateMatrixRow[];
  advocacyHighlights: AdvocacyHighlight[];
  buckets: {
    flights: Record<FlightBucketKey, string[]>;
    stays: Record<StayBucketKey, string[]>;
  };
};

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function orderedBuckets<K extends string>(
  keys: readonly K[],
  entries: Array<{ id: string; meta: Record<string, unknown> }>,
): Record<K, string[]> {
  const out = {} as Record<K, string[]>;
  for (const key of keys) {
    out[key] = entries
      .filter((e) => Array.isArray(e.meta.buckets) && e.meta.buckets.includes(key))
      .map((e, i) => ({ id: e.id, rank: num(asObject(e.meta.ranks)?.[key]) ?? i }))
      .sort((a, b) => a.rank - b.rank)
      .map((e) => e.id);
  }
  return out;
}

export function exploreItemsToLivePayload(input: {
  trip: Omit<LiveExplorePayload["trip"], "shareCode">;
  members: LiveExplorePayload["members"];
  exploreItems: LiveExplorePayload["exploreItems"];
  viewerMemberId?: string | null;
}): LiveExplorePayload {
  const flights: Record<string, unknown>[] = [];
  const stays: Record<string, unknown>[] = [];
  const activities: Record<string, unknown>[] = [];
  const food: Record<string, unknown>[] = [];
  const flightEntries: Array<{ id: string; meta: Record<string, unknown> }> = [];
  const stayEntries: Array<{ id: string; meta: Record<string, unknown> }> = [];

  const items = [...input.exploreItems].sort(
    (a, b) => (num(a.metadata?.order) ?? 1e9) - (num(b.metadata?.order) ?? 1e9),
  );

  for (const item of items) {
    const meta = item.metadata || {};
    const ui = asObject(meta.ui);
    const amount = item.priceMinor != null ? item.priceMinor / 100 : null;
    const currency = currencyCode(item.currency, input.trip.currency || "USD");
    const loc = item.location || {};
    const buckets = Array.isArray(meta.buckets) ? meta.buckets : [];

    if (item.category === "flight") {
      const row: Record<string, unknown> = {
        airline: item.title,
        ppUsd: amount,
        freeCancel: Boolean(item.cancellationPolicy?.freeCancel ?? item.cancellationPolicy?.allowed),
        buckets,
        currency,
        ...ui,
      };
      row.id = uiId("flt", String(row.id || item.externalId || item.id).replace(/^flt-/, ""));
      flights.push(row);
      flightEntries.push({ id: String(row.id), meta });
    } else if (item.category === "stay") {
      const row: Record<string, unknown> = {
        name: item.title,
        priceUsd: amount,
        lat: num(loc.lat),
        lng: num(loc.lng),
        freeCancel: Boolean(item.cancellationPolicy?.hasFreeCancel),
        buckets,
        currency,
        ...ui,
      };
      row.id = uiId("stay", String(row.id || item.externalId || item.id).replace(/^stay-/, ""));
      stays.push(row);
      stayEntries.push({ id: String(row.id), meta });
    } else if (item.category === "activity" || item.category === "food") {
      const isFood = item.category === "food";
      const row: Record<string, unknown> = {
        name: item.title,
        lat: num(loc.lat),
        lng: num(loc.lng),
        ...ui,
      };
      row.id = uiId(
        isFood ? "rec" : "xp",
        String(row.id || item.externalId || item.id).replace(/^(rec|xp)-/, ""),
      );
      (isFood ? food : activities).push(row);
    }
  }

  const metadata = input.trip.metadata || {};
  return {
    trip: { ...input.trip, shareCode: input.trip.slug },
    members: input.members,
    viewerMemberId: input.viewerMemberId ?? null,
    exploreItems: items,
    flights,
    stays,
    activities,
    food,
    dateMatrix: Array.isArray(metadata.dateMatrix) ? (metadata.dateMatrix as DateMatrixRow[]) : [],
    advocacyHighlights: Array.isArray(metadata.advocacyHighlights)
      ? (metadata.advocacyHighlights as AdvocacyHighlight[])
      : [],
    buckets: {
      flights: orderedBuckets(FLIGHT_BUCKETS, flightEntries),
      stays: orderedBuckets(STAY_BUCKETS, stayEntries),
    },
  };
}
