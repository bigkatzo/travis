import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const uploads: Array<{ path: string; contentType: string; bytes: number }> = [];
const store = new Map<string, Buffer>();

vi.mock("@/lib/media/private-storage", () => ({
  isPrivateStorageConfigured: () => true,
  uploadPrivateObject: async (input: { path: string; bytes: Uint8Array; contentType: string }) => {
    uploads.push({ path: input.path, contentType: input.contentType, bytes: input.bytes.byteLength });
    store.set(input.path, Buffer.from(input.bytes));
    return { ok: true };
  },
  downloadPrivateObject: async (path: string) => {
    const bytes = store.get(path);
    return bytes ? { bytes, contentType: "image/webp" } : null;
  },
  deletePrivateObjects: async (paths: string[]) => {
    for (const p of paths) store.delete(p);
  },
}));

import {
  crewAvatarHiddenForViewer,
  crewAvatarRecords,
  listCrewPhotoTravelers,
  readCrewAvatar,
  setCrewPhoto,
  shouldOfferCrewPhotos,
} from "@/lib/trips/crew-avatars";

const TRIP_ID = "11111111-1111-4111-8111-111111111111";
const CAPTAIN = "22222222-2222-4222-8222-222222222222";
const EITAN = "33333333-3333-4333-8333-333333333333";

type Row = Record<string, unknown>;

function fakeDb(members: Row[], meta: Row) {
  const updates: Row[] = [];
  const db = {
    updates,
    meta,
    members,
    select: () => ({
      from: () => ({
        where: () => {
          const result = Promise.resolve(members) as Promise<Row[]> & { limit: (n: number) => Promise<Row[]> };
          result.limit = async () => members.filter((m) => m.id === lookupId);
          return result;
        },
      }),
    }),
    update: () => ({
      set: (values: Row) => ({
        where: async () => {
          updates.push(values);
        },
      }),
    }),
    transaction: async (fn: (tx: unknown) => Promise<void>) => fn(db),
  };
  return db;
}
let lookupId = "";

const members = () => [
  { id: CAPTAIN, tripId: TRIP_ID, role: "captain", displayName: "Arik", avatarUrl: null },
  { id: EITAN, tripId: TRIP_ID, role: "guest", displayName: "Eitan", avatarUrl: null },
];

const meta = (extra: Row = {}) => ({
  crewProfiles: true,
  guestRoster: [
    { id: "c", name: "Arik", travelerType: "solo", memberId: CAPTAIN, claimStatus: "captain" },
    { id: "e", name: "Eitan", travelerType: "shared", memberId: EITAN, claimStatus: "open" },
  ],
  ...extra,
});

const trip = (m: Row) => ({ id: TRIP_ID, slug: "tul-test", metadata: m }) as never;

async function jpeg() {
  return new Uint8Array(await sharp({ create: { width: 300, height: 400, channels: 3, background: "#c88" } }).jpeg().toBuffer());
}

