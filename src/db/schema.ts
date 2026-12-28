/**
 * Travis core Postgres schema (Drizzle).
 * Mirrors supabase/migrations/0001_travis_core.sql.
 * Every trip-scoped table has trip_id-first indexes.
 * Money columns are integer minor units (cents) stored as bigint.
 */
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { anonRole, authenticatedRole } from "drizzle-orm/supabase";

type JsonObject = Record<string, unknown>;

const EMBEDDING_DIMENSIONS = 1536;

/** pgvector column living in the Supabase `extensions` schema. */
const vector1536 = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return `extensions.vector(${EMBEDDING_DIMENSIONS})`;
  },
  toDriver(value: number[]): string {
    if (value.length !== EMBEDDING_DIMENSIONS || !value.every(Number.isFinite)) {
      throw new Error(`embedding must contain ${EMBEDDING_DIMENSIONS} finite numbers`);
    }
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string): number[] {
    return JSON.parse(value) as number[];
  },
});

function timestamptz(name: string) {
  return timestamp(name, { withTimezone: true, mode: "date" });
}

function timestamps() {
  return {
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at")
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  };
}

function jsonObject(name: string) {
  return jsonb(name).$type<JsonObject>();
}

function minorUnits(name: string) {
  return bigint(name, { mode: "number" });
}

/**
 * Deny all direct PostgREST access from the Supabase client roles.
 * Server routes use the Drizzle connection, which owns these tables.
 * Replace this policy when a table should be readable from the browser.
 */
function denyClientAccess(table: string) {
  return pgPolicy(`${table}_deny_client_access`, {
    as: "restrictive",
    for: "all",
    to: [anonRole, authenticatedRole],
    using: sql`false`,
    withCheck: sql`false`,
  });
}

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const tripStatus = pgEnum("trip_status", [
  "draft",
  "planning",
  "booking",
  "active",
  "archived",
]);

export const tripMemberRole = pgEnum("trip_member_role", ["captain", "member", "guest"]);

export const exploreCategory = pgEnum("explore_category", [
  "flight",
  "stay",
  "activity",
  "food",
]);

export const voteValue = pgEnum("vote_value", ["yes", "maybe", "no"]);

export const bookingStatus = pgEnum("booking_status", [
  "none",
  "pending",
  "booked",
  "cancelled",
]);

export const tabEntryKind = pgEnum("tab_entry_kind", [
  "expense",
  "settlement",
  "refund",
  "fee",
  "trip_pot_deposit",
]);

export const agentMemoryScope = pgEnum("agent_memory_scope", ["trip", "user", "member"]);

export const supportCaseStatus = pgEnum("support_case_status", [
  "detected",
  "evidence_collected",
  "api_attempted",
  "negotiating",
  "awaiting_user_approval",
  "resolved_recovered",
  "escalated_human",
  "closed",
]);

// ---------------------------------------------------------------------------
// Better Auth core tables
// ---------------------------------------------------------------------------

export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    ...timestamps(),
  },
  () => [denyClientAccess("user")],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamptz("expires_at").notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps(),
  },
  (t) => [index("session_user_id_idx").on(t.userId), denyClientAccess("session")],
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
    accessTokenExpiresAt: timestamptz("access_token_expires_at"),
    refreshTokenExpiresAt: timestamptz("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    ...timestamps(),
  },
  (t) => [
    index("account_user_id_idx").on(t.userId),
    uniqueIndex("account_provider_account_uidx").on(t.providerId, t.accountId),
    denyClientAccess("account"),
  ],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    ...timestamps(),
  },
  (t) => [
    index("verification_identifier_idx").on(t.identifier),
    denyClientAccess("verification"),
  ],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}));

// ---------------------------------------------------------------------------
// Travis multiplayer core
// ---------------------------------------------------------------------------

export const trips = pgTable(
  "trips",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Public join code used in /t/<hash>, e.g. mad-9k4x7p2q. */
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    destination: text("destination"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    currency: text("currency").notNull().default("USD"),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    status: tripStatus("status").notNull().default("draft"),
    metadata: jsonObject("metadata").notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("trips_slug_uidx").on(t.slug),
    index("trips_owner_user_id_idx").on(t.ownerUserId, t.createdAt),
    check("trips_slug_format", sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)?$'`),
    check("trips_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check(
      "trips_date_order",
      sql`${t.startDate} is null or ${t.endDate} is null or ${t.endDate} >= ${t.startDate}`,
    ),
    denyClientAccess("trips"),
  ],
);

