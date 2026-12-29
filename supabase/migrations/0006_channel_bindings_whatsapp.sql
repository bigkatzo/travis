-- WhatsApp / chat channel bindings + webhook provider enum extension.
-- Maps external chat threads onto canonical trips (architecture-schema §2).

DO $$ BEGIN
  CREATE TYPE "public"."channel_platform" AS ENUM(
    'whatsapp',
    'telegram',
    'imessage'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

-- Extend webhook_provider for WhatsApp Cloud API webhook dedupe (optional).
ALTER TYPE "public"."webhook_provider" ADD VALUE IF NOT EXISTS 'whatsapp';
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "channel_bindings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "platform" "channel_platform" NOT NULL,
  "external_chat_id" text NOT NULL,
  "trip_id" uuid NOT NULL,
  "trip_slug" text NOT NULL,
  "bound_by_member_id" uuid,
  "is_group" boolean DEFAULT false NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "channel_bindings"
    ADD CONSTRAINT "channel_bindings_trip_id_trips_id_fk"
    FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id")
    ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "channel_bindings"
    ADD CONSTRAINT "channel_bindings_bound_by_member_id_trip_members_id_fk"
    FOREIGN KEY ("bound_by_member_id") REFERENCES "public"."trip_members"("id")
    ON DELETE set null ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "channel_bindings_platform_external_uidx"
  ON "channel_bindings" USING btree ("platform", "external_chat_id");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "channel_bindings_trip_id_idx"
  ON "channel_bindings" USING btree ("trip_id");
