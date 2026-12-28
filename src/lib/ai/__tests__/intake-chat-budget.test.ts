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

  it("puts Claude Sonnet 4.6 first and Haiku 4.5 second for intake", () => {
    const models = pickIntakeModels(
      INTAKE_STRUCTURED_PREFERRED,
      resolveTierModels("structured"),
    );
    expect(models).toHaveLength(2);
    expect(models[0]).toBe("anthropic/claude-sonnet-4.6");
    expect(models).toEqual([
      "anthropic/claude-sonnet-4.6",
      "anthropic/claude-haiku-4.5",
    ]);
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

describe("intake-chat never burns the full 60s on LLM failure", () => {
  beforeEach(() => {
    generateStructured.mockReset();
    generateTravisText.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("passes a deadline and <=2 models into structured generation", async () => {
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

    expect(generateStructured).toHaveBeenCalledTimes(1);
    const structuredArgs = generateStructured.mock.calls[0]![0] as {
      models: string[];
      timeoutMs: number;
      deadlineAt: number;
    };
    expect(structuredArgs.models).toHaveLength(2);
    expect(structuredArgs.models[0]).toBe("anthropic/claude-sonnet-4.6");
    expect(structuredArgs.models[1]).toBe("anthropic/claude-haiku-4.5");
    expect(structuredArgs.timeoutMs).toBeLessThanOrEqual(
      STRUCTURED_ATTEMPT_TIMEOUT_MS,
    );
    expect(structuredArgs.deadlineAt).toBeGreaterThanOrEqual(
      before + TOTAL_LLM_BUDGET_MS - 50,
    );
    expect(structuredArgs.deadlineAt).toBeLessThanOrEqual(
      before + TOTAL_LLM_BUDGET_MS + 50,
    );
  });

  it("skips text fallback and returns local-heuristic when budget is exhausted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    const started = new Date("2026-12-28T12:00:00.000Z").getTime();
    vi.setSystemTime(started);
    generateStructured.mockImplementation(async () => {
      // Consume the whole wall-clock budget during the structured attempt.
      vi.setSystemTime(started + TOTAL_LLM_BUDGET_MS + 1);
      throw new Error("structured timed out");
    });

    const turn = await runIntakeChatTurn({
      messages: [{ role: "user", content: "ski trip with friends" }],
    });

    expect(turn.meta.model).toBe("local-heuristic");
    expect(turn.meta.fallbackReason).toMatch(/budget-exhausted|structured-failed/);
    expect(generateTravisText).not.toHaveBeenCalled();
  });
});
