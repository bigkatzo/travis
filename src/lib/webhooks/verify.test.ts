import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  claimWebhookEvent,
  hmacSha256Hex,
  timingSafeEqualString,
  verifyHmacSha256Signature,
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

describe("claimWebhookEvent idempotency", () => {
  it("returns duplicate:true when event_id already exists", async () => {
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
