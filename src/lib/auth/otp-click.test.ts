import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AUTH_NEXT_COOKIE,
  authNextCookieWriteValue,
} from "./auth-next-cookie";
import {
  buildOtpClickUrl,
  OTP_CLICK_PATH,
  otpClickErrorRedirect,
  resolveAuthOrigin,
  signOtpClickToken,
  verifyOtpClickToken,
} from "./otp-click";

describe("otp-click tokens", () => {
  const prevSecret = process.env.BETTER_AUTH_SECRET;
  const prevUrl = process.env.BETTER_AUTH_URL;

  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "unit-test-otp-click-secret";
    process.env.BETTER_AUTH_URL = "https://travis.run";
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prevSecret;
    if (prevUrl === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = prevUrl;
  });

  it("signs and verifies a payload with email, otp, and next", () => {
    const token = signOtpClickToken({
      email: "Alex@Travis.RUN",
      otp: "123456",
      next: "/app/create",
      expiresInSeconds: 300,
      nowSeconds: 1_700_000_000,
    });
    const verified = verifyOtpClickToken(token, 1_700_000_000);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.payload.email).toBe("alex@travis.run");
    expect(verified.payload.otp).toBe("123456");
    expect(verified.payload.next).toBe("/app/create");
  });

  it("rejects expired tokens", () => {
    const token = signOtpClickToken({
      email: "a@b.co",
      otp: "111222",
      expiresInSeconds: 60,
      nowSeconds: 1_000,
    });
    expect(verifyOtpClickToken(token, 1_061).ok).toBe(false);
    const expired = verifyOtpClickToken(token, 1_061);
    expect(expired).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects tampered tokens", () => {
    const token = signOtpClickToken({
      email: "a@b.co",
      otp: "111222",
      next: "/app",
    });
    const [payload] = token.split(".");
    expect(verifyOtpClickToken(`${payload}.deadbeef`).ok).toBe(false);
    expect(verifyOtpClickToken(null)).toEqual({ ok: false, reason: "missing" });
  });

  it("sanitizes unsafe next paths to /app", () => {
    const token = signOtpClickToken({
      email: "a@b.co",
      otp: "999888",
      next: "https://evil.example",
    });
    const verified = verifyOtpClickToken(token);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.payload.next).toBe("/app");
  });

  it("buildOtpClickUrl encodes the token and path", () => {
    const url = buildOtpClickUrl({
      email: "sam@travis.run",
      otp: "654321",
      next: "/t/mad-9k4x7p2q",
      origin: "https://travis.run",
    });
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://travis.run");
    expect(parsed.pathname).toBe(OTP_CLICK_PATH);
    const token = parsed.searchParams.get("t");
    expect(token).toBeTruthy();
    const verified = verifyOtpClickToken(token);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.payload.next).toBe("/t/mad-9k4x7p2q");
    expect(parsed.search).toContain("t=");
  });

  it("otpClickErrorRedirect points at /app/auth with safe next", () => {
    const href = otpClickErrorRedirect({
      origin: "https://travis.run",
      next: "/app/create",
      reason: "expired",
    });
    const parsed = new URL(href);
    expect(parsed.pathname).toBe("/app/auth");
    expect(parsed.searchParams.get("error")).toBe("otp_link");
    expect(parsed.searchParams.get("reason")).toBe("expired");
    expect(parsed.searchParams.get("next")).toBe("/app/create");
  });

  it("resolveAuthOrigin prefers BETTER_AUTH_URL", () => {
    expect(resolveAuthOrigin("https://preview.example")).toBe("https://travis.run");
    delete process.env.BETTER_AUTH_URL;
    expect(resolveAuthOrigin("https://preview.example/app")).toBe(
      "https://preview.example",
    );
  });

  it("authNextCookieWriteValue encodes a safe path", () => {
    const value = authNextCookieWriteValue("/app/create");
    expect(value).toContain(`${AUTH_NEXT_COOKIE}=${encodeURIComponent("/app/create")}`);
    expect(value).toContain("SameSite=Lax");
  });
});
