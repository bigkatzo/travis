/**
 * Explicit upfront model router for Travis workflow roles.
 * Exact Vercel AI Gateway slugs + fallbacks. Zero long em dashes.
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
  description: string;
};

/**
 * Canonical role → model mapping.
 * Voice uses Muse Glimmer primary (Spark hung ~12s every Round-2 turn).
 * Intake runs extract + voice in parallel; shaping only when areaGuide is needed.
 */
export const TRAVIS_MODEL_ROLES: Record<TravisModelRole, RoleModelChain> = {
  voice: {
    role: "voice",
    models: [
      "meta/muse-glimmer-1.5",
      "google/gemini-2.5-flash",
      "anthropic/claude-haiku-4.5",
    ],
    attemptTimeoutsMs: [6_000, 5_000, 5_000],
    timeoutMs: 6_000,
    description: "Lead Travis voice and closer judgment",
  },
  shaping: {
    role: "shaping",
    models: ["meta/muse-glimmer-1.5", "google/gemini-2.5-flash"],
    attemptTimeoutsMs: [8_000, 7_000],
    timeoutMs: 8_000,
    description: "Neighborhood area guide and trip shaping",
  },
  extract: {
    role: "extract",
    models: ["meta/muse-ember-1.1", "google/gemini-2.5-flash-lite"],
    attemptTimeoutsMs: [8_000, 6_000],
    timeoutMs: 8_000,
    description: "Cheap fast structured profile extraction",
  },
  planner: {
    role: "planner",
    models: ["meta/muse-glimmer-1.5", "meta/muse-spark-1.3"],
    attemptTimeoutsMs: [20_000, 16_000],
    timeoutMs: 20_000,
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
  return [...TRAVIS_MODEL_ROLES[role].models];
}

export function timeoutForRole(role: TravisModelRole): number {
  return TRAVIS_MODEL_ROLES[role].timeoutMs;
}

export function attemptTimeoutsForRole(role: TravisModelRole): number[] {
  return [...TRAVIS_MODEL_ROLES[role].attemptTimeoutsMs];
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
