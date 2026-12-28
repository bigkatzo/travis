-- Travis Step 3 payments ledger
-- Stripe manual-capture bookings, cent-exact Tab ledger, webhook dedupe.
-- Drizzle source: src/db/schema.ts
--
-- Money columns are integer minor units (amount_cents). Never float.
-- RLS enabled + restrictive deny for anon/authenticated PostgREST access.

CREATE TYPE "public"."booking_provider" AS ENUM('duffel', 'nuitee', 'travala', 'direct');--> statement-breakpoint
CREATE TYPE "public"."booking_type" AS ENUM('flight', 'stay', 'experience', 'esim', 'car');--> statement-breakpoint
CREATE TYPE "public"."payment_booking_status" AS ENUM('pending_auth', 'authorized', 'confirmed', 'cancelled', 'failed', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_type" AS ENUM('booking_charge', 'group_expense', 'settlement', 'refund', 'fee', 'adjustment');--> statement-breakpoint
CREATE TYPE "public"."webhook_provider" AS ENUM('stripe', 'duffel', 'nuitee');--> statement-breakpoint
CREATE TYPE "public"."webhook_event_status" AS ENUM('received', 'processed', 'ignored', 'failed');--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"provider" "booking_provider" NOT NULL,
	"provider_order_id" text,
	"booking_type" "booking_type" NOT NULL,
	"status" "payment_booking_status" DEFAULT 'pending_auth' NOT NULL,
	"currency" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"refundable_until" timestamp with time zone,
	"cancellation_policy_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"stripe_payment_intent_id" text,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bookings_amount_cents_positive" CHECK ("bookings"."amount_cents" > 0),
	CONSTRAINT "bookings_currency_format" CHECK ("bookings"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "bookings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trip_id" uuid NOT NULL,
	"booking_id" uuid,
	"entry_type" "ledger_entry_type" NOT NULL,
	"payer_member_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"splits_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stripe_payment_intent_id" text,
	"stripe_refund_id" text,
	"note" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_entries_amount_cents_nonzero" CHECK ("ledger_entries"."amount_cents" <> 0),
	CONSTRAINT "ledger_entries_currency_format" CHECK ("ledger_entries"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "ledger_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" "webhook_provider" NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "webhook_event_status" DEFAULT 'received' NOT NULL,
	"error_message" text,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_payer_member_id_trip_members_id_fk" FOREIGN KEY ("payer_member_id") REFERENCES "public"."trip_members"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_trip_status_idx" ON "bookings" USING btree ("trip_id","status","created_at");--> statement-breakpoint
CREATE INDEX "bookings_trip_user_idx" ON "bookings" USING btree ("trip_id","user_id");--> statement-breakpoint
CREATE INDEX "bookings_user_id_idx" ON "bookings" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_stripe_payment_intent_uidx" ON "bookings" USING btree ("stripe_payment_intent_id") WHERE "bookings"."stripe_payment_intent_id" is not null;--> statement-breakpoint
CREATE INDEX "bookings_provider_order_idx" ON "bookings" USING btree ("provider","provider_order_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_trip_created_idx" ON "ledger_entries" USING btree ("trip_id","created_at");--> statement-breakpoint
CREATE INDEX "ledger_entries_trip_type_idx" ON "ledger_entries" USING btree ("trip_id","entry_type");--> statement-breakpoint
CREATE INDEX "ledger_entries_booking_id_idx" ON "ledger_entries" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_payer_member_idx" ON "ledger_entries" USING btree ("payer_member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_entries_idempotency_uidx" ON "ledger_entries" USING btree ("idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_event_id_uidx" ON "webhook_events" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "webhook_events_provider_type_idx" ON "webhook_events" USING btree ("provider","event_type");--> statement-breakpoint
CREATE INDEX "webhook_events_status_idx" ON "webhook_events" USING btree ("status","created_at");--> statement-breakpoint
CREATE POLICY "bookings_deny_client_access" ON "bookings" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "ledger_entries_deny_client_access" ON "ledger_entries" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE POLICY "webhook_events_deny_client_access" ON "webhook_events" AS RESTRICTIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);--> statement-breakpoint
CREATE TRIGGER "bookings_set_updated_at" BEFORE UPDATE ON public."bookings" FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();--> statement-breakpoint
REVOKE ALL ON TABLE public."bookings", public."ledger_entries", public."webhook_events" FROM anon, authenticated;
