/**
 * Travis core Postgres schema (Drizzle).
 * Mirrors supabase/migrations/0001_travis_core.sql
 * and 0002_travis_payments_ledger.sql.
 * Every trip-scoped table has trip_id-first indexes.
 * Money columns are integer minor units (cents): bigint amount_minor on
 * Step 1 tables, integer amount_cents on Step 3 bookings/ledger.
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

/** solo = private room; shared = open to splitting; couple = 2 people / 1 Tab unit / 1 private room. */
export const travelerTypeEnum = pgEnum("traveler_type", [
  "solo",
  "shared",
  "couple",
]);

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

/** Supplier that fulfilled (or will fulfill) a paid booking. */
export const bookingProvider = pgEnum("booking_provider", [
  "duffel",
  "nuitee",
  "travala",
  "direct",
]);

export const bookingType = pgEnum("booking_type", [
  "flight",
  "stay",
  "experience",
  "esim",
  "car",
]);

/** Lifecycle of a Stripe manual-capture booking authorization. */
export const paymentBookingStatus = pgEnum("payment_booking_status", [
  "pending_auth",
  "authorized",
  "confirmed",
  "cancelled",
  "failed",
  /** Provider book failed; Stripe hold was cancelled so the card is free. */
  "failed_released",
  "refunded",
]);

export const ledgerEntryType = pgEnum("ledger_entry_type", [
  "booking_charge",
  "group_expense",
  "settlement",
  "refund",
  "fee",
  "adjustment",
]);

export const webhookProvider = pgEnum("webhook_provider", [
  "stripe",
  "duffel",
  "nuitee",
  "whatsapp",
]);

/** External chat platforms that can bind to a canonical trip. */
export const channelPlatform = pgEnum("channel_platform", [
  "whatsapp",
  "telegram",
  "imessage",
]);

export const webhookEventStatus = pgEnum("webhook_event_status", [
  "received",
  "processed",
  "ignored",
  "failed",
]);

/** Cent-exact split line stored on ledger_entries.splits_json. */
export type LedgerSplitJson = {
  memberId: string;
  amountCents: number;
};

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

/**
 * Multi-channel identity graph: one canonical user_id mapped to verified
 * external handles (WhatsApp E.164, email, Telegram, etc.). Enables WhatsApp
 * zero-login trips to merge cleanly when the same phone later signs into web/app.
 */
export const identityChannel = pgEnum("identity_channel", [
  "whatsapp",
  "phone",
  "email",
  "telegram",
  "imessage",
  "apple",
  "google",
]);

export const identityLinks = pgTable(
  "identity_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    channel: identityChannel("channel").notNull(),
    /** Channel-native external id (E.164 digits for WhatsApp / phone). */
    externalId: text("external_id").notNull(),
    verifiedAt: timestamptz("verified_at").notNull().defaultNow(),
    metadata: jsonObject("metadata").notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("identity_links_channel_external_uidx").on(
      t.channel,
      t.externalId,
    ),
    index("identity_links_user_id_idx").on(t.userId),
    denyClientAccess("identity_links"),
  ],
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
    /**
     * Traveler type for room + Tab math. Nullable for backward compatibility
     * before migration 0004; fall back to metadata.guestRoster when null.
     */
    travelerType: travelerTypeEnum("traveler_type"),
    /** Partner seat for couples (same trip). */
    partnerMemberId: uuid("partner_member_id"),
    /**
     * E.164 phone for WhatsApp identity. WhatsApp messages attribute room
     * preference, dietary, budget notes, friend recs, and votes to this number.
     */
    phoneNumber: text("phone_number"),
    /** WhatsApp-normalized phone (usually same as phoneNumber). */
    whatsappPhone: text("whatsapp_phone"),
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
    uniqueIndex("trip_members_trip_whatsapp_phone_uidx")
      .on(t.tripId, t.whatsappPhone)
      .where(sql`${t.whatsappPhone} is not null`),
    index("trip_members_phone_number_idx").on(t.phoneNumber),
    check("trip_members_party_size_range", sql`${t.partySize} between 1 and 50`),
    denyClientAccess("trip_members"),
  ],
);

/**
 * Maps an external chat thread (WhatsApp group / 1:1, Telegram, iMessage)
 * onto a canonical trip. Unique on (platform, external_chat_id).
 * See docs/architecture-schema.md § Channel bindings.
 */
