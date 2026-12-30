/**
 * Traveler photo avatars.
 *
 * The captain uploads a photo for a traveler profile. The original is stored
 * only in the private bucket and is never served. An illustrated avatar in the
 * Oktoberhouse style is generated from it and stored privately too; it is served
 * through /api/trips/<slug>/crew/<memberId>/avatar and its URL is saved on the
 * traveler's trip_members.avatar_url, so every place that already renders
 * member avatars (share picker, votes, crew) shows it.
 */

import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { requireDb, schema } from "@/db";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { rosterSeatLabel } from "@/lib/ai/traveler-mix";
import { generateCrewAvatar, type CrewAvatarGenerator } from "@/lib/ai/crew-avatar-style";
import {
  deletePrivateObjects,
  downloadPrivateObject,
  isPrivateStorageConfigured,
  uploadPrivateObject,
} from "@/lib/media/private-storage";
import { sniffImageContentType } from "@/lib/media/storage";

type Db = ReturnType<typeof requireDb>;
type Trip = typeof schema.trips.$inferSelect;
type Meta = Record<string, any>;

/** Vercel rejects request bodies over 4.5 MB, so stay safely below that. */
export const CREW_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CrewAvatarRecord = {
  status: "ready" | "failed";
  v: string;
  originalPath: string;
  avatarPath?: string;
  model?: string;
  updatedAt: string;
};

export type CrewPhotoTraveler = {
  memberId: string;
  name: string;
  placeholder: boolean;
  shortLabel?: string;
  captain: boolean;
  avatarUrl: string | null;
  hasPhoto: boolean;
};

export function crewAvatarUrl(slug: string, memberId: string, v: string): string {
  return `/api/trips/${encodeURIComponent(slug)}/crew/${encodeURIComponent(memberId)}/avatar?v=${encodeURIComponent(v)}`;
}

export function crewAvatarRecords(meta: Meta): Record<string, CrewAvatarRecord> {
  const raw = meta.crewAvatars;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, CrewAvatarRecord>) : {};
}

function rosterOf(meta: Meta): GuestRosterEntry[] {
  return meta.crewProfiles && Array.isArray(meta.guestRoster) ? (meta.guestRoster as GuestRosterEntry[]) : [];
}

function originalPath(tripId: string, memberId: string, ext: string) {
  return `trips/${tripId}/crew/${memberId}/original.${ext}`;
}
function avatarPath(tripId: string, memberId: string) {
  return `trips/${tripId}/crew/${memberId}/avatar.webp`;
}

/** Travelers the captain can add photos for. */
export async function listCrewPhotoTravelers(db: Db, trip: Trip): Promise<CrewPhotoTraveler[]> {
  const meta = (trip.metadata || {}) as Meta;
  const roster = rosterOf(meta);
  const records = crewAvatarRecords(meta);
  const members = await db.select().from(schema.tripMembers).where(eq(schema.tripMembers.tripId, trip.id));
  const byId = new Map(members.map((m) => [m.id, m]));
  const out: CrewPhotoTraveler[] = [];
  const seen = new Set<string>();
  const push = (m: (typeof members)[number], g?: GuestRosterEntry) => {
    if (seen.has(m.id)) return;
    seen.add(m.id);
    const placeholder = Boolean(g?.placeholder);
    const name = g ? (placeholder ? g.shortLabel || g.name : rosterSeatLabel(g)) : m.displayName;
    out.push({
      memberId: m.id,
      name: name || m.displayName || "Traveler",
      placeholder,
      ...(placeholder && g?.shortLabel ? { shortLabel: g.shortLabel } : {}),
      captain: m.role === "captain",
      avatarUrl: m.avatarUrl && records[m.id]?.status === "ready" ? m.avatarUrl : null,
      hasPhoto: records[m.id]?.status === "ready",
    });
  };
  if (roster.length) {
    for (const g of roster) {
      const m = g.memberId ? byId.get(g.memberId) : undefined;
      if (m) push(m, g);
    }
    const captain = members.find((m) => m.role === "captain");
    if (captain && !seen.has(captain.id)) out.unshift({
      memberId: captain.id,
      name: captain.displayName,
      placeholder: false,
      captain: true,
      avatarUrl: captain.avatarUrl && records[captain.id]?.status === "ready" ? captain.avatarUrl : null,
      hasPhoto: records[captain.id]?.status === "ready",
    });
  } else {
    for (const m of members) push(m);
  }
  return out;
}

export type PhotoOfferState = { offeredAt?: string; dismissed?: boolean };

