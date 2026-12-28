-- Add failed_released for provider booking failures that release the Stripe hold.
ALTER TYPE "public"."payment_booking_status" ADD VALUE IF NOT EXISTS 'failed_released';
