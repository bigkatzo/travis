import { afterEach, describe, expect, it } from "vitest";
import { getDuffelAccessToken, isDuffelConfigured } from "./env";

function clearDuffelEnv() {
  delete process.env.DUFFEL_API_KEY;
  delete process.env.DUFFEL_ACCESS_TOKEN;
  delete process.env.DUFFEL_TEST_API_KEY;
}

describe("getDuffelAccessToken", () => {
  afterEach(() => {
    clearDuffelEnv();
  });

  it("reads DUFFEL_TEST_API_KEY when other keys are unset", () => {
    clearDuffelEnv();
    process.env.DUFFEL_TEST_API_KEY = "duffel_test_abc";
    expect(getDuffelAccessToken()).toBe("duffel_test_abc");
    expect(isDuffelConfigured()).toBe(true);
  });

  it("prefers DUFFEL_API_KEY over ACCESS_TOKEN and TEST key", () => {
    clearDuffelEnv();
    process.env.DUFFEL_API_KEY = "live_key";
    process.env.DUFFEL_ACCESS_TOKEN = "access_token";
    process.env.DUFFEL_TEST_API_KEY = "test_key";
    expect(getDuffelAccessToken()).toBe("live_key");
  });

  it("falls back to DUFFEL_ACCESS_TOKEN before TEST key", () => {
    clearDuffelEnv();
    process.env.DUFFEL_ACCESS_TOKEN = "access_token";
    process.env.DUFFEL_TEST_API_KEY = "test_key";
    expect(getDuffelAccessToken()).toBe("access_token");
  });

  it("returns null when no Duffel env is set", () => {
    clearDuffelEnv();
    expect(getDuffelAccessToken()).toBeNull();
    expect(isDuffelConfigured()).toBe(false);
  });
});
