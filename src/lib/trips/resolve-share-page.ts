/**
 * Server helpers for /t/[code] pages: load Postgres trip metadata for the join UI.
 */
import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { GUEST_COOKIE_NAME, verifyGuestIdentity } from "@/lib/guest-session";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  findActorMembership,
  type TripActor,
} from "@/lib/trips/membership";

export type ResolvedTripView = {
  id: string;
  slug: string;
  shareCode: string;
  title: string;
  name: string;
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
  currency: string;
  status: string;
  coverImageUrl: string | null;
  members: Array<{
    id: string;
    displayName: string;
    role: string;
    avatarUrl: string | null;
    color: string;
  }>;
  viewer: {
    memberId: string;
    displayName: string;
    role: string;
  } | null;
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

async function resolveViewerActor(): Promise<{
  actor: TripActor | null;
  rawGuest: string | null;
}> {
  const cookieStore = await cookies();
  const rawGuest = cookieStore.get(GUEST_COOKIE_NAME)?.value ?? null;

  if (isAuthConfigured()) {
    try {
      const hdrs = await headers();
      const session = await getAuth().api.getSession({ headers: hdrs });
      if (session?.user?.id) {
        return {
          actor: {
            kind: "user",
            userId: session.user.id,
            displayName: session.user.name || session.user.email || "Traveler",
          },
          rawGuest,
        };
      }
    } catch {
      /* guest ok */
    }
  }

  const identity = verifyGuestIdentity(rawGuest);
  if (identity) {
    return {
      actor: {
        kind: "guest",
        guestId: identity.guestId,
        displayName: identity.displayName ?? null,
      },
      rawGuest,
    };
  }
  return { actor: null, rawGuest };
}

export async function loadResolvedTripView(
  code: string,
): Promise<ResolvedTripView | null> {
  if (!isDatabaseConfigured()) return null;

  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, code);
  if (!trip) return null;

  const members = await db
    .select()
    .from(schema.tripMembers)
    .where(eq(schema.tripMembers.tripId, trip.id));

  const { actor, rawGuest } = await resolveViewerActor();
  const membership = await findActorMembership(db, trip.id, actor, rawGuest);

  const meta = (trip.metadata || {}) as Record<string, unknown>;

  return {
    id: trip.id,
    slug: trip.slug,
    shareCode: trip.slug,
    title: trip.title,
    name: trip.title,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    currency: trip.currency,
    status: trip.status,
    coverImageUrl:
      typeof meta.coverImageUrl === "string" ? meta.coverImageUrl : null,
    members: members.map((m, i) => ({
      id: m.id,
      displayName: m.displayName,
      role: m.role,
      avatarUrl: m.avatarUrl,
      color: MEMBER_COLORS[i % MEMBER_COLORS.length]!,
    })),
    viewer: membership
      ? {
          memberId: membership.id,
          displayName: membership.displayName,
          role: membership.role,
        }
      : null,
  };
}
