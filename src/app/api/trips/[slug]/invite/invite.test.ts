/**
 * Invite endpoint validation + auth gates.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getSessionMock,
  isDatabaseConfiguredMock,
  requireDbMock,
  resolveTripBySlugOrIdMock,
  findActorMembershipMock,
  resolveTripActorMock,
  sendTravisEmailMock,
  isMadridDemoCodeMock,
} = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  isDatabaseConfiguredMock: vi.fn(),
  requireDbMock: vi.fn(),
  resolveTripBySlugOrIdMock: vi.fn(),
  findActorMembershipMock: vi.fn(),
  resolveTripActorMock: vi.fn(),
  sendTravisEmailMock: vi.fn(),
  isMadridDemoCodeMock: vi.fn(),
}));

vi.mock("next/server", () => ({
  connection: async () => undefined,
  NextResponse: {
    json: (data: unknown, init?: { status?: number; headers?: HeadersInit }) =>
      Response.json(data, init),
  },
}));

vi.mock("@/db", () => ({
  isDatabaseConfigured: () => isDatabaseConfiguredMock(),
  requireDb: () => requireDbMock(),
}));

vi.mock("@/lib/trips/access", () => ({
  resolveTripBySlugOrId: (...args: unknown[]) =>
    resolveTripBySlugOrIdMock(...args),
}));

vi.mock("@/lib/trips/membership", () => ({
  resolveTripActor: (...args: unknown[]) => resolveTripActorMock(...args),
  findActorMembership: (...args: unknown[]) => findActorMembershipMock(...args),
}));

vi.mock("@/lib/trips/resolve-share", () => ({
  isMadridDemoCode: (...args: unknown[]) => isMadridDemoCodeMock(...args),
}));

vi.mock("@/lib/mail", () => ({
  sendTravisEmail: (...args: unknown[]) => sendTravisEmailMock(...args),
}));

vi.mock("@/lib/email", async () => {
  const actual = await vi.importActual<typeof import("@/lib/email")>(
    "@/lib/email",
  );
  return actual;
});

import { normalizeInviteEmail } from "./invite-email";
import { POST } from "./route";

const TRIP = {
  id: "22222222-2222-2222-2222-222222222222",
  // Canonical share alphabet excludes 0/1/o/i/l — use valid chars only.
  slug: "mad-abck2345",
  title: "Madrid weekend",
  destination: "Madrid, Spain",
  startDate: "2027-05-25",
  endDate: "2027-06-01",
  currency: "EUR",
};

describe("normalizeInviteEmail", () => {
  it("accepts and lowercases valid addresses", () => {
    expect(normalizeInviteEmail("Friend@Example.com")).toBe("friend@example.com");
  });

  it("rejects empty, malformed, and oversized values", () => {
    expect(normalizeInviteEmail("")).toBeNull();
    expect(normalizeInviteEmail("not-an-email")).toBeNull();
    expect(normalizeInviteEmail("a@")).toBeNull();
    expect(normalizeInviteEmail(null)).toBeNull();
    expect(normalizeInviteEmail("x".repeat(250) + "@e.com")).toBeNull();
  });
});

describe("POST /api/trips/[slug]/invite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isMadridDemoCodeMock.mockReturnValue(false);
    isDatabaseConfiguredMock.mockReturnValue(true);
    requireDbMock.mockReturnValue({});
    resolveTripBySlugOrIdMock.mockResolvedValue(TRIP);
    resolveTripActorMock.mockResolvedValue({
      actor: { kind: "user", userId: "user_1", displayName: "Arik" },
      rawGuest: null,
    });
    findActorMembershipMock.mockResolvedValue({
      id: "member_1",
      displayName: "Arik",
      role: "captain",
    });
    sendTravisEmailMock.mockResolvedValue(undefined);
  });

  function call(body: unknown, slug = TRIP.slug) {
    const req = new Request(`https://travis.run/api/trips/${slug}/invite`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://travis.run",
      },
      body: JSON.stringify(body),
    }) as unknown as import("next/server").NextRequest;
    return POST(req, { params: Promise.resolve({ slug }) });
  }

  it("rejects invalid email", async () => {
    const res = await call({ email: "nope" });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(sendTravisEmailMock).not.toHaveBeenCalled();
  });

  it("requires trip membership", async () => {
    findActorMembershipMock.mockResolvedValue(null);
    const res = await call({ email: "friend@example.com" });
    expect(res.status).toBe(403);
    expect(sendTravisEmailMock).not.toHaveBeenCalled();
  });

  it("sends branded invite for a member", async () => {
    const res = await call({ email: "Friend@Example.com" });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.email).toBe("friend@example.com");
    expect(json.joinUrl).toContain("/t/mad-abck2345");
    expect(sendTravisEmailMock).toHaveBeenCalledTimes(1);
    const payload = sendTravisEmailMock.mock.calls[0]![0] as {
      to: string;
      subject: string;
      html: string;
      text: string;
    };
    expect(payload.to).toBe("friend@example.com");
    expect(payload.subject).toContain("Arik");
    expect(payload.html).toContain("Join the trip");
    expect(payload.text).toContain("/t/mad-abck2345");
  });
});
