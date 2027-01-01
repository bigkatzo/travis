/**
 * Build a live trip activity feed from Postgres rows
 * (members joined, votes, Tab expenses, bookings confirmed).
 */
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { cacheGet, cacheSet } from "@/lib/cache/redis";
import { itemForBooking, itemForExploreRow, itemValue } from "../../../public/plan/item-links.js";

export type TripNotificationKind =
  | "member_joined"
  | "vote_cast"
  | "tab_expense"
  | "booking_confirmed";

export type TripNotification = {
  id: string;
  kind: TripNotificationKind;
  title: string;
  body: string;
  at: string;
  actorName: string | null;
  unread: boolean;
  /** Item opened by this notification, in the shared <kind>:<id> link format. */
  target?: string | null;
  bookingType?: string;
};

const READ_TTL_SECONDS = 60 * 60 * 24 * 90; // 90 days
const FEED_LIMIT = 40;

function readKey(tripId: string, actorKey: string): string {
  return `notif:read:${tripId}:${actorKey}`;
}

export async function getNotificationsReadAt(
  tripId: string,
  actorKey: string,
): Promise<Date | null> {
  const raw = await cacheGet<string>(readKey(tripId, actorKey));
  if (!raw) return null;
  const ts = Date.parse(raw);
  return Number.isFinite(ts) ? new Date(ts) : null;
}

export async function markNotificationsRead(
  tripId: string,
  actorKey: string,
  at: Date = new Date(),
): Promise<string> {
  const iso = at.toISOString();
  await cacheSet(readKey(tripId, actorKey), iso, READ_TTL_SECONDS);
  return iso;
}

function memberName(
  members: Map<string, string>,
  memberId: string | null | undefined,
): string {
  if (!memberId) return "Someone";
  return members.get(memberId) || "Someone";
}

/**
 * Recent trip activity for the notification bell.
 * Excludes the viewer's own join event noise when possible.
 */
