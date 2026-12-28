/**
 * Server-side offer re-pricing for booking holds.
 * Never trusts client-submitted amountCents / currency.
 */
import { and, eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { getFlightOffer, isDuffelConfigured } from "@/lib/providers/duffel";
import {
  isNuiteeConfigured,
  prebookStayOffer,
  type NuiteePrebookResult,
} from "@/lib/providers/nuitee";
import type { BookingProvider, BookingType } from "@/lib/payments/stripe";
import { normalizeCurrency } from "@/lib/payments/stripe";
import { assertPositiveIntegerCents, LedgerValidationError } from "@/lib/ledger/tab";

export class OfferPricingError extends Error {
  readonly status: 409 | 422;
  readonly code: string;

  constructor(status: 409 | 422, code: string, message: string) {
    super(message);
    this.name = "OfferPricingError";
    this.status = status;
    this.code = code;
  }
}

export type PricedOffer = {
  exploreItemId: string;
  tripId: string;
  title: string;
  provider: BookingProvider;
  bookingType: BookingType;
  /** Live / authoritative offer or prebook id stored on the booking. */
  providerOrderId: string | null;
  offerAmountCents: number;
  platformFeeCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  cancellationPolicyJson: Record<string, unknown>;
  cancellationLabel: string;
  metadataJson: Record<string, unknown>;
  refundableUntil: Date | null;
};

function platformFeeBps(): number {
  const raw = process.env.TRAVIS_PLATFORM_FEE_BPS?.trim();
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 10_000) return 0;
  return Math.floor(n);
}

/** Integer cents fee from offer amount using TRAVIS_PLATFORM_FEE_BPS (default 0). */
export function computePlatformFeeCents(offerAmountCents: number): number {
  const amount = assertPositiveIntegerCents(offerAmountCents, "offerAmountCents");
  const bps = platformFeeBps();
  if (bps === 0) return 0;
  return Math.floor((amount * bps) / 10_000);
}

function majorToCents(amount: string | number, currency: string): number {
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n) || n <= 0) {
    throw new OfferPricingError(422, "invalid_offer_price", "Offer price is missing or invalid");
  }
  // Zero-decimal currencies are rare in Travis; treat all as 2-decimal for now.
  void currency;
  return Math.round(n * 100);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickStayOfferId(
  metadata: Record<string, unknown>,
  preferredOfferId?: string | null,
): string | null {
  if (preferredOfferId?.trim()) return preferredOfferId.trim();
  const stay = asRecord(metadata.stay);
  const rates = Array.isArray(stay?.rates) ? stay.rates : [];
  for (const rate of rates) {
    const row = asRecord(rate);
    if (typeof row?.offerId === "string" && row.offerId.trim()) {
      return row.offerId.trim();
    }
  }
  return null;
}

function stayCancellationFromMetadata(
  item: typeof schema.exploreItems.$inferSelect,
  prebook?: NuiteePrebookResult | null,
): { json: Record<string, unknown>; label: string; refundableUntil: Date | null } {
  const policy = asRecord(item.cancellationPolicy) ?? {};
  if (prebook?.cancellationChanged) {
    return {
      json: { ...policy, prebookChanged: true, boardChanged: prebook.boardChanged },
      label: "Terms updated. Review before paying.",
      refundableUntil: null,
    };
  }
  const hasFree = Boolean(policy.hasFreeCancel);
  return {
    json: policy,
    label: hasFree ? "Free cancellation" : "Check cancellation terms",
    refundableUntil: null,
  };
}

