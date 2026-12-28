/**
 * Stripe webhook event handlers for Travis booking + traveler advocacy.
 */
import type Stripe from "stripe";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { sendBookingConfirmationForPaymentIntent } from "@/lib/email/booking-confirmation";
import {
  markBookingAuthorizedByPaymentIntent,
  markBookingCancelledByPaymentIntent,
  markBookingConfirmedByPaymentIntent,
  markBookingFailedByPaymentIntent,
  markBookingRefundedByPaymentIntent,
} from "@/lib/payments/booking-flow";
import { eq } from "drizzle-orm";

async function findBookingByPaymentIntent(db: TravisDb, paymentIntentId: string) {
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId))
    .limit(1);
  return booking ?? null;
}

async function openSupportCase(
  db: TravisDb,
  input: {
    tripId: string;
    bookingRef?: string | null;
    provider?: string | null;
    category: string;
    currency?: string | null;
    requestedMinor?: number | null;
    metadata?: Record<string, unknown>;
  },
) {
  await db.insert(schema.supportCases).values({
    tripId: input.tripId,
    bookingRef: input.bookingRef ?? null,
    provider: input.provider ?? "stripe",
    category: input.category,
    status: "detected",
    currency: input.currency ?? null,
    requestedMinor: input.requestedMinor ?? null,
    metadata: input.metadata ?? {},
  });
}

export async function handleStripeEvent(
  db: TravisDb,
  event: Stripe.Event,
): Promise<"processed" | "ignored"> {
  switch (event.type) {
    case "payment_intent.amount_capturable_updated": {
      const pi = event.data.object as Stripe.PaymentIntent;
      await markBookingAuthorizedByPaymentIntent(db, pi.id);
      return "processed";
    }
    case "payment_intent.succeeded": {
      const pi = event.data.object as Stripe.PaymentIntent;
      await markBookingConfirmedByPaymentIntent(db, pi.id);
      try {
        await sendBookingConfirmationForPaymentIntent(db, pi.id);
      } catch (error) {
        console.error("[travis/webhooks/stripe] confirmation email failed", error);
      }
      return "processed";
    }
    case "payment_intent.payment_failed": {
      const pi = event.data.object as Stripe.PaymentIntent;
      await markBookingFailedByPaymentIntent(db, pi.id);
      return "processed";
    }
    case "payment_intent.canceled": {
      const pi = event.data.object as Stripe.PaymentIntent;
      await markBookingCancelledByPaymentIntent(db, pi.id);
      return "processed";
    }
    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      const piId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (piId) await markBookingRefundedByPaymentIntent(db, piId);
      return "processed";
    }
    case "charge.dispute.created": {
      const dispute = event.data.object as Stripe.Dispute;
      const chargeId =
        typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;
      const paymentIntentId =
        typeof dispute.payment_intent === "string"
          ? dispute.payment_intent
          : dispute.payment_intent?.id;

      if (paymentIntentId) {
        const booking = await findBookingByPaymentIntent(db, paymentIntentId);
        if (booking) {
          await openSupportCase(db, {
            tripId: booking.tripId,
            bookingRef: booking.id,
            provider: "stripe",
            category: "charge_dispute",
            currency: booking.currency,
            requestedMinor: dispute.amount ?? booking.amountCents,
            metadata: {
              disputeId: dispute.id,
              chargeId: chargeId ?? null,
              paymentIntentId,
              reason: dispute.reason,
              status: dispute.status,
            },
          });
        }
      }
      return "processed";
    }
    default:
      return "ignored";
  }
}