export async function listTripNotifications(
  db: TravisDb,
  tripId: string,
  options: {
    actorKey: string;
    viewerMemberId?: string | null;
    sinceDays?: number;
  },
): Promise<{ notifications: TripNotification[]; unreadCount: number; lastReadAt: string | null }> {
  const sinceDays = options.sinceDays ?? 30;
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
  const lastRead = await getNotificationsReadAt(tripId, options.actorKey);
  const lastReadAt = lastRead?.toISOString() ?? null;

  const members = await db
    .select({
      id: schema.tripMembers.id,
      displayName: schema.tripMembers.displayName,
      role: schema.tripMembers.role,
      createdAt: schema.tripMembers.createdAt,
    })
    .from(schema.tripMembers)
    .where(
      and(
        eq(schema.tripMembers.tripId, tripId),
        gte(schema.tripMembers.createdAt, since),
      ),
    )
    .orderBy(desc(schema.tripMembers.createdAt))
    .limit(FEED_LIMIT);

  const allMembers = await db
    .select({
      id: schema.tripMembers.id,
      displayName: schema.tripMembers.displayName,
    })
    .from(schema.tripMembers)
    .where(eq(schema.tripMembers.tripId, tripId));
  const nameById = new Map(allMembers.map((m) => [m.id, m.displayName]));

  const voteRows = await db
    .select({
      id: schema.votes.id,
      memberId: schema.votes.memberId,
      value: schema.votes.value,
      exploreItemId: schema.votes.exploreItemId,
      createdAt: schema.votes.createdAt,
      updatedAt: schema.votes.updatedAt,
    })
    .from(schema.votes)
    .where(and(eq(schema.votes.tripId, tripId), gte(schema.votes.updatedAt, since)))
    .orderBy(desc(schema.votes.updatedAt))
    .limit(FEED_LIMIT);

  const exploreIds = [...new Set(voteRows.map((v) => v.exploreItemId))];
  const exploreTitles = new Map<string, string>();
  const exploreTargets = new Map<string, string | null>();
  if (exploreIds.length) {
    const items = await db
      .select({
        id: schema.exploreItems.id,
        title: schema.exploreItems.title,
        category: schema.exploreItems.category,
        provider: schema.exploreItems.provider,
      })
      .from(schema.exploreItems)
      .where(
        and(
          eq(schema.exploreItems.tripId, tripId),
          inArray(schema.exploreItems.id, exploreIds),
        ),
      );
    for (const item of items) {
      exploreTitles.set(item.id, item.title);
      exploreTargets.set(item.id, itemForExploreRow(item));
    }
  }

  const ledgerRows = await db
    .select({
      id: schema.ledgerEntries.id,
      entryType: schema.ledgerEntries.entryType,
      payerMemberId: schema.ledgerEntries.payerMemberId,
      amountCents: schema.ledgerEntries.amountCents,
      currency: schema.ledgerEntries.currency,
      note: schema.ledgerEntries.note,
      createdAt: schema.ledgerEntries.createdAt,
    })
    .from(schema.ledgerEntries)
    .where(
      and(
        eq(schema.ledgerEntries.tripId, tripId),
        gte(schema.ledgerEntries.createdAt, since),
        eq(schema.ledgerEntries.entryType, "group_expense"),
      ),
    )
    .orderBy(desc(schema.ledgerEntries.createdAt))
    .limit(FEED_LIMIT);

  const bookingRows = await db
    .select({
      id: schema.bookings.id,
      bookingType: schema.bookings.bookingType,
      status: schema.bookings.status,
      amountCents: schema.bookings.amountCents,
      currency: schema.bookings.currency,
      updatedAt: schema.bookings.updatedAt,
      userId: schema.bookings.userId,
      metadataJson: schema.bookings.metadataJson,
    })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.tripId, tripId),
        eq(schema.bookings.status, "confirmed"),
        gte(schema.bookings.updatedAt, since),
      ),
    )
    .orderBy(desc(schema.bookings.updatedAt))
    .limit(FEED_LIMIT);

  const notifications: TripNotification[] = [];

  for (const m of members) {
    if (options.viewerMemberId && m.id === options.viewerMemberId) continue;
    // Skip the original captain seed join if they are the only early row.
    if (m.role === "captain") continue;
    const at = m.createdAt.toISOString();
    notifications.push({
      id: `member:${m.id}`,
      kind: "member_joined",
      target: itemValue("member", m.id),
      title: `${m.displayName} joined`,
      body: "Joined the trip",
      at,
      actorName: m.displayName,
      unread: !lastRead || m.createdAt > lastRead,
    });
  }

  for (const v of voteRows) {
    const who = memberName(nameById, v.memberId);
    const item = exploreTitles.get(v.exploreItemId) || "a pick";
    const verb =
      v.value === "yes" ? "liked" : v.value === "maybe" ? "maybe on" : "passed on";
    const at = (v.updatedAt ?? v.createdAt).toISOString();
    const stamp = v.updatedAt ?? v.createdAt;
    notifications.push({
      id: `vote:${v.id}`,
      kind: "vote_cast",
      target: exploreTargets.get(v.exploreItemId) || v.exploreItemId,
      title: `${who} ${verb} ${item}`,
      body: item,
      at,
      actorName: who,
      unread: !lastRead || stamp > lastRead,
    });
  }

  for (const row of ledgerRows) {
    const who = memberName(nameById, row.payerMemberId);
    const amount = (row.amountCents / 100).toFixed(2);
    const label = row.note?.trim() || "Tab expense";
    notifications.push({
      id: `tab:${row.id}`,
      kind: "tab_expense",
      target: itemValue("expense", row.id),
      title: `${who} added ${label}`,
      body: `${row.currency} ${amount}`,
      at: row.createdAt.toISOString(),
      actorName: who,
      unread: !lastRead || row.createdAt > lastRead,
    });
  }

  for (const b of bookingRows) {
    const label = b.bookingType.replace(/_/g, " ");
    notifications.push({
      id: `booking:${b.id}`,
      kind: "booking_confirmed",
      target: itemForBooking(b),
      bookingType: b.bookingType,
      title: `Booking confirmed · ${label}`,
      body: `${b.currency} ${(b.amountCents / 100).toFixed(2)}`,
      at: b.updatedAt.toISOString(),
      actorName: null,
      unread: !lastRead || b.updatedAt > lastRead,
    });
  }

  notifications.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const trimmed = notifications.slice(0, FEED_LIMIT);
  const unreadCount = trimmed.filter((n) => n.unread).length;

  return { notifications: trimmed, unreadCount, lastReadAt };
}
