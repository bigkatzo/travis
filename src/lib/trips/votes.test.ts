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

import { GET, POST } from "@/app/api/trips/[slug]/votes/route";
import { GUEST_COOKIE_NAME, signGuestIdentity } from "@/lib/guest-session";

const TRIP = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const ANA = "44444444-4444-4444-8444-444444444444";
const BEN = "55555555-5555-4555-8555-555555555555";
const ITEM = "66666666-6666-4666-8666-666666666666";
const FOREIGN = "77777777-7777-4777-8777-777777777777";
const SLUG = "bcn-2k8n4p7q";

describe("/api/trips/[slug]/votes", () => {
  let fake: ReturnType<typeof createFakeDb>;
  const guest = signGuestIdentity({ guestId: "guest_ana" });

  const req = (method: "GET" | "POST", body?: unknown, cookie: string | null = guest) =>
    new NextRequest(`http://localhost/api/trips/${SLUG}/votes`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(cookie ? { cookie: `${GUEST_COOKIE_NAME}=${cookie}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const ctx = (slug = SLUG) => ({ params: Promise.resolve({ slug }) });

  beforeEach(() => {
    fake = createFakeDb();
    state.db = fake.asDb;
    state.session = null;
    fake.rows(schema.trips).push({ id: TRIP, slug: SLUG }, { id: OTHER, slug: "lis-3m9p5r8s" });
    fake.rows(schema.tripMembers).push(
      { id: ANA, tripId: TRIP, userId: "guest_ana", displayName: "Ana", role: "member" },
      { id: BEN, tripId: TRIP, userId: "user_ben", displayName: "Ben", role: "captain" },
    );
    fake.rows(schema.exploreItems).push({ id: ITEM, tripId: TRIP }, { id: FOREIGN, tripId: OTHER });
  });

  it("requires a session or guest membership", async () => {
    expect((await GET(req("GET", undefined, null), ctx())).status).toBe(401);
    expect((await GET(req("GET", undefined, "forged.cookie"), ctx())).status).toBe(401);
    const stranger = signGuestIdentity({ guestId: "guest_x" });
    expect((await GET(req("GET", undefined, stranger), ctx())).status).toBe(403);
    expect((await GET(req("GET"), ctx("zzz-22222222"))).status).toBe(404);
    expect((await GET(req("GET"), ctx("mad-9k4x7p2q"))).status).toBe(400);
  });

  it("upserts one vote per member and returns tallies with names", async () => {
    await POST(req("POST", { exploreItemId: ITEM, value: "maybe" }), ctx());
    await POST(req("POST", { exploreItemId: ITEM, value: "yes" }), ctx());
    state.session = { user: { id: "user_ben", name: "Ben" } };
    const res = await POST(req("POST", { exploreItemId: ITEM, value: "no" }, null), ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();

    const body = await res.json();
    expect(fake.rows(schema.votes)).toHaveLength(2);
    expect(body.memberId).toBe(BEN);
    expect(body.tallies[ITEM]).toMatchObject({ yes: 1, maybe: 0, no: 1 });
    expect(body.tallies[ITEM].voters).toEqual(
      expect.arrayContaining([
        { memberId: ANA, displayName: "Ana", value: "yes" },
        { memberId: BEN, displayName: "Ben", value: "no" },
      ]),
    );
    expect(body.votes[ANA][ITEM].vote).toBe("yes");
  });

  it("stays scoped to the trip", async () => {
    fake.rows(schema.votes).push({ id: "x", tripId: OTHER, memberId: ANA, exploreItemId: FOREIGN, value: "yes" });
    const body = await (await GET(req("GET"), ctx())).json();
    expect(body.tallies).toEqual({});
    expect((await POST(req("POST", { exploreItemId: FOREIGN, value: "yes" }), ctx())).status).toBe(404);
  });

  it("clears a vote with null and rejects invalid input", async () => {
    await POST(req("POST", { exploreItemId: ITEM, value: "yes" }), ctx());
    expect((await POST(req("POST", { exploreItemId: ITEM }), ctx())).status).toBe(400);
    expect((await POST(req("POST", { exploreItemId: ITEM, value: "sure" }), ctx())).status).toBe(400);
    expect((await POST(req("POST", { exploreItemId: "flt-1", value: "yes" }), ctx())).status).toBe(400);
    await POST(req("POST", { exploreItemId: ITEM, value: null }), ctx());
    expect(fake.rows(schema.votes)).toHaveLength(0);
  });
});