function tripRef() {
  return uuid("trip_id")
    .notNull()
    .references(() => trips.id, { onDelete: "cascade" });
}

export const tripMembers = pgTable(
  "trip_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    /** Null while the traveler is a zero-wall guest. */
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    guestTokenHash: text("guest_token_hash"),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    role: tripMemberRole("role").notNull().default("guest"),
    partySize: integer("party_size").notNull().default(1),
    claimedAt: timestamptz("claimed_at"),
    ...timestamps(),
  },
  (t) => [
    unique("trip_members_trip_id_id_key").on(t.tripId, t.id),
    index("trip_members_trip_role_idx").on(t.tripId, t.role),
    uniqueIndex("trip_members_trip_user_uidx")
      .on(t.tripId, t.userId)
      .where(sql`${t.userId} is not null`),
    index("trip_members_user_id_idx").on(t.userId),
    uniqueIndex("trip_members_guest_token_hash_uidx")
      .on(t.guestTokenHash)
      .where(sql`${t.guestTokenHash} is not null`),
    check("trip_members_party_size_range", sql`${t.partySize} between 1 and 50`),
    denyClientAccess("trip_members"),
  ],
);

export const exploreItems = pgTable(
  "explore_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    category: exploreCategory("category").notNull(),
    provider: text("provider"),
    externalId: text("external_id"),
    title: text("title").notNull(),
    priceMinor: minorUnits("price_minor"),
    currency: text("currency"),
    cancellationPolicy: jsonObject("cancellation_policy"),
    location: jsonObject("location"),
    metadata: jsonObject("metadata").notNull().default({}),
    createdByMemberId: uuid("created_by_member_id").references(() => tripMembers.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (t) => [
    unique("explore_items_trip_id_id_key").on(t.tripId, t.id),
    index("explore_items_trip_category_idx").on(t.tripId, t.category, t.createdAt),
    index("explore_items_trip_external_idx").on(t.tripId, t.provider, t.externalId),
    index("explore_items_created_by_member_idx").on(t.createdByMemberId),
    check(
      "explore_items_price_nonnegative",
      sql`${t.priceMinor} is null or ${t.priceMinor} >= 0`,
    ),
    check(
      "explore_items_currency_format",
      sql`${t.currency} is null or ${t.currency} ~ '^[A-Z]{3}$'`,
    ),
    denyClientAccess("explore_items"),
  ],
);

export const votes = pgTable(
  "votes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    exploreItemId: uuid("explore_item_id").notNull(),
    memberId: uuid("member_id").notNull(),
    value: voteValue("value").notNull(),
    note: text("note"),
    ...timestamps(),
  },
  (t) => [
    // Composite keys keep the item and the voter inside the same trip.
    foreignKey({
      name: "votes_trip_explore_item_fk",
      columns: [t.tripId, t.exploreItemId],
      foreignColumns: [exploreItems.tripId, exploreItems.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "votes_trip_member_fk",
      columns: [t.tripId, t.memberId],
      foreignColumns: [tripMembers.tripId, tripMembers.id],
    }).onDelete("cascade"),
    index("votes_trip_item_idx").on(t.tripId, t.exploreItemId),
    index("votes_trip_member_idx").on(t.tripId, t.memberId),
    uniqueIndex("votes_item_member_uidx").on(t.exploreItemId, t.memberId),
    denyClientAccess("votes"),
  ],
);

export const planItems = pgTable(
  "plan_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    dayIndex: integer("day_index").notNull().default(0),
    startsAt: timestamptz("starts_at"),
    endsAt: timestamptz("ends_at"),
    title: text("title").notNull(),
    venueName: text("venue_name"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    exploreItemId: uuid("explore_item_id").references(() => exploreItems.id, {
      onDelete: "set null",
    }),
    bookingStatus: bookingStatus("booking_status").notNull().default("none"),
    metadata: jsonObject("metadata").notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    index("plan_items_trip_day_idx").on(t.tripId, t.dayIndex, t.startsAt),
    index("plan_items_trip_explore_idx").on(t.tripId, t.exploreItemId),
    index("plan_items_explore_item_idx").on(t.exploreItemId),
    check("plan_items_day_index_nonnegative", sql`${t.dayIndex} >= 0`),
    check(
      "plan_items_time_order",
      sql`${t.startsAt} is null or ${t.endsAt} is null or ${t.endsAt} >= ${t.startsAt}`,
    ),
    check("plan_items_lat_range", sql`${t.lat} is null or ${t.lat} between -90 and 90`),
    check("plan_items_lng_range", sql`${t.lng} is null or ${t.lng} between -180 and 180`),
    denyClientAccess("plan_items"),
  ],
);

export const tabEntries = pgTable(
  "tab_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    payerMemberId: uuid("payer_member_id").references(() => tripMembers.id, {
      onDelete: "set null",
    }),
    amountMinor: minorUnits("amount_minor").notNull(),
    currency: text("currency").notNull(),
    splitJson: jsonb("split_json").$type<unknown>().notNull().default({}),
    kind: tabEntryKind("kind").notNull().default("expense"),
    idempotencyKey: text("idempotency_key").notNull(),
    ...timestamps(),
  },
  (t) => [
    index("tab_entries_trip_created_idx").on(t.tripId, t.createdAt),
    index("tab_entries_trip_kind_idx").on(t.tripId, t.kind),
    index("tab_entries_trip_payer_idx").on(t.tripId, t.payerMemberId),
    index("tab_entries_payer_member_idx").on(t.payerMemberId),
    uniqueIndex("tab_entries_idempotency_uidx").on(t.idempotencyKey),
    check("tab_entries_amount_nonnegative", sql`${t.amountMinor} >= 0`),
    check("tab_entries_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    denyClientAccess("tab_entries"),
  ],
);

