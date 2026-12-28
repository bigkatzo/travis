/**
 * Explicit upfront model router for Travis workflow roles.
 * Exact Vercel AI Gateway slugs + fallbacks. Zero long em dashes.
 */

export type TravisModelRole = "voice" | "shaping" | "extract" | "planner";

export type RoleModelChain = {
  role: TravisModelRole;
  primary: string;
  fallback: string;
  /** Soft per-attempt timeout hint for this role. */
  timeoutMs: number;
  description: string;
};

/**
 * Canonical role → model mapping.
 * Intake runs extract + voice in parallel; shaping only when areaGuide is needed.
 */
export const TRAVIS_MODEL_ROLES: Record<TravisModelRole, RoleModelChain> = {
  voice: {
    role: "voice",
    primary: "meta/muse-spark-1.3",
    fallback: "anthropic/claude-haiku-4.5",
    timeoutMs: 12_000,
    description: "Lead Travis voice and closer judgment",
  },
  shaping: {
    role: "shaping",
    primary: "meta/muse-glimmer-1.5",
    fallback: "google/gemini-2.5-flash",
    timeoutMs: 8_000,
    description: "Neighborhood area guide and trip shaping",
  },
  extract: {
    role: "extract",
    primary: "meta/muse-ember-1.1",
    fallback: "google/gemini-2.5-flash-lite",
    timeoutMs: 8_000,
    description: "Cheap fast structured profile extraction",
  },
  planner: {
    role: "planner",
    primary: "meta/muse-glimmer-1.5",
    fallback: "meta/muse-spark-1.3",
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
};

/** Ordered [primary, fallback] for a role. */
export function modelsForRole(role: TravisModelRole): [string, string] {
  const chain = TRAVIS_MODEL_ROLES[role];
  return [chain.primary, chain.fallback];
}

export function timeoutForRole(role: TravisModelRole): number {
  return TRAVIS_MODEL_ROLES[role].timeoutMs;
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
}): RoleTelemetry {
  return {
    role: input.role,
    model: input.model,
    latencyMs: input.latencyMs,
    costCents: microcentsToCostCents(input.costMicrocents),
    ok: input.ok,
    error: input.error,
  };
}
