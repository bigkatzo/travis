/**
 * Send branded booking confirmation email after a verified confirm path.
 * No-ops when RESEND_API_KEY is unset and in test runs.
 */
import { and, eq, sql } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { renderBookingConfirmationEmail } from "@/lib/email/templates";
import { TRAVIS_SITE_URL } from "@/lib/email/brand";
import { sendTravisEmail } from "@/lib/mail";
import { itemForBooking, itemLinkPath, parseItemValue } from "../../../public/plan/item-links.js";

type Booking = typeof schema.bookings.$inferSelect;
type SendResult = { sent: boolean; reason?: string };

const SENT_FLAG = "confirmationEmailSentAt";

function shouldSkipSend(): boolean {
  // Opt-in for unit tests that assert the send path with mocked Resend.
  if (process.env.TRAVIS_ALLOW_EMAIL_IN_TEST === "1") return false;
  return Boolean(process.env.VITEST) || process.env.NODE_ENV === "test";
}

const ITEM_LABELS: Record<string, string> = {
  flight: "Flight",
  stay: "Stay",
  experience: "Experience",
  esim: "eSIM",
  car: "Car",
};

const PROVIDER_LABELS: Record<string, string> = {
  duffel: "Duffel",
  nuitee: "Nuitee",
  travala: "Travala",
};

function metaString(booking: Booking, key: string): string | undefined {
  const value = (booking.metadataJson as Record<string, unknown> | null)?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function formatDate(value: string | Date): string {
  const date = typeof value === "string" ? new Date(`${value.slice(0, 10)}T00:00:00Z`) : value;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function formatTotal(cents: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

function confirmationCode(booking: Booking): string {
  const meta = (booking.metadataJson ?? {}) as Record<string, unknown>;
  const orderId = booking.providerOrderId;
  // Offer and prebook ids are not traveler-facing confirmation numbers.
  if (orderId && orderId !== meta.duffelOfferId && orderId !== meta.prebookId) return orderId;
  return booking.id.slice(0, 8).toUpperCase();
}

export async function sendBookingConfirmationForPaymentIntent(
  db: TravisDb,
  paymentIntentId: string,
): Promise<SendResult> {
  if (shouldSkipSend()) return { sent: false, reason: "test_env" };
  const [booking] = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.stripePaymentIntentId, paymentIntentId))
    .limit(1);
  if (!booking) return { sent: false, reason: "booking_not_found" };
  return sendBookingConfirmationForBooking(db, booking);
}

/** Send the confirmation at most once per booking across Stripe, capture, and provider paths. */
export async function sendBookingConfirmationForBooking(db: TravisDb, booking: Booking): Promise<SendResult> {
  if (shouldSkipSend()) return { sent: false, reason: "test_env" };
  if (!process.env.RESEND_API_KEY?.trim()) return { sent: false, reason: "resend_unset" };

  const [trip] = await db.select().from(schema.trips).where(eq(schema.trips.id, booking.tripId)).limit(1);
  if (!trip) return { sent: false, reason: "trip_not_found" };

  const [payer] = await db.select().from(schema.user).where(eq(schema.user.id, booking.userId)).limit(1);
  if (!payer?.email) return { sent: false, reason: "payer_email_missing" };

  const itemType = ITEM_LABELS[booking.bookingType] ?? "Booking";
  const tripDates = trip.startDate
    ? trip.endDate && trip.endDate !== trip.startDate
      ? `${formatDate(trip.startDate)} to ${formatDate(trip.endDate)}`
      : formatDate(trip.startDate)
    : formatDate(new Date(booking.createdAt ?? Date.now()));

  const bookedItem = parseItemValue(itemForBooking(booking));
  const tripBase = `/t/${encodeURIComponent(trip.slug)}`;
  const content = renderBookingConfirmationEmail({
    tripTitle: trip.title || trip.destination || "your trip",
    itemType,
    title: metaString(booking, "title") ?? `${itemType} booking`,
    provider: PROVIDER_LABELS[booking.provider],
    confirmationCode: confirmationCode(booking),
    dateLabel: metaString(booking, "dateLabel") ?? tripDates,
    travelersLabel: metaString(booking, "travelersLabel"),
    totalFormatted: formatTotal(booking.amountCents, booking.currency),
    tripUrl: TRAVIS_SITE_URL + (bookedItem ? itemLinkPath(tripBase, bookedItem.kind, bookedItem.id) : tripBase),
  });

  const flag = JSON.stringify({ [SENT_FLAG]: new Date().toISOString() });
  const [claimed] = await db
    .update(schema.bookings)
    .set({ metadataJson: sql`${schema.bookings.metadataJson} || ${flag}::jsonb` })
    .where(
      and(
        eq(schema.bookings.id, booking.id),
        sql`not jsonb_exists(${schema.bookings.metadataJson}, ${SENT_FLAG})`,
      ),
    )
    .returning({ id: schema.bookings.id });
  if (!claimed) return { sent: false, reason: "already_sent" };

  try {
    await sendTravisEmail({ to: payer.email, subject: content.subject, text: content.text, html: content.html });
  } catch (error) {
    await db
      .update(schema.bookings)
      .set({ metadataJson: sql`${schema.bookings.metadataJson} - ${SENT_FLAG}::text` })
      .where(eq(schema.bookings.id, booking.id));
    throw error;
  }
  return { sent: true };
}

/** Fire-and-log wrapper so an email outage never fails a payment path. */
export async function notifyBookingConfirmed(db: TravisDb, booking: Booking): Promise<void> {
  try {
    await sendBookingConfirmationForBooking(db, booking);
  } catch (error) {
    console.error("[travis/email] booking confirmation failed", error);
  }
}
