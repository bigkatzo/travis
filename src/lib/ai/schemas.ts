/**
 * TripQueryPlan + TripQueryPlanPatch Zod schemas.
 * Canonical shapes from docs/PROVIDER_PLAYBOOK.md §4.2 / §4.7.
 */

import { z } from "zod";
import type { TripDateState } from "@/lib/brain/dates";

export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Iata = z.string().regex(/^[A-Z]{3}$/);
export const CurrencyCode = z.string().regex(/^[A-Z]{3}$/);

export const ResolvedPlaceSchema = z.object({
  raw: z.string(),
  label: z.string(),
  countryCode: z.string().length(2).nullable(),
  duffel: z
    .object({
      iataCode: Iata,
      type: z.enum(["city", "airport"]),
      airportCodes: z.array(Iata),
      /** Set when the place itself has no airport and a nearby commercial airport is used. */
      nearby: z
        .object({
          airportName: z.string(),
          cityName: z.string(),
          countryCode: z.string(),
          distanceKm: z.number(),
          alternatives: z.array(Iata).default([]),
        })
        .optional(),
    })
    .nullable(),
  nuitee: z
    .object({
      placeId: z.string(),
      latitude: z.number().nullable(),
      longitude: z.number().nullable(),
    })
    .nullable(),
  confidence: z.number().min(0).max(1),
  alternatives: z
    .array(
      z.object({
        label: z.string(),
        countryCode: z.string().nullable(),
      }),
    )
    .default([]),
});
export type ResolvedPlace = z.infer<typeof ResolvedPlaceSchema>;

export const DatePairSchema = z.object({
  id: z.string(),
  depart: IsoDate,
  return: IsoDate,
  offsetDays: z.number().int(),
  nights: z.number().int().positive(),
  isAnchor: z.boolean(),
});
export type DatePair = z.infer<typeof DatePairSchema>;

export const RoomOccupancySchema = z.object({
  adults: z.number().int().min(1).max(6),
  children: z.array(z.number().int().min(0).max(17)).default([]),
  label: z.enum(["couple", "solo", "family", "shared"]).optional(),
});
export type RoomOccupancy = z.infer<typeof RoomOccupancySchema>;

export const BoundingBoxSchema = z.object({
  north: z.number(),
  south: z.number(),
  east: z.number(),
  west: z.number(),
});

