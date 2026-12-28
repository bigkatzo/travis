-- Multi-channel identity graph for WhatsApp zero-login → web/app account merge.
-- One canonical user_id maps to verified external handles (WhatsApp E.164, email, etc.).

DO $$ BEGIN
  CREATE TYPE "public"."identity_channel" AS ENUM(
    'whatsapp',
    'phone',
    'email',
    'telegram',
    'imessage',
    'apple',
    'google'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "identity_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "channel" "identity_channel" NOT NULL,
  "external_id" text NOT NULL,
  "verified_at" timestamp with time zone DEFAULT now() NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "identity_links"
    ADD CONSTRAINT "identity_links_user_id_user_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."user"("id")
    ON DELETE cascade ON UPDATE no action;
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "identity_links_channel_external_uidx"
  ON "identity_links" USING btree ("channel", "external_id");
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "identity_links_user_id_idx"
  ON "identity_links" USING btree ("user_id");
