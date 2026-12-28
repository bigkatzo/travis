import { describe, expect, it } from "vitest";
import {
  modelsForRole,
  timeoutForRole,
  TRAVIS_MODEL_ROLES,
  microcentsToCostCents,
} from "@/lib/ai/model-router";
import { MODEL_TOKEN_RATES } from "@/lib/ai/metering";

describe("Travis model router", () => {
  it("maps every workflow role to primary + fallback Gateway slugs", () => {
    expect(modelsForRole("voice")).toEqual([
      "meta/muse-spark-1.3",
      "anthropic/claude-haiku-4.5",
    ]);
    expect(modelsForRole("shaping")).toEqual([
      "meta/muse-glimmer-1.5",
      "google/gemini-2.5-flash",
    ]);
    expect(modelsForRole("extract")).toEqual([
      "meta/muse-ember-1.1",
      "google/gemini-2.5-flash-lite",
    ]);
    expect(modelsForRole("planner")).toEqual([
      "meta/muse-glimmer-1.5",
      "meta/muse-spark-1.3",
    ]);
  });

  it("has exact pricing rows for every router model", () => {
    const slugs = new Set(
      Object.values(TRAVIS_MODEL_ROLES).flatMap((r) => [r.primary, r.fallback]),
    );
    for (const slug of slugs) {
      expect(MODEL_TOKEN_RATES[slug]).toBeTruthy();
    }
    expect(MODEL_TOKEN_RATES["meta/muse-spark-1.3"]).toEqual({
      inputPerMillionUsd: 1.25,
      outputPerMillionUsd: 4.25,
    });
    expect(MODEL_TOKEN_RATES["meta/muse-glimmer-1.5"]).toEqual({
      inputPerMillionUsd: 0.3,
      outputPerMillionUsd: 1.2,
    });
    expect(MODEL_TOKEN_RATES["meta/muse-ember-1.1"]).toEqual({
      inputPerMillionUsd: 0.07,
      outputPerMillionUsd: 0.35,
    });
    expect(MODEL_TOKEN_RATES["anthropic/claude-haiku-4.5"]).toEqual({
      inputPerMillionUsd: 1.0,
      outputPerMillionUsd: 5.0,
    });
    expect(MODEL_TOKEN_RATES["google/gemini-2.5-flash"]).toEqual({
      inputPerMillionUsd: 0.3,
      outputPerMillionUsd: 2.5,
    });
    expect(MODEL_TOKEN_RATES["google/gemini-2.5-flash-lite"]).toEqual({
      inputPerMillionUsd: 0.1,
      outputPerMillionUsd: 0.4,
    });
  });

  it("uses role timeouts that fit the parallel intake budget", () => {
    expect(timeoutForRole("extract")).toBe(8_000);
    expect(timeoutForRole("voice")).toBe(12_000);
    expect(timeoutForRole("shaping")).toBe(8_000);
    expect(timeoutForRole("planner")).toBe(20_000);
  });

  it("converts microcents to display cents", () => {
    expect(microcentsToCostCents(10_000)).toBe(1);
    expect(microcentsToCostCents(1_500)).toBe(0.15);
  });
});
