import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";
import {
  PENDING_CREATE_DRAFT_KEY,
  buildPendingCreateDraft,
  clearPendingCreateDraft,
  consumePendingCreateDraft,
  createAuthHref,
  loadPendingCreateDraft,
  savePendingCreateDraft,
} from "./pending-draft";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
  };
}

describe("pending create draft persistence + resume", () => {
  beforeEach(() => {
    const session = memoryStorage();
    const local = memoryStorage();
    vi.stubGlobal("window", {
      sessionStorage: session,
      localStorage: local,
    });
    vi.stubGlobal("sessionStorage", session);
    vi.stubGlobal("localStorage", local);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds a versioned draft with create_trip resume action", () => {
    const draft = buildPendingCreateDraft({
      messages: [
        { role: "user", content: "ski trip with 6 friends", id: "u1" },
        { role: "assistant", content: "Love it. Sharing rooms?", id: "a1" },
      ],
      profile: createEmptyTripProfile(),
      brief: null,
      resumeAction: "create_trip",
    });
    expect(draft.version).toBe(1);
    expect(draft.resumeAction).toBe("create_trip");
    expect(draft.messages).toHaveLength(2);
    expect(draft.messages[0]?.content).toContain("ski trip");
  });

  it("mirrors draft to sessionStorage and localStorage", () => {
    const draft = buildPendingCreateDraft({
      messages: [{ role: "user", content: "Madrid wedding for 7" }],
      resumeAction: "continue_chat",
    });
    savePendingCreateDraft(draft);
    expect(window.sessionStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeTruthy();
    expect(window.localStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeTruthy();
    const loaded = loadPendingCreateDraft();
    expect(loaded?.resumeAction).toBe("continue_chat");
    expect(loaded?.messages[0]?.content).toContain("Madrid");
  });

  it("consumePendingCreateDraft clears storage and flags create resume", () => {
    savePendingCreateDraft(
      buildPendingCreateDraft({
        messages: [{ role: "user", content: "Eurotrip" }],
        brief: null,
        resumeAction: "create_trip",
      }),
    );

    const resume = consumePendingCreateDraft();
    expect(resume?.shouldCreateTrip).toBe(true);
    expect(resume?.shouldContinueChat).toBe(false);
    expect(resume?.draft.messages[0]?.content).toBe("Eurotrip");
    expect(loadPendingCreateDraft()).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeNull();
    expect(window.localStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeNull();
  });

  it("clearPendingCreateDraft is idempotent", () => {
    clearPendingCreateDraft();
    expect(loadPendingCreateDraft()).toBeNull();
  });

  it("createAuthHref preserves next=/app/create and resume hint", () => {
    expect(createAuthHref({ resume: "create_trip" })).toBe(
      "/app/auth?next=%2Fapp%2Fcreate&resume=create_trip",
    );
    expect(createAuthHref({ resume: "continue_chat" })).toContain(
      "resume=continue_chat",
    );
  });

  it("rejects corrupt stored JSON", () => {
    window.sessionStorage.setItem(PENDING_CREATE_DRAFT_KEY, "{not-json");
    window.localStorage.setItem(
      PENDING_CREATE_DRAFT_KEY,
      JSON.stringify({ version: 99 }),
    );
    expect(loadPendingCreateDraft()).toBeNull();
  });
});
