/**
 * 3-tier multi-provider intelligence router through Vercel AI Gateway.
 * Auth: AI_GATEWAY_API_KEY locally, or Vercel OIDC in production/preview.
 *
 * Tiers (live-verified Gateway model IDs):
 * - fast: execution / quick Q&A / chat replies
 * - structured: TripQueryPlan extraction / tool orchestration
 * - deep: multi-city / group trade-off planning
 */

import { generateText, isStepCount, Output, streamText, type ModelMessage } from "ai";
import { withCurrentDate } from "@/lib/ai/current-date";
import type { z } from "zod";
import {
  meterAiCallCostMicrocents,
  normalizeTokenUsage,
} from "@/lib/ai/metering";

export class AiGatewayAuthError extends Error {
  constructor(
    message = "AI Gateway is not configured. Set AI_GATEWAY_API_KEY for local use, or deploy on Vercel for OIDC auth.",
  ) {
    super(message);
    this.name = "AiGatewayAuthError";
  }
}

export type IntelligenceTier = "fast" | "structured" | "deep";

export type TokenUsage = {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
};

export type ModelAttemptFailure = {
  model: string;
  error: string;
  /** Per-attempt wall time in ms. */
  ms?: number;
  ok?: boolean;
};

export type TierRouteMeta = {
  tier: IntelligenceTier;
  model: string;
  latencyMs: number;
  usage: TokenUsage;
  attempts: ModelAttemptFailure[];
  /** Raw provider metadata (Gateway may include `gateway.cost`). */
  providerMetadata?: unknown;
  /** Exact or estimated spend for this successful call, in microcents. */
  costMicrocents: number;
};

export type StructuredGenerationResult<T> = {
  object: T;
  text: string | undefined;
} & TierRouteMeta;

export type StreamTravisChatResult = Awaited<ReturnType<typeof streamText>> & {
  meta: TierRouteMeta;
};

type TierDefaults = {
  primary: string;
  fallbacks: readonly string[];
  envKeys: readonly string[];
};

/**
 * Live-verified Vercel AI Gateway model IDs.
 * Prefer free-tier / free-credit eligible models first; keep stronger paid
 * models later in the chain (and via TRAVIS_MODEL_* env overrides).
 * Live QA: deepseek-v4-flash / kimi-k3.2-flash / several image models return
 * "Free tier users do not have access to this model"; zai/glm-5.4 succeeded.
 */
export const TIER_DEFAULTS: Record<IntelligenceTier, TierDefaults> = {
  fast: {
    primary: "zai/glm-5.3-flash",
    fallbacks: [
      "zai/glm-5.4",
      "openai/gpt-5-nano",
      "nvidia/nemotron-3.5-lightning-free",
    ],
    envKeys: ["TRAVIS_MODEL_FAST", "TRAVIS_FAST_MODEL"],
  },
  structured: {
    primary: "zai/glm-5.4",
    fallbacks: [
      "zai/glm-5.3-flash",
      "openai/gpt-5-mini",
      "recursive/flint-v1.1",
    ],
    envKeys: ["TRAVIS_MODEL_STRUCTURED", "TRAVIS_PLANNER_MODEL"],
  },
  deep: {
    primary: "zai/glm-5.4",
    fallbacks: ["zai/glm-5.3-flash", "meta/muse-spark-1.3", "amazon/ergo-1.0"],
    // deep uses TRAVIS_MODEL_PLANNER only (TRAVIS_PLANNER_MODEL is structured legacy)
    envKeys: ["TRAVIS_MODEL_PLANNER"],
  },
};

