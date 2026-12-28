/**
 * Client-safe anonymous credit constants (no Node / DB imports).
 * Server logic lives in `anon-credits.ts`.
 */

/** Exact product copy when the anonymous allowance is exhausted. */
export const ANON_CREDIT_LIMIT_MESSAGE =
  "Log in to continue planning your trip";

export const ANON_CREDIT_LIMIT_CODE = "ANON_CREDIT_LIMIT_REACHED" as const;
