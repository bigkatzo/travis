/**
 * Persist / resume the unauthenticated Create Trip intake draft across auth
 * redirects (email OTP / magic link / OAuth return to /app/create).
 *
 * Prefer sessionStorage for the active tab; mirror to localStorage so a magic
 * link opened in a new tab can still resume.
 */

import type { TripBrief, TripProfile } from "@/lib/ai/trip-profile";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";

export const PENDING_CREATE_DRAFT_KEY = "travis:create:pending-draft:v1";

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
 * Load the newest valid draft from sessionStorage, then localStorage.
 * Returns null when nothing usable is stored.
 */
export function loadPendingCreateDraft(): PendingCreateDraft | null {
  if (!canUseDomStorage()) return null;
  const fromSession = readFrom(window.sessionStorage, PENDING_CREATE_DRAFT_KEY);
  const fromLocal = readFrom(window.localStorage, PENDING_CREATE_DRAFT_KEY);
  if (fromSession && fromLocal) {
    return fromSession.savedAt >= fromLocal.savedAt ? fromSession : fromLocal;
  }
  return fromSession || fromLocal;
}

/** Clear both storages after a successful resume (or explicit discard). */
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
 * Consume a stored draft once after sign-in.
 * Clears storage so a later revisit does not auto-replay create.
 */
export function consumePendingCreateDraft(): PendingCreateResume | null {
  const draft = loadPendingCreateDraft();
  if (!draft) return null;
  clearPendingCreateDraft();
  return {
    draft,
    shouldCreateTrip: draft.resumeAction === "create_trip",
    shouldContinueChat: draft.resumeAction === "continue_chat",
  };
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
