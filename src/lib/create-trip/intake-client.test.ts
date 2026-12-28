import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";
import {
  AnonCreditLimitError,
  callIntakeChat,
  isTransientNetworkError,
} from "@/lib/create-trip/intake-client";

describe("isTransientNetworkError", () => {
  it("detects iOS Safari Load failed TypeError", () => {
    expect(isTransientNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isTransientNetworkError(new TypeError("Failed to fetch"))).toBe(
      true,
    );
    expect(isTransientNetworkError(new Error("boom"))).toBe(false);
  });
});

describe("callIntakeChat", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retries once on a transient network TypeError (Load failed)", async () => {
    const okBody = {
      assistantMessage: "Rio or Salvador for Carnival?",
      profile: createEmptyTripProfile(),
      profilePatch: {},
      missingFields: ["origin"],
      readyForApproval: false,
      tripBrief: null,
      suggestions: ["Rio Carnival", "Salvador", "Both cities"],
      meta: {
        usedLlm: true,
        model: "google/gemini-2.5-flash",
        tier: "structured",
        fallbackReason: null,
        latencyMs: 3800,
        costMicrocents: 100,
      },
    };
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Load failed"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => okBody,
      });

    const result = await callIntakeChat(
      {
        messages: [
          {
            role: "user",
            content: "Going to brazil in february, 4 of the boys",
          },
        ],
        profile: createEmptyTripProfile(),
      },
      fetchImpl as unknown as typeof fetch,
    );

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.assistantMessage).toMatch(/Carnival/i);
  });

  it("does not retry non-transient errors", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("Intake request failed"));

    await expect(
      callIntakeChat(
        {
          messages: [{ role: "user", content: "Tulum with friends" }],
          profile: createEmptyTripProfile(),
        },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toThrow(/Intake request failed/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("surfaces anon credit limit without retrying", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: false,
      status: 402,
      json: async () => ({
        ok: false,
        code: "ANON_CREDIT_LIMIT_REACHED",
        message: "Log in to continue planning your trip",
      }),
    });

    await expect(
      callIntakeChat(
        {
          messages: [{ role: "user", content: "ski trip" }],
          profile: createEmptyTripProfile(),
        },
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toBeInstanceOf(AnonCreditLimitError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
