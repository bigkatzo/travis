/**
 * Find commercial airports for destinations and origins that have no airport
 * of their own. Airport data: OurAirports (public domain), scheduled service only.
 */
import { cacheGetOrSet, normalizeCacheKey } from "@/lib/cache/redis";
import { geocode } from "@/lib/providers/maps";

type AirportRow = [string, string, string, number, number, string, "l" | "m" | "s"];

export type NearbyAirport = {
  iataCode: string;
  cityName: string;
  airportName: string;
  countryCode: string;
  distanceKm: number;
  /** Lowest is best. */
  score: number;
};

type GeoPoint = {
  latitude: number;
  longitude: number;
  countryCode: string | null;
};

let airportData: Promise<AirportRow[]> | null = null;
function loadAirports(): Promise<AirportRow[]> {
  airportData ??= import("./commercial-airports.json").then((m) => m.default as unknown as AirportRow[]);
  return airportData;
}

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const h =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export async function airportsNear(
  latitude: number,
  longitude: number,
  countryCode?: string | null,
): Promise<NearbyAirport[]> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
  const airports = await loadAirports();
  const country = countryCode?.toUpperCase() || null;
  const found: NearbyAirport[] = [];
  for (const [code, city, name, lat, lon, cc, size] of airports) {
    const km = distanceKm(latitude, longitude, lat, lon);
    if (km > 350) continue;
    // Larger commercial airports are worth a somewhat longer ground transfer.
    let score = size === "l" ? km * 0.65 : size === "m" ? km + 35 : km + 120;
    if (country && cc !== country) score += 35;
    found.push({
      iataCode: code,
      cityName: city,
      airportName: name,
      countryCode: cc,
      distanceKm: Math.round(km),
      score,
    });
  }
  return found.sort((a, b) => a.score - b.score || a.distanceKm - b.distanceKm).slice(0, 4);
}

export async function commercialAirport(code: string | null | undefined) {
  if (!code) return null;
  const row = (await loadAirports()).find((a) => a[0] === code.toUpperCase());
  return row
    ? { iataCode: row[0], cityName: row[1], airportName: row[2], countryCode: row[5], large: row[6] === "l" }
    : null;
}

let countryNames: Map<string, string> | null = null;
function countryCodeFor(name: string): string | null {
  if (!countryNames) {
    countryNames = new Map([
      ["usa", "US"], ["united states of america", "US"], ["uk", "GB"],
      ["england", "GB"], ["scotland", "GB"], ["wales", "GB"],
      ["czech republic", "CZ"], ["turkiye", "TR"], ["holland", "NL"],
    ]);
    const display = new Intl.DisplayNames(["en"], { type: "region" });
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const label = display.of(code);
        if (label && label !== code && !countryNames.has(norm(label))) countryNames.set(norm(label), code);
      }
    }
  }
  return countryNames.get(norm(name)) ?? null;
}

async function getJson<T>(url: URL): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "Travis/1.0 (travel planning)" },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error("Geocoding HTTP " + res.status);
  return (await res.json()) as T;
}

type OpenMeteoPlace = {
  name: string;
  latitude: number;
  longitude: number;
  country_code?: string;
  country?: string;
  admin1?: string;
  admin2?: string;
  feature_code?: string;
};

async function openMeteo(name: string, qualifiers: string[], hint: string | null): Promise<GeoPoint | null> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", name);
  url.searchParams.set("count", "10");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  const wanted = hint || qualifiers.map(countryCodeFor).find(Boolean) || null;
  if (wanted) url.searchParams.set("countryCode", wanted);
  const data = await getJson<{ results?: OpenMeteoPlace[] }>(url);
  const rows = (data.results || []).filter((p) => {
    if (!Number.isFinite(p.latitude) || !Number.isFinite(p.longitude)) return false;
    if (p.feature_code === "PCLI" || p.feature_code === "PCL" || p.feature_code === "ADM1") return false;
    const n = norm(p.name);
    return n === norm(name) || n.startsWith(norm(name) + " ") || (n + " ").startsWith(norm(name));
  });
  if (!rows.length) return null;
  const score = (p: OpenMeteoPlace) => {
    const context = [p.country, p.country_code, p.admin1, p.admin2].filter(Boolean).map((v) => norm(String(v)));
    return (
      (norm(p.name) === norm(name) ? 3 : 0) +
      qualifiers.filter((q) => context.includes(norm(q))).length * 4
    );
  };
  const best = rows.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s || a.i - b.i)[0]!.p;
  // If the traveler named a region and nothing matches it, let the next geocoder try.
  if (qualifiers.length && !qualifiers.some((q) =>
    [best.country, best.country_code, best.admin1, best.admin2].filter(Boolean).some((v) => norm(String(v)) === norm(q)))) {
    return null;
  }
  return { latitude: best.latitude, longitude: best.longitude, countryCode: best.country_code?.toUpperCase() || null };
}

