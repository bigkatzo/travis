/**
 * Real AI spend metering for anonymous credit tracking.
 *
 * Prefer exact Vercel AI Gateway cost from providerMetadata.gateway.cost when
 * present; otherwise estimate from token usage × published per-1M rates.
 * Costs accumulate in integer microcents (1 USD = 1_000_000 microcents;
 * 1 cent = 10_000 microcents) so sub-cent calls do not round to zero.
 */

export const MICROCENTS_PER_CENT = 10_000;
export const MICROCENTS_PER_USD = 1_000_000;

/** USD per 1M input / output tokens for models Travis routes through. */
export type ModelTokenRates = {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
};

/**
 * Published-ish Gateway rates (USD / 1M tokens). Free / open-weight rows are 0.
 * Unknown models fall back to DEFAULT_TOKEN_RATES.
 */
export const MODEL_TOKEN_RATES: Record<string, ModelTokenRates> = {
  "google/gemini-2.5-flash": { inputPerMillionUsd: 0.3, outputPerMillionUsd: 2.5 },
  "google/gemini-2.5-flash-lite": {
    inputPerMillionUsd: 0.1,
    outputPerMillionUsd: 0.4,
  },
  "anthropic/claude-sonnet-4.6": {
    inputPerMillionUsd: 3.0,
    outputPerMillionUsd: 15.0,
  },
  "anthropic/claude-sonnet-4.5": {
    inputPerMillionUsd: 3.0,
    outputPerMillionUsd: 15.0,
  },
  "anthropic/claude-sonnet-5.6": {
    inputPerMillionUsd: 2.0,
    outputPerMillionUsd: 10.0,
  },
  "anthropic/claude-haiku-4.5": {
    inputPerMillionUsd: 1.0,
    outputPerMillionUsd: 5.0,
  },
  "anthropic/claude-haiku-4.5-20251001": {
    inputPerMillionUsd: 1.0,
    outputPerMillionUsd: 5.0,
  },
  "openai/gpt-4.1": { inputPerMillionUsd: 2.0, outputPerMillionUsd: 8.0 },
  "openai/gpt-5.4": { inputPerMillionUsd: 2.5, outputPerMillionUsd: 15.0 },
  "openai/gpt-4o-mini": { inputPerMillionUsd: 0.15, outputPerMillionUsd: 0.6 },
  "xai/grok-4-fast": { inputPerMillionUsd: 0.2, outputPerMillionUsd: 0.5 },
  "zai/glm-5.3-flash": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.4 },
  "zai/glm-5.4": { inputPerMillionUsd: 0.5, outputPerMillionUsd: 1.5 },
  "openai/gpt-5-nano": { inputPerMillionUsd: 0.05, outputPerMillionUsd: 0.2 },
  "openai/gpt-5-mini": { inputPerMillionUsd: 0.25, outputPerMillionUsd: 2.0 },
  "nvidia/nemotron-3.5-lightning-free": {
    inputPerMillionUsd: 0,
    outputPerMillionUsd: 0,
  },
  "recursive/flint-v1.1": { inputPerMillionUsd: 0.1, outputPerMillionUsd: 0.4 },
  "meta/muse-spark-1.3": { inputPerMillionUsd: 1.25, outputPerMillionUsd: 4.25 },
  "meta/muse-glimmer-1.5": { inputPerMillionUsd: 0.3, outputPerMillionUsd: 1.2 },
  "meta/muse-ember-1.1": { inputPerMillionUsd: 0.07, outputPerMillionUsd: 0.35 },
  "meta/llama-4-scout": { inputPerMillionUsd: 0.11, outputPerMillionUsd: 0.34 },
  "meta/llama-4-maverick": { inputPerMillionUsd: 0.2, outputPerMillionUsd: 0.6 },
  "amazon/ergo-1.0": { inputPerMillionUsd: 0.2, outputPerMillionUsd: 0.8 },
  "deepseek/deepseek-v4-flash": {
    inputPerMillionUsd: 0.14,
    outputPerMillionUsd: 0.28,
  },
};

/** Sensible small default when the model is not in the table. */
export const DEFAULT_TOKEN_RATES: ModelTokenRates = {
  inputPerMillionUsd: 0.5,
  outputPerMillionUsd: 1.5,
};

/** USD per generated image (single n=1 call). */
export const MODEL_IMAGE_USD: Record<string, number> = {
  "google/gemini-2.5-flash-image": 0.039,
  "google/gemini-2.0-flash-preview-image-generation": 0.039,
  "black-forest-labs/flux-2-flash": 0.0075,
  "black-forest-labs/flux-2-pro": 0.022,
  "openai/gpt-image-1-mini": 0.011,
};

export const DEFAULT_IMAGE_USD = 0.01;

export type UsageLike = {
  inputTokens?: number | null;
  outputTokens?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  totalTokens?: number | null;
};

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

