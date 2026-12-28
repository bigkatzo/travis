/**
 * Travis core Postgres schema (Drizzle).
 * Mirrors supabase/migrations/0001_travis_core.sql.
 * trip_id-first indexes on every trip-scoped table.
 */
import { relations } from "drizzle-orm";
import {
  bigint,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const vector1536 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "extensions.vector(1536)";
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string): number[] {
    if (typeof value !== "string") return [];
    const trimmed = value.replace(/^\[/, "").replace(/\]$/, "");
    if (!trimmed) return [];
    return trimmed.split(",").map((part) => Number(part.trim()));
  },
});

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// ---------------------------------------------------------------------------
// Better Auth core tables
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
      mode: "date",
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
      mode: "date",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

// ---------------------------------------------------------------------------
// Travis multiplayer core
// ---------------------------------------------------------------------------

export const trips = pgTable(
  "trips",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    destination: text("destination"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    currency: text("currency").notNull().default("USD"),
    ownerUserId: text("owner_user_id").references(() => user.id, {
      onDelete: "restrict",
    }),
    status: text("status").notNull().default("draft"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("trips_slug_lower_uidx").on(t.slug),
    index("trips_owner_user_id_idx").on(t.ownerUserId),
    index("trips_status_idx").on(t.status),
  ],
);

export const tripMembers = pgTable(
  "trip_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    guestTokenHash: text("guest_token_hash"),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    role: text("role").notNull().default("guest"),
    partySize: integer("party_size").notNull().default(1),
    claimedAt: timestamp("claimed_at", { withTimezone: true, mode: "date" }),
    ...timestamps,
  },
  (t) => [
    index("trip_members_trip_id_idx").on(t.tripId),
    index("trip_members_trip_role_idx").on(t.tripId, t.role),
    index("trip_members_user_id_idx").on(t.userId),
    uniqueIndex("trip_members_trip_user_uidx").on(t.tripId, t.userId),
    index("trip_members_guest_token_hash_idx").on(t.guestTokenHash),
  ],
);

export const exploreItems = pgTable(
  "explore_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    provider: text("provider"),
    externalId: text("external_id"),
    title: text("title").notNull(),
    priceMinor: bigint("price_minor", { mode: "number" }),
    currency: text("currency"),
    cancellationPolicy: jsonb("cancellation_policy").$type<Record<string, unknown>>(),
    location: jsonb("location").$type<Record<string, unknown>>(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdByMemberId: uuid("created_by_member_id").references(() => tripMembers.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [
    index("explore_items_trip_id_idx").on(t.tripId),
    index("explore_items_trip_category_idx").on(t.tripId, t.category),
    index("explore_items_trip_created_idx").on(t.tripId, t.createdAt),
  ],
);

export const votes = pgTable(
  "votes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    exploreItemId: uuid("explore_item_id")
      .notNull()
      .references(() => exploreItems.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => tripMembers.id, { onDelete: "cascade" }),
    value: text("value").notNull(),
    note: text("note"),
    ...timestamps,
  },
  (t) => [
    index("votes_trip_id_idx").on(t.tripId),
    index("votes_trip_item_idx").on(t.tripId, t.exploreItemId),
    index("votes_trip_member_idx").on(t.tripId, t.memberId),
    uniqueIndex("votes_item_member_uidx").on(t.exploreItemId, t.memberId),
  ],
);

export const planItems = pgTable(
  "plan_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    dayIndex: integer("day_index").notNull().default(0),
    startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }),
    endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }),
    title: text("title").notNull(),
    venueName: text("venue_name"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    exploreItemId: uuid("explore_item_id").references(() => exploreItems.id, {
      onDelete: "set null",
    }),
    bookingStatus: text("booking_status").notNull().default("none"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    index("plan_items_trip_id_idx").on(t.tripId),
    index("plan_items_trip_day_idx").on(t.tripId, t.dayIndex, t.startsAt),
    index("plan_items_trip_explore_idx").on(t.tripId, t.exploreItemId),
  ],
);

export const tabEntries = pgTable(
  "tab_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    payerMemberId: uuid("payer_member_id").references(() => tripMembers.id, {
      onDelete: "set null",
    }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    splitJson: jsonb("split_json").$type<Record<string, unknown>>().notNull().default({}),
    kind: text("kind").notNull().default("expense"),
    idempotencyKey: text("idempotency_key").notNull(),
    ...timestamps,
  },
  (t) => [
    index("tab_entries_trip_id_idx").on(t.tripId),
    index("tab_entries_trip_created_idx").on(t.tripId, t.createdAt),
    index("tab_entries_trip_kind_idx").on(t.tripId, t.kind),
    uniqueIndex("tab_entries_idempotency_uidx").on(t.idempotencyKey),
  ],
);

export const agentMemories = pgTable(
  "agent_memories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id").references(() => trips.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    valueJson: jsonb("value_json").$type<Record<string, unknown>>().notNull().default({}),
    contentText: text("content_text"),
    embedding: vector1536("embedding"),
    supersededBy: uuid("superseded_by"),
    ...timestamps,
  },
  (t) => [
    index("agent_memories_trip_id_idx").on(t.tripId),
    index("agent_memories_trip_scope_idx").on(t.tripId, t.scope),
    index("agent_memories_user_id_idx").on(t.userId),
    index("agent_memories_scope_key_idx").on(t.scope, t.key),
  ],
);

export const supportCases = pgTable(
  "support_cases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    bookingRef: text("booking_ref"),
    provider: text("provider"),
    category: text("category"),
    status: text("status").notNull().default("detected"),
    requestedMinor: bigint("requested_minor", { mode: "number" }),
    recoveredMinor: bigint("recovered_minor", { mode: "number" }),
    currency: text("currency"),
    caseEmail: text("case_email"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [
    index("support_cases_trip_id_idx").on(t.tripId),
    index("support_cases_trip_status_idx").on(t.tripId, t.status),
    index("support_cases_status_idx").on(t.status),
  ],
);
