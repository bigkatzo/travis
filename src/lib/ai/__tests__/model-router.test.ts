import { describe, expect, it } from "vitest";
import {
  modelsForRole,
  timeoutForRole,
  attemptTimeoutsForRole,
  maxOutputTokensForRole,
  TRAVIS_MODEL_ROLES,
  microcentsToCostCents,
  isGemini25Model,
} from "@/lib/ai/model-router";
import { MODEL_TOKEN_RATES } from "@/lib/ai/metering";

describe("Travis model router", () => {
  it("maps every workflow role to Round-3 live-proven Gateway chains", () => {
    expect(modelsForRole("extract")).toEqual([
      "google/gemini-2.5-flash-lite",
      "meta/llama-4-scout",
      "google/gemini-2.5-flash",
    ]);
    expect(modelsForRole("voice")).toEqual([
      "google/gemini-2.5-flash",
      "meta/llama-4-maverick",
      "anthropic/claude-haiku-4.5",
    ]);
    expect(modelsForRole("shaping")).toEqual([
      "google/gemini-2.5-flash",
      "anthropic/claude-haiku-4.5",
      "meta/llama-4-maverick",
    ]);
    expect(modelsForRole("planner")).toEqual([
      "google/gemini-2.5-flash",
      "anthropic/claude-haiku-4.5",
      "anthropic/claude-sonnet-4.6",
    ]);
  });

  it("has exact pricing rows for every router model", () => {
    const slugs = new Set(
      Object.values(TRAVIS_MODEL_ROLES).flatMap((r) => r.models),
    );
    for (const slug of slugs) {
      expect(MODEL_TOKEN_RATES[slug]).toBeTruthy();
    }
  });

  it("uses crisp per-attempt timeouts and raised maxOutputTokens", () => {
    expect(timeoutForRole("voice")).toBe(6_000);
    expect(attemptTimeoutsForRole("voice")).toEqual([6_000, 6_000, 8_000]);
    expect(attemptTimeoutsForRole("shaping")).toEqual([8_000, 8_000, 8_000]);
    expect(attemptTimeoutsForRole("extract")).toEqual([5_000, 6_000, 6_000]);
    expect(maxOutputTokensForRole("voice")).toBe(1024);
    expect(maxOutputTokensForRole("extract")).toBe(1024);
    expect(maxOutputTokensForRole("shaping")).toBe(1536);
    expect(isGemini25Model("google/gemini-2.5-flash")).toBe(true);
    expect(isGemini25Model("google/gemini-2.5-flash-lite")).toBe(true);
  });

  it("converts microcents to display cents", () => {
    expect(microcentsToCostCents(10_000)).toBe(1);
    expect(microcentsToCostCents(1_500)).toBe(0.15);
  });
});
