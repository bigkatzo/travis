/**
 * Server-side place photo lookup for intake Area Guide cards.
 * Google Places (New) photos first, Wikimedia Commons fallback, then gradient.
 * Never exposes GOOGLE_MAPS_API_KEY to the client.
 */

import {
  cacheGetOrSet,
  normalizeCacheKey,
} from "@/lib/cache/redis";
import { getGoogleMapsApiKey, isGoogleMapsConfigured } from "@/lib/providers/env";
import { providerFetch } from "@/lib/providers/http";

const PHOTO_META_TTL = 86_400;
const WIKI_TTL = 86_400;
const DEFAULT_BUDGET_MS = 2500;

export type AreaPhotoSource = "google_places" | "wikimedia" | "gradient";

export type ResolvedAreaPhoto = {
  name: string;
  photoQuery: string;
  photoUrl: string | null;
  source: AreaPhotoSource;
};

type PlacesSearchRaw = {
  places?: Array<{
    id?: string;
    photos?: Array<{ name?: string }>;
  }>;
};

type WikiSearchRaw = {
  query?: {
    search?: Array<{ title?: string; pageid?: number }>;
  };
};

type WikiImageRaw = {
  query?: {
    pages?: Record<
      string,
      {
        original?: { source?: string };
        thumbnail?: { source?: string };
      }
    >;
  };
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

/** Public proxy URL so the Maps API key never ships to the browser. */
export function placePhotoProxyUrl(photoName: string, maxWidth = 800): string {
  const params = new URLSearchParams({
    name: photoName,
    w: String(maxWidth),
  });
  return `/api/maps/place-photo?${params.toString()}`;
}

async function searchGooglePhotoName(query: string): Promise<string | null> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) return null;

  const key = normalizeCacheKey(["maps", "place-photo-meta", query]);
  return cacheGetOrSet(key, PHOTO_META_TTL, async () => {
    const response = await providerFetch<PlacesSearchRaw>({
      provider: "google_maps",
      url: "https://places.googleapis.com/v1/places:searchText",
      method: "POST",
      timeoutMs: 2_000,
      headers: {
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": "places.id,places.photos",
      },
      body: {
        textQuery: query,
        pageSize: 3,
      },
    });

    for (const place of response.places || []) {
      const name = place.photos?.[0]?.name?.trim();
      if (name) return name;
    }
    return null;
  });
}

async function searchWikimediaImage(query: string): Promise<string | null> {
  const key = normalizeCacheKey(["maps", "wikimedia-photo", query]);
  return cacheGetOrSet(key, WIKI_TTL, async () => {
    const searchUrl =
      "https://commons.wikimedia.org/w/api.php?" +
      new URLSearchParams({
        action: "query",
        list: "search",
        srsearch: query,
        srnamespace: "6",
        srlimit: "5",
        format: "json",
        origin: "*",
      }).toString();

    const search = await providerFetch<WikiSearchRaw>({
      provider: "wikimedia",
      url: searchUrl,
      method: "GET",
      timeoutMs: 2_000,
    });

    const hit = (search.query?.search || []).find((s) =>
      /\.(jpe?g|png|webp)$/i.test(String(s.title || "")),
    );
    if (!hit?.title) return null;

    const imageUrl =
      "https://commons.wikimedia.org/w/api.php?" +
      new URLSearchParams({
        action: "query",
        titles: hit.title,
        prop: "pageimages",
        piprop: "original|thumbnail",
        pithumbsize: "800",
        format: "json",
        origin: "*",
      }).toString();

    const image = await providerFetch<WikiImageRaw>({
      provider: "wikimedia",
      url: imageUrl,
      method: "GET",
      timeoutMs: 2_000,
    });

    const page = Object.values(image.query?.pages || {})[0];
    return page?.original?.source || page?.thumbnail?.source || null;
  });
}

