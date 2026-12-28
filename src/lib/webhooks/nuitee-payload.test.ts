import { describe, expect, it } from "vitest";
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

  it("ignores unknown event names without a clear status", () => {
    const parsed = parseNuiteeWebhookPayload({
      event_name: "booking.book_error",
      response: JSON.stringify({
        response: JSON.stringify({ error: { code: 4005 } }),
      }),
    });
    expect(parsed.action).toBe("ignore");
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