async function priceDuffelFlight(
  item: typeof schema.exploreItems.$inferSelect,
): Promise<Omit<PricedOffer, "platformFeeCents" | "taxCents" | "totalCents">> {
  if (!isDuffelConfigured()) {
    throw new OfferPricingError(
      422,
      "provider_unavailable",
      "Duffel is not configured for live re-pricing",
    );
  }
  const offerId = (item.externalId || "").trim();
  if (!offerId) {
    throw new OfferPricingError(422, "missing_offer", "Flight explore item has no Duffel offer id");
  }

  let offer;
  try {
    offer = await getFlightOffer(offerId);
  } catch {
    throw new OfferPricingError(
      409,
      "offer_expired",
      "This flight offer expired. Search again for a fresh fare.",
    );
  }

  if (offer.expiresAt) {
    const expires = new Date(offer.expiresAt);
    if (!Number.isNaN(expires.getTime()) && expires.getTime() <= Date.now()) {
      throw new OfferPricingError(
        409,
        "offer_expired",
        "This flight offer expired. Search again for a fresh fare.",
      );
    }
  }

  const currency = normalizeCurrency(offer.totalCurrency || item.currency || "USD");
  const offerAmountCents = majorToCents(offer.totalAmount, currency);
  const taxCents =
    offer.taxAmount != null && offer.taxAmount !== ""
      ? majorToCents(offer.taxAmount, currency)
      : 0;

  const refund = offer.conditions.refundBeforeDeparture;
  const cancellationPolicyJson = refund
    ? {
        allowed: refund.allowed,
        penaltyAmount: refund.penaltyAmount,
        penaltyCurrency: refund.penaltyCurrency,
      }
    : {};
  const cancellationLabel = refund?.allowed
    ? refund.penaltyAmount
      ? `Refundable (fee ${refund.penaltyAmount} ${refund.penaltyCurrency || currency})`
      : "Refundable"
    : "Non-refundable";

  return {
    exploreItemId: item.id,
    tripId: item.tripId,
    title: item.title,
    provider: "duffel",
    bookingType: "flight",
    providerOrderId: offer.id,
    offerAmountCents,
    currency,
    cancellationPolicyJson,
    cancellationLabel,
    metadataJson: {
      exploreItemId: item.id,
      duffelOfferId: offer.id,
      expiresAt: offer.expiresAt,
      taxCents,
    },
    refundableUntil: null,
  };
}

async function priceNuiteeStay(
  item: typeof schema.exploreItems.$inferSelect,
  preferredOfferId?: string | null,
): Promise<Omit<PricedOffer, "platformFeeCents" | "taxCents" | "totalCents">> {
  const metadata = asRecord(item.metadata) ?? {};
  const offerId = pickStayOfferId(metadata, preferredOfferId);

  if (offerId && isNuiteeConfigured()) {
    try {
      const prebook = await prebookStayOffer(offerId);
      const currency = normalizeCurrency(prebook.currency || item.currency || "USD");
      const offerAmountCents = majorToCents(prebook.price, currency);
      const cancel = stayCancellationFromMetadata(item, prebook);
      return {
        exploreItemId: item.id,
        tripId: item.tripId,
        title: item.title,
        provider: "nuitee",
        bookingType: "stay",
        providerOrderId: prebook.prebookId,
        offerAmountCents,
        currency,
        cancellationPolicyJson: cancel.json,
        cancellationLabel: cancel.label,
        metadataJson: {
          exploreItemId: item.id,
          nuiteeOfferId: offerId,
          prebookId: prebook.prebookId,
          priceDifferencePercent: prebook.priceDifferencePercent,
          cancellationChanged: prebook.cancellationChanged,
          boardChanged: prebook.boardChanged,
        },
        refundableUntil: cancel.refundableUntil,
      };
    } catch (error) {
      if (error instanceof OfferPricingError) throw error;
      throw new OfferPricingError(
        409,
        "offer_expired",
        "This stay offer is no longer available. Search again for live rates.",
      );
    }
  }

  // Fallback: cached explore_items price when live prebook is unavailable.
  // Still server-authoritative (never the client amount), but mark as stale-cache.
  if (item.priceMinor == null || item.priceMinor <= 0 || !item.currency) {
    throw new OfferPricingError(
      422,
      "missing_offer",
      "Stay explore item has no bookable offer or cached price",
    );
  }
  if (!offerId) {
    throw new OfferPricingError(
      409,
      "offer_expired",
      "Stay offer id is missing. Search again for live rates before checkout.",
    );
  }

  const currency = normalizeCurrency(item.currency);
  const offerAmountCents = assertPositiveIntegerCents(item.priceMinor, "priceMinor");
  const cancel = stayCancellationFromMetadata(item, null);
  return {
    exploreItemId: item.id,
    tripId: item.tripId,
    title: item.title,
    provider: "nuitee",
    bookingType: "stay",
    providerOrderId: offerId,
    offerAmountCents,
    currency,
    cancellationPolicyJson: cancel.json,
    cancellationLabel: cancel.label,
    metadataJson: {
      exploreItemId: item.id,
      nuiteeOfferId: offerId,
      pricedFrom: "explore_items_cache",
    },
    refundableUntil: cancel.refundableUntil,
  };
}

