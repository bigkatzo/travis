/**
 * Server helpers for /t/[code] pages: load Postgres trip metadata for the join UI.
 */
import { asc, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { getDb, schema } from "@/db";
import { GUEST_COOKIE_NAME } from "@/lib/guest-session";
import { findActorMembership, resolveActorFrom } from "@/lib/trips/membership";
import { resolveShareLink } from "@/lib/trips/resolve-share";
import { plannedTravelerCount } from "@/lib/media/trip-cover";
import { findTripByShareCode } from "@/lib/trips/share-lookup";
import { publicCrewHint } from "@/lib/trips/crew";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";

export type ResolvedTripView = {
  id: string;
  slug: string;
  title: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  status: string;
  /** Planned party size (not just joined members). */
  travelerCount: number;
  coverImageUrl: string | null;
  members: Array<{
    id: string;
    displayName: string;
    role: string;
    avatarUrl: string | null;
    color: string;
    travelerType?: string | null;
    claimed: boolean;
  }>;
  /** Open roster seats for Netflix-style profile claim. */
  openSeats: Array<{
    id: string;
    displayName: string;
    travelerType?: string | null;
    partnerLabel?: string | null;
    hint?: string | null;
    placeholder?: boolean;
    shortLabel?: string;
    avatarUrl?: string | null;
  }>;
  crewProfiles?: boolean;
  viewer: { memberId: string; displayName: string; role: string } | null;
  suggestedName: string;
  signedIn: boolean;
};

const MEMBER_COLORS = [
  "#19C76B",
  "#65B8F5",
  "#A58BF6",
  "#FF9B62",
  "#FFDA55",
  "#073B30",
  "#E85D75",
  "#2BBBAD",
];

export const loadShareLink = cache(async (code: string) => {
  const db = getDb();
  if (!db) return { kind: "unconfigured" as const };
  return resolveShareLink(code, (raw) => findTripByShareCode(db, raw));
});

export async function loadResolvedTripView(
  trip: typeof schema.trips.$inferSelect,
): Promise<ResolvedTripView> {
  const db = getDb()!;
  const cookieStore = await cookies();
  const rawGuest = cookieStore.get(GUEST_COOKIE_NAME)?.value || null;
  const [members, actor] = await Promise.all([
    db
      .select()
      .from(schema.tripMembers)
      .where(eq(schema.tripMembers.tripId, trip.id))
      .orderBy(asc(schema.tripMembers.createdAt)),
    resolveActorFrom(new Headers(await headers()), rawGuest),
  ]);
  const membership = await findActorMembership(db, trip.id, actor, rawGuest);
  const meta = (trip.metadata || {}) as Record<string, unknown>;
  const captainParty = members.find((m) => m.role === "captain")?.partySize ?? 0;
  const travelerCount = Math.max(
    members.length,
    captainParty,
    plannedTravelerCount(meta) ?? 0,
    1,
  );

  const managed = meta.crewProfiles === true;
  const roster: GuestRosterEntry[] = managed && Array.isArray(meta.guestRoster)
    ? meta.guestRoster as GuestRosterEntry[]
    : [];
  const profileFor = (id: string) => roster.find((g) => g.memberId === id);
  const order = (id: string) => {
    const i = roster.findIndex((g) => g.memberId === id);
    return i < 0 ? roster.length : i;
  };
  const openSeats = members
    .filter((m) => m.role === "guest" && !m.claimedAt && !m.userId)
    .filter((m) => !profileFor(m.id)?.surprise)
    .sort((a, b) => order(a.id) - order(b.id))
    .map((m) => {
      const g = profileFor(m.id);
      return {
        id: m.id,
        displayName: m.displayName,
        travelerType:
          "travelerType" in m
            ? ((m as { travelerType?: string | null }).travelerType ?? null)
            : null,
        partnerLabel: null as string | null,
        avatarUrl: m.avatarUrl ?? null,
        ...(managed ? {
          hint: publicCrewHint(g),
          placeholder: Boolean(g?.placeholder),
          ...(g?.shortLabel ? { shortLabel: g.shortLabel } : {}),
        } : {}),
      };
    });

  return {
    id: trip.id,
    slug: trip.slug,
    title: trip.title,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    currency: trip.currency,
    status: trip.status,
    travelerCount,
    coverImageUrl: typeof meta.coverImageUrl === "string" ? meta.coverImageUrl : null,
    crewProfiles: managed,
    members: members.map((m, i) => ({
      id: profileFor(m.id)?.surprise ? "hidden-member-" + (i + 1) : m.id,
      displayName: profileFor(m.id)?.surprise ? "Traveler" : m.displayName,
      role: m.role,
      avatarUrl: profileFor(m.id)?.surprise ? null : m.avatarUrl,
      color: MEMBER_COLORS[i % MEMBER_COLORS.length]!,
      travelerType:
        !profileFor(m.id)?.surprise && "travelerType" in m
          ? ((m as { travelerType?: string | null }).travelerType ?? null)
          : null,
      claimed: Boolean(m.claimedAt || (m.userId && m.role !== "guest")),
    })),
    openSeats,
    viewer: membership
      ? { memberId: membership.id, displayName: membership.displayName, role: membership.role }
      : null,
    suggestedName: actor?.displayName || "",
    signedIn: actor?.kind === "user",
  };
}
