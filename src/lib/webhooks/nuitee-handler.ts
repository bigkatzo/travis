import { and, eq, inArray } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { notifyBookingConfirmed } from "@/lib/email/booking-confirmation";
import { isUuid } from "@/lib/trips/access";
import { parseNuiteeWebhookPayload, type NuiteeWebhookPayload, type ParsedNuiteeWebhook } from "./nuitee-payload";

async function findNuiteeBooking(db: TravisDb, parsed: ParsedNuiteeWebhook) {
  const refs = [parsed.bookingId, parsed.prebookId].filter((ref): ref is string => Boolean(ref));
  if (refs.length) {
    const rows = await db
      .select()
      .from(schema.bookings)
      .where(and(eq(schema.bookings.provider, "nuitee"), inArray(schema.bookings.providerOrderId, refs)));
    const match =
      rows.find((row) => row.providerOrderId === parsed.bookingId) ??
      rows.find((row) => row.providerOrderId === parsed.prebookId);
    if (match) return match;
  }
  // Travis sends its own booking id as clientReference on /rates/book.
  if (parsed.clientReference && isUuid(parsed.clientReference)) {
    const [row] = await db
      .select()
      .from(schema.bookings)
      .where(and(eq(schema.bookings.provider, "nuitee"), eq(schema.bookings.id, parsed.clientReference)))
      .limit(1);
    if (row) return row;
  }
  return null;
}

export async function handleNuiteeEvent(
  db: TravisDb,
  payload: NuiteeWebhookPayload,
): Promise<"processed" | "ignored"> {
  const parsed = parseNuiteeWebhookPayload(payload);
  if (parsed.action === "ignore") return "ignored";
  const booking = await findNuiteeBooking(db, parsed);
  if (!booking) return "ignored";

  const where = eq(schema.bookings.id, booking.id);
  if (parsed.action === "cancel") {
    if (booking.status !== "refunded") {
      await db.update(schema.bookings).set({ status: "cancelled", updatedAt: new Date() }).where(where);
    }
    return "processed";
  }
  if (parsed.action === "fail") {
    if (booking.status === "pending_auth" || booking.status === "authorized") {
      await db.update(schema.bookings).set({ status: "failed", updatedAt: new Date() }).where(where);
    }
    return "processed";
  }

  if (booking.status === "cancelled" || booking.status === "refunded") return "ignored";
  const [updated] = await db
    .update(schema.bookings)
    .set({
      status: "confirmed",
      providerOrderId: parsed.bookingId ?? booking.providerOrderId,
      updatedAt: new Date(),
    })
    .where(where)
    .returning();
  if (updated) await notifyBookingConfirmed(db, updated);
  return "processed";
}
