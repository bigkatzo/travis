import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";
import {
  PENDING_CREATE_DRAFT_KEY,
  PENDING_CREATE_DRAFT_TTL_MS,
  buildPendingCreateDraft,
  clearPendingCreateDraft,
  consumePendingCreateDraft,
  createAuthHref,
  isPendingCreateDraftFresh,
  loadPendingCreateDraft,
  peekPendingCreateDraft,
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

  it("peek keeps storage so a quit-before-login return can resume without fetches", () => {
    const profile = createEmptyTripProfile();
    profile.destination = "Madrid";
    savePendingCreateDraft(
      buildPendingCreateDraft({
        messages: [
          { role: "user", content: "7 of us Madrid wedding" },
          { role: "assistant", content: "Okay, I know what you need: wedding in Madrid. Want me to build it?" },
        ],
        profile,
        brief: {
          title: "Madrid wedding",
          route: "TLV → MAD",
          datesLabel: "Late May 2027",
          flexibilityLabel: "±2 days",
          travelersLabel: "7 travelers",
          roomsLabel: "shared villa",
          vibePurpose: "wedding",
          stayStyle: "villa",
          budgetCurrency: "USD",
          activities: ["tapas"],
          origin: "Tel Aviv",
          destination: "Madrid",
          travelerCount: 7,
          couples: 1,
          solos: 0,
          flexibilityDays: 2,
          currency: "USD",
          summary: "Madrid wedding for 7",
          profile,
        },
        resumeAction: "continue_chat",
        captainName: "Arik",
        reachedBrief: true,
      }),
    );

    const first = peekPendingCreateDraft();
    expect(first?.draft.brief?.destination).toBe("Madrid");
    expect(first?.draft.messages).toHaveLength(2);
    expect(first?.draft.profile.destination).toBe("Madrid");
    expect(first?.shouldCreateTrip).toBe(false);
    expect(first?.draft.reachedBrief).toBe(true);

    // Peek must not clear — a second visit still finds the draft.
    const second = peekPendingCreateDraft();
    expect(second?.draft.messages[0]?.content).toContain("Madrid");
    expect(window.localStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeTruthy();
  });

  it("expires stale drafts after the TTL and clears storage", () => {
    const now = Date.now();
    savePendingCreateDraft(
      buildPendingCreateDraft({
        messages: [{ role: "user", content: "old ski trip" }],
        resumeAction: "continue_chat",
        savedAt: now - PENDING_CREATE_DRAFT_TTL_MS - 1_000,
      }),
    );

    expect(
      isPendingCreateDraftFresh(
        { savedAt: now - PENDING_CREATE_DRAFT_TTL_MS - 1_000 },
        now,
      ),
    ).toBe(false);
    expect(loadPendingCreateDraft(now)).toBeNull();
    expect(peekPendingCreateDraft(now)).toBeNull();
    expect(window.sessionStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeNull();
    expect(window.localStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeNull();
  });

  it("keeps a fresh draft inside the TTL window", () => {
    const now = Date.now();
    savePendingCreateDraft(
      buildPendingCreateDraft({
        messages: [{ role: "user", content: "fresh madrid" }],
        resumeAction: "continue_chat",
        savedAt: now - 60_000,
      }),
    );
    expect(isPendingCreateDraftFresh({ savedAt: now - 60_000 }, now)).toBe(true);
    expect(loadPendingCreateDraft(now)?.messages[0]?.content).toBe("fresh madrid");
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

  it("confirm-link new tab resumes create_trip from localStorage alone", () => {
    const profile = createEmptyTripProfile();
    profile.destination = "Madrid";
    const draft = buildPendingCreateDraft({
      messages: [
        { role: "user", content: "Build my Madrid trip" },
        { role: "assistant", content: "Locking stays and the day plan." },
      ],
      profile,
      brief: {
        title: "Madrid wedding",
        route: "TLV → MAD",
        datesLabel: "Late May 2027",
        flexibilityLabel: "±2 days",
        travelersLabel: "7 travelers",
        roomsLabel: "shared villa",
        vibePurpose: "wedding",
        stayStyle: "Malasaña",
        preferredArea: "Malasaña",
        budgetCurrency: "EUR",
        activities: ["tapas"],
        origin: "Tel Aviv",
        destination: "Madrid",
        travelerCount: 7,
        couples: 1,
        solos: 0,
        flexibilityDays: 2,
        currency: "EUR",
        summary: "Madrid wedding for 7",
        profile,
      },
      captainName: "Arik",
      resumeAction: "create_trip",
      reachedBrief: true,
    });
    // Simulate a confirm-link opening in a fresh tab: sessionStorage empty,
    // localStorage still holds the mirrored draft.
    window.localStorage.setItem(PENDING_CREATE_DRAFT_KEY, JSON.stringify(draft));
    expect(window.sessionStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeNull();

    const peeked = peekPendingCreateDraft();
    expect(peeked?.shouldCreateTrip).toBe(true);
    expect(peeked?.draft.captainName).toBe("Arik");
    expect(peeked?.draft.brief?.preferredArea).toBe("Malasaña");
    expect(peeked?.draft.reachedBrief).toBe(true);

    const consumed = consumePendingCreateDraft();
    expect(consumed?.shouldCreateTrip).toBe(true);
    expect(consumed?.draft.brief?.destination).toBe("Madrid");
    expect(window.localStorage.getItem(PENDING_CREATE_DRAFT_KEY)).toBeNull();
  });

  it("keeps a brief without reachedBrief so resume can stay in chat", () => {
    savePendingCreateDraft(
      buildPendingCreateDraft({
        messages: [{ role: "user", content: "still chatting" }],
        brief: {
          title: "Madrid wedding",
          route: "TLV → MAD",
          datesLabel: "Late May 2027",
          flexibilityLabel: "±2 days",
          travelersLabel: "7 travelers",
          roomsLabel: "shared villa",
          vibePurpose: "wedding",
          stayStyle: "villa",
          budgetCurrency: "USD",
          activities: ["tapas"],
          origin: "Tel Aviv",
          destination: "Madrid",
          travelerCount: 7,
          couples: 1,
          solos: 0,
          flexibilityDays: 2,
          currency: "USD",
          summary: "Madrid wedding for 7",
          profile: createEmptyTripProfile(),
        },
        resumeAction: "continue_chat",
      }),
    );
    const mid = peekPendingCreateDraft();
    expect(mid?.draft.brief?.destination).toBe("Madrid");
    expect(mid?.draft.reachedBrief).toBeUndefined();
    expect(mid?.shouldCreateTrip).toBe(false);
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
