/**
 * Explicit upfront model router for Travis workflow roles.
 * Live Round-3 proven chains (Muse timed out; Gemini Flash is fast).
 * Zero long em dashes.
 */

export type TravisModelRole = "voice" | "shaping" | "extract" | "planner";

export type RoleModelAttempt = {
  model: string;
  ms: number;
  ok: boolean;
  error?: string;
};

export type RoleModelChain = {
  role: TravisModelRole;
  /** Ordered model chain (primary first). */
  models: string[];
  /** Per-attempt timeout (ms), aligned with `models`. */
  attemptTimeoutsMs: number[];
  /** Soft overall role budget hint. */
  timeoutMs: number;
  /** Completion cap for this role. */
  maxOutputTokens: number;
  description: string;
};

/**
 * Canonical role → model mapping from Round-3 live Gateway telemetry.
 * Gemini Flash / Flash-Lite win on speed+cost; Muse Glimmer/Ember timed out.
 */
export const TRAVIS_MODEL_ROLES: Record<TravisModelRole, RoleModelChain> = {
  extract: {
    role: "extract",
    models: [
      "google/gemini-2.5-flash-lite",
      "meta/llama-4-scout",
      "google/gemini-2.5-flash",
    ],
    attemptTimeoutsMs: [5_000, 6_000, 6_000],
    timeoutMs: 5_000,
    maxOutputTokens: 1536,
    description: "Cheap fast structured profile extraction",
  },
  voice: {
    role: "voice",
    models: [
      "google/gemini-2.5-flash",
      "meta/llama-4-maverick",
      "anthropic/claude-haiku-4.5",
    ],
    attemptTimeoutsMs: [6_000, 6_000, 8_000],
    timeoutMs: 6_000,
    maxOutputTokens: 1024,
    description: "Lead Travis voice and closer judgment",
  },
  shaping: {
    role: "shaping",
    models: [
      "google/gemini-2.5-flash",
      "anthropic/claude-haiku-4.5",
      "meta/llama-4-maverick",
    ],
    attemptTimeoutsMs: [8_000, 8_000, 8_000],
    timeoutMs: 8_000,
    maxOutputTokens: 1536,
    description: "Neighborhood area guide and trip shaping",
  },
  planner: {
    role: "planner",
    models: [
      "google/gemini-2.5-flash",
      "anthropic/claude-haiku-4.5",
      "anthropic/claude-sonnet-4.6",
    ],
    attemptTimeoutsMs: [12_000, 12_000, 20_000],
    timeoutMs: 12_000,
    maxOutputTokens: 2048,
    description: "Full plan generation / plan-from-chat",
  },
};

export type RoleTelemetry = {
  role: TravisModelRole;
  model: string;
  latencyMs: number;
  /** Display cents (may be fractional). */
  costCents: number;
  ok: boolean;
  error?: string;
  /** Per-attempt primary/fallback telemetry. */
  attempts?: RoleModelAttempt[];
};

/** Ordered model chain for a role. */
export function modelsForRole(role: TravisModelRole): string[] {
  const defaults = [...TRAVIS_MODEL_ROLES[role].models];
  // Preview / local bakeoff: pin a primary voice model without redeploying the chain.
  if (role === "voice") {
    const pinned = process.env.TRAVIS_VOICE_MODEL?.trim();
    if (pinned) {
      return [pinned, ...defaults.filter((m) => m !== pinned)];
    }
  }
  return defaults;
}

export function timeoutForRole(role: TravisModelRole): number {
  return TRAVIS_MODEL_ROLES[role].timeoutMs;
}

export function attemptTimeoutsForRole(role: TravisModelRole): number[] {
  return [...TRAVIS_MODEL_ROLES[role].attemptTimeoutsMs];
}

export function maxOutputTokensForRole(role: TravisModelRole): number {
  return TRAVIS_MODEL_ROLES[role].maxOutputTokens;
}

export function microcentsToCostCents(microcents: number): number {
  return Math.round((microcents / 10_000) * 1000) / 1000;
}

export function roleTelemetry(input: {
  role: TravisModelRole;
  model: string;
  latencyMs: number;
  costMicrocents: number;
  ok: boolean;
  error?: string;
  attempts?: RoleModelAttempt[];
}): RoleTelemetry {
  return {
    role: input.role,
    model: input.model,
    latencyMs: input.latencyMs,
    costCents: microcentsToCostCents(input.costMicrocents),
    ok: input.ok,
    error: input.error,
    attempts: input.attempts,
  };
}

/** True for Google Gemini 2.5 models that need thinkingBudget: 0. */
export function isGemini25Model(model: string): boolean {
  return /^google\/gemini-2\.5/i.test(model);
}
