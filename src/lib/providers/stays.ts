/**
 * Stay provider aggregator: Nuitee + Travala in parallel, merge + dedupe.
 */
import {
  isNuiteeConfigured,
  searchStays,
  type StaySearchInput,
} from "@/lib/providers/nuitee";
import { isTravalaConfigured, searchTravalaStays } from "@/lib/providers/travala";
import type { StayOption, StaySearchQuery } from "@/lib/providers/stay-types";

export type AggregatedStaySearchResult = {
  stays: StayOption[];
  providers: {
    nuitee: boolean;
    travala: boolean;
  };
  errors: Array<{ provider: string; message: string }>;
};

function stayDedupeKey(stay: StayOption): string {
  const name = (stay.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const lat = typeof stay.latitude === "number" ? stay.latitude.toFixed(3) : "";
  const lng = typeof stay.longitude === "number" ? stay.longitude.toFixed(3) : "";
  if (name && lat && lng) return `${name}|${lat}|${lng}`;
  return `${stay.provider}:${stay.hotelId}`;
}

function cheapestTotal(stay: StayOption): number {
  const amounts = stay.rates
    .map((rate) => rate.totalAmount)
    .filter((n): n is number => typeof n === "number");
  return amounts.length ? Math.min(...amounts) : Number.POSITIVE_INFINITY;
}

/** Prefer refundable + cheaper when the same property appears from both providers. */
export function mergeAndDedupeStays(groups: StayOption[][]): StayOption[] {
  const best = new Map<string, StayOption>();

  for (const group of groups) {
    for (const stay of group) {
      if (!stay.hotelId) continue;
      const key = stayDedupeKey(stay);
      const existing = best.get(key);
      if (!existing) {
        best.set(key, stay);
        continue;
      }

      const existingRfn = existing.rates.some((r) => r.cancellationPolicies.refundableTag === "RFN");
      const nextRfn = stay.rates.some((r) => r.cancellationPolicies.refundableTag === "RFN");
      const existingPrice = cheapestTotal(existing);
      const nextPrice = cheapestTotal(stay);

      let preferNext = false;
      if (nextRfn && !existingRfn) preferNext = true;
      else if (nextRfn === existingRfn && nextPrice < existingPrice) preferNext = true;
      else if (
        nextRfn === existingRfn &&
        nextPrice === existingPrice &&
        stay.provider === "travala" &&
        stay.paymentMethods.includes("crypto")
      ) {
        // Keep Travala when price and refundability tie and crypto is available.
        preferNext = true;
      }

      if (preferNext) best.set(key, stay);
    }
  }

  return [...best.values()].sort((a, b) => cheapestTotal(a) - cheapestTotal(b));
}

function toNuiteeInput(input: StaySearchQuery): StaySearchInput {
  return {
    checkin: input.checkin,
    checkout: input.checkout,
    currency: input.currency,
    adults: input.adults,
    cityName: input.cityName,
    countryCode: input.countryCode,
    latitude: input.latitude,
    longitude: input.longitude,
    radius: input.radius,
    placeId: input.placeId,
    limit: input.limit,
    guestNationality: input.guestNationality,
    roomMapping: true,
  };
}

/**
 * Fan out stay search across configured providers and merge results.
 * Unconfigured providers contribute nothing (no fake inventory).
 */
export async function searchStaysAcrossProviders(
  input: StaySearchQuery,
): Promise<AggregatedStaySearchResult> {
  const providers = {
    nuitee: isNuiteeConfigured(),
    travala: isTravalaConfigured(),
  };
  const errors: Array<{ provider: string; message: string }> = [];
  const groups: StayOption[][] = [];

  const tasks: Array<Promise<void>> = [];

  if (providers.nuitee) {
    tasks.push(
      (async () => {
        try {
          const stays = await searchStays(toNuiteeInput(input));
          groups.push(
            stays.map((stay) => ({
              ...stay,
              provider: "nuitee" as const,
              paymentMethods: ["card"] as Array<"card" | "crypto">,
            })),
          );
        } catch (error) {
          errors.push({
            provider: "nuitee",
            message: error instanceof Error ? error.message : "Nuitee stay search failed",
          });
        }
      })(),
    );
  }

  if (providers.travala) {
    tasks.push(
      (async () => {
        try {
          const result = await searchTravalaStays(input);
          groups.push(result.stays);
        } catch (error) {
          errors.push({
            provider: "travala",
            message: error instanceof Error ? error.message : "Travala stay search failed",
          });
        }
      })(),
    );
  }

  await Promise.all(tasks);

  return {
    stays: mergeAndDedupeStays(groups),
    providers,
    errors,
  };
}