function mapProvider(item: typeof schema.exploreItems.$inferSelect): BookingProvider {
  const p = (item.provider || "").toLowerCase();
  if (p === "duffel" || item.category === "flight") return "duffel";
  if (p === "nuitee" || item.category === "stay") return "nuitee";
  if (p === "travala") return "travala";
  return "direct";
}

/**
 * Resolve authoritative price for an explore item.
 * Optional expectedAmountCents / expectedCurrency reject client tampering with 409.
 */
export async function resolveExploreItemPrice(
  db: TravisDb,
  input: {
    exploreItemId: string;
    tripId: string;
    offerId?: string | null;
    expectedAmountCents?: number | null;
    expectedCurrency?: string | null;
  },
): Promise<PricedOffer> {
  const [item] = await db
    .select()
    .from(schema.exploreItems)
    .where(
      and(
        eq(schema.exploreItems.id, input.exploreItemId),
        eq(schema.exploreItems.tripId, input.tripId),
      ),
    )
    .limit(1);

  if (!item) {
    throw new OfferPricingError(422, "explore_item_not_found", "Explore item not found on this trip");
  }

  const provider = mapProvider(item);
  let partial: Omit<PricedOffer, "platformFeeCents" | "taxCents" | "totalCents">;

  if (item.category === "flight" || provider === "duffel") {
    partial = await priceDuffelFlight(item);
  } else if (item.category === "stay" || provider === "nuitee") {
    partial = await priceNuiteeStay(item, input.offerId);
  } else {
    if (item.priceMinor == null || item.priceMinor <= 0 || !item.currency) {
      throw new OfferPricingError(422, "missing_price", "Explore item has no server price");
    }
    partial = {
      exploreItemId: item.id,
      tripId: item.tripId,
      title: item.title,
      provider,
      bookingType: (item.category === "activity" ? "experience" : "experience") as BookingType,
      providerOrderId: item.externalId,
      offerAmountCents: assertPositiveIntegerCents(item.priceMinor),
      currency: normalizeCurrency(item.currency),
      cancellationPolicyJson: asRecord(item.cancellationPolicy) ?? {},
      cancellationLabel: "Check cancellation terms",
      metadataJson: { exploreItemId: item.id },
      refundableUntil: null,
    };
  }

  const taxCents =
    typeof partial.metadataJson.taxCents === "number" &&
    Number.isInteger(partial.metadataJson.taxCents)
      ? Math.max(0, partial.metadataJson.taxCents)
      : 0;
  const platformFeeCents = computePlatformFeeCents(partial.offerAmountCents);
  const totalCents = partial.offerAmountCents + platformFeeCents;

  if (
    input.expectedAmountCents != null ||
    (typeof input.expectedCurrency === "string" && input.expectedCurrency.trim())
  ) {
    const expectedCents =
      input.expectedAmountCents != null
        ? assertPositiveIntegerCents(input.expectedAmountCents, "expectedAmountCents")
        : null;
    const expectedCurrency = input.expectedCurrency
      ? normalizeCurrency(input.expectedCurrency)
      : null;

    if (
      (expectedCents != null && expectedCents !== totalCents) ||
      (expectedCurrency != null && expectedCurrency !== partial.currency)
    ) {
      throw new OfferPricingError(
        409,
        "price_mismatch",
        "Client price does not match the live server offer. Refresh and try again.",
      );
    }
  }

  return {
    ...partial,
    platformFeeCents,
    taxCents,
    totalCents,
  };
}

export function isOfferPricingError(error: unknown): error is OfferPricingError {
  return error instanceof OfferPricingError;
}

export function isLedgerConflictError(error: unknown): error is LedgerValidationError {
  return error instanceof LedgerValidationError;
}
