import { describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createFakeDb } from "@/lib/trips/testing/fake-db";

const { notifyMock } = vi.hoisted(() => ({ notifyMock: vi.fn() }));
vi.mock("@/lib/email/booking-confirmation", () => ({ notifyBookingConfirmed: notifyMock }));
import { handleNuiteeEvent } from "./nuitee-handler";
import {
  parseNuiteeWebhookPayload,
  parsePossiblyStringifiedJson,
  resolveNuiteeEventName,
} from "./nuitee-payload";

describe("parsePossiblyStringifiedJson", () => {
  it("parses JSON string envelopes", () => {
    expect(parsePossiblyStringifiedJson('{"bookingId":"bk_1"}')).toEqual({
      bookingId: "bk_1",
    });
  });

  it("returns objects as-is", () => {
    expect(parsePossiblyStringifiedJson({ bookingId: "bk_2" })).toEqual({
      bookingId: "bk_2",
    });
  });

  it("returns null for invalid JSON", () => {
    expect(parsePossiblyStringifiedJson("{nope")).toBeNull();
  });
});

describe("parseNuiteeWebhookPayload", () => {
  it("extracts bookingId from JSON-stringified response on booking.book", () => {
    const parsed = parseNuiteeWebhookPayload({
      event_id: "evt_1",
      event_name: "booking.book",
      request: JSON.stringify({ prebookId: "pb_1", clientReference: "travis-uuid" }),
      response: JSON.stringify({ bookingId: "lite_bk_99", status: "CONFIRMED" }),
    });

    expect(parsed.action).toBe("confirm");
    expect(parsed.bookingId).toBe("lite_bk_99");
    expect(parsed.status).toBe("CONFIRMED");
    expect(resolveNuiteeEventName({ event_name: "booking.book" })).toBe("booking.book");
  });

  it("matches exact cancel event names", () => {
    const parsed = parseNuiteeWebhookPayload({
      event_name: "booking.cancelled",
      response: JSON.stringify({ bookingId: "lite_bk_1", status: "CANCELLED" }),
    });
    expect(parsed.action).toBe("cancel");
    expect(parsed.bookingId).toBe("lite_bk_1");
  });

  it("reads prebookId from the nested booking.book_error payload", () => {
    const parsed = parseNuiteeWebhookPayload({
      event_name: "booking.book_error",
      request: "null",
      response: JSON.stringify({ response: JSON.stringify({ error: { code: 2013 } }), prebookId: "pb_9" }),
    });
    expect(parsed.action).toBe("fail");
    expect(parsed.prebookId).toBe("pb_9");
    expect(parsed.request).toBeNull();
  });

  it("ignores other events even when their payload status is CONFIRMED", () => {
    for (const event_name of ["booking.amendment", "booking.cancel_error", "booking.book.hotelConfirmationNumber", "BOOKING.BOOK"]) {
      const parsed = parseNuiteeWebhookPayload({
        event_name,
        response: JSON.stringify({ bookingId: "bk_1", status: "CONFIRMED" }),
      });
      expect(parsed.action).toBe("ignore");
    }
  });

  it("still supports top-level bookingId for older envelopes", () => {
    const parsed = parseNuiteeWebhookPayload({
      event_name: "booking.confirmed",
      bookingId: "top_level_bk",
    });
    expect(parsed.action).toBe("confirm");
    expect(parsed.bookingId).toBe("top_level_bk");
  });

  it("does not treat partial event name substrings as confirms", () => {
    // Exact-match set only: "something.confirm.extra" must not auto-confirm
    const parsed = parseNuiteeWebhookPayload({
      event_name: "supplier.confirm.notice",
      response: JSON.stringify({ bookingId: "bk_x" }),
    });
    expect(parsed.action).toBe("ignore");
  });
});

describe("handleNuiteeEvent", () => {
  const ID = "11111111-1111-1111-1111-111111111111";
  function seed(providerOrderId: string) {
    const fake = createFakeDb();
    fake.rows(schema.bookings).push({ id: ID, provider: "nuitee", providerOrderId, status: "authorized", metadataJson: {} });
    return fake;
  }

  it("confirms the booking stored under its prebookId and sends the email", async () => {
    notifyMock.mockClear();
    const fake = seed("pb_1");
    const result = await handleNuiteeEvent(fake.asDb, {
      event_name: "booking.book",
      request: JSON.stringify({ prebookId: "pb_1" }),
      response: JSON.stringify({ bookingId: "lite_1", status: "CONFIRMED" }),
    });
    expect(result).toBe("processed");
    expect(fake.rows(schema.bookings)[0]).toMatchObject({ status: "confirmed", providerOrderId: "lite_1" });
    expect(notifyMock).toHaveBeenCalledTimes(1);
  });

  it("cancels by clientReference", async () => {
    const fake = seed("other");
    await handleNuiteeEvent(fake.asDb, {
      event_name: "booking.cancel",
      request: JSON.stringify({ bookingId: "lite_2" }),
      response: JSON.stringify({ bookingId: "lite_2", status: "CANCELLED", clientReference: ID }),
    });
    expect(fake.rows(schema.bookings)[0].status).toBe("cancelled");
  });
});