export const StaysPlanSchema = z.object({
  neighborhoods: z.array(z.string()).default([]),
  anchors: z
    .array(
      z.object({
        label: z.string(),
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .default([]),
  boundingBox: BoundingBoxSchema.nullable().default(null),
  radiusMeters: z.number().int().min(1000).default(5000),
  minStars: z.number().min(0).max(5).nullable().default(null),
  minGuestRating: z.number().min(0).max(10).nullable().default(null),
  refundablePreference: z.enum(["required", "prefer", "any"]).default("prefer"),
  boardPreference: z.enum(["RO", "BI", "HB", "FB", "AI"]).nullable().default(null),
});

export const FlightsPlanSchema = z.object({
  cabinClass: z
    .enum(["economy", "premium_economy", "business", "first"])
    .default("economy"),
  maxConnections: z.number().int().min(0).max(2).nullable().default(null),
  checkedBagRequired: z.boolean().default(false),
  refundablePreference: z.enum(["required", "prefer", "any"]).default("any"),
});

export const LockedItineraryAnchorSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  date: IsoDate.optional(),
  time: z.string().optional(),
  location: z.string().optional(),
  locked: z.literal(true).default(true),
  notes: z.string().optional(),
});

export const WishListPlanItemSchema = z.object({
  id: z.string().optional(),
  title: z.string().min(1),
  notes: z.string().optional(),
  status: z.enum(["open", "kept", "changed", "dropped"]).default("open"),
});

export const ActivitiesPlanSchema = z.object({
  interests: z.array(z.string()).default([]),
  /** Bring-your-own friend picks; never blocked if off-engine. */
  userRecommendations: z.array(z.string()).default([]),
  /** Untouchable itinerary anchors; planner schedules around these. */
  lockedAnchors: z.array(LockedItineraryAnchorSchema).default([]),
  /** User-mentioned ideas kept on the agenda. */
  wishList: z.array(WishListPlanItemSchema).default([]),
  enabled: z.boolean().default(true),
});

export const BudgetPlanSchema = z.object({
  ceiling: z.number().positive().nullable().default(null),
  scope: z.enum(["per_person", "group"]).default("per_person"),
  includes: z
    .array(z.enum(["flights", "stays", "activities"]))
    .default(["flights", "stays"]),
});

export const TripQueryPlanSchema = z.object({
  version: z.literal(1),
  tripId: z.string(),
  revision: z.number().int().nonnegative(),
  locale: z.string().default("en"),
  currency: CurrencyCode.default("USD"),
  origin: ResolvedPlaceSchema,
  origins: z.array(z.string()).optional().catch(undefined),
  destination: ResolvedPlaceSchema,
  dates: z.object({
    anchorDepart: IsoDate,
    anchorReturn: IsoDate,
    flexibilityDays: z.number().int().min(0).max(3).default(0),
    allowShorterOrLongerStay: z.boolean().default(false),
    matrix: z.array(DatePairSchema).min(1).max(5),
    system: z.custom<TripDateState>((v) => Boolean(v && typeof v === "object" && (v as TripDateState).version === 1)).optional(),
  }),
  party: z.object({
    travelers: z.number().int().min(1).max(30),
    adults: z.number().int().min(1),
    childrenAges: z.array(z.number().int().min(0).max(17)).default([]),
    couples: z.number().int().min(0).default(0),
    solos: z.number().int().min(0).default(0),
    /** Travelers open to sharing a room (paired into doubles). */
    shared: z.number().int().min(0).default(0),
    rooms: z.array(RoomOccupancySchema).min(1),
  }),
  stays: StaysPlanSchema,
  flights: FlightsPlanSchema,
  activities: ActivitiesPlanSchema,
  budget: BudgetPlanSchema,
  vibe: z.array(z.string()).default([]),
  providers: z
    .object({
      flights: z
        .array(z.enum(["duffel", "travala", "nuitee_flights"]))
        .default(["duffel"]),
      stays: z.array(z.enum(["nuitee", "travala"])).default(["nuitee"]),
      activities: z
        .array(z.enum(["nuitee_experiences", "travala"]))
        .default(["nuitee_experiences"]),
    })
    .default({
      flights: ["duffel"],
      stays: ["nuitee"],
      activities: ["nuitee_experiences"],
    }),
});
export type TripQueryPlan = z.infer<typeof TripQueryPlanSchema>;

/** LLM-facing draft: raw place names, no provider resolution yet. */
export const TripQueryDraftSchema = z.object({
  originRaw: z.string().min(1),
  destinationRaw: z.string().min(1),
  originCountryHint: z.string().length(2).optional(),
  destinationCountryHint: z.string().length(2).optional(),
  anchorDepart: IsoDate,
  anchorReturn: IsoDate,
  flexibilityDays: z.number().int().min(0).max(3).default(0),
  allowShorterOrLongerStay: z.boolean().default(false),
  travelers: z.number().int().min(1).max(30).default(2),
  adults: z.number().int().min(1).optional(),
  childrenAges: z.array(z.number().int().min(0).max(17)).default([]),
  couples: z.number().int().min(0).default(0),
  solos: z.number().int().min(0).default(0),
  /** Travelers open to sharing a room (paired into doubles). */
  shared: z.number().int().min(0).default(0),
  solosShareRooms: z.boolean().default(false),
  currency: CurrencyCode.default("USD"),
  locale: z.string().default("en"),
  neighborhoods: z.array(z.string()).default([]),
  vibe: z.array(z.string()).default([]),
  userRecommendations: z.array(z.string()).default([]),
  lockedAnchors: z.array(LockedItineraryAnchorSchema).default([]),
  wishList: z.array(WishListPlanItemSchema).default([]),
  cabinClass: z
    .enum(["economy", "premium_economy", "business", "first"])
    .default("economy"),
  refundablePreference: z.enum(["required", "prefer", "any"]).default("prefer"),
  budgetCeiling: z.number().positive().nullable().default(null),
  budgetScope: z.enum(["per_person", "group"]).default("per_person"),
  clarifyingQuestion: z.string().nullable().default(null),
});
export type TripQueryDraft = z.infer<typeof TripQueryDraftSchema>;

export const TripQueryPlanPatchSchema = z.object({
  baseRevision: z.number().int().nonnegative(),
  changes: z.object({
    origin: z.string().optional(),
    destination: z.string().optional(),
    dates: z
      .object({
        anchorDepart: IsoDate.optional(),
        anchorReturn: IsoDate.optional(),
        flexibilityDays: z.number().int().min(0).max(3).optional(),
        allowShorterOrLongerStay: z.boolean().optional(),
      })
      .optional(),
    party: z
      .object({
        travelers: z.number().int().optional(),
        couples: z.number().int().optional(),
        solos: z.number().int().optional(),
        shared: z.number().int().optional(),
        childrenAges: z.array(z.number().int()).optional(),
        solosShareRooms: z.boolean().optional(),
      })
      .optional(),
    stays: StaysPlanSchema.partial().optional(),
    flights: FlightsPlanSchema.partial().optional(),
    activities: ActivitiesPlanSchema.partial().optional(),
    budget: BudgetPlanSchema.partial().optional(),
    currency: CurrencyCode.optional(),
    vibe: z.array(z.string()).optional(),
  }),
  reason: z.string(),
});
export type TripQueryPlanPatch = z.infer<typeof TripQueryPlanPatchSchema>;
