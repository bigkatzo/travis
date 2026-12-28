/**
 * Provider-agnostic stay option shared by Nuitee, Travala, and aggregators.
 */
import type { NormalizedStayOption } from "@/lib/providers/nuitee";

export type StayPaymentMethod = "card" | "crypto";

export type StayProviderId = "nuitee" | "travala";

/** Normalized stay inventory row with provider tag and payment rails. */
export type StayOption = NormalizedStayOption & {
  provider: StayProviderId;
  paymentMethods: StayPaymentMethod[];
  /** Travala / affiliate handoff URL when Travis is not merchant of record. */
  bookingUrl?: string | null;
  deepLink?: string | null;
};

export type StaySearchQuery = {
  checkin: string;
  checkout: string;
  currency?: string;
  adults?: number;
  cityName?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  radius?: number;
  placeId?: string;
  limit?: number;
  guestNationality?: string;
};