/** Alternate Google Places queries when "<area> <city>" misses. */
export function broadenPlacePhotoQueries(input: {
  name: string;
  photoQuery: string;
  city?: string;
}): string[] {
  const primary = input.photoQuery.trim();
  const area = input.name.trim();
  const city = (input.city || "").trim();
  const alts: string[] = [];
  if (primary) alts.push(primary);
  if (area && city) {
    alts.push(`${area} neighborhood ${city}`);
    alts.push(`${city} ${area}`);
    alts.push(`${area} ${city}`);
  } else if (area) {
    alts.push(`${area} neighborhood`);
  }
  const seen = new Set<string>();
  return alts.filter((q) => {
    const key = q.toLowerCase();
    if (!q || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function resolveOnePhoto(input: {
  name: string;
  photoQuery: string;
  city?: string;
}): Promise<ResolvedAreaPhoto> {
  const queries = broadenPlacePhotoQueries(input);

  if (isGoogleMapsConfigured()) {
    for (const query of queries) {
      try {
        const photoName = await searchGooglePhotoName(query);
        if (photoName) {
          return {
            name: input.name,
            photoQuery: query,
            photoUrl: placePhotoProxyUrl(photoName),
            source: "google_places",
          };
        }
      } catch {
        // try next query / Wikimedia
      }
    }
  }

  for (const query of queries) {
    try {
      const wiki = await searchWikimediaImage(query);
      if (wiki) {
        return {
          name: input.name,
          photoQuery: query,
          photoUrl: wiki,
          source: "wikimedia",
        };
      }
    } catch {
      // try next
    }
  }

  return {
    name: input.name,
    photoQuery: input.photoQuery,
    photoUrl: null,
    source: "gradient",
  };
}

/**
 * Resolve evocative photos for area cards in parallel under a tight budget.
 * Timed-out areas fall back to gradient (photoUrl null).
 */
export async function resolveAreaPhotos(
  areas: Array<{
    name: string;
    photoQuery: string;
    lat?: number;
    lng?: number;
    city?: string;
  }>,
  options: { timeoutMs?: number; city?: string } = {},
): Promise<ResolvedAreaPhoto[]> {
  const budget = options.timeoutMs ?? DEFAULT_BUDGET_MS;
  const started = Date.now();
  const city = options.city;

  const results = await Promise.all(
    areas.map(async (area) => {
      const remaining = Math.max(200, budget - (Date.now() - started));
      const hit = await withTimeout(
        resolveOnePhoto({
          name: area.name,
          photoQuery: area.photoQuery,
          city: area.city || city,
        }),
        remaining,
      );
      return (
        hit || {
          name: area.name,
          photoQuery: area.photoQuery,
          photoUrl: null,
          source: "gradient" as const,
        }
      );
    }),
  );

  return results;
}

/** Fetch Google Places photo bytes (server-only). */
export async function fetchGooglePlacePhotoBytes(input: {
  photoName: string;
  maxWidthPx?: number;
}): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const apiKey = getGoogleMapsApiKey();
  if (!apiKey) return null;

  const name = input.photoName.trim().replace(/^places\//, "");
  // Places API (New) photo resource names look like "places/XXX/photos/YYY".
  const resource = input.photoName.includes("/")
    ? input.photoName
    : `places/${name}`;
  const maxWidthPx = Math.min(1600, Math.max(100, input.maxWidthPx || 800));
  const url =
    `https://places.googleapis.com/v1/${resource}/media` +
    `?maxWidthPx=${maxWidthPx}&skipHttpRedirect=true&key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json,image/*" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return null;

    const contentType = res.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const json = (await res.json()) as { photoUri?: string };
      if (!json.photoUri) return null;
      const img = await fetch(json.photoUri, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!img.ok) return null;
      return {
        bytes: await img.arrayBuffer(),
        contentType: img.headers.get("content-type") || "image/jpeg",
      };
    }

    return {
      bytes: await res.arrayBuffer(),
      contentType: contentType || "image/jpeg",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
