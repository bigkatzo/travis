import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createFakeDb } from "@/lib/trips/testing/fake-db";

const state = vi.hoisted(() => ({
  db: null as unknown,
  generateImage: vi.fn(),
  afterTasks: [] as Array<() => Promise<void>>,
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => undefined,
  after: (task: () => Promise<void>) => state.afterTasks.push(task),
}));
vi.mock("@/db", async () => ({
  schema: await import("@/db/schema"),
  getDb: () => state.db,
  requireDb: () => state.db,
  isDatabaseConfigured: () => Boolean(state.db),
}));
vi.mock("@/lib/auth", () => ({
  isAuthConfigured: () => false,
  getAuth: () => ({ api: { getSession: async () => null } }),
}));
vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateImage: (...args: unknown[]) => state.generateImage(...args),
}));

import { POST } from "@/app/api/trips/[slug]/generate-cover/route";
import { __resetCacheForTests } from "@/lib/cache/redis";
import { GUEST_COOKIE_NAME, signGuestIdentity } from "@/lib/guest-session";
import { resolveInvitePoster } from "@/lib/media/trip-poster";
import { invitePosterDescription, invitePosterImageUrl } from "@/lib/trip-invite-og";

const TRIP = "22222222-2222-4222-8222-222222222222";
const SLUG = "bcn-2k8n4p7q";
const COVER = `https://example.supabase.co/storage/v1/object/public/travis-assets/trips/${SLUG}/cover.png`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("trip cover generation", () => {
  let fake: ReturnType<typeof createFakeDb>;
  const captain = signGuestIdentity({ guestId: "guest_cap" });
  const member = signGuestIdentity({ guestId: "guest_mem" });
  const originalFetch = globalThis.fetch;

  const call = (body: unknown = {}, cookie: string | null = captain, headers = {}) =>
    POST(
      new NextRequest(`http://localhost/api/trips/${SLUG}/generate-cover`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(cookie ? { cookie: `${GUEST_COOKIE_NAME}=${cookie}` } : {}),
          ...headers,
        },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ slug: SLUG }) },
    );
  const meta = () => fake.rows(schema.trips)[0]!.metadata as Record<string, unknown>;

  beforeEach(() => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    __resetCacheForTests();
    state.afterTasks = [];
    state.generateImage.mockReset();
    state.generateImage.mockResolvedValue({
      image: { base64: Buffer.from(PNG).toString("base64"), uint8Array: PNG, mediaType: "image/png" },
    });
    globalThis.fetch = vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch;
    fake = createFakeDb();
    state.db = fake.asDb;
    fake.rows(schema.trips).push({
      id: TRIP,
      slug: SLUG,
      title: "Barcelona — Summer",
      destination: "Barcelona, Spain",
      startDate: "2027-06-01",
      endDate: "2027-06-05",
      metadata: { plan: { party: { travelers: 4 }, vibe: ["beach"] } },
    });
    fake.rows(schema.tripMembers).push(
      { id: "m1", tripId: TRIP, userId: "guest_cap", displayName: "Cap", role: "captain" },
      { id: "m2", tripId: TRIP, userId: "guest_mem", displayName: "Mem", role: "member" },
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const key of [
      "AI_GATEWAY_API_KEY",
      "NEXT_PUBLIC_SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
      "TRAVIS_INTERNAL_API_SECRET",
    ]) {
      delete process.env[key];
    }
  });

  it("requires the Captain or the internal secret", async () => {
    expect((await call({}, null)).status).toBe(401);
    expect((await call({}, member)).status).toBe(403);
    process.env.TRAVIS_INTERNAL_API_SECRET = "s3cret";
    expect((await call({}, null, { "x-travis-internal": "s3cret" })).status).toBe(200);
  });

  it("generates once, persists the URL, and regenerates only with force", async () => {
    const first = await (await call()).json();
    expect(first).toMatchObject({ ok: true, cached: false, coverImageUrl: COVER });
    expect(meta()).toMatchObject({
      coverImageUrl: COVER,
      coverStatus: "ready",
      plan: { party: { travelers: 4 } },
    });

    const second = await (await call()).json();
    expect(second).toMatchObject({ ok: true, cached: true, coverImageUrl: COVER });
    expect(state.generateImage).toHaveBeenCalledTimes(1);

    const forced = await (await call({ force: true })).json();
    expect(forced.cached).toBe(false);
    expect(forced.coverImageUrl).toMatch(/cover\.png\?v=\d+$/);
    expect(state.generateImage).toHaveBeenCalledTimes(2);
  });

  it("does not start a second generation while one is running", async () => {
    meta().coverStatus = "generating";
    meta().coverStartedAt = new Date().toISOString();
    expect((await call()).status).toBe(202);
    expect(state.generateImage).not.toHaveBeenCalled();
  });

  it("returns 503 when AI Gateway or storage is unconfigured", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect((await call()).status).toBe(503);
    delete process.env.AI_GATEWAY_API_KEY;
    expect((await call()).status).toBe(503);
    expect(state.generateImage).not.toHaveBeenCalled();
  });

  it("builds the share poster from the live trip and its cached cover", async () => {
    await call();
    const poster = await resolveInvitePoster(SLUG);
    expect(poster).toMatchObject({
      title: "Barcelona, Summer",
      destination: "Barcelona, Spain",
      going: 4,
      coverPath: COVER,
    });
    expect(invitePosterDescription(poster!)).not.toContain("—");
    expect(invitePosterImageUrl(poster!)).toMatch(/opengraph-image\?v=\d+$/);
  });

  it("ignores untrusted cover URLs and unknown trips", async () => {
    meta().coverImageUrl = "/../../.env";
    expect((await resolveInvitePoster(SLUG))?.coverPath).toBe(
      "/images/trips/destination-madrid.jpg",
    );
    expect(await resolveInvitePoster("zzz-22222222")).toBeNull();
  });
});