function readEnvModel(keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

/** Ordered model list for a tier: [primary, ...fallbacks], with env primary override. */
export function resolveTierModels(tier: IntelligenceTier): string[] {
  const defaults = TIER_DEFAULTS[tier];
  const override = readEnvModel(defaults.envKeys);
  const primary = override || defaults.primary;
  // Keep the default primary in the chain when an env override replaces it,
  // then append cross-provider fallbacks. Deduplicate while preserving order.
  const candidates = [
    primary,
    defaults.primary,
    ...defaults.fallbacks,
  ];
  const seen = new Set<string>();
  const models: string[] = [];
  for (const id of candidates) {
    if (seen.has(id)) continue;
    seen.add(id);
    models.push(id);
  }
  return models;
}

/** @deprecated Prefer resolveTierModels("structured")[0] or resolveTierModels("deep")[0]. */
export function getPlannerModel(): string {
  return resolveTierModels("structured")[0]!;
}

/** @deprecated Prefer resolveTierModels("fast")[0]. */
export function getFastModel(): string {
  return resolveTierModels("fast")[0]!;
}

/**
 * True when local API key is set, or when running on Vercel (OIDC available),
 * or when an explicit OIDC token is present.
 */
export function isAiGatewayConfigured(): boolean {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      process.env.VERCEL === "1",
  );
}

export function assertAiGatewayConfigured(): void {
  if (!isAiGatewayConfigured()) {
    throw new AiGatewayAuthError();
  }
}

/** Strip secrets / long blobs from provider error messages for safe logging / meta. */
export function sanitizeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "unknown error";
  return raw
    .replace(/\bBearer\s+[A-Za-z0-9._\-+=/]+\b/gi, "Bearer [redacted]")
    .replace(
      /(?:api[_-]?key|authorization|token|secret|password)\s*[:=]\s*["']?[^\s"',}]+/gi,
      "[redacted]",
    )
    .replace(/\b(?:sk|pk|whsec)[-_][A-Za-z0-9._-]{8,}\b/gi, "[redacted]")
    .replace(/\bkey\s*[:=]\s*["']?[^\s"',}]+/gi, "key=[redacted]")
    .slice(0, 280);
}

/** True when Gateway rejected the model for free-tier / billing / access reasons. */
export function isModelAccessError(error: unknown): boolean {
  const message = sanitizeErrorMessage(error).toLowerCase();
  return (
    /free tier users do not have access/.test(message) ||
    /restrictedmodelserror/.test(message) ||
    /do not have access to this model/.test(message) ||
    /model[_ ]?(?:denied|forbidden|not (?:allowed|available|enabled))/.test(
      message,
    ) ||
    /\b(?:402|403)\b/.test(message) ||
    /insufficient[_ ]credits/.test(message) ||
    /payment required/.test(message)
  );
}

function extractUsage(usage: unknown): TokenUsage {
  const normalized = normalizeTokenUsage(usage);
  // Preserve "undefined" when the provider reported nothing at all.
  if (
    !usage ||
    typeof usage !== "object" ||
    (normalized.inputTokens === 0 &&
      normalized.outputTokens === 0 &&
      !("inputTokens" in (usage as object)) &&
      !("promptTokens" in (usage as object)) &&
      !("prompt_tokens" in (usage as object)) &&
      !("outputTokens" in (usage as object)) &&
      !("completionTokens" in (usage as object)) &&
      !("completion_tokens" in (usage as object)))
  ) {
    return { inputTokens: undefined, outputTokens: undefined };
  }
  return {
    inputTokens: normalized.inputTokens,
    outputTokens: normalized.outputTokens,
  };
}

function extractProviderMetadata(result: {
  providerMetadata?: unknown;
  experimental_providerMetadata?: unknown;
}): unknown {
  return result.providerMetadata ?? result.experimental_providerMetadata;
}

function meterSuccessfulCall(model: string, result: {
  usage?: unknown;
  providerMetadata?: unknown;
  experimental_providerMetadata?: unknown;
}): { usage: TokenUsage; providerMetadata: unknown; costMicrocents: number } {
  const providerMetadata = extractProviderMetadata(result);
  const usage = extractUsage(result.usage);
  return {
    usage,
    providerMetadata,
    costMicrocents: meterAiCallCostMicrocents({
      usedLlm: true,
      model,
      usage: result.usage,
      providerMetadata,
      experimental_providerMetadata: result.experimental_providerMetadata,
    }),
  };
}

/** Pull usage/providerMetadata off AI SDK / Gateway errors when present. */
function extractUsageFromUnknown(
  error: unknown,
): { usage: unknown; providerMetadata: unknown } | null {
  if (!error || typeof error !== "object") return null;
  const e = error as Record<string, unknown>;
  const usage =
    e.usage ??
    (e.response && typeof e.response === "object"
      ? (e.response as Record<string, unknown>).usage
      : undefined);
  if (usage == null) return null;
  const providerMetadata =
    e.providerMetadata ??
    e.experimental_providerMetadata ??
    (e.response && typeof e.response === "object"
      ? (e.response as Record<string, unknown>).providerMetadata
      : undefined);
  return { usage, providerMetadata };
}

function gatewayProviderOptions(fallbacks: readonly string[]) {
  if (fallbacks.length === 0) return undefined;
  return {
    gateway: {
      models: [...fallbacks],
    },
  };
}

/**
 * Merge Gateway fallbacks with per-provider options.
 * Gemini 2.5 burns hidden thinking tokens into maxOutputTokens unless
 * thinkingBudget is 0 (Round-3 truncated voice replies).
 */
export function buildProviderOptions(input: {
  model: string;
  gatewayFallbacks?: readonly string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}): any | undefined {
  // AI SDK providerOptions is a branded JSONObject; keep a loose return so
  // Gemini thinkingConfig + gateway.models merge cleanly.
  const opts: Record<string, unknown> = {};
  const gateway = gatewayProviderOptions(input.gatewayFallbacks || []);
  if (gateway) Object.assign(opts, gateway);
  if (/^google\/gemini-2\.5/i.test(input.model)) {
    opts.google = {
      thinkingConfig: {
        thinkingBudget: 0,
      },
    };
  }
  return Object.keys(opts).length ? opts : undefined;
}

function abortSignalForTimeout(timeoutMs: number | undefined): AbortSignal | undefined {
  if (!timeoutMs || timeoutMs <= 0) return undefined;
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(timeoutMs);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), timeoutMs);
  return controller.signal;
}

