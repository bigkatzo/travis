import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  claimWebhookEvent,
  hmacSha256Hex,
  parseDuffelSignatureHeader,
  timingSafeEqualString,
  verifyDuffelSignature,
  verifyHmacSha256Signature,
  verifyNuiteeWebhookAuth,
} from "./verify";

describe("HMAC webhook verification", () => {
  const secret = "whsec_test_travis";
  const body = JSON.stringify({ id: "evt_1", type: "order.creation_failed" });

  it("accepts a raw hex signature", () => {
    const sig = hmacSha256Hex(secret, body);
    expect(verifyHmacSha256Signature({ secret, rawBody: body, signatureHeader: sig })).toBe(
      true,
    );
  });

  it("accepts sha256=<hex> prefixes", () => {
    const sig = createHmac("sha256", secret).update(body, "utf8").digest("hex");
    expect(
      verifyHmacSha256Signature({
        secret,
        rawBody: body,
        signatureHeader: `sha256=${sig}`,
      }),
    ).toBe(true);
  });

  it("rejects tampered bodies", () => {
    const sig = hmacSha256Hex(secret, body);
    expect(
      verifyHmacSha256Signature({
        secret,
        rawBody: body + " ",
        signatureHeader: sig,
      }),
    ).toBe(false);
  });

  it("rejects missing signatures", () => {
    expect(
      verifyHmacSha256Signature({
        secret,
        rawBody: body,
        signatureHeader: null,
      }),
    ).toBe(false);
  });

  it("timingSafeEqualString rejects length mismatches", () => {
    expect(timingSafeEqualString("abc", "ab")).toBe(false);
  });
});

describe("Duffel timestamped signature verification", () => {
  // Synthetic fixture (not a provider sample). HMAC is over `${t}.${rawBody}`.
  const secret = "duffel_test_webhook_secret";
  const body = JSON.stringify({
    id: "wev_test_1",
    type: "order.created",
    data: { object: { id: "ord_test_1" } },
  });
  const timestamp = "1700000000";
  const expectedV1 = createHmac("sha256", secret)
    .update(`${timestamp}.`, "utf8")
    .update(body, "utf8")
    .digest("hex");

  it("parses t=,v1= headers", () => {
    expect(parseDuffelSignatureHeader(`t=${timestamp},v1=${expectedV1}`)).toEqual({
      timestamp,
      signatures: [expectedV1],
    });
  });

  it("accepts HMAC over timestamp.rawBody within the replay window", () => {
    expect(
      verifyDuffelSignature({
        secret,
        rawBody: body,
        signatureHeader: `t=${timestamp},v1=${expectedV1}`,
        nowSeconds: Number(timestamp),
        toleranceSeconds: 300,
      }),
    ).toBe(true);
  });

  it("rejects signatures outside the replay window", () => {
    expect(
      verifyDuffelSignature({
        secret,
        rawBody: body,
        signatureHeader: `t=${timestamp},v1=${expectedV1}`,
        nowSeconds: Number(timestamp) + 301,
        toleranceSeconds: 300,
      }),
    ).toBe(false);
  });

  it("rejects tampered bodies even with a valid timestamp", () => {
    expect(
      verifyDuffelSignature({
        secret,
        rawBody: body + " ",
        signatureHeader: `t=${timestamp},v1=${expectedV1}`,
        nowSeconds: Number(timestamp),
      }),
    ).toBe(false);
  });

  it("rejects missing or malformed headers", () => {
    expect(
      verifyDuffelSignature({
        secret,
        rawBody: body,
        signatureHeader: null,
        nowSeconds: Number(timestamp),
      }),
    ).toBe(false);
    expect(
      verifyDuffelSignature({
        secret,
        rawBody: body,
        signatureHeader: `v1=${expectedV1}`,
        nowSeconds: Number(timestamp),
      }),
    ).toBe(false);
  });
});

describe("Nuitee Authorization + signature auth", () => {
  const secret = "nuitee_whsec_test";
  const body = JSON.stringify({
    event_id: "evt_1",
    event_name: "booking.book",
    booking_id: "bk_1",
  });

  it("accepts Authorization Bearer tokens", () => {
    expect(
      verifyNuiteeWebhookAuth({
        secret,
        rawBody: body,
        authorizationHeader: `Bearer ${secret}`,
      }),
    ).toBe(true);
  });

  it("accepts a raw Authorization secret token", () => {
    expect(
      verifyNuiteeWebhookAuth({
        secret,
        rawBody: body,
        authorizationHeader: secret,
      }),
    ).toBe(true);
  });

  it("accepts X-Nuitee-Signature HMAC of the raw body", () => {
    const sig = hmacSha256Hex(secret, body);
    expect(
      verifyNuiteeWebhookAuth({
        secret,
        rawBody: body,
        signatureHeader: sig,
      }),
    ).toBe(true);
  });

  it("rejects wrong tokens and missing auth", () => {
    expect(
      verifyNuiteeWebhookAuth({
        secret,
        rawBody: body,
        authorizationHeader: "Bearer wrong",
      }),
    ).toBe(false);
    expect(
      verifyNuiteeWebhookAuth({
        secret,
        rawBody: body,
      }),
    ).toBe(false);
  });
});

