-- Travis Step 1 core schema
-- Better Auth identity + trip_id-first multiplayer tables.
-- Drizzle source: src/db/schema.ts
--
-- Server routes talk to Postgres via Drizzle (pooled DATABASE_URL).
-- RLS is enabled on every public table. Restrictive deny policies block
-- direct anon/authenticated PostgREST access until explicit policies are added.

-- Extensions live in the Supabase extensions schema.
CREATE SCHEMA IF NOT EXISTS extensions;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;--> statement-breakpoint
-- Move vector into extensions if it was previously installed elsewhere.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'vector' AND n.nspname <> 'extensions'
  ) THEN
    ALTER EXTENSION vector SET SCHEMA extensions;
  END IF;
END $$;--> statement-breakpoint
-- Supabase ships these roles; create inert stand-ins on plain Postgres.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;--> statement-breakpoint
CREATE TYPE "public"."agent_memory_scope" AS ENUM('trip', 'user', 'member');--> statement-breakpoint
CREATE TYPE "public"."booking_status" AS ENUM('none', 'pending', 'booked', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."explore_category" AS ENUM('flight', 'stay', 'activity', 'food');--> statement-breakpoint
CREATE TYPE "public"."support_case_status" AS ENUM('detected', 'evidence_collected', 'api_attempted', 'negotiating', 'awaiting_user_approval', 'resolved_recovered', 'escalated_human', 'closed');--> statement-breakpoint
CREATE TYPE "public"."tab_entry_kind" AS ENUM('expense', 'settlement', 'refund', 'fee', 'trip_pot_deposit');--> statement-breakpoint
CREATE TYPE "public"."trip_member_role" AS ENUM('captain', 'member', 'guest');--> statement-breakpoint
CREATE TYPE "public"."trip_status" AS ENUM('draft', 'planning', 'booking', 'active', 'archived');--> statement-breakpoint
CREATE TYPE "public"."vote_value" AS ENUM('yes', 'maybe', 'no');--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "agent_memories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid,
	"user_id" text,
	"member_id" uuid,
	"scope" "agent_memory_scope" NOT NULL,
	"key" text NOT NULL,
	"value_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"content_text" text,
	"embedding" extensions.vector(1536),
	"superseded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_memories_scope_refs" CHECK (("agent_memories"."scope" = 'trip' and "agent_memories"."trip_id" is not null) or ("agent_memories"."scope" = 'user' and "agent_memories"."user_id" is not null) or ("agent_memories"."scope" = 'member' and "agent_memories"."trip_id" is not null and "agent_memories"."member_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "agent_memories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "explore_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"category" "explore_category" NOT NULL,
	"provider" text,
	"external_id" text,
	"title" text NOT NULL,
	"price_minor" bigint,
	"currency" text,
	"cancellation_policy" jsonb,
	"location" jsonb,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by_member_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "explore_items_trip_id_id_key" UNIQUE("trip_id","id"),
	CONSTRAINT "explore_items_price_nonnegative" CHECK ("explore_items"."price_minor" is null or "explore_items"."price_minor" >= 0),
	CONSTRAINT "explore_items_currency_format" CHECK ("explore_items"."currency" is null or "explore_items"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "explore_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"day_index" integer DEFAULT 0 NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"title" text NOT NULL,
	"venue_name" text,
	"lat" double precision,
	"lng" double precision,
	"explore_item_id" uuid,
	"booking_status" "booking_status" DEFAULT 'none' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_items_day_index_nonnegative" CHECK ("plan_items"."day_index" >= 0),
	CONSTRAINT "plan_items_time_order" CHECK ("plan_items"."starts_at" is null or "plan_items"."ends_at" is null or "plan_items"."ends_at" >= "plan_items"."starts_at"),
	CONSTRAINT "plan_items_lat_range" CHECK ("plan_items"."lat" is null or "plan_items"."lat" between -90 and 90),
	CONSTRAINT "plan_items_lng_range" CHECK ("plan_items"."lng" is null or "plan_items"."lng" between -180 and 180)
);
--> statement-breakpoint
ALTER TABLE "plan_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "support_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"booking_ref" text,
	"provider" text,
	"category" text,
	"status" "support_case_status" DEFAULT 'detected' NOT NULL,
	"requested_minor" bigint,
	"recovered_minor" bigint,
	"currency" text,
	"case_email" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_cases_amounts_nonnegative" CHECK (("support_cases"."requested_minor" is null or "support_cases"."requested_minor" >= 0) and ("support_cases"."recovered_minor" is null or "support_cases"."recovered_minor" >= 0)),
	CONSTRAINT "support_cases_currency_format" CHECK ("support_cases"."currency" is null or "support_cases"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "support_cases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tab_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"payer_member_id" uuid,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"split_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"kind" "tab_entry_kind" DEFAULT 'expense' NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tab_entries_amount_nonnegative" CHECK ("tab_entries"."amount_minor" >= 0),
	CONSTRAINT "tab_entries_currency_format" CHECK ("tab_entries"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "tab_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trip_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"user_id" text,
	"guest_token_hash" text,
	"display_name" text NOT NULL,
	"avatar_url" text,
	"role" "trip_member_role" DEFAULT 'guest' NOT NULL,
	"party_size" integer DEFAULT 1 NOT NULL,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trip_members_trip_id_id_key" UNIQUE("trip_id","id"),
	CONSTRAINT "trip_members_party_size_range" CHECK ("trip_members"."party_size" between 1 and 50)
);
--> statement-breakpoint
ALTER TABLE "trip_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"destination" text,
	"start_date" date,
	"end_date" date,
	"currency" text DEFAULT 'USD' NOT NULL,
	"owner_user_id" text NOT NULL,
	"status" "trip_status" DEFAULT 'draft' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trips_slug_format" CHECK ("trips"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)?$'),
	CONSTRAINT "trips_currency_format" CHECK ("trips"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "trips_date_order" CHECK ("trips"."start_date" is null or "trips"."end_date" is null or "trips"."end_date" >= "trips"."start_date")
);
--> statement-breakpoint
ALTER TABLE "trips" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "votes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"explore_item_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"value" "vote_value" NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "votes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_member_id_trip_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."trip_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_memories" ADD CONSTRAINT "agent_memories_superseded_by_agent_memories_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."agent_memories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "explore_items" ADD CONSTRAINT "explore_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "explore_items" ADD CONSTRAINT "explore_items_created_by_member_id_trip_members_id_fk" FOREIGN KEY ("created_by_member_id") REFERENCES "public"."trip_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_items" ADD CONSTRAINT "plan_items_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_items" ADD CONSTRAINT "plan_items_explore_item_id_explore_items_id_fk" FOREIGN KEY ("explore_item_id") REFERENCES "public"."explore_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_entries" ADD CONSTRAINT "tab_entries_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tab_entries" ADD CONSTRAINT "tab_entries_payer_member_id_trip_members_id_fk" FOREIGN KEY ("payer_member_id") REFERENCES "public"."trip_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_members" ADD CONSTRAINT "trip_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_trip_explore_item_fk" FOREIGN KEY ("trip_id","explore_item_id") REFERENCES "public"."explore_items"("trip_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "votes" ADD CONSTRAINT "votes_trip_member_fk" FOREIGN KEY ("trip_id","member_id") REFERENCES "public"."trip_members"("trip_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "account_provider_account_uidx" ON "account" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "agent_memories_trip_scope_key_idx" ON "agent_memories" USING btree ("trip_id","scope","key");--> statement-breakpoint
CREATE INDEX "agent_memories_user_key_idx" ON "agent_memories" USING btree ("user_id","key");--> statement-breakpoint
CREATE INDEX "agent_memories_member_id_idx" ON "agent_memories" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "agent_memories_superseded_by_idx" ON "agent_memories" USING btree ("superseded_by");--> statement-breakpoint
CREATE INDEX "explore_items_trip_category_idx" ON "explore_items" USING btree ("trip_id","category","created_at");--> statement-breakpoint
CREATE INDEX "explore_items_trip_external_idx" ON "explore_items" USING btree ("trip_id","provider","external_id");--> statement-breakpoint
CREATE INDEX "explore_items_created_by_member_idx" ON "explore_items" USING btree ("created_by_member_id");--> statement-breakpoint
CREATE INDEX "plan_items_trip_day_idx" ON "plan_items" USING btree ("trip_id","day_index","starts_at");--> statement-breakpoint
CREATE INDEX "plan_items_trip_explore_idx" ON "plan_items" USING btree ("trip_id","explore_item_id");--> statement-breakpoint
CREATE INDEX "plan_items_explore_item_idx" ON "plan_items" USING btree ("explore_item_id");--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "support_cases_trip_status_idx" ON "support_cases" USING btree ("trip_id","status","created_at");--> statement-breakpoint
CREATE INDEX "support_cases_trip_booking_ref_idx" ON "support_cases" USING btree ("trip_id","booking_ref");--> statement-breakpoint
CREATE INDEX "support_cases_status_idx" ON "support_cases" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tab_entries_trip_created_idx" ON "tab_entries" USING btree ("trip_id","created_at");--> statement-breakpoint
CREATE INDEX "tab_entries_trip_kind_idx" ON "tab_entries" USING btree ("trip_id","kind");--> statement-breakpoint
CREATE INDEX "tab_entries_trip_payer_idx" ON "tab_entries" USING btree ("trip_id","payer_member_id");--> statement-breakpoint
CREATE INDEX "tab_entries_payer_member_idx" ON "tab_entries" USING btree ("payer_member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tab_entries_idempotency_uidx" ON "tab_entries" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "trip_members_trip_role_idx" ON "trip_members" USING btree ("trip_id","role");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_members_trip_user_uidx" ON "trip_members" USING btree ("trip_id","user_id") WHERE "trip_members"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "trip_members_user_id_idx" ON "trip_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_members_guest_token_hash_uidx" ON "trip_members" USING btree ("guest_token_hash") WHERE "trip_members"."guest_token_hash" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "trips_slug_uidx" ON "trips" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "trips_owner_user_id_idx" ON "trips" USING btree ("owner_user_id","created_at");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "votes_trip_item_idx" ON "votes" USING btree ("trip_id","explore_item_id");--> statement-breakpoint
CREATE INDEX "votes_trip_member_idx" ON "votes" USING btree ("trip_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "votes_item_member_uidx" ON "votes" USING btree ("explore_item_id","member_id");--> statement-breakpoint
CREATE POLICY "account_deny_client_access" ON "account" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "agent_memories_deny_client_access" ON "agent_memories" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "explore_items_deny_client_access" ON "explore_items" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "plan_items_deny_client_access" ON "plan_items" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "session_deny_client_access" ON "session" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "support_cases_deny_client_access" ON "support_cases" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "tab_entries_deny_client_access" ON "tab_entries" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "trip_members_deny_client_access" ON "trip_members" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "trips_deny_client_access" ON "trips" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "user_deny_client_access" ON "user" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "verification_deny_client_access" ON "verification" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "votes_deny_client_access" ON "votes" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
-- Keep updated_at current for writes made outside Drizzle.
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;--> statement-breakpoint
CREATE TRIGGER "user_set_updated_at" BEFORE UPDATE ON public."user" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "session_set_updated_at" BEFORE UPDATE ON public."session" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "account_set_updated_at" BEFORE UPDATE ON public."account" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "verification_set_updated_at" BEFORE UPDATE ON public."verification" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "trips_set_updated_at" BEFORE UPDATE ON public."trips" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "trip_members_set_updated_at" BEFORE UPDATE ON public."trip_members" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "explore_items_set_updated_at" BEFORE UPDATE ON public."explore_items" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "votes_set_updated_at" BEFORE UPDATE ON public."votes" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "plan_items_set_updated_at" BEFORE UPDATE ON public."plan_items" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "tab_entries_set_updated_at" BEFORE UPDATE ON public."tab_entries" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "agent_memories_set_updated_at" BEFORE UPDATE ON public."agent_memories" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
CREATE TRIGGER "support_cases_set_updated_at" BEFORE UPDATE ON public."support_cases" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
-- Remove default Supabase client grants from these tables.
REVOKE ALL ON TABLE public."user", public."session", public."account", public."verification", public."trips", public."trip_members", public."explore_items", public."votes", public."plan_items", public."tab_entries", public."agent_memories", public."support_cases" FROM anon, authenticated;
