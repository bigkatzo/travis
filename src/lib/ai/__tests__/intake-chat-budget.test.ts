import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const generateStructured = vi.fn();
const generateTravisText = vi.fn();

vi.mock("@/lib/ai/gateway", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ai/gateway")>(
    "@/lib/ai/gateway",
  );
  return {
    ...actual,
    isAiGatewayConfigured: () => true,
    generateStructured: (...args: unknown[]) => generateStructured(...args),
    generateTravisText: (...args: unknown[]) => generateTravisText(...args),
  };
});

import {
  TOTAL_LLM_BUDGET_MS,
  STRUCTURED_ATTEMPT_TIMEOUT_MS,
  TEXT_FALLBACK_TIMEOUT_MS,
  INTAKE_MODEL_LIMIT,
  INTAKE_STRUCTURED_PREFERRED,
  pickIntakeModels,
  remainingLlmBudgetMs,
  clampAttemptTimeoutMs,
  runIntakeChatTurn,
} from "@/lib/ai/intake-chat";
import { modelsForRole } from "@/lib/ai/model-router";
import { resolveTierModels } from "@/lib/ai/gateway";

describe("intake-chat wall-clock budget helpers", () => {
  it("keeps total budget well under Vercel's 60s maxDuration", () => {
    expect(TOTAL_LLM_BUDGET_MS).toBe(36_000);
    expect(TOTAL_LLM_BUDGET_MS).toBeLessThan(60_000);
    expect(STRUCTURED_ATTEMPT_TIMEOUT_MS).toBe(16_000);
    expect(TEXT_FALLBACK_TIMEOUT_MS).toBe(10_000);
    expect(
      INTAKE_MODEL_LIMIT * STRUCTURED_ATTEMPT_TIMEOUT_MS,
    ).toBeLessThanOrEqual(TOTAL_LLM_BUDGET_MS);
  });

  it("routes extract role through Muse Ember with Gemini flash-lite fallback", () => {
    const models = pickIntakeModels(
      INTAKE_STRUCTURED_PREFERRED,
      resolveTierModels("structured"),
    );
    expect(models).toHaveLength(2);
    expect(models[0]).toBe("meta/muse-ember-1.1");
    expect(models[1]).toBe("google/gemini-2.5-flash-lite");
    expect(modelsForRole("voice")[0]).toBe("meta/muse-spark-1.3");
    expect(modelsForRole("shaping")[0]).toBe("meta/muse-glimmer-1.5");
    expect(modelsForRole("planner")[0]).toBe("meta/muse-glimmer-1.5");
    // Full structured tier still has 4+ models; intake must not walk them all.
    expect(resolveTierModels("structured").length).toBeGreaterThan(2);
  });

  it("clamps attempt timeouts to remaining budget", () => {
    expect(clampAttemptTimeoutMs(16_000, 5_000)).toBe(5_000);
    expect(clampAttemptTimeoutMs(16_000, 20_000)).toBe(16_000);
    expect(clampAttemptTimeoutMs(16_000, 0)).toBe(0);
    const started = Date.now() - 34_000;
    expect(remainingLlmBudgetMs(started, 36_000)).toBeLessThanOrEqual(2_000);
  });
});

describe("intake-chat parallel roles never burn the full 60s on LLM failure", () => {
  beforeEach(() => {
    generateStructured.mockReset();
    generateTravisText.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires extract + voice in parallel with role model chains", async () => {
    generateStructured.mockRejectedValue(new Error("structured boom"));
    generateTravisText.mockRejectedValue(new Error("text boom"));

    const before = Date.now();
    const turn = await runIntakeChatTurn({
      messages: [{ role: "user", content: "Aspen with friends" }],
    });
    const elapsed = Date.now() - before;

    expect(turn.meta.model).toBe("local-heuristic");
    expect(turn.assistantMessage.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(5_000);

    // extract + voice structured attempts (voice may also try text fallback)
    expect(generateStructured.mock.calls.length).toBeGreaterThanOrEqual(2);
    const modelChains = generateStructured.mock.calls.map(
      (c) => (c[0] as { models: string[] }).models,
    );
    expect(modelChains.some((m) => m[0] === "meta/muse-ember-1.1")).toBe(true);
    expect(modelChains.some((m) => m[0] === "meta/muse-spark-1.3")).toBe(true);
    for (const args of generateStructured.mock.calls) {
      const structuredArgs = args[0] as {
        models: string[];
        timeoutMs: number;
        deadlineAt: number;
      };
      expect(structuredArgs.models).toHaveLength(2);
      expect(structuredArgs.timeoutMs).toBeLessThanOrEqual(12_000);
      expect(structuredArgs.deadlineAt).toBeGreaterThanOrEqual(
        before + TOTAL_LLM_BUDGET_MS - 50,
      );
    }
  });

  it("returns local-heuristic when parallel roles fail", async () => {
    generateStructured.mockRejectedValue(new Error("structured timed out"));
    generateTravisText.mockRejectedValue(new Error("text timed out"));

    const turn = await runIntakeChatTurn({
      messages: [{ role: "user", content: "ski trip with friends" }],
    });

    expect(turn.meta.model).toBe("local-heuristic");
    expect(turn.meta.fallbackReason).toMatch(
      /extract-failed|voice-failed|roles-failed/,
    );
  });
});
