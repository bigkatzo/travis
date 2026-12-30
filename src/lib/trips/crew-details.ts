import { and, eq } from "drizzle-orm";
import { schema } from "@/db";
import type { TravisDb } from "@/db";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { rosterSeatLabel } from "@/lib/ai/traveler-mix";
import { listCrewPhotoTravelers } from "@/lib/trips/crew-avatars";

type Trip = typeof schema.trips.$inferSelect;
type Meta = Record<string, unknown>;

export type CrewDetail = {
  memberId: string;
  rosterId: string;
  name: string;
  placeholder: boolean;
  shortLabel?: string;
  captain: boolean;
  surprise: boolean;
  description: string;
  socials: string;
  phone: string;
  avatarUrl: string | null;
  claimStatus?: string;
};

const rosterOf = (meta: Meta): GuestRosterEntry[] =>
  Array.isArray(meta.guestRoster) ? (meta.guestRoster as GuestRosterEntry[]) : [];

function learnedDescription(g: GuestRosterEntry | undefined, meta: Meta): string {
  if (!g) return "";
  if (g.notes?.trim()) return g.notes.trim();
  const bits = [...(g.interests || [])];
  if (g.dietary) bits.push(g.dietary);
  if (bits.length) return bits.slice(0, 4).join(", ");
  const intake = meta.intakeProfile as { groupProfile?: { people?: Array<{ name?: string; interests?: string[]; notes?: string }> } } | undefined;
  const person = intake?.groupProfile?.people?.find((p) => p.name && g.name && p.name.toLowerCase() === g.name.toLowerCase());
  if (person?.notes) return person.notes;
  if (person?.interests?.length) return person.interests.slice(0, 4).join(", ");
  return "";
}

/** Captain-only crew details, prefilled from the roster and what Travis learned in chat. */
export async function listCrewDetails(db: TravisDb, trip: Trip): Promise<CrewDetail[]> {
  const meta = (trip.metadata || {}) as Meta;
  const roster = rosterOf(meta);
  const photos = await listCrewPhotoTravelers(db, trip);
  return photos.map((p) => {
    const g = roster.find((r) => r.memberId === p.memberId);
    return {
      memberId: p.memberId,
      rosterId: g?.id || p.memberId,
      name: p.placeholder ? "" : p.name,
      placeholder: p.placeholder,
      ...(p.shortLabel ? { shortLabel: p.shortLabel } : p.placeholder ? { shortLabel: p.name } : {}),
      captain: p.captain,
      surprise: Boolean(g?.surprise),
      description: learnedDescription(g, meta),
      socials: g?.socials || "",
      phone: g?.whatsappPhone || g?.phoneNumber || "",
      avatarUrl: p.avatarUrl,
      ...(g?.claimStatus ? { claimStatus: g.claimStatus } : {}),
    };
  });
}

export type CrewDetailPatch = {
  memberId: string;
  name?: string;
  description?: string;
  socials?: string;
  phone?: string;
};

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : undefined);

export function normalizePhone(v: string): string {
  const trimmed = v.trim();
  if (!trimmed) return "";
  const plus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return "";
  return (plus ? "+" : "") + digits;
}

export function normalizeSocial(v: string): string {
  return v.replace(/\s+/g, "").slice(0, 120);
}

/** Save captain edits to traveler profiles without touching other roster fields. */
export async function saveCrewDetails(db: TravisDb, tripId: string, patches: CrewDetailPatch[]): Promise<void> {
  await db.transaction(async (tx) => {
    const [trip] = await tx.select().from(schema.trips).where(eq(schema.trips.id, tripId)).for("update");
    if (!trip) throw new Error("Trip not found");
    const meta = { ...((trip.metadata || {}) as Meta) };
    const roster = rosterOf(meta).map((g) => ({ ...g }));
    for (const patch of patches) {
      const g = roster.find((r) => r.memberId === patch.memberId);
      if (!g) continue;
      const name = clean(patch.name, 48);
      if (name !== undefined && g.claimStatus !== "captain") {
        if (name && !/^Traveler\s+\d+$/i.test(name) && !/^T\d+$/i.test(name)) {
          g.name = name;
          delete g.placeholder;
          delete g.shortLabel;
          g.source = "manual";
        }
      }
      const description = clean(patch.description, 160);
      if (description !== undefined) {
        if (description) g.notes = description;
        else delete g.notes;
      }
      if (typeof patch.socials === "string") {
        const socials = normalizeSocial(patch.socials);
        if (socials) g.socials = socials;
        else delete g.socials;
      }
      if (typeof patch.phone === "string") {
        const phone = normalizePhone(patch.phone);
        if (phone) {
          g.whatsappPhone = phone;
          g.phoneNumber = phone;
        } else {
          delete g.whatsappPhone;
          delete g.phoneNumber;
        }
      }
      if (name && g.memberId && !g.placeholder) {
        await tx.update(schema.tripMembers)
          .set({ displayName: rosterSeatLabel(g) })
          .where(and(eq(schema.tripMembers.id, g.memberId), eq(schema.tripMembers.tripId, tripId)));
      }
    }
    meta.guestRoster = roster;
    await tx.update(schema.trips).set({ metadata: meta, updatedAt: new Date() }).where(eq(schema.trips.id, tripId));
  });
}