async function photon(address: string, hint: string | null): Promise<GeoPoint | null> {
  const url = new URL("https://photon.komoot.io/api/");
  url.searchParams.set("q", address);
  url.searchParams.set("limit", "5");
  url.searchParams.set("lang", "en");
  const data = await getJson<{
    features?: Array<{
      geometry?: { coordinates?: number[] };
      properties?: { countrycode?: string; osm_key?: string; osm_value?: string; name?: string };
    }>;
  }>(url);
  const first = norm(address.split(",")[0] || "");
  for (const f of data.features || []) {
    const [lon, lat] = f.geometry?.coordinates || [];
    const p = f.properties || {};
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    if (p.osm_value === "country" || p.osm_value === "continent") continue;
    if (hint && p.countrycode?.toUpperCase() !== hint) continue;
    const n = norm(p.name || "");
    if (n && first && !n.includes(first) && !first.includes(n)) continue;
    return { latitude: lat, longitude: lon, countryCode: p.countrycode?.toUpperCase() || null };
  }
  return null;
}

async function existingGeocoder(address: string, hint: string | null): Promise<GeoPoint | null> {
  const pins = await geocode({ address });
  const p = pins.find((x) => typeof x.lat === "number" && typeof x.lng === "number");
  if (!p || p.lat == null || p.lng == null) return null;
  const parts = (p.address || p.name || "").split(",").map((s) => s.trim()).reverse();
  return {
    latitude: p.lat,
    longitude: p.lng,
    countryCode: hint || parts.map(countryCodeFor).find(Boolean) || null,
  };
}

/** Locate any trip destination for grounded activity searches. */
export async function resolveDestinationPoint(
  destination: string,
  countryHint?: string | null,
): Promise<GeoPoint | null> {
  const address = String(destination || "").trim();
  if (address.length < 2 || PLACEHOLDER.test(address)) return null;
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  const name = parts[0]!;
  const qualifiers = parts.slice(1);
  if (parts.length === 1 && countryCodeFor(name)) return null;
  const hint = countryHint && /^[A-Za-z]{2}$/.test(countryHint) ? countryHint.toUpperCase() : null;
  const expected = hint || qualifiers.map(countryCodeFor).find(Boolean) || null;
  for (const attempt of [
    () => openMeteo(name, qualifiers, hint),
    () => photon(address, expected),
    () => existingGeocoder(address, expected),
  ]) {
    try {
      const point = await attempt();
      if (point) return point;
    } catch {
      // Try the next geocoder.
    }
  }
  return null;
}

export type NearbyAirportResolution = NearbyAirport & {
  destinationCountryCode: string | null;
  alternatives: string[];
  latitude: number;
  longitude: number;
};

const PLACEHOLDER = /^(?:flexible(?: departure)?|anywhere|unknown|tbd|tbc|undecided|open|none|n\/a|europe|asia|africa|south america|north america|somewhere.*)$/i;

/** Resolve a town, resort or island to its best nearby commercial airport. */
export async function resolveNearbyAirport(
  query: string,
  options: { label?: string; countryHint?: string } = {},
): Promise<NearbyAirportResolution | null> {
  const raw = String(query || "").trim();
  if (raw.length < 2 || PLACEHOLDER.test(raw)) return null;
  const label = String(options.label || raw).trim();
  const address = raw.includes(",") || !label ? raw : label;
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  const name = parts[0] || raw;
  const qualifiers = parts.slice(1);
  if (parts.length === 1 && countryCodeFor(name)) return null;
  const hint = options.countryHint && /^[A-Za-z]{2}$/.test(options.countryHint)
    ? options.countryHint.toUpperCase()
    : null;
  const key = normalizeCacheKey(["geo", "nearby-airport", "v1", address, hint]);
  return cacheGetOrSet(key, 7 * 24 * 3600, async () => {
    let point: GeoPoint | null = null;
    const expectedCountry = hint || qualifiers.map(countryCodeFor).find(Boolean) || null;
    const attempts = [
      () => openMeteo(name, qualifiers, hint),
      () => photon(address, expectedCountry),
      () => existingGeocoder(address, expectedCountry),
    ];
    let failed = false;
    for (const attempt of attempts) {
      try {
        point = await attempt();
      } catch (error) {
        failed = true;
        console.warn("[travis/nearby-airport] geocoding failed", error instanceof Error ? error.message : "unknown");
      }
      if (point) break;
    }
    if (!point) {
      if (failed) throw new Error("Could not locate " + raw);
      return null;
    }
    const nearby = await airportsNear(point.latitude, point.longitude, point.countryCode);
    const best = nearby[0];
    if (!best) return null;
    return {
      ...best,
      destinationCountryCode: point.countryCode || best.countryCode,
      alternatives: nearby.slice(1, 3).map((a) => a.iataCode),
      latitude: point.latitude,
      longitude: point.longitude,
    };
  });
}

