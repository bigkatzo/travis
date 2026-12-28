import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createFakeDb } from "@/lib/trips/testing/fake-db";

const state = vi.hoisted(() => ({
  db: null as unknown,
  session: null as { user: { id: string; name: string } } | null,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => undefined,
}));
vi.mock("@/db", async () => ({
  schema: await import("@/db/schema"),
  getDb: () => state.db,
  requireDb: () => state.db,
  isDatabaseConfigured: () => Boolean(state.db),
}));
vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => true,
  getAuth: () => ({ api: { getSession: async () => state.session } }),
}));

import { POST as joinRoute } from "@/app/api/trips/[slug]/join/route";
import { POST as claimRoute } from "@/app/api/trips/claim/route";
import {
  GUEST_COOKIE_NAME,
  hashGuestToken,
  signGuestIdentity,
  signGuestSession,
  verifyGuestIdentity,
} from "@/lib/guest-session";
import { claimGuestTrips, joinTripBySlug, normalizeDisplayName } from "@/lib/trips/join-claim";

const TRIP = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const GUEST = "55555555-5555-4555-8555-555555555555";
const SLUG = "bcn-2k8n4p7q";

function request(url: string, body?: unknown, cookie?: string) {
  return new NextRequest(`http://localhost${url}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie: `${GUEST_COOKIE_NAME}=${cookie}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("trip join and claim", () => {
  let fake: ReturnType<typeof createFakeDb>;
  const members = () => fake.rows(schema.tripMembers);

  beforeEach(() => {
    fake = createFakeDb();
    state.db = fake.asDb;
    state.session = null;
    fake.rows(schema.trips).push(
      { id: TRIP, slug: SLUG, title: "Barcelona", ownerUserId: "owner" },
      { id: OTHER, slug: "lis-3m9p5r8s", title: "Lisbon", ownerUserId: GUEST },
    );
  });

  it("normalizes display names", () => {
    expect(normalizeDisplayName("  Ana   Ruiz ")).toBe("Ana Ruiz");
    expect(normalizeDisplayName(42)).toBe("");
    expect(normalizeDisplayName("x".repeat(80))).toHaveLength(48);
  });

  it("mints a signed HttpOnly guest cookie and adds a member", async () => {
    const res = await joinRoute(request(`/api/trips/${SLUG}/join`, { displayName: "Ana" }), {
      params: Promise.resolve({ slug: SLUG }),
    });
    expect(res.status).toBe(201);
    const cookie = res.headers.get("set-cookie") || "";
    expect(cookie).toContain(`${GUEST_COOKIE_NAME}=`);
    expect(cookie.toLowerCase()).toContain("httponly");
    const value = res.cookies.get(GUEST_COOKIE_NAME)!.value;
    const identity = verifyGuestIdentity(value);
    expect(members()).toHaveLength(1);
    expect(members()[0]).toMatchObject({ tripId: TRIP, userId: identity!.guestId, role: "member" });

    const again = await joinRoute(
      request(`/api/trips/${SLUG}/join`, { displayName: "Ana" }, value),
      { params: Promise.resolve({ slug: SLUG }) },
    );
    expect(again.status).toBe(200);
    await expect(again.json()).resolves.toMatchObject({ alreadyJoined: true });
    expect(members()).toHaveLength(1);
  });

  it("keeps an existing captain role on rejoin", async () => {
    members().push({ id: "m1", tripId: TRIP, userId: GUEST, role: "captain", displayName: "Ana" });
    const result = await joinTripBySlug(fake.asDb, {
      slug: SLUG,
      displayName: "Ana",
      rawGuestCookie: signGuestIdentity({ guestId: GUEST }),
    });
    expect(result).toMatchObject({ ok: true, alreadyJoined: true, member: { role: "captain" } });
  });

  it("rejects missing names, unknown trips, and the Madrid demo", async () => {
    const call = (slug: string, body: unknown) =>
      joinRoute(request(`/api/trips/${slug}/join`, body), { params: Promise.resolve({ slug }) });
    expect((await call(SLUG, { displayName: " " })).status).toBe(400);
    expect((await call("zzz-22222222", { displayName: "Ana" })).status).toBe(404);
    expect((await call("mad-9k4x7p2q", { displayName: "Ana" })).status).toBe(400);
  });

  it("claims guest seats onto the signed-in user and preserves roles", async () => {
    members().push(
      { id: "m1", tripId: TRIP, userId: GUEST, role: "member", displayName: "Ana" },
      { id: "m2", tripId: OTHER, userId: GUEST, role: "captain", displayName: "Ana" },
    );
    state.session = { user: { id: "user_1", name: "Ana" } };
    const res = await claimRoute(
      request("/api/trips/claim", undefined, signGuestIdentity({ guestId: GUEST })),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, claimedCount: 2 });
    expect(members().map((m) => [m.userId, m.role])).toEqual([
      ["user_1", "member"],
      ["user_1", "captain"],
    ]);
    expect(fake.rows(schema.trips).find((t) => t.id === OTHER)?.ownerUserId).toBe("user_1");
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("merges into an existing seat without duplicates", async () => {
    members().push(
      { id: "g1", tripId: TRIP, userId: GUEST, role: "captain", displayName: "Ana" },
      { id: "u1", tripId: TRIP, userId: "user_1", role: "member", displayName: "Ana" },
    );
    fake.rows(schema.votes).push(
      { id: "v1", tripId: TRIP, memberId: "g1", exploreItemId: "i1", value: "yes" },
      { id: "v2", tripId: TRIP, memberId: "g1", exploreItemId: "i2", value: "no" },
      { id: "v3", tripId: TRIP, memberId: "u1", exploreItemId: "i2", value: "yes" },
    );
    fake.rows(schema.ledgerEntries).push({
      id: "l1",
      tripId: TRIP,
      payerMemberId: "g1",
      splitsJson: [
        { memberId: "g1", amountCents: 300 },
        { memberId: "u1", amountCents: 200 },
      ],
    });

    const result = await claimGuestTrips(fake.asDb, {
      userId: "user_1",
      rawGuestCookie: signGuestIdentity({ guestId: GUEST }),
    });
    expect(result).toMatchObject({ ok: true, claimed: [], merged: [{ memberId: "u1", role: "captain" }] });
    expect(members()).toHaveLength(1);
    expect(fake.rows(schema.votes).find((v) => v.id === "v1")?.memberId).toBe("u1");
    expect(fake.rows(schema.ledgerEntries)[0]).toMatchObject({
      payerMemberId: "u1",
      splitsJson: [{ memberId: "u1", amountCents: 500 }],
    });
  });

  it("claims a legacy trip-join seat", async () => {
    const seatId = "66666666-6666-4666-8666-666666666666";
    members().push({
      id: seatId,
      tripId: TRIP,
      userId: null,
      role: "guest",
      displayName: "Ana",
      guestTokenHash: hashGuestToken("tok"),
    });
    const result = await claimGuestTrips(fake.asDb, {
      userId: "user_1",
      rawGuestCookie: signGuestSession({ tripId: TRIP, memberId: seatId, token: "tok" }),
    });
    expect(result).toMatchObject({ ok: true, claimed: [{ memberId: seatId, role: "member" }] });
  });

  it("requires a session and no-ops without a guest cookie", async () => {
    expect((await claimRoute(request("/api/trips/claim"))).status).toBe(401);
    state.session = { user: { id: "user_1", name: "Ana" } };
    const res = await claimRoute(request("/api/trips/claim"));
    await expect(res.json()).resolves.toMatchObject({ ok: true, claimedCount: 0 });
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
