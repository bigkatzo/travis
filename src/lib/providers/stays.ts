/**
 * Stay provider aggregator: Nuitee + Travala, merged and deduplicated.
 */
import {
  isNuiteeConfigured,
  searchStays,
  type NormalizedStayOption,
  type StaySearchInput,
} from "@/lib/providers/nuitee";
import {
  isTravalaConfigured,
  searchTravalaStays,
  type TravalaStaySearchInput,
} from "@/lib/providers/travala";
import type { StayOption, StayPaymentMethod } from "@/lib/providers/stay-types";

export type AggregatedStaySearchInput = StaySearchInput & {
  location?: string;
  providers?: Array<"nuitee" | "travala">;
};

export type AggregatedStaySearchResult = {
  stays: StayOption[];
  providers: {
    nuitee: boolean;
    travala: boolean;
  };
  providerStatus: Array<{
    provider: "nuitee" | "travala";
    enabled: boolean;
    count: number;
    error?: string;
  }>;
};

/** Convert aggregated StayOption back for ranking helpers that still use Nuitee shape. */
export function stayOptionToNormalized(stay: StayOption): NormalizedStayOption {
  return {
    hotelId: stay.hotelId,
    name: stay.name,
    address: stay.address,
    city: stay.city,
    country: stay.country,
    starRating: stay.starRating,
    rating: stay.rating,
    latitude: stay.latitude,
    longitude: stay.longitude,
    mainPhoto: stay.mainPhoto,
    rates: stay.rates.map((rate) => ({
      offerId: rate.offerId,
      name: rate.name,
      boardName: rate.boardName,
      boardType: rate.boardType,
      totalAmount: rate.totalAmount,
      currency: rate.currency,
      ...(rate.payableAtProperty ? { payableAtProperty: rate.payableAtProperty } : {}),
      cancellationPolicies: {
        refundableTag: rate.cancellationPolicies.refundableTag,
        cancelTime: rate.cancellationPolicies.cancelTime,
        amount: rate.cancellationPolicies.amount,
        currency: rate.cancellationPolicies.currency,
        timezone: rate.cancellationPolicies.timezone,
        infos: rate.cancellationPolicies.cancelTime
          ? [
              {
                cancelTime: rate.cancellationPolicies.cancelTime,
                amount: rate.cancellationPolicies.amount,
                currency: rate.cancellationPolicies.currency,
                type: "amount",
                timezone: rate.cancellationPolicies.timezone,
              },
            ]
          : [],
      },
    })),
    ...(stay.description ? { description: stay.description } : {}),
    ...(stay.facilities ? { facilities: stay.facilities } : {}),
    ...(stay.chain ? { chain: stay.chain } : {}),
    refundableDelta: stay.refundableDelta,
    currency: stay.currency,
  };
}

export function nuiteeToStayOption(stay: NormalizedStayOption): StayOption {
  const offerId =
    stay.rates.find((rate) => rate.offerId)?.offerId ??
    stay.rates[0]?.offerId ??
    null;
  return {
    provider: "nuitee",
    hotelId: stay.hotelId,
    offerId,
    name: stay.name,
    address: stay.address,
    city: stay.city,
    country: stay.country,
    starRating: stay.starRating,
    rating: stay.rating,
    latitude: stay.latitude,
    longitude: stay.longitude,
    mainPhoto: stay.mainPhoto,
    rates: stay.rates.map((rate) => ({
      offerId: rate.offerId,
      name: rate.name,
      boardName: rate.boardName,
      boardType: rate.boardType,
      totalAmount: rate.totalAmount,
      currency: rate.currency,
      ...(rate.payableAtProperty ? { payableAtProperty: rate.payableAtProperty } : {}),
      cancellationPolicies: {
        refundableTag: rate.cancellationPolicies.refundableTag,
        cancelTime: rate.cancellationPolicies.cancelTime,
        amount: rate.cancellationPolicies.amount,
        currency: rate.cancellationPolicies.currency,
        timezone: rate.cancellationPolicies.timezone,
      },
    })),
    ...(stay.description ? { description: stay.description } : {}),
    ...(stay.facilities ? { facilities: stay.facilities } : {}),
    ...(stay.chain ? { chain: stay.chain } : {}),
    refundableDelta: stay.refundableDelta,
    currency: stay.currency,
    paymentMethods: ["card"] satisfies StayPaymentMethod[],
    bookingUrl: null,
  };
}