/** Normalize AI SDK v4/v5 (+ OpenAI-shaped) usage into input/output token counts. */
export function normalizeTokenUsage(usage: unknown): {
  inputTokens: number;
  outputTokens: number;
} {
  if (!usage || typeof usage !== "object") {
    return { inputTokens: 0, outputTokens: 0 };
  }
  const u = usage as UsageLike;
  const input =
    finiteNumber(u.inputTokens) ??
    finiteNumber(u.promptTokens) ??
    finiteNumber(u.prompt_tokens) ??
    0;
  const output =
    finiteNumber(u.outputTokens) ??
    finiteNumber(u.completionTokens) ??
    finiteNumber(u.completion_tokens) ??
    0;
  return { inputTokens: input, outputTokens: output };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * Read exact USD cost from Vercel AI Gateway provider metadata when present.
 * Accepts providerMetadata or experimental_providerMetadata shapes.
 */
export function extractGatewayCostUsd(meta: unknown): number | null {
  const root = asRecord(meta);
  if (!root) return null;

  const gateway =
    asRecord(root.gateway) ??
    asRecord(asRecord(root.providerMetadata)?.gateway) ??
    asRecord(asRecord(root.experimental_providerMetadata)?.gateway);

  if (!gateway) return null;

  for (const key of ["cost", "gatewayCost", "totalCost", "marketCost"] as const) {
    const parsed = finiteNumber(gateway[key]);
    if (parsed !== undefined) return parsed;
  }
  return null;
}

export function resolveModelTokenRates(model: string | null | undefined): ModelTokenRates {
  if (!model) return DEFAULT_TOKEN_RATES;
  const key = model.trim().toLowerCase();
  if (MODEL_TOKEN_RATES[key]) return MODEL_TOKEN_RATES[key]!;
  // Allow bare model ids without provider prefix.
  const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
  for (const [id, rates] of Object.entries(MODEL_TOKEN_RATES)) {
    if (id === bare || id.endsWith(`/${bare}`)) return rates;
  }
  return DEFAULT_TOKEN_RATES;
}

export function resolveImageUsd(model: string | null | undefined): number {
  if (!model) return DEFAULT_IMAGE_USD;
  const key = model.trim().toLowerCase();
  if (MODEL_IMAGE_USD[key] !== undefined) return MODEL_IMAGE_USD[key]!;
  const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
  for (const [id, usd] of Object.entries(MODEL_IMAGE_USD)) {
    if (id === bare || id.endsWith(`/${bare}`)) return usd;
  }
  return DEFAULT_IMAGE_USD;
}

export function usdToMicrocents(usd: number): number {
  if (!Number.isFinite(usd) || usd <= 0) return 0;
  return Math.round(usd * MICROCENTS_PER_USD);
}

/** Display cents with up to 4 decimal places (e.g. 0.24). */
export function microcentsToDisplayCents(microcents: number): number {
  if (!Number.isFinite(microcents) || microcents <= 0) return 0;
  return Math.round((microcents / MICROCENTS_PER_CENT) * 10_000) / 10_000;
}

export function limitCentsToMicrocents(limitCents: number): number {
  return Math.max(0, Math.floor(limitCents)) * MICROCENTS_PER_CENT;
}

export function estimateTokenCostUsd(
  model: string | null | undefined,
  usage: unknown,
): number {
  const { inputTokens, outputTokens } = normalizeTokenUsage(usage);
  if (inputTokens === 0 && outputTokens === 0) return 0;
  const rates = resolveModelTokenRates(model);
  return (
    (inputTokens / 1_000_000) * rates.inputPerMillionUsd +
    (outputTokens / 1_000_000) * rates.outputPerMillionUsd
  );
}

export type MeterAiCallInput = {
  /** When false / local-heuristic, cost is always 0. */
  usedLlm?: boolean;
  model?: string | null;
  usage?: unknown;
  providerMetadata?: unknown;
  experimental_providerMetadata?: unknown;
  /** Optional image generations (n) to meter. */
  imageCount?: number;
};

/**
 * Resolve real USD cost for one AI call, then convert to integer microcents.
 * Priority: gateway.cost → token estimate → image estimate → 0.
 */
export function meterAiCallCostMicrocents(input: MeterAiCallInput): number {
  if (input.usedLlm === false) return 0;
  const model = input.model?.trim() || null;
  if (model === "local-heuristic" || model === "local") return 0;

  const gatewayCost =
    extractGatewayCostUsd(input.providerMetadata) ??
    extractGatewayCostUsd(input.experimental_providerMetadata) ??
    extractGatewayCostUsd({
      gateway: asRecord(input.providerMetadata),
    });

  if (gatewayCost !== null) {
    return usdToMicrocents(gatewayCost);
  }

  const tokenUsd = estimateTokenCostUsd(model, input.usage);
  if (tokenUsd > 0) return usdToMicrocents(tokenUsd);

  const images = input.imageCount ?? 0;
  if (images > 0) {
    return usdToMicrocents(resolveImageUsd(model) * images);
  }

  return 0;
}