/**
 * Structured object generation via AI Gateway with dual fallback:
 * 1) native providerOptions.gateway.models for the remaining chain
 * 2) sequential retry across the tier model list when a call throws
 */
export async function generateStructured<T>(options: {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  tier?: IntelligenceTier;
  model?: string;
  models?: string[];
  /** Per-model attempt timeout. Keeps multi-model fallback from dragging. */
  timeoutMs?: number;
  /** Optional per-index timeouts (fresh AbortSignal each attempt). */
  perModelTimeoutMs?: number[];
  /**
   * When false, do not pass gateway.models fallbacks inside one request.
   * Required so each model gets its own AbortSignal.timeout and a real retry.
   */
  useGatewayFallbacks?: boolean;
  maxOutputTokens?: number;
  /**
   * Absolute epoch ms deadline. When set, each attempt's timeout is clamped to
   * remaining time and further models are skipped once the budget is gone.
   */
  deadlineAt?: number;
}): Promise<StructuredGenerationResult<T>> {
  assertAiGatewayConfigured();
  const tier = options.tier ?? "structured";
  const models =
    options.models?.length
      ? options.models
      : options.model
        ? [options.model, ...resolveTierModels(tier).filter((m) => m !== options.model)]
        : resolveTierModels(tier);

  const attempts: ModelAttemptFailure[] = [];
  const started = Date.now();
  let lastError: unknown;
  /** Honest metering: sum cost from every attempt that returned usage, including failures. */
  let accruedCostMicrocents = 0;
  const useGatewayFallbacks = options.useGatewayFallbacks !== false;

  for (let i = 0; i < models.length; i++) {
    const model = models[i]!;
    const fallbacks = models.slice(i + 1);
    const remainingMs =
      typeof options.deadlineAt === "number"
        ? Math.max(0, options.deadlineAt - Date.now())
        : undefined;
    if (remainingMs !== undefined && remainingMs < 250) {
      attempts.push({
        model,
        error: `wall-clock budget exhausted (${remainingMs}ms left)`,
        ms: 0,
        ok: false,
      });
      lastError = new Error("wall-clock budget exhausted");
      break;
    }
    const modelCap =
      options.perModelTimeoutMs?.[i] ?? options.timeoutMs ?? remainingMs;
    const attemptTimeoutMs =
      remainingMs !== undefined
        ? Math.min(modelCap ?? remainingMs, remainingMs)
        : modelCap;
    const attemptStarted = Date.now();
    try {
      const result = await generateText({
        model,
        system: withCurrentDate(options.system),
        prompt: options.prompt,
        output: Output.object({ schema: options.schema }),
        ...(typeof options.maxOutputTokens === "number"
          ? { maxOutputTokens: options.maxOutputTokens }
          : {}),
        providerOptions: buildProviderOptions({
          model,
          gatewayFallbacks: useGatewayFallbacks ? fallbacks : [],
        }),
        abortSignal: abortSignalForTimeout(attemptTimeoutMs),
      });

      if (result.output === undefined || result.output === null) {
        // Still meter usage if the provider billed tokens before schema failure.
        const failedMeter = meterSuccessfulCall(model, result);
        accruedCostMicrocents += failedMeter.costMicrocents;
        throw new Error("AI Gateway returned no structured object");
      }

      const metered = meterSuccessfulCall(model, result);
      attempts.push({
        model,
        error: "",
        ms: Date.now() - attemptStarted,
        ok: true,
      });
      return {
        object: result.output as T,
        text: result.text,
        tier,
        model,
        latencyMs: Date.now() - started,
        usage: metered.usage,
        providerMetadata: metered.providerMetadata,
        costMicrocents: accruedCostMicrocents + metered.costMicrocents,
        attempts,
      };
    } catch (error) {
      lastError = error;
      // Meter any attempt that returned usage before failing/falling back.
      const usageFromError = extractUsageFromUnknown(error);
      if (usageFromError) {
        accruedCostMicrocents += meterAiCallCostMicrocents({
          usedLlm: true,
          model,
          usage: usageFromError.usage,
          providerMetadata: usageFromError.providerMetadata,
        });
      }
      attempts.push({
        model,
        error: sanitizeErrorMessage(error),
        ms: Date.now() - attemptStarted,
        ok: false,
      });
    }
  }

  const detail = sanitizeErrorMessage(lastError);
  const failure = new Error(
    `All ${tier} tier models failed after ${attempts.length} attempt(s): ${detail}`,
  ) as Error & { costMicrocents?: number; attempts?: ModelAttemptFailure[] };
  failure.costMicrocents = accruedCostMicrocents;
  failure.attempts = attempts;
  throw failure;
}