export const agentMemories = pgTable(
  "agent_memories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: uuid("trip_id").references(() => trips.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    /** Identifies the traveler for member-scoped memories, including guests. */
    memberId: uuid("member_id").references(() => tripMembers.id, { onDelete: "cascade" }),
    scope: agentMemoryScope("scope").notNull(),
    key: text("key").notNull(),
    valueJson: jsonb("value_json").$type<unknown>().notNull().default({}),
    contentText: text("content_text"),
    embedding: vector1536("embedding"),
    // Cascade so removing a replacement never revives the memory it replaced.
    supersededBy: uuid("superseded_by").references((): AnyPgColumn => agentMemories.id, {
      onDelete: "cascade",
    }),
    ...timestamps(),
  },
  (t) => [
    index("agent_memories_trip_scope_key_idx").on(t.tripId, t.scope, t.key),
    index("agent_memories_user_key_idx").on(t.userId, t.key),
    index("agent_memories_member_id_idx").on(t.memberId),
    index("agent_memories_superseded_by_idx").on(t.supersededBy),
    check(
      "agent_memories_scope_refs",
      sql`(${t.scope} = 'trip' and ${t.tripId} is not null) or (${t.scope} = 'user' and ${t.userId} is not null) or (${t.scope} = 'member' and ${t.tripId} is not null and ${t.memberId} is not null)`,
    ),
    denyClientAccess("agent_memories"),
  ],
);

export const supportCases = pgTable(
  "support_cases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    bookingRef: text("booking_ref"),
    provider: text("provider"),
    category: text("category"),
    status: supportCaseStatus("status").notNull().default("detected"),
    requestedMinor: minorUnits("requested_minor"),
    recoveredMinor: minorUnits("recovered_minor"),
    currency: text("currency"),
    caseEmail: text("case_email"),
    metadata: jsonObject("metadata").notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    index("support_cases_trip_status_idx").on(t.tripId, t.status, t.createdAt),
    index("support_cases_trip_booking_ref_idx").on(t.tripId, t.bookingRef),
    index("support_cases_status_idx").on(t.status),
    check(
      "support_cases_amounts_nonnegative",
      sql`(${t.requestedMinor} is null or ${t.requestedMinor} >= 0) and (${t.recoveredMinor} is null or ${t.recoveredMinor} >= 0)`,
    ),
    check(
      "support_cases_currency_format",
      sql`${t.currency} is null or ${t.currency} ~ '^[A-Z]{3}$'`,
    ),
    denyClientAccess("support_cases"),
  ],
);
