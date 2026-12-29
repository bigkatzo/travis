/**
 * Create-trip gate decisions: one approval, then login → auto-create.
 * Name is collected on the brief card or login gate (no separate name step).
 * Zero long em dashes.
 */

import type { PendingCreateResumeAction } from "@/lib/create-trip/pending-draft";

export type CreateGateDecision =
  | { action: "create"; captainName: string }
  | { action: "login"; captainName: string }
  | { action: "need_name" };

/** Real account / captain names only (reject placeholders). */
export function isUsableCaptainName(name?: string | null): boolean {
  const trimmed = String(name || "").trim().replace(/\s+/g, " ");
  if (trimmed.length < 2) return false;
  if (trimmed.includes("@")) return false;
  if (/^(captain|leader|user|guest|traveler|me)$/i.test(trimmed)) return false;
  return true;
}

export function normalizeCaptainName(name?: string | null): string {
  if (!isUsableCaptainName(name)) return "";
  return String(name).trim().replace(/\s+/g, " ");
}

/**
 * Pick the captain name: explicit capture wins, then a real account name.
 */
export function pickCaptainName(input: {
  captainName?: string | null;
  sessionName?: string | null;
}): string {
  return (
    normalizeCaptainName(input.captainName) ||
    normalizeCaptainName(input.sessionName)
  );
}

/**
 * After the traveler has approved (card or chat confirm), decide the next gate.
 * - Signed-in with a name → create immediately
 * - Named but unsigned → login (draft resumeAction create_trip)
 * - Missing name → collect on card/login gate (never a separate name step)
 */
export function decideCreateGate(input: {
  isAuthenticated: boolean;
  captainName?: string | null;
  sessionName?: string | null;
}): CreateGateDecision {
  const captainName = pickCaptainName(input);
  if (!captainName) return { action: "need_name" };
  if (!input.isAuthenticated) {
    return { action: "login", captainName };
  }
  return { action: "create", captainName };
}

/**
 * After session becomes authenticated (in-place OTP or confirm-link return),
 * should we auto-create exactly once?
 */
export function shouldAutoCreateAfterAuth(input: {
  isAuthenticated: boolean;
  resumeAction?: PendingCreateResumeAction | null;
  hasBrief: boolean;
  captainName?: string | null;
  sessionName?: string | null;
}): { create: boolean; needName: boolean; captainName: string } {
  if (!input.isAuthenticated || !input.hasBrief) {
    return { create: false, needName: false, captainName: "" };
  }
  if (input.resumeAction !== "create_trip") {
    return { create: false, needName: false, captainName: "" };
  }
  const captainName = pickCaptainName(input);
  if (!captainName) {
    return { create: false, needName: true, captainName: "" };
  }
  return { create: true, needName: false, captainName };
}
