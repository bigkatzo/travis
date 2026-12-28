import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { createBookingHold } from "@/lib/payments/booking-flow";
import {
  isOfferPricingError,
  resolveExploreItemPrice,
  type PricedOffer,
} from "@/lib/payments/offer-pricing";
import { isStripeConfigured } from "@/lib/payments/stripe";
import {
  paymentsBadRequest,
  paymentsConflict,
  paymentsError,
  paymentsForbidden,
  paymentsNotFound,
  paymentsOk,
  paymentsUnauthorized,
  paymentsUnavailable,
  paymentsUnprocessable,
} from "@/lib/payments/responses";
import { findTripMembership, resolveTripBySlugOrId } from "@/lib/trips/access";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Body = {
  tripId?: unknown;
  exploreItemId?: unknown;
  offerId?: unknown;
  /** Optional client display amount. Rejected when it disagrees with the server quote. */
  expectedAmountCents?: unknown;
  expectedCurrency?: unknown;
  /** Legacy fields, treated only as an expected quote to verify. */
  amountCents?: unknown;
  currency?: unknown;
};

function publicPricing(priced: PricedOffer) {
  return {
    offerAmountCents: priced.offerAmountCents,
    platformFeeCents: priced.platformFeeCents,
    taxCents: priced.taxCents,
    totalCents: priced.totalCents,
    currency: priced.currency,
    title: priced.title,
    provider: priced.provider,
    bookingType: priced.bookingType,
    cancellationLabel: priced.cancellationLabel,
    dateLabel: typeof priced.metadataJson.dateLabel === "string" ? priced.metadataJson.dateLabel : null,
  };
}

/**
 * POST /api/payments/booking-intent
 * Creates a manual-capture PaymentIntent hold + pending_auth booking row.
 * Price and currency are resolved server-side from a live provider quote.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return paymentsUnavailable("Database auth is not configured");
  }
  if (!isStripeConfigured()) {
    return paymentsUnavailable("Stripe is not configured");
  }

  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session?.user?.id) return paymentsUnauthorized();

    const body = ((await request.json()) ?? {}) as Body;
    const tripRef = typeof body.tripId === "string" ? body.tripId.trim() : "";
    if (!tripRef) return paymentsBadRequest("tripId is required");

    const exploreItemId = typeof body.exploreItemId === "string" ? body.exploreItemId.trim() : "";
    if (!UUID_RE.test(exploreItemId)) {
      return paymentsBadRequest("exploreItemId must be a UUID");
    }

    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, tripRef);
    if (!trip) return paymentsNotFound("Trip not found");

    const member = await findTripMembership(db, trip.id, session.user.id);
    if (!member) {
      return paymentsForbidden("Trip membership required to start checkout");
    }

    let priced: PricedOffer;
    try {
      priced = await resolveExploreItemPrice(db, {
        exploreItemId,
        tripId: trip.id,
        offerId: typeof body.offerId === "string" ? body.offerId : null,
        expectedAmountCents: body.expectedAmountCents ?? body.amountCents,
        expectedCurrency: body.expectedCurrency ?? body.currency,
      });
    } catch (error) {
      if (isOfferPricingError(error)) {
        return error.status === 409
          ? paymentsConflict(error.message, error.code, error.quote ? { pricing: publicPricing(error.quote) } : undefined)
          : paymentsUnprocessable(error.message, error.code);
      }
      throw error;
    }

    const result = await createBookingHold(db, {
      tripId: trip.id,
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      amountCents: priced.totalCents,
      currency: priced.currency,
      provider: priced.provider,
      bookingType: priced.bookingType,
      providerOrderId: priced.providerOrderId,
      cancellationPolicyJson: priced.cancellationPolicyJson,
      metadataJson: {
        ...priced.metadataJson,
        title: priced.title,
        offerAmountCents: priced.offerAmountCents,
        platformFeeCents: priced.platformFeeCents,
        taxCents: priced.taxCents,
        cancellationLabel: priced.cancellationLabel,
      },
      refundableUntil: priced.refundableUntil,
      description: `Travis · ${priced.title}`,
    });

    return paymentsOk({
      bookingId: result.bookingId,
      paymentIntentId: result.paymentIntentId,
      clientSecret: result.clientSecret,
      pricing: publicPricing(priced),
    });
  } catch (error) {
    return paymentsError(error, "Failed to create booking PaymentIntent");
  }
}