export const channelBindings = pgTable(
  "channel_bindings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    platform: channelPlatform("platform").notNull(),
    /** Provider thread / chat id (WhatsApp group id or wa_id for 1:1). */
    externalChatId: text("external_chat_id").notNull(),
    tripId: tripRef(),
    /** Denormalized public slug for fast /t link drops without a join. */
    tripSlug: text("trip_slug").notNull(),
    boundByMemberId: uuid("bound_by_member_id").references(() => tripMembers.id, {
      onDelete: "set null",
    }),
    /** True when external_chat_id is a WhatsApp / Telegram group. */
    isGroup: boolean("is_group").notNull().default(false),
    metadata: jsonObject("metadata").notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("channel_bindings_platform_external_uidx").on(
      t.platform,
      t.externalChatId,
    ),
    index("channel_bindings_trip_id_idx").on(t.tripId),
    denyClientAccess("channel_bindings"),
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

// ---------------------------------------------------------------------------
// Step 3: Stripe bookings, cent-exact Tab ledger, webhook dedupe
// ---------------------------------------------------------------------------

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    provider: bookingProvider("provider").notNull(),
    providerOrderId: text("provider_order_id"),
    bookingType: bookingType("booking_type").notNull(),
    status: paymentBookingStatus("status").notNull().default("pending_auth"),
    currency: text("currency").notNull(),
    /** Integer minor units (cents). Never floating-point money. */
    amountCents: integer("amount_cents").notNull(),
    refundableUntil: timestamptz("refundable_until"),
    cancellationPolicyJson: jsonb("cancellation_policy_json")
      .$type<JsonObject>()
      .notNull()
      .default({}),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    metadataJson: jsonb("metadata_json").$type<JsonObject>().notNull().default({}),
    ...timestamps(),
  },
  (t) => [
    index("bookings_trip_status_idx").on(t.tripId, t.status, t.createdAt),
    index("bookings_trip_user_idx").on(t.tripId, t.userId),
    index("bookings_user_id_idx").on(t.userId),
    uniqueIndex("bookings_stripe_payment_intent_uidx")
      .on(t.stripePaymentIntentId)
      .where(sql`${t.stripePaymentIntentId} is not null`),
    index("bookings_provider_order_idx").on(t.provider, t.providerOrderId),
    check("bookings_amount_cents_positive", sql`${t.amountCents} > 0`),
    check("bookings_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    denyClientAccess("bookings"),
  ],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tripId: tripRef(),
    bookingId: uuid("booking_id").references(() => bookings.id, {
      onDelete: "set null",
    }),
    entryType: ledgerEntryType("entry_type").notNull(),
    payerMemberId: uuid("payer_member_id")
      .notNull()
      .references(() => tripMembers.id, { onDelete: "restrict" }),
    currency: text("currency").notNull(),
    /** Integer minor units (cents). Always exact; never float. */
    amountCents: integer("amount_cents").notNull(),
    splitsJson: jsonb("splits_json").$type<LedgerSplitJson[]>().notNull().default([]),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    stripeRefundId: text("stripe_refund_id"),
    note: text("note"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("ledger_entries_trip_created_idx").on(t.tripId, t.createdAt),
    index("ledger_entries_trip_type_idx").on(t.tripId, t.entryType),
    index("ledger_entries_booking_id_idx").on(t.bookingId),
    index("ledger_entries_payer_member_idx").on(t.payerMemberId),
    uniqueIndex("ledger_entries_idempotency_uidx").on(t.idempotencyKey),
    check("ledger_entries_amount_cents_nonzero", sql`${t.amountCents} <> 0`),
    check("ledger_entries_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    denyClientAccess("ledger_entries"),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    provider: webhookProvider("provider").notNull(),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    payloadJson: jsonb("payload_json").$type<JsonObject>().notNull().default({}),
    status: webhookEventStatus("status").notNull().default("received"),
    errorMessage: text("error_message"),
    processedAt: timestamptz("processed_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("webhook_events_event_id_uidx").on(t.eventId),
    index("webhook_events_provider_type_idx").on(t.provider, t.eventType),
    index("webhook_events_status_idx").on(t.status, t.createdAt),
    denyClientAccess("webhook_events"),
  ],
);

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  trip: one(trips, { fields: [bookings.tripId], references: [trips.id] }),
  user: one(user, { fields: [bookings.userId], references: [user.id] }),
  ledgerEntries: many(ledgerEntries),
}));

export const ledgerEntriesRelations = relations(ledgerEntries, ({ one }) => ({
  trip: one(trips, { fields: [ledgerEntries.tripId], references: [trips.id] }),
  booking: one(bookings, {
    fields: [ledgerEntries.bookingId],
    references: [bookings.id],
  }),
  payer: one(tripMembers, {
    fields: [ledgerEntries.payerMemberId],
    references: [tripMembers.id],
  }),
}));
