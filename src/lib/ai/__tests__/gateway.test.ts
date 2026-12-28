import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const generateText = vi.fn();
const streamText = vi.fn();

vi.mock("ai", async () => {
  const actual = await vi.importActual<typeof import("ai")>("ai");
  return {
    ...actual,
    generateText: (...args: unknown[]) => generateText(...args),
    streamText: (...args: unknown[]) => streamText(...args),
  };
});

describe("3-tier intelligence gateway", () => {
  beforeEach(() => {
    vi.resetModules();
    generateText.mockReset();
    streamText.mockReset();
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL_OIDC_TOKEN;
    delete process.env.VERCEL;
    delete process.env.TRAVIS_MODEL_FAST;
    delete process.env.TRAVIS_FAST_MODEL;
    delete process.env.TRAVIS_MODEL_STRUCTURED;
    delete process.env.TRAVIS_PLANNER_MODEL;
    delete process.env.TRAVIS_MODEL_PLANNER;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("resolves live-verified default model chains per tier", async () => {
    const { resolveTierModels, TIER_DEFAULTS, isModelAccessError } = await import(
      "@/lib/ai/gateway"
    );

    expect(resolveTierModels("fast")).toEqual([
      "zai/glm-5.3-flash",
      "zai/glm-5.4",
      "openai/gpt-5-nano",
      "nvidia/nemotron-3.5-lightning-free",
    ]);
    expect(resolveTierModels("structured")).toEqual([
      "zai/glm-5.4",
      "zai/glm-5.3-flash",
      "openai/gpt-5-mini",
      "recursive/flint-v1.1",
    ]);
    expect(resolveTierModels("deep")).toEqual([
      "zai/glm-5.4",
      "zai/glm-5.3-flash",
      "meta/muse-spark-1.3",
      "amazon/ergo-1.0",
    ]);

    expect(TIER_DEFAULTS.fast.primary).toBe("zai/glm-5.3-flash");
    expect(TIER_DEFAULTS.structured.primary).toBe("zai/glm-5.4");
    expect(TIER_DEFAULTS.deep.primary).toBe("zai/glm-5.4");
    expect(
      isModelAccessError(
        new Error("Free tier users do not have access to this model"),
      ),
    ).toBe(true);
  });

  it("honors env overrides and legacy aliases", async () => {
    process.env.TRAVIS_MODEL_FAST = "openai/gpt-5-nano";
    process.env.TRAVIS_MODEL_STRUCTURED = "moonshotai/kimi-k3.2-flash";
    process.env.TRAVIS_MODEL_PLANNER = "meta/muse-spark-1.3";

    const { resolveTierModels } = await import("@/lib/ai/gateway");

    expect(resolveTierModels("fast")[0]).toBe("openai/gpt-5-nano");
    expect(resolveTierModels("fast")).toContain("zai/glm-5.3-flash");
    expect(resolveTierModels("structured")[0]).toBe("moonshotai/kimi-k3.2-flash");
    expect(resolveTierModels("structured")).toContain("zai/glm-5.4");
    expect(resolveTierModels("deep")[0]).toBe("meta/muse-spark-1.3");
  });

  it("falls back to legacy TRAVIS_FAST_MODEL / TRAVIS_PLANNER_MODEL", async () => {
    process.env.TRAVIS_FAST_MODEL = "zai/glm-5.3-flash";
    process.env.TRAVIS_PLANNER_MODEL = "openai/gpt-5-mini";

    const { resolveTierModels, getFastModel, getPlannerModel } = await import(
      "@/lib/ai/gateway"
    );

    expect(resolveTierModels("fast")[0]).toBe("zai/glm-5.3-flash");
    expect(resolveTierModels("structured")[0]).toBe("openai/gpt-5-mini");
    expect(getFastModel()).toBe("zai/glm-5.3-flash");
    expect(getPlannerModel()).toBe("openai/gpt-5-mini");
  });

  it("prefers TRAVIS_MODEL_* over legacy aliases", async () => {
    process.env.TRAVIS_MODEL_FAST = "deepseek/deepseek-v4-flash";
    process.env.TRAVIS_FAST_MODEL = "openai/gpt-5-nano";
    process.env.TRAVIS_MODEL_STRUCTURED = "deepseek/deepseek-v4.1-flash";
    process.env.TRAVIS_PLANNER_MODEL = "openai/gpt-5-mini";

    const { resolveTierModels } = await import("@/lib/ai/gateway");
    expect(resolveTierModels("fast")[0]).toBe("deepseek/deepseek-v4-flash");
    expect(resolveTierModels("structured")[0]).toBe("deepseek/deepseek-v4.1-flash");
  });

  it("sequentially falls back across models and records sanitized attempts", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";

    generateText
      .mockRejectedValueOnce(new Error("403 model denied api_key=sk-secret-value"))
      .mockRejectedValueOnce(new Error("429 rate limited"))
      .mockResolvedValueOnce({
        output: { ok: true },
        text: '{"ok":true}',
        usage: { inputTokens: 12, outputTokens: 4 },
      });

    const { generateStructured } = await import("@/lib/ai/gateway");
    const { z } = await import("zod");

    const result = await generateStructured({
      schema: z.object({ ok: z.boolean() }),
      system: "test",
      prompt: "hi",
      tier: "fast",
    });

    expect(result.object).toEqual({ ok: true });
    expect(result.tier).toBe("fast");
    expect(result.model).toBe("openai/gpt-5-nano");
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 4 });
    expect(result.costMicrocents).toBeGreaterThan(0);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    // Two failures + the successful attempt are recorded for telemetry.
    expect(result.attempts).toHaveLength(3);
    expect(result.attempts[0]?.model).toBe("zai/glm-5.3-flash");
    expect(result.attempts[0]?.ok).toBe(false);
    expect(result.attempts[0]?.error).not.toContain("sk-secret-value");
    expect(result.attempts[0]?.error).toContain("[redacted]");
    expect(result.attempts[1]?.model).toBe("zai/glm-5.4");
    expect(result.attempts[2]?.ok).toBe(true);

    expect(generateText).toHaveBeenCalledTimes(3);
    const firstCall = generateText.mock.calls[0]?.[0] as {
      model: string;
      providerOptions?: { gateway?: { models?: string[] } };
    };
    expect(firstCall.model).toBe("zai/glm-5.3-flash");
    expect(firstCall.providerOptions?.gateway?.models).toEqual([
      "zai/glm-5.4",
      "openai/gpt-5-nano",
      "nvidia/nemotron-3.5-lightning-free",
    ]);

    const thirdCall = generateText.mock.calls[2]?.[0] as {
      model: string;
      providerOptions?: { gateway?: { models?: string[] } };
    };
    expect(thirdCall.model).toBe("openai/gpt-5-nano");
    expect(thirdCall.providerOptions?.gateway?.models).toEqual([
      "nvidia/nemotron-3.5-lightning-free",
    ]);
  });

  it("throws after every model in the tier chain fails", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    generateText.mockRejectedValue(new Error("503 upstream"));

    const { generateStructured } = await import("@/lib/ai/gateway");
    const { z } = await import("zod");

    await expect(
      generateStructured({
        schema: z.object({ ok: z.boolean() }),
        system: "test",
        prompt: "hi",
        tier: "deep",
      }),
    ).rejects.toThrow(/All deep tier models failed/);
    expect(generateText).toHaveBeenCalledTimes(4);
  });

  it("streamTravisChat defaults to fast tier and passes gateway fallbacks", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    const fakeStream = {
      toUIMessageStreamResponse: vi.fn(),
    };
    streamText.mockReturnValue(fakeStream);

    const { streamTravisChat } = await import("@/lib/ai/gateway");
    const result = await streamTravisChat({
      system: "sys",
      messages: [{ role: "user", content: "hello" }],
    });

    expect(result.meta.tier).toBe("fast");
    expect(result.meta.model).toBe("zai/glm-5.3-flash");
    expect(streamText).toHaveBeenCalledTimes(1);
    const call = streamText.mock.calls[0]?.[0] as {
      model: string;
      providerOptions?: { gateway?: { models?: string[] } };
    };
    expect(call.model).toBe("zai/glm-5.3-flash");
    expect(call.providerOptions?.gateway?.models).toEqual([
      "zai/glm-5.4",
      "openai/gpt-5-nano",
      "nvidia/nemotron-3.5-lightning-free",
    ]);
  });

  it("sanitizeErrorMessage never leaks bearer tokens", async () => {
    const { sanitizeErrorMessage } = await import("@/lib/ai/gateway");
    const cleaned = sanitizeErrorMessage(
      new Error('Authorization: Bearer abc.def.ghi failed for key=sk-live-abc12345'),
    );
    expect(cleaned).not.toContain("abc.def.ghi");
    expect(cleaned).not.toContain("sk-live-abc12345");
    expect(cleaned).toContain("[redacted]");
  });
});