describe("claimWebhookEvent idempotency", () => {
  it("short-circuits as duplicate when status is processed", async () => {
    const existing = {
      id: "w1",
      provider: "stripe",
      eventId: "evt_dup",
      eventType: "payment_intent.succeeded",
      payloadJson: {},
      status: "processed",
      errorMessage: null,
      processedAt: new Date(),
      createdAt: new Date(),
    };

    let insertCalls = 0;
    const fakeDb = {
      insert: () => ({
        values: () => ({
          returning: async () => {
            insertCalls += 1;
            if (insertCalls === 1) return [existing];
            const err = Object.assign(new Error("duplicate"), { code: "23505" });
            throw err;
          },
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [existing],
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => {
              throw new Error("should not reclaim processed events");
            },
          }),
        }),
      }),
    };

    const first = await claimWebhookEvent(fakeDb as never, {
      provider: "stripe",
      eventId: "evt_dup",
      eventType: "payment_intent.succeeded",
      payload: {},
    });
    expect(first.duplicate).toBe(false);

    const second = await claimWebhookEvent(fakeDb as never, {
      provider: "stripe",
      eventId: "evt_dup",
      eventType: "payment_intent.succeeded",
      payload: {},
    });
    expect(second.duplicate).toBe(true);
    expect(second.event.eventId).toBe("evt_dup");
  });

  it("allows provider retries when a prior attempt failed", async () => {
    const failed = {
      id: "w2",
      provider: "duffel",
      eventId: "evt_retry",
      eventType: "order.creation_failed",
      payloadJson: { attempt: 1 },
      status: "failed",
      errorMessage: "boom",
      processedAt: new Date(),
      createdAt: new Date(),
    };
    const reclaimed = {
      ...failed,
      status: "received",
      errorMessage: null,
      processedAt: null,
      payloadJson: { attempt: 2 },
    };

    const fakeDb = {
      insert: () => ({
        values: () => ({
          returning: async () => {
            throw Object.assign(new Error("duplicate"), { code: "23505" });
          },
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [failed],
          }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => [{ ...reclaimed, ...values }],
          }),
        }),
      }),
    };

    const result = await claimWebhookEvent(fakeDb as never, {
      provider: "duffel",
      eventId: "evt_retry",
      eventType: "order.creation_failed",
      payload: { attempt: 2 },
    });
    expect(result.duplicate).toBe(false);
    expect(result.event.status).toBe("received");
  });

  it("short-circuits ignored events as duplicates", async () => {
    const ignored = {
      id: "w3",
      provider: "nuitee",
      eventId: "evt_ignored",
      eventType: "booking.unknown",
      payloadJson: {},
      status: "ignored",
      errorMessage: null,
      processedAt: new Date(),
      createdAt: new Date(),
    };
    const fakeDb = {
      insert: () => ({
        values: () => ({
          returning: async () => {
            throw Object.assign(new Error("duplicate"), { code: "23505" });
          },
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [ignored],
          }),
        }),
      }),
    };

    const result = await claimWebhookEvent(fakeDb as never, {
      provider: "nuitee",
      eventId: "evt_ignored",
      eventType: "booking.unknown",
      payload: {},
    });
    expect(result.duplicate).toBe(true);
  });
});

describe("Stripe constructEvent wiring", () => {
  it("constructStripeEvent verifies via Stripe SDK", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_travis";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";

    const constructEvent = vi.fn().mockReturnValue({
      id: "evt_1",
      type: "payment_intent.succeeded",
    });

    vi.resetModules();
    vi.doMock("stripe", () => {
      class StripeMock {
        webhooks = { constructEvent };
        static create = undefined;
      }
      return { default: StripeMock };
    });

    const { constructStripeEvent } = await import("@/lib/payments/stripe");
    const event = constructStripeEvent("{}", "t=1,v1=abc", {
      secret: "whsec_test",
      stripe: {
        webhooks: { constructEvent },
      } as never,
    });
    expect(event.id).toBe("evt_1");
    expect(constructEvent).toHaveBeenCalledWith("{}", "t=1,v1=abc", "whsec_test");
  });
});
