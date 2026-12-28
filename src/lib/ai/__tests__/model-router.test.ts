import { describe, expect, it } from "vitest";
import {
  modelsForRole,
  timeoutForRole,
  attemptTimeoutsForRole,
  TRAVIS_MODEL_ROLES,
  microcentsToCostCents,
} from "@/lib/ai/model-router";
import { MODEL_TOKEN_RATES } from "@/lib/ai/metering";

describe("Travis model router", () => {
  it("maps every workflow role to primary + fallback Gateway slugs", () => {
    expect(modelsForRole("voice")[0]).toBe("meta/muse-glimmer-1.5");
    expect(modelsForRole("voice")).toContain("google/gemini-2.5-flash");
    expect(modelsForRole("voice")).toContain("anthropic/claude-haiku-4.5");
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
      Object.values(TRAVIS_MODEL_ROLES).flatMap((r) => r.models),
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
  });

  it("uses crisp per-attempt timeouts so fallbacks get a real chance", () => {
    expect(timeoutForRole("voice")).toBe(6_000);
    expect(attemptTimeoutsForRole("voice")).toEqual([6_000, 5_000, 5_000]);
    expect(attemptTimeoutsForRole("shaping")).toEqual([8_000, 7_000]);
    expect(attemptTimeoutsForRole("extract")).toEqual([8_000, 6_000]);
  });

  it("converts microcents to display cents", () => {
    expect(microcentsToCostCents(10_000)).toBe(1);
    expect(microcentsToCostCents(1_500)).toBe(0.15);
  });
});