/**
 * One light ask: offer photo chips once at least one traveler has a real name,
 * unless the captain is low engagement or already saw / dismissed the offer.
 */
export function shouldOfferCrewPhotos(meta: Meta, travelers: CrewPhotoTraveler[]): boolean {
  if (!meta.crewProfiles) return false;
  const state = (meta.crewPhotoOffer || {}) as PhotoOfferState;
  if (state.offeredAt || state.dismissed) return false;
  if (!travelers.length || travelers.every((t) => t.hasPhoto)) return false;
  if (!travelers.some((t) => !t.placeholder)) return false;
  const engagement = meta.intakeProfile?.engagement as { score?: number; level?: string } | undefined;
  if (engagement && ((typeof engagement.score === "number" && engagement.score < 2) || engagement.level === "low")) return false;
  if (meta.intakeProfile?.groupProfile?.declined) return false;
  return true;
}

export async function markCrewPhotoOffer(db: Db, tripId: string, patch: PhotoOfferState): Promise<void> {
  await db.update(schema.trips)
    .set({
      metadata: sql`jsonb_set(coalesce(${schema.trips.metadata}, '{}'::jsonb), '{crewPhotoOffer}', coalesce(${schema.trips.metadata}->'crewPhotoOffer', '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb)`,
    })
    .where(eq(schema.trips.id, tripId));
}

async function saveRecord(db: Db, tripId: string, memberId: string, record: CrewAvatarRecord | null, avatarUrl: string | null | undefined) {
  await db.transaction(async (tx) => {
    if (record) {
      await tx.update(schema.trips)
        .set({
          metadata: sql`jsonb_set(coalesce(${schema.trips.metadata}, '{}'::jsonb), '{crewAvatars}', coalesce(${schema.trips.metadata}->'crewAvatars', '{}'::jsonb) || ${JSON.stringify({ [memberId]: record })}::jsonb)`,
        })
        .where(eq(schema.trips.id, tripId));
    } else {
      await tx.update(schema.trips)
        .set({
          metadata: sql`jsonb_set(coalesce(${schema.trips.metadata}, '{}'::jsonb), '{crewAvatars}', coalesce(${schema.trips.metadata}->'crewAvatars', '{}'::jsonb) - ${memberId}::text)`,
        })
        .where(eq(schema.trips.id, tripId));
    }
    if (avatarUrl !== undefined) {
      await tx.update(schema.tripMembers)
        .set({ avatarUrl, updatedAt: new Date() })
        .where(and(eq(schema.tripMembers.id, memberId), eq(schema.tripMembers.tripId, tripId)));
    }
  });
}

export type CrewPhotoResult =
  | { ok: true; memberId: string; avatarUrl: string; model: string }
  | { ok: false; status: number; error: string };

export type CrewPhotoDeps = {
  generate?: CrewAvatarGenerator;
  storageReady?: () => boolean;
  upload?: typeof uploadPrivateObject;
};

