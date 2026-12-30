/**
 * Server-side offer re-pricing for booking holds.
 * explore_items rows can originate from the browser, so only the offer id is
 * taken from them. The charged price and currency always come from a live
 * provider re-quote.
 */
import { and, eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { isDuffelConfigured, refreshFlightOffer } from "@/lib/providers/duffel";
import { ProviderHttpError } from "@/lib/providers/http";
import { isNuiteeConfigured, prebookStayOffer } from "@/lib/providers/nuitee";
import type { BookingProvider, BookingType } from "@/lib/payments/stripe";
import { normalizeCurrency } from "@/lib/payments/stripe";
import { assertPositiveIntegerCents } from "@/lib/ledger/tab";

export class OfferPricingError extends Error {
  readonly status: 409 | 422;
  readonly code: string;
  readonly quote?: PricedOffer;

  constructor(status: 409 | 422, code: string, message: string, quote?: PricedOffer) {
    super(message);
    this.name = "OfferPricingError";
    this.status = status;
    this.code = code;
    this.quote = quote;
  }
}

export type PricedOffer = {
  exploreItemId: string;
  tripId: string;
  title: string;
  provider: BookingProvider;
  bookingType: BookingType;
  /** Live offer or prebook id stored on the booking. */
  providerOrderId: string | null;
  /** Provider total, including the taxes in taxCents. */
  offerAmountCents: number;
  platformFeeCents: number;
  /** Taxes and fees already included in offerAmountCents. */
  taxCents: number;
  totalCents: number;
  currency: string;
  cancellationPolicyJson: Record<string, unknown>;
  cancellationLabel: string;
  metadataJson: Record<string, unknown>;
  refundableUntil: Date | null;
};

type ExploreItem = typeof schema.exploreItems.$inferSelect;
type Quote = Omit<PricedOffer, "platformFeeCents" | "totalCents">;

const NON_CENTS_CURRENCIES = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX",
  "VND", "VUV", "XAF", "XOF", "XPF", "BHD", "JOD", "KWD", "OMR", "TND",
]);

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

function quoteCurrency(value: string): string {
  const currency = normalizeCurrency(value);
  if (NON_CENTS_CURRENCIES.has(currency)) {
    throw new OfferPricingError(422, "unsupported_currency", `Checkout does not support ${currency} yet`);
  }
  return currency;
}

function majorToCents(amount: string | number): number {
  const n = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(n) || n <= 0) {
    throw new OfferPricingError(422, "invalid_offer_price", "Offer price is missing or invalid");
  }
  return Math.round(n * 100);
}

