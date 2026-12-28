/**
 * Send branded booking confirmation email after a verified confirm path.
 * No-ops when RESEND_API_KEY is unset (dev) or when NODE_ENV=test / VITEST.
 */
import { eq } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { renderBookingConfirmationEmail } from "@/lib/email/templates";
import { TRAVIS_SITE_URL } from "@/lib/email/brand";
import { formatMoney } from "@/lib/finance";
import { sendTravisEmail } from "@/lib/mail";

function shouldSkipSend(): boolean {
  // Opt-in for unit tests that assert the live send path with mocked Resend.
  if (process.env.TRAVIS_ALLOW_EMAIL_IN_TEST === "1") return false;
  if (process.env.VITEST) return true;
  if (process.env.NODE_ENV === "test") return true;
  return false;
}

function itemTypeLabel(bookingType: string): string {
  switch (bookingType) {
    case "flight":
      return "Flight";
    case "stay":
      return "Stay";
    case "experience":
      return "Experience";
    case "esim":
      return "eSIM";
    case "car":
      return "Car";
    default:
      return "Booking";
  }
}

function titleFromBooking(booking: typeof schema.bookings.$inferSelect): string {
  const meta = booking.metadataJson as Record<string, unknown>;
  if (typeof meta.title === "string" && meta.title.trim()) return meta.title.trim();
  if (typeof meta.exploreItemId === "string") return `${itemTypeLabel(booking.bookingType)} booking`;
  return `${itemTypeLabel(booking.bookingType)} booking`;
}

function dateLabelFromBooking(booking: typeof schema.bookings.$inferSelect): string {
  const meta = booking.metadataJson as Record<string, unknown>;
  if (typeof meta.dateLabel === "string" && meta.dateLabel.trim()) {
    return meta.dateLabel.trim();
  }
  return new Date(booking.updatedAt ?? booking.createdAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Look up booking + trip + payer email and send confirmation.
 * Returns whether an email was attempted (false = skipped / missing data).
 */
export async function sendBookingConfirmationForPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<{ sent: boolean; reason?: string }> {
  if (shouldSkipSend()) return { sent: false, reason: "test_env" };

  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId))
    .limit(1);
  if (!booking) return { sent: false, reason: "booking_not_found" };
  return sendBookingConfirmationForBooking(db, booking);
}

export async function sendBookingConfirmationForBooking(
  db: TravisDb,
  booking: typeof schema.bookings.$inferSelect,
): Promise<{ sent: boolean; reason?: string }> {
  if (shouldSkipSend()) return { sent: false, reason: "test_env" };
  if (!process.env.RESEND_API_KEY?.trim()) {
    // Dev / preview without Resend: still "succeed" without sending live mail.
    console.info("[travis/email] booking confirmation skipped (RESEND_API_KEY unset)", {
      bookingId: booking.id,
    });
    return { sent: false, reason: "resend_unset" };
  }

  const [trip] = await db
    .select()
    .from(schema.trips)
    .where(eq(schema.trips.id, booking.tripId))
    .limit(1);
  if (!trip) return { sent: false, reason: "trip_not_found" };

  const [payer] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.id, booking.userId))
    .limit(1);
  if (!payer?.email) return { sent: false, reason: "payer_email_missing" };

  const confirmationCode =
    booking.providerOrderId ||
    booking.stripePaymentIntentId ||
    booking.id.slice(0, 8).toUpperCase();

  const content = renderBookingConfirmationEmail({
    tripTitle: trip.title || trip.destination || "your trip",
    itemType: itemTypeLabel(booking.bookingType),
    title: titleFromBooking(booking),
    provider: booking.provider,
    confirmationCode,
    dateLabel: dateLabelFromBooking(booking),
    totalFormatted: formatMoney(booking.amountCents, booking.currency),
    tripUrl: `${TRAVIS_SITE_URL}/t/${encodeURIComponent(trip.slug)}`,
  });

  await sendTravisEmail({
    to: payer.email,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });

  return { sent: true };
}
