/**
 * Unfinished create-trip chats for signed-in travelers, shown as draft cards
 * on My trips. Only reopened explicitly via /app/create?draft=<id>.
 */
import type { PendingCreateDraft } from "@/lib/create-trip/pending-draft";

export type ChatDraft = PendingCreateDraft & { id: string };

const keyFor = (userId: string) => `travis:create:chat-drafts:v1:${userId}`;
const MAX_DRAFTS = 12;

export function newChatDraftId(): string {
  return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function newTripHref(): string {
  return `/app/create?new=${Date.now().toString(36)}`;
}

export function chatDraftHref(id: string): string {
  return `/app/create?draft=${encodeURIComponent(id)}`;
}

export function listChatDrafts(userId: string | null | undefined): ChatDraft[] {
  if (!userId || typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyFor(userId)) || "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return (raw as ChatDraft[])
      .filter((d) => d && typeof d.id === "string" && Array.isArray(d.messages) && d.messages.length > 0 && d.profile)
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function write(userId: string, drafts: ChatDraft[]) {
  try {
    window.localStorage.setItem(keyFor(userId), JSON.stringify(drafts.slice(0, MAX_DRAFTS)));
  } catch {
    /* quota / private mode */
  }
}

export function loadChatDraft(userId: string, id: string): ChatDraft | null {
  return listChatDrafts(userId).find((d) => d.id === id) ?? null;
}

export function saveChatDraft(userId: string, id: string, draft: PendingCreateDraft): void {
  if (typeof window === "undefined" || !draft.messages.some((m) => m.role === "user")) return;
  const next: ChatDraft = { ...draft, id, resumeAction: "continue_chat", savedAt: Date.now() };
  write(userId, [next, ...listChatDrafts(userId).filter((d) => d.id !== id)]);
}

export function deleteChatDraft(userId: string, id: string): void {
  if (typeof window === "undefined") return;
  write(userId, listChatDrafts(userId).filter((d) => d.id !== id));
}

/** Marks that a signed-out chat is waiting on a sign-in to continue. */
const HANDOFF_KEY = "travis:create:login-handoff:v1";
const HANDOFF_TTL_MS = 30 * 60 * 1000;

export function markLoginHandoff(): void {
  try {
    window.localStorage.setItem(HANDOFF_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function takeLoginHandoff(): boolean {
  try {
    const at = Number(window.localStorage.getItem(HANDOFF_KEY));
    window.localStorage.removeItem(HANDOFF_KEY);
    return at > 0 && Date.now() - at <= HANDOFF_TTL_MS;
  } catch {
    return false;
  }
}
