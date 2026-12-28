/**
 * 1-click OTP confirm route: interstitial GET + redeem POST.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  signInEmailOTPMock,
  isAuthConfiguredMock,
  isDatabaseConfiguredMock,
  requireDbMock,
  claimGuestTripsMock,
} = vi.hoisted(() => ({
  signInEmailOTPMock: vi.fn(),
  isAuthConfiguredMock: vi.fn(),
  isDatabaseConfiguredMock: vi.fn(),
  requireDbMock: vi.fn(),
  claimGuestTripsMock: vi.fn(),
}));

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>(
    "next/server",
  );
  return {
    ...actual,
    connection: async () => undefined,
  };
});

vi.mock("@/db", () => ({
  isDatabaseConfigured: () => isDatabaseConfiguredMock(),
  requireDb: () => requireDbMock(),
}));

vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => isAuthConfiguredMock(),
  getAuth: () => ({
    api: {
      signInEmailOTP: (...args: unknown[]) => signInEmailOTPMock(...args),
    },
  }),
}));

vi.mock("@/lib/trips/join-claim", () => ({
  claimGuestTrips: (...args: unknown[]) => claimGuestTripsMock(...args),
}));

import { NextRequest } from "next/server";
import { buildOtpClickUrl, signOtpClickToken } from "@/lib/auth/otp-click";
import { GET, POST } from "./route";

function makeRequest(
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) {
  return new NextRequest(url, init);
}

describe("/api/auth/otp-click", () => {
  const prevSecret = process.env.BETTER_AUTH_SECRET;
  const prevUrl = process.env.BETTER_AUTH_URL;

  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "unit-test-otp-click-route";
    process.env.BETTER_AUTH_URL = "https://travis.run";
    isAuthConfiguredMock.mockReturnValue(true);
    isDatabaseConfiguredMock.mockReturnValue(true);
    requireDbMock.mockReturnValue({});
    signInEmailOTPMock.mockReset();
    claimGuestTripsMock.mockReset();
    claimGuestTripsMock.mockResolvedValue({
      ok: true,
      claimed: [],
      merged: [],
      clearGuestCookie: false,
    });
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = prevSecret;
    if (prevUrl === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = prevUrl;
  });

  it("GET returns interstitial HTML without consuming the OTP", async () => {
    const url = buildOtpClickUrl({
      email: "sam@travis.run",
      otp: "123456",
      next: "/app/create",
    });
    const res = await GET(makeRequest(url));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("Confirm &amp; sign in");
    expect(html).toContain('method="POST"');
    expect(html).toContain("form.submit()");
    expect(signInEmailOTPMock).not.toHaveBeenCalled();
  });

  it("GET redirects cleanly when the token is invalid", async () => {
    const res = await GET(
      makeRequest("https://travis.run/api/auth/otp-click?t=not-a-token"),
    );
    expect(res.status).toBe(303);
    const location = res.headers.get("location") || "";
    expect(location).toContain("/app/auth");
    expect(location).toContain("error=otp_link");
    expect(location).toContain("reason=invalid");
  });

  it("POST verifies a valid token, signs in, and redirects to next", async () => {
    signInEmailOTPMock.mockResolvedValue({
      token: "session_token",
      user: { id: "user_1", email: "sam@travis.run" },
    });
    const token = signOtpClickToken({
      email: "sam@travis.run",
      otp: "654321",
      next: "/app/create",
    });
    const res = await POST(
      makeRequest("https://travis.run/api/auth/otp-click", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ t: token }).toString(),
      }),
    );
    expect(signInEmailOTPMock).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { email: "sam@travis.run", otp: "654321" },
      }),
    );
    expect(claimGuestTripsMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: "user_1" }),
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://travis.run/app/create");
  });

  it("POST redirects to auth with error when OTP verify fails", async () => {
    signInEmailOTPMock.mockRejectedValue(new Error("INVALID_OTP"));
    const token = signOtpClickToken({
      email: "sam@travis.run",
      otp: "000111",
      next: "/app",
    });
    const res = await POST(
      makeRequest("https://travis.run/api/auth/otp-click", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ t: token }).toString(),
      }),
    );
    expect(res.status).toBe(303);
    const location = res.headers.get("location") || "";
    expect(location).toContain("/app/auth");
    expect(location).toContain("error=otp_link");
    expect(location).toContain("reason=verify_failed");
    expect(location).toContain("next=%2Fapp");
  });

  it("POST redirects when the token is expired", async () => {
    const token = signOtpClickToken({
      email: "sam@travis.run",
      otp: "222333",
      expiresInSeconds: 1,
      nowSeconds: 1_000,
    });
    // Force expiry by verifying with a later clock via a stale token payload:
    // re-sign with past expiry by calling verify through the route after time passes.
    // signOtpClickToken already baked exp = 1001; pretend "now" is later by using
    // an explicitly expired token built with a tiny TTL and waiting is unnecessary
    // if we craft verify against Date.now() >> 1001.
    vi.setSystemTime(new Date((1_000 + 120) * 1000));
    try {
      const res = await POST(
        makeRequest("https://travis.run/api/auth/otp-click", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ t: token }).toString(),
        }),
      );
      expect(res.status).toBe(303);
      const location = res.headers.get("location") || "";
      expect(location).toContain("reason=expired");
      expect(signInEmailOTPMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
