/**
 * Persist / resume the unauthenticated Create Trip intake draft.
 *
 * Covers:
 * - Auth redirects (email OTP / magic link / OAuth return to /app/create)
 * - Abandonment before login: return visitors resume chat + trip card
 *
 * Prefer sessionStorage for the active tab; mirror to localStorage so a magic
 * link or a later browser visit can still resume. Cleared after the trip is
 * attributed to a real Captain. Stale drafts expire after PENDING_CREATE_DRAFT_TTL_MS.
 */

import type { TripBrief, TripProfile } from "@/lib/ai/trip-profile";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";

export const PENDING_CREATE_DRAFT_KEY = "travis:create:pending-draft:v1";

/** Seven days: long enough to return from a tab close, short enough to drop stale plans. */
export const PENDING_CREATE_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type PendingCreateResumeAction = "create_trip" | "continue_chat";

export type PendingCreateDraftMessage = {
  role: "user" | "assistant";
  content: string;
  id?: string;
};

export type PendingCreateDraft = {
  version: 1;
  savedAt: number;
  messages: PendingCreateDraftMessage[];
  profile: TripProfile;
  brief: TripBrief | null;
  composer?: string;
  chipSuggestions?: string[];
  /** Captain's display name captured before login / create. */
  captainName?: string;
  /** What to do after a successful sign-in. */
  resumeAction: PendingCreateResumeAction;
  /** True only after the traveler actually saw the trip card (AHA). */
  reachedBrief?: boolean;
};

function canUseDomStorage(): boolean {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";
}

function isTripProfile(value: unknown): value is TripProfile {
  return Boolean(value && typeof value === "object");
}

function isValidDraft(raw: unknown): raw is PendingCreateDraft {
  if (!raw || typeof raw !== "object") return false;
  const draft = raw as Partial<PendingCreateDraft>;
  if (draft.version !== 1) return false;
  if (typeof draft.savedAt !== "number") return false;
  if (!Array.isArray(draft.messages)) return false;
  if (!isTripProfile(draft.profile)) return false;
  if (draft.resumeAction !== "create_trip" && draft.resumeAction !== "continue_chat") {
    return false;
  }
  return true;
}

/** True when savedAt is within the TTL window. */
export function isPendingCreateDraftFresh(
  draft: Pick<PendingCreateDraft, "savedAt">,
  now = Date.now(),
): boolean {
  if (!Number.isFinite(draft.savedAt) || draft.savedAt <= 0) return false;
  return now - draft.savedAt <= PENDING_CREATE_DRAFT_TTL_MS;
}

function readFrom(storage: Storage, key: string): PendingCreateDraft | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isValidDraft(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeTo(storage: Storage, key: string, draft: PendingCreateDraft): void {
  storage.setItem(key, JSON.stringify(draft));
}

function removeFrom(storage: Storage, key: string): void {
  storage.removeItem(key);
}

/** Build a draft payload ready to persist. */
export function buildPendingCreateDraft(input: {
  messages: PendingCreateDraftMessage[];
  profile?: TripProfile | null;
  brief?: TripBrief | null;
  composer?: string;
  chipSuggestions?: string[];
  captainName?: string;
  resumeAction: PendingCreateResumeAction;
  reachedBrief?: boolean;
  savedAt?: number;
}): PendingCreateDraft {
  const captainName = input.captainName?.trim();
  return {
    version: 1,
    savedAt: input.savedAt ?? Date.now(),
    messages: input.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.id ? { id: m.id } : {}),
    })),
    profile: input.profile || createEmptyTripProfile(),
    brief: input.brief ?? null,
    ...(input.composer !== undefined ? { composer: input.composer } : {}),
    ...(input.chipSuggestions
      ? { chipSuggestions: input.chipSuggestions.slice(0, 6) }
      : {}),
    ...(captainName ? { captainName } : {}),
    resumeAction: input.resumeAction,
    ...(input.reachedBrief ? { reachedBrief: true } : {}),
  };
}

/** Persist draft to sessionStorage + localStorage. No-op on the server. */
export function savePendingCreateDraft(draft: PendingCreateDraft): void {
  if (!canUseDomStorage()) return;
  const normalized = buildPendingCreateDraft(draft);
  try {
    writeTo(window.sessionStorage, PENDING_CREATE_DRAFT_KEY, normalized);
  } catch {
    /* quota / private mode */
  }
  try {
    writeTo(window.localStorage, PENDING_CREATE_DRAFT_KEY, normalized);
  } catch {
    /* quota / private mode */
  }
}

/**
 * Load the newest fresh draft from sessionStorage, then localStorage.
 * Drops and clears stale drafts. Returns null when nothing usable is stored.
 */
export function loadPendingCreateDraft(now = Date.now()): PendingCreateDraft | null {
  if (!canUseDomStorage()) return null;
  const fromSession = readFrom(window.sessionStorage, PENDING_CREATE_DRAFT_KEY);
  const fromLocal = readFrom(window.localStorage, PENDING_CREATE_DRAFT_KEY);

  const candidates = [fromSession, fromLocal].filter(
    (d): d is PendingCreateDraft => Boolean(d),
  );
  if (candidates.length === 0) return null;

  const newest = candidates.reduce((a, b) =>
    a.savedAt >= b.savedAt ? a : b,
  );

  if (!isPendingCreateDraftFresh(newest, now)) {
    clearPendingCreateDraft();
    return null;
  }
  return newest;
}

/** Clear both storages after a successful create (or explicit discard / expiry). */
export function clearPendingCreateDraft(): void {
  if (!canUseDomStorage()) return;
  try {
    removeFrom(window.sessionStorage, PENDING_CREATE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
  try {
    removeFrom(window.localStorage, PENDING_CREATE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

export type PendingCreateResume = {
  draft: PendingCreateDraft;
  /** True when the draft asked to finish creating the trip after login. */
  shouldCreateTrip: boolean;
  /** True when the draft asked to keep chatting after login (credit gate). */
  shouldContinueChat: boolean;
};

/**
 * Peek a stored draft without clearing (browser return / tab reopen before login).
 * Never implies provider/create fetches — callers must only restore UI when unsigned-in.
 */
export function peekPendingCreateDraft(now = Date.now()): PendingCreateResume | null {
  const draft = loadPendingCreateDraft(now);
  if (!draft) return null;
  // Empty drafts are not worth restoring.
  if (draft.messages.length === 0 && !draft.brief) return null;
  return {
    draft,
    shouldCreateTrip: draft.resumeAction === "create_trip",
    shouldContinueChat: draft.resumeAction === "continue_chat",
  };
}

/**
 * Consume a stored draft once after sign-in.
 * Clears storage so a later revisit does not auto-replay create.
 */
export function consumePendingCreateDraft(now = Date.now()): PendingCreateResume | null {
  const resume = peekPendingCreateDraft(now);
  if (!resume) return null;
  clearPendingCreateDraft();
  return resume;
}

/** Auth redirect that returns to create with an optional resume hint. */
export function createAuthHref(opts?: {
  resume?: PendingCreateResumeAction;
  next?: string;
}): string {
  const next = opts?.next || "/app/create";
  const params = new URLSearchParams();
  params.set("next", next);
  if (opts?.resume) params.set("resume", opts.resume);
  return `/app/auth?${params.toString()}`;
}
