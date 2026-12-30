/**
 * Provider-agnostic stay option used by ranking, Explore, and aggregators.
 * Nuitee and Travala both normalize into this shape.
 */

export type StayPaymentMethod = "card" | "crypto";

export type StayRefundableTag = "RFN" | "NRFN";

export type StayCancelPolicy = {
  refundableTag: StayRefundableTag;
  cancelTime: string | null;
  amount: number | null;
  currency: string | null;
  timezone: string | null;
};

export type StayPayableAtProperty = {
  amount: number;
  currency: string | null;
  items: Array<{
    amount: number;
    currency: string | null;
    description: string | null;
  }>;
};

export type StayRate = {
  offerId: string | null;
  name: string | null;
  boardName: string | null;
  boardType: string | null;
  totalAmount: number | null;
  currency: string | null;
  payableAtProperty?: StayPayableAtProperty | null;
  cancellationPolicies: StayCancelPolicy;
};

export type StayOption = {
  /** Provider details retained for matching, when the provider returns them. */
  description?: string;
  facilities?: string[];
  chain?: string;
  provider: "nuitee" | "travala";
  hotelId: string;
  offerId: string | null;
  name: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  starRating: number | null;
  rating: number | null;
  latitude: number | null;
  longitude: number | null;
  mainPhoto: string | null;
  rates: StayRate[];
  refundableDelta: number | null;
  currency: string | null;
  paymentMethods: StayPaymentMethod[];
  /** Mode A handoff / deep-link URL when Travis does not book in-app. */
  bookingUrl: string | null;
};
