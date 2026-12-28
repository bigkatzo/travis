-- P2: mark bookings that failed at the supplier after the Stripe hold was released.
ALTER TYPE "public"."payment_booking_status" ADD VALUE IF NOT EXISTS 'failed_released';
