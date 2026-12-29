import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  timingSafeEqualHex,
  verifyWhatsAppHubToken,
  verifyWhatsAppSignature,
} from "@/lib/whatsapp/signature";

describe("verifyWhatsAppSignature", () => {
  const secret = "test_app_secret_123";
  const body = '{"object":"whatsapp_business_account","entry":[]}';

  function sign(raw: string, key = secret): string {
    return createHmac("sha256", key).update(raw, "utf8").digest("hex");
  }

  it("accepts sha256=<hex> header", () => {
    const hex = sign(body);
    expect(
      verifyWhatsAppSignature({
        appSecret: secret,
        rawBody: body,
        signatureHeader: `sha256=${hex}`,
      }),
    ).toBe(true);
  });

  it("accepts bare hex header", () => {
    const hex = sign(body);
    expect(
      verifyWhatsAppSignature({
        appSecret: secret,
        rawBody: body,
        signatureHeader: hex,
      }),
    ).toBe(true);
  });

  it("rejects wrong secret", () => {
    const hex = sign(body, "other_secret");
    expect(
      verifyWhatsAppSignature({
        appSecret: secret,
        rawBody: body,
        signatureHeader: `sha256=${hex}`,
      }),
    ).toBe(false);
  });

  it("rejects tampered body", () => {
    const hex = sign(body);
    expect(
      verifyWhatsAppSignature({
        appSecret: secret,
        rawBody: body + " ",
        signatureHeader: `sha256=${hex}`,
      }),
    ).toBe(false);
  });

  it("rejects missing header", () => {
    expect(
      verifyWhatsAppSignature({
        appSecret: secret,
        rawBody: body,
        signatureHeader: null,
      }),
    ).toBe(false);
  });
});

describe("verifyWhatsAppHubToken", () => {
  it("matches verify token", () => {
    expect(
      verifyWhatsAppHubToken({
        expectedToken: "travis_verify_token",
        providedToken: "travis_verify_token",
      }),
    ).toBe(true);
  });

  it("rejects mismatch", () => {
    expect(
      verifyWhatsAppHubToken({
        expectedToken: "travis_verify_token",
        providedToken: "nope",
      }),
    ).toBe(false);
  });
});

describe("timingSafeEqualHex", () => {
  it("compares equal hex", () => {
    expect(timingSafeEqualHex("abcd", "abcd")).toBe(true);
    expect(timingSafeEqualHex("abcd", "abce")).toBe(false);
  });
});
