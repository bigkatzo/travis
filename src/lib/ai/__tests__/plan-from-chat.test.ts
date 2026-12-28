import { describe, expect, it } from "vitest";
import {
  countTripStops,
  detectPlanComplexity,
  resolvePlanTier,
} from "@/lib/ai/plan-from-chat";

describe("plan-from-chat tier selection", () => {
  it("defaults simple single-destination trips to structured", () => {
    const message =
      "Tel Aviv to Madrid for the wedding, 2027-05-26 to 2027-05-31, give or take a day, 3 couples and 2 friends";
    expect(countTripStops(message)).toBe(2);
    expect(detectPlanComplexity(message).escalate).toBe(false);
    expect(resolvePlanTier({ message }).tier).toBe("structured");
  });

  it("does not escalate single-destination Tulum prose to multi-stop deep", () => {
    const message = "Tulum with the friends";
    expect(countTripStops(message)).toBe(1);
    expect(detectPlanComplexity(message).escalate).toBe(false);
    expect(resolvePlanTier({ message }).tier).toBe("structured");
    expect(resolvePlanTier({ message }).reason).toBeNull();
  });

  it("ignores English want-to / go-to when counting stops", () => {
    const message = "I want to go to Tulum with the friends for a week";
    expect(countTripStops(message)).toBe(1);
    expect(resolvePlanTier({ message }).tier).toBe("structured");
  });

  it("escalates to deep for 3+ city chains", () => {
    const message = "NYC to Paris to Rome to Athens in May, keep it walkable";
    expect(countTripStops(message)).toBeGreaterThanOrEqual(3);
    const resolved = resolvePlanTier({ message });
    expect(resolved.tier).toBe("deep");
    expect(resolved.reason).toMatch(/multi-stop/i);
  });

  it("escalates when the traveler says multi-city or visa trade-offs", () => {
    const message =
      "Multi-city Europe trip with visa constraints and dietary needs for the group";
    const complexity = detectPlanComplexity(message);
    expect(complexity.escalate).toBe(true);
    expect(resolvePlanTier({ message }).tier).toBe("deep");
  });

  it("escalates for stacked budget + refundable + wedding constraints", () => {
    const message =
      "Madrid wedding trip, budget under $900, must be refundable free cancellation, kosher dietary needs";
    const complexity = detectPlanComplexity(message);
    expect(complexity.escalate).toBe(true);
    expect(complexity.reasons.some((r) => /stacked constraints/i.test(r))).toBe(
      true,
    );
  });

  it("honors explicit tier overrides", () => {
    const simple = "Tel Aviv to Madrid next May";
    expect(resolvePlanTier({ message: simple, requestedTier: "deep" }).tier).toBe(
      "deep",
    );
    expect(
      resolvePlanTier({
        message: "multi-city Europe with visa issues",
        requestedTier: "structured",
      }).tier,
    ).toBe("structured");
    expect(resolvePlanTier({ message: simple, requestedTier: "fast" }).tier).toBe(
      "fast",
    );
  });

  it("counts explicit N cities", () => {
    expect(countTripStops("Plan 4 cities across Spain and Portugal")).toBe(4);
  });
});