function staySortKey(stay: StayOption): number {
  const totals = stay.rates
    .map((rate) => rate.totalAmount)
    .filter((n): n is number => typeof n === "number");
  return totals.length ? Math.min(...totals) : Number.POSITIVE_INFINITY;
}

function hotelDedupeKey(stay: StayOption): string {
  const name = (stay.name || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (stay.latitude != null && stay.longitude != null) {
    return `${stay.latitude.toFixed(3)}|${stay.longitude.toFixed(3)}|${name}`;
  }
  return `${stay.city || ""}|${name}`.toLowerCase();
}

/**
 * Prefer the cheaper offer when the same hotel appears from both providers.
 * Ties keep Nuitee (in-app Stripe booking) over Travala deep-link handoff.
 */
export function mergeAndDeduplicateStays(stays: StayOption[]): StayOption[] {
  const byKey = new Map<string, StayOption>();
  for (const stay of stays) {
    const key = hotelDedupeKey(stay);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, stay);
      continue;
    }
    const nextPrice = staySortKey(stay);
    const existingPrice = staySortKey(existing);
    if (nextPrice < existingPrice) {
      byKey.set(key, stay);
      continue;
    }
    if (nextPrice === existingPrice && existing.provider === "travala" && stay.provider === "nuitee") {
      byKey.set(key, stay);
    }
  }
  return [...byKey.values()].sort((a, b) => staySortKey(a) - staySortKey(b));
}

function toTravalaInput(input: AggregatedStaySearchInput): TravalaStaySearchInput {
  return {
    location:
      input.location?.trim() ||
      input.cityName?.trim() ||
      [input.latitude, input.longitude].filter((n) => typeof n === "number").join(",") ||
      "destination",
    checkin: input.checkin,
    checkout: input.checkout,
    adults: input.adults,
    rooms: input.occupancies?.map((o) => ({
      adults: o.adults,
      children: o.children,
    })),
    currency: input.currency,
    latitude: input.latitude,
    longitude: input.longitude,
    limit: input.limit,
  };
}

/**
 * Fan out stay search across configured providers and merge results.
 */
export async function searchAllStays(
  input: AggregatedStaySearchInput,
): Promise<AggregatedStaySearchResult> {
  const wanted = new Set(input.providers ?? ["nuitee", "travala"]);
  const providerStatus: AggregatedStaySearchResult["providerStatus"] = [];
  const collected: StayOption[] = [];

  const tasks: Array<Promise<void>> = [];

  if (wanted.has("nuitee")) {
    tasks.push(
      (async () => {
        if (!isNuiteeConfigured()) {
          providerStatus.push({ provider: "nuitee", enabled: false, count: 0 });
          return;
        }
        try {
          const stays = await searchStays(input);
          const mapped = stays.map(nuiteeToStayOption);
          collected.push(...mapped);
          providerStatus.push({ provider: "nuitee", enabled: true, count: mapped.length });
        } catch (error) {
          providerStatus.push({
            provider: "nuitee",
            enabled: true,
            count: 0,
            error: error instanceof Error ? error.message : "Nuitee search failed",
          });
        }
      })(),
    );
  }

  if (wanted.has("travala")) {
    tasks.push(
      (async () => {
        if (!isTravalaConfigured()) {
          providerStatus.push({ provider: "travala", enabled: false, count: 0 });
          return;
        }
        try {
          const result = await searchTravalaStays(toTravalaInput(input));
          collected.push(...result.stays);
          providerStatus.push({
            provider: "travala",
            enabled: result.enabled,
            count: result.stays.length,
          });
        } catch (error) {
          providerStatus.push({
            provider: "travala",
            enabled: true,
            count: 0,
            error: error instanceof Error ? error.message : "Travala search failed",
          });
        }
      })(),
    );
  }

  await Promise.all(tasks);

  return {
    stays: mergeAndDeduplicateStays(collected),
    providers: {
      nuitee: isNuiteeConfigured(),
      travala: isTravalaConfigured(),
    },
    providerStatus,
  };
}
