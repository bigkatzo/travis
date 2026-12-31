import { placePhotoProxyUrl } from "@/lib/providers/place-photos";
/**
 * Google Maps Places / Geocoding + Mapbox geocoding helpers.
 * Server-only module: never expose GOOGLE_MAPS_API_KEY or secret tokens to the browser.
 * Client Mapbox GL uses getPublicMapboxToken(), which only returns public pk. tokens.
 */

import {
  cacheGetOrSet,
  normalizeCacheKey,
} from "@/lib/cache/redis";
import {
  getGoogleMapsApiKey,
  getMapboxAccessToken,
  getPublicMapboxToken,
  isGoogleMapsConfigured,
  isMapboxConfigured,
  isNuiteeConfigured,
} from "@/lib/providers/env";
import { providerFetch } from "@/lib/providers/http";
import { searchStays, type NormalizedStayOption } from "@/lib/providers/nuitee";

const PLACES_CACHE_TTL = 600;
const GEOCODE_CACHE_TTL = 3600;
const PINS_CACHE_TTL = 300;
const REQUEST_TIMEOUT_MS = 12_000;

export type NormalizedPlacePin = {
  placeId: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  rating: number | null;
  types: string[];
  source: "google_places" | "stay" | "geocode";
  /** Proxied Google Places photo when the place has one. */
  photo?: string;
};

export type GeoJSONFeatureCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: {
      type: "Point";
      coordinates: [number, number];
    };
    properties: NormalizedPlacePin & { kind: "place" | "stay" };
  }>;
};

export type MapPinsPayload = {
  pins: NormalizedPlacePin[];
  geojson: GeoJSONFeatureCollection;
  publicMapboxToken: string | null;
};

type GooglePlaceRaw = {
  id?: string;
  displayName?: { text?: string } | null;
  formattedAddress?: string | null;
  location?: { latitude?: number; longitude?: number } | null;
  rating?: number | null;
  types?: string[] | null;
  photos?: Array<{ name?: string }> | null;
};

type GoogleGeocodeResult = {
  place_id?: string;
  formatted_address?: string;
  geometry?: { location?: { lat?: number; lng?: number } };
  types?: string[];
  name?: string;
};

type MapboxFeature = {
  id?: string;
  place_name?: string;
  text?: string;
  center?: [number, number];
  place_type?: string[];
};

export function normalizeGooglePlace(raw: GooglePlaceRaw): NormalizedPlacePin {
  return {
    placeId: raw.id ?? "",
    name: raw.displayName?.text ?? "Unknown place",
    address: raw.formattedAddress ?? null,
    lat: typeof raw.location?.latitude === "number" ? raw.location.latitude : null,
    lng: typeof raw.location?.longitude === "number" ? raw.location.longitude : null,
    rating: typeof raw.rating === "number" ? raw.rating : null,
    types: raw.types ?? [],
    source: "google_places",
    ...(raw.photos?.[0]?.name
      ? { photo: placePhotoProxyUrl(raw.photos[0].name) }
      : {}),
  };
}

export function normalizeStayPin(stay: NormalizedStayOption): NormalizedPlacePin | null {
  if (typeof stay.latitude !== "number" || typeof stay.longitude !== "number") {
    return null;
  }
  return {
    placeId: `stay:${stay.hotelId}`,
    name: stay.name ?? `Hotel ${stay.hotelId}`,
    address: stay.address,
    lat: stay.latitude,
    lng: stay.longitude,
    rating: stay.rating,
    types: ["lodging", "stay"],
    source: "stay",
  };
}

export function toGeoJson(
  pins: NormalizedPlacePin[],
): GeoJSONFeatureCollection {
  return {
    type: "FeatureCollection",
    features: pins
      .filter(
        (pin): pin is NormalizedPlacePin & { lat: number; lng: number } =>
          typeof pin.lat === "number" && typeof pin.lng === "number",
      )
      .map((pin) => ({
        type: "Feature" as const,
        geometry: {
          type: "Point" as const,
          coordinates: [pin.lng, pin.lat] as [number, number],
        },
        properties: {
          ...pin,
          kind: pin.source === "stay" ? ("stay" as const) : ("place" as const),
        },
      })),
  };
}

export async function searchPlaces(input: {
  q: string;
  lat?: number;
  lng?: number;
}): Promise<NormalizedPlacePin[]> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) {
    throw new Error("GOOGLE_MAPS_API_KEY not configured");
  }

  const key = normalizeCacheKey([
    "maps",
    "places",
    input.q,
    input.lat,
    input.lng,
  ]);

  return cacheGetOrSet(key, PLACES_CACHE_TTL, async () => {
    const body: Record<string, unknown> = {
      textQuery: input.q,
      pageSize: 12,
    };
    if (typeof input.lat === "number" && typeof input.lng === "number") {
      body.locationBias = {
        circle: {
          center: { latitude: input.lat, longitude: input.lng },
          radius: 15000,
        },
      };
    }

    const response = await providerFetch<{ places?: GooglePlaceRaw[] }>({
      provider: "google_maps",
      url: "https://places.googleapis.com/v1/places:searchText",
      method: "POST",
      timeoutMs: REQUEST_TIMEOUT_MS,
      headers: {
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.types,places.photos",
      },
      body,
    });

    return (response.places ?? []).map(normalizeGooglePlace);
  });
}