export type TextGenerationResult = {
  text: string;
} & TierRouteMeta;

/**
 * Plain-text generation via AI Gateway with the same dual-fallback strategy.
 * Used as a JSON-in-text escape hatch when structured output fails.
 */
export async function generateTravisText(options: {
  system: string;
  prompt: string;
  tier?: IntelligenceTier;
  model?: string;
  models?: string[];
  timeoutMs?: number;
  perModelTimeoutMs?: number[];
  useGatewayFallbacks?: boolean;
  /** Cap completion length (plain text voice replies). */
  maxOutputTokens?: number;
  /** Absolute epoch ms deadline; clamps attempts and skips when exhausted. */
  deadlineAt?: number;
}): Promise<TextGenerationResult> {
  assertAiGatewayConfigured();
  const tier = options.tier ?? "fast";
  const models =
    options.models?.length
      ? options.models
      : options.model
        ? [options.model, ...resolveTierModels(tier).filter((m) => m !== options.model)]
        : resolveTierModels(tier);

  const attempts: ModelAttemptFailure[] = [];
  const started = Date.now();
  let lastError: unknown;
  let accruedCostMicrocents = 0;
  const useGatewayFallbacks = options.useGatewayFallbacks !== false;

  for (let i = 0; i < models.length; i++) {
    const model = models[i]!;
    const fallbacks = models.slice(i + 1);
    const remainingMs =
      typeof options.deadlineAt === "number"
        ? Math.max(0, options.deadlineAt - Date.now())
        : undefined;
    if (remainingMs !== undefined && remainingMs < 250) {
      attempts.push({
        model,
        error: `wall-clock budget exhausted (${remainingMs}ms left)`,
        ms: 0,
        ok: false,
      });
      lastError = new Error("wall-clock budget exhausted");
      break;
    }
    const modelCap =
      options.perModelTimeoutMs?.[i] ?? options.timeoutMs ?? remainingMs;
    const attemptTimeoutMs =
      remainingMs !== undefined
        ? Math.min(modelCap ?? remainingMs, remainingMs)
        : modelCap;
    const attemptStarted = Date.now();
    try {
      const result = await generateText({
        model,
        system: withCurrentDate(options.system),
        prompt: options.prompt,
        ...(typeof options.maxOutputTokens === "number"
          ? { maxOutputTokens: options.maxOutputTokens }
          : {}),
        providerOptions: buildProviderOptions({
          model,
          gatewayFallbacks: useGatewayFallbacks ? fallbacks : [],
        }),
        abortSignal: abortSignalForTimeout(attemptTimeoutMs),
      });
      const text = (result.text || "").trim();
      if (!text) {
        throw new Error("AI Gateway returned empty text");
      }
      const metered = meterSuccessfulCall(model, result);
      attempts.push({
        model,
        error: "",
        ms: Date.now() - attemptStarted,
        ok: true,
      });
      return {
        text,
        tier,
        model,
        latencyMs: Date.now() - started,
        usage: metered.usage,
        providerMetadata: metered.providerMetadata,
        costMicrocents: accruedCostMicrocents + metered.costMicrocents,
        attempts,
      };
    } catch (error) {
      lastError = error;
      const usageFromError = extractUsageFromUnknown(error);
      if (usageFromError) {
        accruedCostMicrocents += meterAiCallCostMicrocents({
          usedLlm: true,
          model,
          usage: usageFromError.usage,
          providerMetadata: usageFromError.providerMetadata,
        });
      }
      attempts.push({
        model,
        error: sanitizeErrorMessage(error),
        ms: Date.now() - attemptStarted,
        ok: false,
      });
    }
  }

  const detail = sanitizeErrorMessage(lastError);
  const failure = new Error(
    `All ${tier} tier text models failed after ${attempts.length} attempt(s): ${detail}`,
  ) as Error & { costMicrocents?: number; attempts?: ModelAttemptFailure[] };
  failure.costMicrocents = accruedCostMicrocents;
  failure.attempts = attempts;
  throw failure;
}

