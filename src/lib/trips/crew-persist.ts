import { requireDb } from "@/db";
import { deleteCrewAvatarFiles } from "@/lib/trips/crew-avatars";
import { and, eq } from "drizzle-orm";
import type { TravisTx } from "@/db";
import { schema } from "@/db";
import { crewSize, mapMetadataCrew, recordManualCrewEdit, tripCrewProfile } from "@/lib/trips/crew";
import { rosterSeatLabel, rosterSeatPartySize, type GuestRosterEntry } from "@/lib/ai/traveler-mix";

/** Keep roster entries and the trip_members profiles used by the share-link picker in sync. */
export async function syncCrewMembers(
  tx: TravisTx,
  tripId: string,
  roster: GuestRosterEntry[],
  previous: GuestRosterEntry[] = [],
): Promise<GuestRosterEntry[]> {
  const members = await tx.select().from(schema.tripMembers)
    .where(eq(schema.tripMembers.tripId, tripId));
  const captain = members.find((m) => m.role === "captain");
  const byId = new Map(members.map((m) => [m.id, m]));
  const out: GuestRosterEntry[] = [];

  for (const g of roster) {
    if (g.claimStatus === "captain" && captain) {
      out.push({ ...g, memberId: captain.id });
      continue;
    }
    const current = g.memberId ? byId.get(g.memberId) : undefined;
    if (current) {
      const claimed = Boolean(current.claimedAt || current.userId);
      const label = rosterSeatLabel(g);
      // A person who claimed a profile and renamed themselves keeps that name,
      // unless the captain explicitly edited the crew entry.
      const nextLabel = claimed && g.source !== "manual" ? current.displayName : label;
      const partySize = rosterSeatPartySize(g);
      if (current.role !== "captain" &&
          (current.displayName !== nextLabel || current.travelerType !== g.travelerType || current.partySize !== partySize)) {
        await tx.update(schema.tripMembers)
          .set({ displayName: nextLabel, travelerType: g.travelerType, partySize })
          .where(and(eq(schema.tripMembers.id, current.id), eq(schema.tripMembers.tripId, tripId)));
      }
      out.push({
        ...g,
        ...(claimed ? { claimStatus: "claimed" as const } : {}),
      });
      continue;
    }
    const [created] = await tx.insert(schema.tripMembers).values({
      tripId,
      userId: null,
      displayName: rosterSeatLabel(g),
      role: "guest",
      partySize: rosterSeatPartySize(g),
      travelerType: g.travelerType,
      phoneNumber: g.phoneNumber ?? null,
      whatsappPhone: g.whatsappPhone ?? null,
      claimedAt: null,
    }).returning();
    if (!created) throw new Error("Could not create traveler profile");
    out.push({ ...g, memberId: created.id, claimStatus: "open" });
  }

  const kept = new Set(out.map((g) => g.memberId).filter(Boolean));
  const removedMembers: string[] = [];
  for (const old of previous) {
    if (!old.memberId || kept.has(old.memberId)) continue;
    const m = byId.get(old.memberId);
    if (!m || m.role !== "guest" || m.userId || m.claimedAt) continue;
    try {
      await tx.transaction(async (nested) => {
        await nested.delete(schema.tripMembers).where(and(
          eq(schema.tripMembers.id, m.id),
          eq(schema.tripMembers.tripId, tripId),
        ));
      });
      removedMembers.push(m.id);
    } catch (error) {
      console.warn("[travis/crew] could not remove unclaimed traveler", error instanceof Error ? error.message : "unknown");
    }
  }
  if (removedMembers.length) {
    // Stored photos and avatars of removed travelers go too (after commit).
    const cleanup = () => deleteCrewAvatarFiles(requireDb(), tripId, removedMembers)
      .catch((error) => console.warn("[travis/crew] avatar cleanup failed", error instanceof Error ? error.message : "unknown"));
    try {
      const { after } = await import("next/server");
      after(cleanup);
    } catch {
      void cleanup();
    }
  }
  return out;
}

/** Apply the actual claim state from member rows before merging a conversation update. */
export async function reconcileCrewClaims(
  tx: TravisTx,
  tripId: string,
  roster: GuestRosterEntry[],
): Promise<GuestRosterEntry[]> {
  const members = await tx.select().from(schema.tripMembers).where(eq(schema.tripMembers.tripId, tripId));
  const byId = new Map(members.map((m) => [m.id, m]));
  return roster.map((g) => {
    const m = g.memberId ? byId.get(g.memberId) : undefined;
    if (!m || m.role === "captain" || !(m.claimedAt || m.userId)) return g;
    const renamed = m.displayName && (!g.placeholder ? false : true);
    const next: GuestRosterEntry = { ...g, claimStatus: "claimed" };
    if (renamed) {
      next.name = m.displayName;
      delete next.placeholder;
      delete next.shortLabel;
    }
    return next;
  });
}

export function isManagedCrew(meta: Record<string, unknown>): boolean {
  return meta.crewProfiles === true;
}


// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Meta = Record<string, any>;

export function supportsCrewProfiles(meta: Meta): boolean {
  return Boolean(meta.crewProfiles || meta.intakeProfile || meta.tripBrief);
}

