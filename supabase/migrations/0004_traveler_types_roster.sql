-- Additive traveler-type + WhatsApp phone attribution on trip_members.
-- Backward compatible: existing rows keep NULL traveler_type / phones;
-- app code falls back to trips.metadata.guestRoster / travelerMix.

DO $$ BEGIN
  CREATE TYPE "public"."traveler_type" AS ENUM('solo', 'shared', 'couple');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

ALTER TABLE "trip_members" ADD COLUMN IF NOT EXISTS "traveler_type" "traveler_type";
--> statement-breakpoint
ALTER TABLE "trip_members" ADD COLUMN IF NOT EXISTS "partner_member_id" uuid;
--> statement-breakpoint
ALTER TABLE "trip_members" ADD COLUMN IF NOT EXISTS "phone_number" text;
--> statement-breakpoint
ALTER TABLE "trip_members" ADD COLUMN IF NOT EXISTS "whatsapp_phone" text;
--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "trip_members"
    ADD CONSTRAINT "trip_members_partner_member_id_trip_members_id_fk"
    FOREIGN KEY ("partner_member_id") REFERENCES "public"."trip_members"("id")
    ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "trip_members_trip_whatsapp_phone_uidx"
  ON "trip_members" USING btree ("trip_id","whatsapp_phone")
  WHERE "trip_members"."whatsapp_phone" is not null;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "trip_members_phone_number_idx"
  ON "trip_members" USING btree ("phone_number");