function includedTaxCents(amount: string | number | null | undefined, total: number): number {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const cents = Math.round(n * 100);
  return cents < total ? cents : 0;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function providerFailure(error: unknown, expiredMessage: string): OfferPricingError {
  if (error instanceof OfferPricingError) return error;
  if (error instanceof ProviderHttpError && (error.status >= 500 || error.status === 429)) {
    return new OfferPricingError(409, "provider_busy", "We could not confirm the live price. Try again in a moment.");
  }
  return new OfferPricingError(409, "offer_expired", expiredMessage);
}

function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function dateRange(start: string | null | undefined, end: string | null | undefined): string | null {
  const from = formatDate(start);
  const to = formatDate(end);
  if (!from) return null;
  return to && to !== from ? `${from} to ${to}` : from;
}

/** Pick the stay rate the Explore card displays (cheapest) or an explicit rate on this item. */
function pickStayOfferId(metadata: Record<string, unknown>, preferredOfferId?: string | null): string | null {
  const stay = asRecord(metadata.stay);
  const rates = (Array.isArray(stay?.rates) ? stay.rates : [])
    .map(asRecord)
    .filter((rate): rate is Record<string, unknown> => typeof rate?.offerId === "string" && rate.offerId.trim() !== "");
  if (preferredOfferId?.trim()) {
    const wanted = preferredOfferId.trim();
    if (!rates.some((rate) => rate.offerId === wanted)) {
      throw new OfferPricingError(422, "offer_mismatch", "That rate does not belong to this stay");
    }
    return wanted;
  }
  const price = (rate: Record<string, unknown>) =>
    typeof rate.totalAmount === "number" ? rate.totalAmount : Number.POSITIVE_INFINITY;
  const cheapest = [...rates].sort((a, b) => price(a) - price(b))[0];
  return cheapest ? String(cheapest.offerId).trim() : null;
}

async function priceDuffelFlight(item: ExploreItem): Promise<Quote> {
  if (!isDuffelConfigured()) {
    throw new OfferPricingError(422, "provider_unavailable", "Flight checkout is not available right now");
  }
  const offerId = (item.externalId || "").trim();
  if (!/^off_[A-Za-z0-9]+$/.test(offerId)) {
    throw new OfferPricingError(422, "missing_offer", "This flight has no bookable offer");
  }

  const expired = "This flight offer expired. Search again for a fresh fare.";
  // Groups over 9 are booked as one Duffel order per party; price every party offer.
  const storedOffer = ((item.metadata || {}) as Record<string, unknown>).offer as { splitBooking?: { parties?: Array<{ offerId?: string; passengers?: number }> } } | undefined;
  const splitParties = (storedOffer?.splitBooking?.parties || []).filter((p) => typeof p.offerId === "string" && /^off_[A-Za-z0-9]+$/.test(p.offerId));
  let offer;
  let splitPartyQuotes: Array<{ offerId: string; passengers: number; amountCents: number }> | null = null;
  if (splitParties.length > 1) {
    const refreshed = [];
    for (const party of splitParties) {
      try {
        refreshed.push(await refreshFlightOffer(party.offerId!));
      } catch (error) {
        throw providerFailure(error, expired);
      }
    }
    for (const [i, r] of refreshed.entries()) {
      if (r.id !== splitParties[i]!.offerId) throw new OfferPricingError(409, "offer_expired", expired);
      if (r.expiresAt && Date.parse(r.expiresAt) <= Date.now()) throw new OfferPricingError(409, "offer_expired", expired);
    }
    offer = refreshed[0]!;
    splitPartyQuotes = refreshed.map((r, i) => ({
      offerId: r.id,
      passengers: splitParties[i]!.passengers ?? r.rawPassengerIds.length,
      amountCents: majorToCents(r.totalAmount),
    }));
  } else {
    try {
      offer = await refreshFlightOffer(offerId);
    } catch (error) {
      throw providerFailure(error, expired);
    }
    if (offer.id !== offerId) throw new OfferPricingError(409, "offer_expired", expired);
    if (offer.expiresAt && Date.parse(offer.expiresAt) <= Date.now()) {
      throw new OfferPricingError(409, "offer_expired", expired);
    }
  }

  const currency = quoteCurrency(offer.totalCurrency);
  const offerAmountCents = splitPartyQuotes
    ? splitPartyQuotes.reduce((n, p) => n + p.amountCents, 0)
    : majorToCents(offer.totalAmount);
  const refund = offer.conditions.refundBeforeDeparture;
  let cancellationLabel = "Refund terms not provided";
  if (refund) {
    if (!refund.allowed) cancellationLabel = "Non-refundable";
    else if (refund.penaltyAmount == null) cancellationLabel = "Refundable, fee may apply";
    else if (Number(refund.penaltyAmount) === 0) cancellationLabel = "Free cancellation";
    else cancellationLabel = `Refundable with a ${refund.penaltyAmount} ${refund.penaltyCurrency || currency} fee`;
  }

  const slices = offer.slices ?? [];
  const first = slices[0];
  const last = slices.length > 1 ? slices[slices.length - 1] : null;
  const route = first?.origin && first.destination ? `${first.origin} to ${first.destination}` : null;
  const airline = offer.airline?.name || offer.airline?.iataCode || item.title;
  const travelers = offer.rawPassengerIds?.length ?? 0;

  return {
    exploreItemId: item.id,
    tripId: item.tripId,
    title: route ? `${airline} · ${route}` : airline,
    provider: "duffel",
    bookingType: "flight",
    providerOrderId: offer.id,
    offerAmountCents,
    taxCents: includedTaxCents(offer.taxAmount, offerAmountCents),
    currency,
    cancellationPolicyJson: refund ? { ...refund } : {},
    cancellationLabel,
    metadataJson: {
      exploreItemId: item.id,
      duffelOfferId: offer.id,
      ...(splitPartyQuotes ? { splitParties: splitPartyQuotes } : {}),
      expiresAt: offer.expiresAt,
      dateLabel: dateRange(first?.segments?.[0]?.departingAt, last?.segments?.[0]?.departingAt),
      travelersLabel: travelers ? `${travelers} ${travelers === 1 ? "traveler" : "travelers"}` : null,
    },
    refundableUntil: null,
  };
}

function parseGmt(value: string | null): Date | null {
  if (!value) return null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(" ", "T")}Z`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

async function priceNuiteeStay(item: ExploreItem, preferredOfferId?: string | null): Promise<Quote> {
  if (!isNuiteeConfigured()) {
    throw new OfferPricingError(422, "provider_unavailable", "Stay checkout is not available right now");
  }
  const expired = "This stay offer is no longer available. Search again for live rates.";
  const offerId = pickStayOfferId(asRecord(item.metadata) ?? {}, preferredOfferId);
  if (!offerId) throw new OfferPricingError(409, "offer_expired", expired);

  let prebook;
  try {
    prebook = await prebookStayOffer(offerId);
  } catch (error) {
    throw providerFailure(error, expired);
  }
  if (!item.externalId || prebook.hotelId !== item.externalId) {
    throw new OfferPricingError(422, "offer_mismatch", "That rate does not belong to this stay");
  }

  const currency = quoteCurrency(prebook.currency);
  const offerAmountCents = majorToCents(prebook.price);
  const policy = prebook.cancellationPolicy;
  const deadline = policy?.refundableTag === "RFN" ? parseGmt(policy.cancelTime) : null;
  const refundableUntil = deadline && deadline.getTime() > Date.now() ? deadline : null;
  let cancellationLabel = "Check cancellation terms";
  if (policy?.refundableTag === "NRFN") cancellationLabel = "Non-refundable";
  else if (refundableUntil) cancellationLabel = `Free cancellation until ${formatDate(refundableUntil.toISOString())}`;
  else if (policy?.refundableTag === "RFN") cancellationLabel = "Refundable";

  return {
    exploreItemId: item.id,
    tripId: item.tripId,
    title: item.title,
    provider: "nuitee",
    bookingType: "stay",
    providerOrderId: prebook.prebookId,
    offerAmountCents,
    taxCents: includedTaxCents(prebook.includedTaxes, offerAmountCents),
    currency,
    cancellationPolicyJson: policy ? { ...policy } : {},
    cancellationLabel,
    metadataJson: {
      exploreItemId: item.id,
      nuiteeOfferId: offerId,
      prebookId: prebook.prebookId,
      priceDifferencePercent: prebook.priceDifferencePercent,
      cancellationChanged: prebook.cancellationChanged,
      boardChanged: prebook.boardChanged,
      ...(prebook.payableAtProperty ? { payableAtProperty: prebook.payableAtProperty } : {}),
      dateLabel: dateRange(prebook.checkin, prebook.checkout),
    },
    refundableUntil,
  };
}

/**
 * Resolve the authoritative price for an explore item.
 * A client-supplied expected amount or currency must match the live quote.
 * Without one, a live price that drifted from the Explore price is rejected
 * so the traveler can accept the new total explicitly.
 */
export async function resolveExploreItemPrice(
  db: TravisDb,
  input: {
    exploreItemId: string;
    tripId: string;
    offerId?: string | null;
    expectedAmountCents?: unknown;
    expectedCurrency?: unknown;
  },
): Promise<PricedOffer> {
  const [item] = await db
    .select()
    .from(schema.exploreItems)
    .where(and(eq(schema.exploreItems.id, input.exploreItemId), eq(schema.exploreItems.tripId, input.tripId)))
    .limit(1);
  if (!item) {
    throw new OfferPricingError(422, "explore_item_not_found", "Explore item not found on this trip");
  }

  const provider = (item.provider || "").toLowerCase();
  let quote: Quote;
  if (item.category === "flight" && provider === "duffel") quote = await priceDuffelFlight(item);
  else if (item.category === "stay" && provider === "nuitee") quote = await priceNuiteeStay(item, input.offerId);
  else throw new OfferPricingError(422, "not_bookable", "This item cannot be booked through Travis yet");

  const platformFeeCents = computePlatformFeeCents(quote.offerAmountCents);
  const priced: PricedOffer = { ...quote, platformFeeCents, totalCents: quote.offerAmountCents + platformFeeCents };

  const hasAmount = input.expectedAmountCents != null;
  const hasCurrency = input.expectedCurrency != null;
  if (
    (hasAmount && input.expectedAmountCents !== priced.totalCents) ||
    (hasCurrency &&
      (typeof input.expectedCurrency !== "string" ||
        input.expectedCurrency.trim().toUpperCase() !== priced.currency))
  ) {
    throw new OfferPricingError(409, "price_mismatch", "The price you sent does not match the live offer.", priced);
  }

  if (!hasAmount) {
    const stored = item.priceMinor;
    const drifted =
      (stored != null && stored !== priced.offerAmountCents) ||
      (item.currency != null && item.currency !== priced.currency) ||
      priced.metadataJson.cancellationChanged === true ||
      priced.metadataJson.boardChanged === true;
    if (drifted) {
      throw new OfferPricingError(409, "offer_changed", "This offer changed since your search. Review the new price.", priced);
    }
  }

  return priced;
}

export function isOfferPricingError(error: unknown): error is OfferPricingError {
  return error instanceof OfferPricingError;
}