describe("traveler photo avatars", () => {
  beforeEach(() => {
    uploads.length = 0;
    store.clear();
  });

  it("stores the original privately and saves the illustrated avatar URL on the traveler", async () => {
    lookupId = EITAN;
    const db = fakeDb(members(), meta());
    const generate = vi.fn(async () => ({
      bytes: new Uint8Array(await sharp({ create: { width: 512, height: 512, channels: 3, background: "#fc9" } }).png().toBuffer()),
      mediaType: "image/png",
      model: "mock/model",
      latencyMs: 1,
      attempts: [],
    }));
    const result = await setCrewPhoto(db as never, trip(meta()), EITAN, await jpeg(), { generate });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.avatarUrl).toMatch(/^\/api\/trips\/tul-test\/crew\/33333333-3333-4333-8333-333333333333\/avatar\?v=/);
    expect(uploads.map((u) => u.path)).toEqual([
      `trips/${TRIP_ID}/crew/${EITAN}/original.jpg`,
      `trips/${TRIP_ID}/crew/${EITAN}/avatar.webp`,
    ]);
    expect(uploads.some((u) => u.path.includes("travis-assets"))).toBe(false);
    // Photo passed to the model is a normalized jpeg.
    const passed = (generate.mock.calls[0] as unknown as [{ mediaType: string }])[0];
    expect(passed.mediaType).toBe("image/jpeg");
  });

  it("rejects non-image uploads without calling generation", async () => {
    lookupId = EITAN;
    const db = fakeDb(members(), meta());
    const generate = vi.fn();
    const result = await setCrewPhoto(db as never, trip(meta()), EITAN, new TextEncoder().encode("not an image at all"), { generate });
    expect(result).toMatchObject({ ok: false, status: 415 });
    expect(generate).not.toHaveBeenCalled();
    expect(uploads).toHaveLength(0);
  });

  it("rejects travelers from another trip", async () => {
    lookupId = "44444444-4444-4444-8444-444444444444";
    const db = fakeDb(members(), meta());
    const generate = vi.fn();
    const result = await setCrewPhoto(db as never, trip(meta()), lookupId, await jpeg(), { generate });
    expect(result).toMatchObject({ ok: false, status: 404 });
    expect(generate).not.toHaveBeenCalled();
  });

  it("reports a friendly failure when generation fails and keeps no avatar", async () => {
    lookupId = EITAN;
    const db = fakeDb(members(), meta());
    const generate = vi.fn(async () => {
      throw new Error("gateway down");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const result = await setCrewPhoto(db as never, trip(meta()), EITAN, await jpeg(), { generate });
    warn.mockRestore();
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(uploads).toHaveLength(1);
  });

  it("serves only the illustrated avatar, never the original", async () => {
    const path = `trips/${TRIP_ID}/crew/${EITAN}/avatar.webp`;
    store.set(path, Buffer.from("avatar-bytes"));
    store.set(`trips/${TRIP_ID}/crew/${EITAN}/original.jpg`, Buffer.from("original-bytes"));
    const m = meta({ crewAvatars: { [EITAN]: { status: "ready", v: "abc", originalPath: "x", avatarPath: path, updatedAt: "" } } });
    const bytes = await readCrewAvatar(trip(m), EITAN);
    expect(bytes?.toString()).toBe("avatar-bytes");
    expect(await readCrewAvatar(trip(meta()), EITAN)).toBeNull();
    expect(Object.keys(crewAvatarRecords(meta()))).toHaveLength(0);
  });

  it("hides surprise travelers' avatars from everyone except the captain", () => {
    const m = meta({ guestRoster: [{ id: "e", name: "Eitan", travelerType: "shared", memberId: EITAN, surprise: true }] });
    expect(crewAvatarHiddenForViewer(trip(m), EITAN, null)).toBe(true);
    expect(crewAvatarHiddenForViewer(trip(m), EITAN, { id: CAPTAIN, role: "member" })).toBe(true);
    expect(crewAvatarHiddenForViewer(trip(m), EITAN, { id: CAPTAIN, role: "captain" })).toBe(false);
  });

  it("lists captain and crew with avatar state", async () => {
    const db = fakeDb(members(), meta());
    const list = await listCrewPhotoTravelers(db as never, trip(meta()));
    expect(list.map((t) => t.name)).toEqual(["Arik", "Eitan"]);
    expect(list[0]!.captain).toBe(true);
  });

  it("offers photo chips once, only when names are known and the captain is engaged", async () => {
    const travelers = [
      { memberId: CAPTAIN, name: "Arik", placeholder: false, captain: true, avatarUrl: null, hasPhoto: false },
      { memberId: EITAN, name: "Eitan", placeholder: false, captain: false, avatarUrl: null, hasPhoto: false },
    ];
    expect(shouldOfferCrewPhotos(meta(), travelers)).toBe(true);
    expect(shouldOfferCrewPhotos(meta({ crewPhotoOffer: { offeredAt: "x" } }), travelers)).toBe(false);
    expect(shouldOfferCrewPhotos(meta({ crewPhotoOffer: { dismissed: true } }), travelers)).toBe(false);
    expect(shouldOfferCrewPhotos(meta({ intakeProfile: { engagement: { score: 1, level: "low" } } }), travelers)).toBe(false);
    const placeholders = travelers.map((t, i) => (i ? { ...t, name: "T2", placeholder: true } : { ...t }));
    placeholders[0] = { ...placeholders[0]!, placeholder: true };
    expect(shouldOfferCrewPhotos(meta(), placeholders)).toBe(false);
    expect(shouldOfferCrewPhotos({ ...meta(), crewProfiles: false }, travelers)).toBe(false);
  });
});