/**
 * Streaming chat via AI Gateway with the same dual-fallback strategy.
 * Tries each model until streamText resolves without throwing.
 */
export async function streamTravisChat(options: {
  system: string;
  messages: ModelMessage[];
  tools?: Parameters<typeof streamText>[0]["tools"];
  tier?: IntelligenceTier;
  model?: string;
  models?: string[];
}): Promise<StreamTravisChatResult> {
  assertAiGatewayConfigured();
  const tier = options.tier ?? "fast";
  const models =
    options.models?.length
      ? options.models
      : options.model
        ? [options.model, ...resolveTierModels(tier).filter((m) => m !== options.model)]
        : resolveTierModels(tier);

  const attempts: ModelAttemptFailure[] = [];
  const started = Date.now();
  let lastError: unknown;

  for (let i = 0; i < models.length; i++) {
    const model = models[i]!;
    const fallbacks = models.slice(i + 1);
    try {
      const result = streamText({
        model,
        system: withCurrentDate(options.system),
        messages: options.messages,
        tools: options.tools,
        stopWhen: isStepCount(5),
        providerOptions: gatewayProviderOptions(fallbacks),
      });

      // Attach route meta for callers / headers. Stream consumption may still
      // surface provider errors later; native gateway.models covers those.
      const withMeta = Object.assign(result, {
        meta: {
          tier,
          model,
          latencyMs: Date.now() - started,
          usage: { inputTokens: undefined, outputTokens: undefined },
          costMicrocents: 0,
          attempts,
        } satisfies TierRouteMeta,
      });
      return withMeta;
    } catch (error) {
      lastError = error;
      attempts.push({ model, error: sanitizeErrorMessage(error) });
    }
  }

  const detail = sanitizeErrorMessage(lastError);
  throw new Error(
    `All ${tier} tier models failed after ${attempts.length} attempt(s): ${detail}`,
  );
}