export async function geocode(input: {
  address?: string;
  lat?: number;
  lng?: number;
}): Promise<NormalizedPlacePin[]> {
  const key = normalizeCacheKey([
    "maps",
    "geocode",
    input.address,
    input.lat,
    input.lng,
  ]);

  return cacheGetOrSet(key, GEOCODE_CACHE_TTL, async () => {
    // Prefer Google when configured; otherwise Mapbox.
    if (isGoogleMapsConfigured()) {
      return geocodeGoogle(input);
    }
    if (isMapboxConfigured()) {
      return geocodeMapbox(input);
    }
    throw new Error("GOOGLE_MAPS_API_KEY / MAPBOX_ACCESS_TOKEN not configured");
  });
}

async function geocodeGoogle(input: {
  address?: string;
  lat?: number;
  lng?: number;
}): Promise<NormalizedPlacePin[]> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) throw new Error("GOOGLE_MAPS_API_KEY not configured");

  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("key", apiKey);
  if (input.address) {
    url.searchParams.set("address", input.address);
  } else if (typeof input.lat === "number" && typeof input.lng === "number") {
    url.searchParams.set("latlng", `${input.lat},${input.lng}`);
  } else {
    throw new Error("address or lat/lng required");
  }

  const response = await providerFetch<{ results?: GoogleGeocodeResult[] }>({
    provider: "google_maps",
    url: url.toString(),
    timeoutMs: REQUEST_TIMEOUT_MS,
  });

  return (response.results ?? []).map((result) => ({
    placeId: result.place_id ?? "",
    name: result.formatted_address ?? result.name ?? "Geocode result",
    address: result.formatted_address ?? null,
    lat: result.geometry?.location?.lat ?? null,
    lng: result.geometry?.location?.lng ?? null,
    rating: null,
    types: result.types ?? [],
    source: "geocode" as const,
  }));
}

async function geocodeMapbox(input: {
  address?: string;
  lat?: number;
  lng?: number;
}): Promise<NormalizedPlacePin[]> {
  const token = getMapboxAccessToken();
  if (!token) throw new Error("MAPBOX_ACCESS_TOKEN not configured");

  let path: string;
  if (input.address) {
    path = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(input.address)}.json`;
  } else if (typeof input.lat === "number" && typeof input.lng === "number") {
    path = `https://api.mapbox.com/geocoding/v5/mapbox.places/${input.lng},${input.lat}.json`;
  } else {
    throw new Error("address or lat/lng required");
  }

  const url = new URL(path);
  url.searchParams.set("access_token", token);
  url.searchParams.set("limit", "5");

  const response = await providerFetch<{ features?: MapboxFeature[] }>({
    provider: "mapbox",
    url: url.toString(),
    timeoutMs: REQUEST_TIMEOUT_MS,
  });

  return (response.features ?? []).map((feature) => ({
    placeId: feature.id ?? "",
    name: feature.text ?? feature.place_name ?? "Geocode result",
    address: feature.place_name ?? null,
    lat: feature.center?.[1] ?? null,
    lng: feature.center?.[0] ?? null,
    rating: null,
    types: feature.place_type ?? [],
    source: "geocode" as const,
  }));
}

export async function getMapPins(input: {
  city: string;
  tripSlug?: string;
  checkin?: string;
  checkout?: string;
}): Promise<MapPinsPayload> {
  const key = normalizeCacheKey([
    "maps",
    "pins",
    input.city,
    input.tripSlug,
    input.checkin,
    input.checkout,
  ]);

  return cacheGetOrSet(key, PINS_CACHE_TTL, async () => {
    const pins: NormalizedPlacePin[] = [];

    if (isGoogleMapsConfigured()) {
      try {
        const places = await searchPlaces({ q: `${input.city} restaurants attractions` });
        pins.push(...places);
      } catch (error) {
        console.warn("[travis/maps/pins] places failed", error);
      }
    }

    if (isNuiteeConfigured() && input.checkin && input.checkout) {
      try {
        const stays = await searchStays({
          cityName: input.city,
          checkin: input.checkin,
          checkout: input.checkout,
          minRatesOnly: true,
          limit: 30,
        });
        for (const stay of stays) {
          const pin = normalizeStayPin(stay);
          if (pin) pins.push(pin);
        }
      } catch (error) {
        console.warn("[travis/maps/pins] stays failed", error);
      }
    } else if (isGoogleMapsConfigured()) {
      // Soft city centroid when stay rates are unavailable.
      try {
        const geo = await geocode({ address: input.city });
        pins.push(...geo.slice(0, 1));
      } catch (error) {
        console.warn("[travis/maps/pins] geocode failed", error);
      }
    }

    return {
      pins,
      geojson: toGeoJson(pins),
      publicMapboxToken: getPublicMapboxToken(),
    };
  });
}

export { isGoogleMapsConfigured, isMapboxConfigured, getPublicMapboxToken };