/** Validate, store the original privately, generate the illustrated avatar, save its URL. */
export async function setCrewPhoto(
  db: Db,
  trip: Trip,
  memberId: string,
  photo: Uint8Array,
  deps: CrewPhotoDeps = {},
): Promise<CrewPhotoResult> {
  if (!UUID_RE.test(memberId)) return { ok: false, status: 400, error: "Unknown traveler" };
  const [member] = await db.select().from(schema.tripMembers)
    .where(and(eq(schema.tripMembers.id, memberId), eq(schema.tripMembers.tripId, trip.id))).limit(1);
  if (!member) return { ok: false, status: 404, error: "Traveler not found" };
  if (!photo.byteLength) return { ok: false, status: 400, error: "Choose a photo first" };
  if (photo.byteLength > CREW_PHOTO_MAX_BYTES) return { ok: false, status: 413, error: "That photo is too large" };
  const sniffed = sniffImageContentType(photo);
  if (!sniffed) return { ok: false, status: 415, error: "Use a JPG, PNG or WebP photo" };
  const ready = deps.storageReady ?? isPrivateStorageConfigured;
  if (!ready()) return { ok: false, status: 503, error: "Photo storage is not configured" };

  let normalized: Buffer;
  let forModel: Buffer;
  try {
    const base = sharp(Buffer.from(photo), { failOn: "error" }).rotate();
    normalized = await base.clone().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    forModel = await base.clone().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    return { ok: false, status: 415, error: "That photo could not be read" };
  }

  const upload = deps.upload ?? uploadPrivateObject;
  const ext = "jpg";
  const orig = originalPath(trip.id, memberId, ext);
  const stored = await upload({ path: orig, bytes: normalized, contentType: "image/jpeg" });
  if (!stored.ok) return { ok: false, status: 502, error: "Could not save the photo. Try again." };

  const meta = (trip.metadata || {}) as Meta;
  const previous = crewAvatarRecords(meta)[memberId];
  const generate = deps.generate ?? generateCrewAvatar;
  let generated;
  try {
    generated = await generate({ bytes: new Uint8Array(forModel), mediaType: "image/jpeg" });
  } catch (error) {
    console.warn("[travis/crew-avatar] generation failed", error instanceof Error ? error.message.slice(0, 300) : "unknown");
    return { ok: false, status: 502, error: "Couldn't create the avatar right now. Try again." };
  }

  let avatar: Buffer;
  try {
    avatar = await sharp(Buffer.from(generated.bytes)).rotate().resize(512, 512, { fit: "cover", position: "attention" }).webp({ quality: 86 }).toBuffer();
  } catch {
    return { ok: false, status: 502, error: "Couldn't create the avatar right now. Try again." };
  }
  const avatarObject = avatarPath(trip.id, memberId);
  const savedAvatar = await upload({ path: avatarObject, bytes: avatar, contentType: "image/webp" });
  if (!savedAvatar.ok) return { ok: false, status: 502, error: "Could not save the avatar. Try again." };

  const v = randomBytes(5).toString("hex");
  const url = crewAvatarUrl(trip.slug, memberId, v);
  await saveRecord(db, trip.id, memberId, {
    status: "ready",
    v,
    originalPath: orig,
    avatarPath: avatarObject,
    model: generated.model,
    updatedAt: new Date().toISOString(),
  }, url);
  if (previous?.originalPath && previous.originalPath !== orig) await deletePrivateObjects([previous.originalPath]);
  return { ok: true, memberId, avatarUrl: url, model: generated.model };
}

export async function removeCrewPhoto(db: Db, trip: Trip, memberId: string): Promise<boolean> {
  if (!UUID_RE.test(memberId)) return false;
  const meta = (trip.metadata || {}) as Meta;
  const record = crewAvatarRecords(meta)[memberId];
  if (!record) return false;
  await saveRecord(db, trip.id, memberId, null, null);
  await deletePrivateObjects([record.originalPath, record.avatarPath].filter((p): p is string => Boolean(p)));
  return true;
}

/** Illustrated avatar bytes for serving. Never returns the original. */
export async function readCrewAvatar(trip: Trip, memberId: string): Promise<Buffer | null> {
  if (!UUID_RE.test(memberId)) return null;
  const record = crewAvatarRecords((trip.metadata || {}) as Meta)[memberId];
  if (!record || record.status !== "ready" || !record.avatarPath) return null;
  const object = await downloadPrivateObject(record.avatarPath);
  return object?.bytes ?? null;
}

/** Surprise travelers' avatars stay hidden from everyone except the captain. */
export function crewAvatarHiddenForViewer(trip: Trip, memberId: string, viewer: { id: string; role: string } | null): boolean {
  const meta = (trip.metadata || {}) as Meta;
  const g = rosterOf(meta).find((entry) => entry.memberId === memberId);
  if (!g?.surprise) return false;
  if (viewer && (viewer.role === "captain" || viewer.id === memberId)) return false;
  return true;
}

/** Delete stored originals and avatars for travelers removed from the crew. */
export async function deleteCrewAvatarFiles(db: Db, tripId: string, memberIds: string[]): Promise<void> {
  const ids = memberIds.filter((id) => UUID_RE.test(id));
  if (!ids.length) return;
  const [trip] = await db.select({ metadata: schema.trips.metadata }).from(schema.trips).where(eq(schema.trips.id, tripId)).limit(1);
  const records = crewAvatarRecords((trip?.metadata || {}) as Meta);
  const paths: string[] = [];
  for (const id of ids) {
    const rec = records[id];
    if (rec?.originalPath) paths.push(rec.originalPath);
    if (rec?.avatarPath) paths.push(rec.avatarPath);
    paths.push("trips/" + tripId + "/crew/" + id + "/original.jpg", "trips/" + tripId + "/crew/" + id + "/avatar.webp");
  }
  await deletePrivateObjects([...new Set(paths)]);
  for (const id of ids) {
    if (!records[id]) continue;
    await db.update(schema.trips)
      .set({
        metadata: sql`jsonb_set(coalesce(${schema.trips.metadata}, '{}'::jsonb), '{crewAvatars}', coalesce(${schema.trips.metadata}->'crewAvatars', '{}'::jsonb) - ${id}::text)`,
      })
      .where(eq(schema.trips.id, tripId));
  }
}
