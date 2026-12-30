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

  it("routes Round-3 live-proven Gemini / Llama / Haiku chains", () => {
    expect(modelsForRole("extract")[0]).toBe("google/gemini-2.5-flash-lite");
    expect(modelsForRole("extract")).toEqual([
      "google/gemini-2.5-flash-lite",
      "meta/llama-4-scout",
      "google/gemini-2.5-flash",
    ]);
    expect(modelsForRole("voice")[0]).toBe("google/gemini-2.5-flash");
    expect(modelsForRole("voice")).toEqual([
      "google/gemini-2.5-flash",
      "meta/llama-4-maverick",
      "anthropic/claude-haiku-4.5",
    ]);
    expect(modelsForRole("shaping")[0]).toBe("google/gemini-2.5-flash");
    expect(modelsForRole("planner")[0]).toBe("google/gemini-2.5-flash");
    // Full structured tier still has 4+ models; intake must not walk them all.
    expect(resolveTierModels("structured").length).toBeGreaterThan(2);
    const models = pickIntakeModels(
      INTAKE_STRUCTURED_PREFERRED,
      resolveTierModels("structured"),
    );
    expect(models.length).toBeGreaterThanOrEqual(2);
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

    let releaseExtract!: () => void;
    const extractionGate = new Promise<void>((resolve) => { releaseExtract = resolve; });
    let voiceStartedBeforeExtractionFinished = false;
    let extractionFinished = false;
    generateStructured.mockImplementation(async () => {
      await extractionGate;
      extractionFinished = true;
      throw new Error("structured boom");
    });
    generateTravisText.mockImplementation(async () => {
      if (!extractionFinished) voiceStartedBeforeExtractionFinished = true;
      releaseExtract();
      throw new Error("text boom");
    });
    const before = Date.now();
    await expect(runIntakeChatTurn({
      messages: [{ role: "user", content: "Aspen with friends" }],
    })).rejects.toThrow("intake voice unavailable: text boom");
    const elapsed = Date.now() - before;
    expect(voiceStartedBeforeExtractionFinished).toBe(true);
    expect(elapsed).toBeLessThan(5_000);

    // extract (+ optional early shaping) use structured; voice uses plain text
    expect(generateStructured.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(generateTravisText.mock.calls.length).toBeGreaterThanOrEqual(1);
    const structuredCalls = generateStructured.mock.calls.map(
      (c) => c[0] as {
        models: string[];
        useGatewayFallbacks?: boolean;
        perModelTimeoutMs?: number[];
        maxOutputTokens?: number;
        deadlineAt: number;
      },
    );
    const extractArgs = structuredCalls.find(
      (c) => c.models[0] === "google/gemini-2.5-flash-lite",
    );
    expect(extractArgs).toBeTruthy();
    expect(extractArgs!.useGatewayFallbacks).toBe(false);
    expect(extractArgs!.perModelTimeoutMs?.[0]).toBeLessThanOrEqual(8_000);
    expect(extractArgs!.maxOutputTokens).toBe(1536);
    expect(extractArgs!.deadlineAt).toBeGreaterThanOrEqual(
      before + TOTAL_LLM_BUDGET_MS - 50,
    );
    // Early shaping may also fire when destination is known from the local extract.
    const shapingArgs = structuredCalls.find(
      (c) =>
        c.models[0] === "google/gemini-2.5-flash" &&
        c.maxOutputTokens === 1536 &&
        c.perModelTimeoutMs?.[0] === 8_000,
    );
    if (shapingArgs) {
      expect(shapingArgs.useGatewayFallbacks).toBe(false);
    }
    const voiceArgs = generateTravisText.mock.calls[0]![0] as {
      models: string[];
      maxOutputTokens?: number;
      useGatewayFallbacks?: boolean;
    };
    expect(voiceArgs.models[0]).toBe("google/gemini-2.5-flash");
    expect(voiceArgs.maxOutputTokens).toBe(1024);
    expect(voiceArgs.useGatewayFallbacks).toBe(false);
  });

  it("reports an error instead of a canned reply when parallel roles fail", async () => {
    generateStructured.mockRejectedValue(new Error("structured timed out"));
    generateTravisText.mockRejectedValue(new Error("text timed out"));

    await expect(runIntakeChatTurn({
      messages: [{ role: "user", content: "ski trip with friends" }],
    })).rejects.toThrow("intake voice unavailable: text timed out");
  });
});