/** Reconcile a captain edit, plan update, or chat turn with the stored traveler profiles. */
export async function updateStoredCrew(
  tx: TravisTx,
  tripId: string,
  meta: Meta,
  input: { travelers?: number; guestRoster?: unknown; captainName?: string; usePlanParty?: boolean } = {},
): Promise<Meta> {
  const before: GuestRosterEntry[] = Array.isArray(meta.guestRoster) ? meta.guestRoster : [];
  let existing = await reconcileCrewClaims(tx, tripId, before);
  let removed: string[] = Array.isArray(meta.crewRemoved) ? meta.crewRemoved : [];
  const size = Math.max(1, Math.min(50, Math.floor(
    input.travelers || Number(meta.travelerCount) || Number(meta.plan?.party?.travelers) ||
    tripCrewProfile(meta).travelerMix?.travelerCount || 1,
  )));

  if (input.guestRoster !== undefined && Array.isArray(input.guestRoster)) {
    const edited = recordManualCrewEdit(existing, input.guestRoster, removed);
    existing = edited.roster;
    removed = edited.removed;
    const captain = before.find((g) => g.claimStatus === "captain");
    if (captain && !existing.some((g) => g.claimStatus === "captain")) existing.unshift(captain);
  } else if (!before.length) {
    existing = [];
  }

  // Legacy trips: retain existing captain-created roster entries.
  const working: Meta = { ...meta, guestRoster: existing, crewRemoved: removed };
  if (input.usePlanParty && meta.plan?.party && !before.length) {
    const party = meta.plan.party;
    const intake = tripCrewProfile(meta);
    working.intakeProfile = {
      ...intake,
      attendees: {
        ...intake.attendees,
        childrenAges: intake.attendees?.childrenAges?.length ? intake.attendees.childrenAges : party.childrenAges || [],
        couples: intake.attendees?.couples ?? party.couples,
        solos: intake.attendees?.solos ?? party.solos,
        shared: intake.attendees?.shared ?? party.shared,
      },
    };
  } else if (input.usePlanParty && meta.plan?.party) {
    // Carry planner rooming and children's ages into placeholders only where still unknown.
    const party = meta.plan.party;
    working.guestRoster = applyPlanParty(existing, party);
  }

  let mapped = mapMetadataCrew(working, {
    partySize: size,
    captainName: input.captainName,
    existing: working.guestRoster,
  });

  // The captain's explicit reduction wins even when some profiles were edited manually.
  // Never remove the captain or a person who already claimed a profile.
  while (crewSize(mapped) > size) {
    let index = -1;
    for (let i = mapped.length - 1; i >= 0; i--) {
      const g = mapped[i]!;
      if (g.claimStatus !== "captain" && g.claimStatus !== "claimed") { index = i; break; }
    }
    if (index < 0) break;
    const [gone] = mapped.splice(index, 1);
    if (gone && !gone.placeholder && !removed.includes(gone.name)) removed = [...removed, gone.name];
  }

  mapped = await syncCrewMembers(tx, tripId, mapped, before);
  return { guestRoster: mapped, crewProfiles: true, crewRemoved: removed };
}

function applyPlanParty(
  roster: GuestRosterEntry[],
  party: { childrenAges?: number[]; couples?: number; solos?: number; shared?: number },
): GuestRosterEntry[] {
  const out = roster.map((g) => ({ ...g }));
  const ages = [...(party.childrenAges || [])];
  for (const g of out) {
    if (g.ageGroup === "child" || g.ageGroup === "infant") {
      const i = ages.findIndex((a) => a === g.age);
      if (i >= 0) ages.splice(i, 1);
      else if (ages.length) ages.shift();
    }
  }
  for (let i = out.length - 1; i >= 0 && ages.length; i--) {
    const g = out[i]!;
    if (!g.placeholder || g.claimStatus !== "open" || g.ageGroup !== "adult") continue;
    const age = ages.pop()!;
    g.age = age;
    g.ageGroup = age < 2 ? "infant" : "child";
  }
  const open = out.filter((g) => !g.rooming && g.source === "chat" && g.claimStatus !== "claimed");
  const known = (type: string) => out.filter((g) => g.rooming === type).reduce((n, g) => n + crewSize([g]), 0);
  let couples = Math.max(0, (party.couples || 0) * 2 - known("couple"));
  let solos = Math.max(0, (party.solos || 0) - known("solo"));
  let shared = Math.max(0, (party.shared || 0) - out.filter((g) => g.rooming === "shared").length);
  let coupleIndex = 0;
  for (const g of open) {
    if (couples > 0 && g.ageGroup === "adult") {
      g.rooming = "couple";
      g.roomingGroup = "plan-couple:" + (Math.floor(coupleIndex++ / 2) + 1);
      couples--;
    } else if (solos > 0 && g.ageGroup === "adult") {
      g.rooming = "solo";
      g.roomingGroup = "solo:" + g.id;
      solos--;
    } else if (shared > 0) {
      g.rooming = "shared";
      g.roomingGroup = "shared";
      shared--;
    }
    if (g.rooming) g.travelerType = g.rooming;
  }
  return out;
}
