import { describe, expect, it } from "vitest";
import {
  estimateTokenCostUsd,
  extractGatewayCostUsd,
  meterAiCallCostMicrocents,
  microcentsToDisplayCents,
  MICROCENTS_PER_CENT,
  MICROCENTS_PER_USD,
  MODEL_TOKEN_RATES,
  normalizeTokenUsage,
  usdToMicrocents,
} from "./metering";

describe("normalizeTokenUsage", () => {
  it("reads AI SDK inputTokens/outputTokens", () => {
    expect(
      normalizeTokenUsage({ inputTokens: 1000, outputTokens: 250 }),
    ).toEqual({ inputTokens: 1000, outputTokens: 250 });
  });

  it("reads v4 promptTokens/completionTokens aliases", () => {
    expect(
      normalizeTokenUsage({ promptTokens: 80, completionTokens: 20 }),
    ).toEqual({ inputTokens: 80, outputTokens: 20 });
  });

  it("reads OpenAI snake_case aliases", () => {
    expect(
      normalizeTokenUsage({ prompt_tokens: 10, completion_tokens: 5 }),
    ).toEqual({ inputTokens: 10, outputTokens: 5 });
  });
});

describe("extractGatewayCostUsd", () => {
  it("parses string gateway.cost from providerMetadata", () => {
    expect(
      extractGatewayCostUsd({
        gateway: { cost: "0.00001155", generationId: "gen_1" },
      }),
    ).toBeCloseTo(0.00001155, 10);
  });

  it("parses numeric gateway.cost", () => {
    expect(extractGatewayCostUsd({ gateway: { cost: 0.002 } })).toBe(0.002);
  });

  it("returns null when missing", () => {
    expect(extractGatewayCostUsd({ gateway: { generationId: "x" } })).toBeNull();
    expect(extractGatewayCostUsd(undefined)).toBeNull();
  });
});

describe("token estimate + microcents", () => {
  it("publishes exact Claude / GPT intake pricing rows", () => {
    expect(MODEL_TOKEN_RATES["anthropic/claude-sonnet-4.6"]).toEqual({
      inputPerMillionUsd: 3,
      outputPerMillionUsd: 15,
    });
    expect(MODEL_TOKEN_RATES["anthropic/claude-sonnet-4.5"]).toEqual({
      inputPerMillionUsd: 3,
      outputPerMillionUsd: 15,
    });
    expect(MODEL_TOKEN_RATES["anthropic/claude-sonnet-5.6"]).toEqual({
      inputPerMillionUsd: 2,
      outputPerMillionUsd: 10,
    });
    expect(MODEL_TOKEN_RATES["anthropic/claude-haiku-4.5"]).toEqual({
      inputPerMillionUsd: 1,
      outputPerMillionUsd: 5,
    });
    expect(MODEL_TOKEN_RATES["openai/gpt-4.1"]).toEqual({
      inputPerMillionUsd: 2,
      outputPerMillionUsd: 8,
    });
    expect(MODEL_TOKEN_RATES["openai/gpt-5.4"]).toEqual({
      inputPerMillionUsd: 2.5,
      outputPerMillionUsd: 15,
    });
  });

  it("estimates gpt-4o-mini from tokens", () => {
    // 1M in @ $0.15 + 1M out @ $0.60 = $0.75 for 1M/1M → scale down
    const usd = estimateTokenCostUsd("openai/gpt-4o-mini", {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    });
    expect(usd).toBeCloseTo(0.75, 6);
  });

  it("accumulates sub-cent calls without rounding to zero", () => {
    const one = meterAiCallCostMicrocents({
      usedLlm: true,
      model: "openai/gpt-4o-mini",
      usage: { inputTokens: 2_000, outputTokens: 500 },
    });
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(MICROCENTS_PER_CENT); // under 1¢

    const ten = one * 10;
    expect(microcentsToDisplayCents(ten)).toBeGreaterThan(0);
    expect(usdToMicrocents(0.002)).toBe(2_000);
    expect(microcentsToDisplayCents(2_000)).toBe(0.2);
  });

  it("prefers gateway.cost over token estimate", () => {
    const mc = meterAiCallCostMicrocents({
      usedLlm: true,
      model: "openai/gpt-4o-mini",
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      providerMetadata: { gateway: { cost: "0.002" } },
    });
    expect(mc).toBe(usdToMicrocents(0.002));
  });

  it("records 0 for local-heuristic / usedLlm false", () => {
    expect(
      meterAiCallCostMicrocents({
        usedLlm: false,
        model: "openai/gpt-4o-mini",
        usage: { inputTokens: 1000, outputTokens: 100 },
      }),
    ).toBe(0);
    expect(
      meterAiCallCostMicrocents({
        usedLlm: true,
        model: "local-heuristic",
        usage: { inputTokens: 1000, outputTokens: 100 },
      }),
    ).toBe(0);
  });

  it("meters image generation when no token usage", () => {
    const mc = meterAiCallCostMicrocents({
      usedLlm: true,
      model: "black-forest-labs/flux-2-flash",
      imageCount: 1,
    });
    expect(mc).toBe(usdToMicrocents(0.0075));
  });

  it("uses default rates for unknown models", () => {
    const usd = estimateTokenCostUsd("vendor/unknown-model", {
      inputTokens: 1_000_000,
      outputTokens: 0,
    });
    expect(usd).toBeCloseTo(0.5, 6);
  });

  it("converts display cents with 4 decimal places", () => {
    expect(microcentsToDisplayCents(2_400)).toBe(0.24);
    expect(MICROCENTS_PER_USD).toBe(1_000_000);
    expect(MICROCENTS_PER_CENT).toBe(10_000);
  });
});
