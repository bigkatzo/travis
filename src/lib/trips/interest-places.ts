import { curationFocus } from "@/lib/ai/curation-stance";
import { cacheGetOrSet, normalizeCacheKey } from "@/lib/cache/redis";
import { isGoogleMapsConfigured, searchPlaces, type NormalizedPlacePin } from "@/lib/providers/maps";
import { distanceKm, resolveDestinationPoint } from "@/lib/providers/nearby-airports";
import { interestSearch, isGenericInterest, type InterestSearch } from "@/lib/trips/activity-interests";

export type InterestPlace = Omit<NormalizedPlacePin, "source"> & {
  source: "google_places" | "openstreetmap";
  matchedInterest: string;
  exploreCategory?: "activity" | "food";
  handoff?: { mapsUrl: string };
};

type InterestPlan = {
  vibe?: string[];
  activities?: {
    interests?: string[];
    userRecommendations?: string[];
    wishList?: Array<{ title: string; status?: string }>;
  };
};

const NOT_ACTIVITY = /\b(hotel|hotels|rooms?|roof|everyone under|packed|balanced|luxury|budget|quiet|vibe|accommodation|stay together|couple|couples)\b/i;

export function collectTripInterestSearches(
  plan: InterestPlan,
  destination: string,
  extra: string[] = [],
): Array<{ interest: string; search: InterestSearch }> {
  const a = plan.activities || {};
  const context = { destination, interests: a.interests || [] };
  const raw = [
    ...extra,
    ...(a.userRecommendations || []),
    ...(a.interests || []),
    ...(a.wishList || []).filter((w) => w.status !== "dropped").map((w) => w.title),
    ...(plan.vibe || []),
  ].filter((s): s is string => typeof s === "string" && Boolean(s.trim()));
  const all = raw.join(" ").toLowerCase();
  const ski = /\b(ski|skiing|snowboard\w*)\b/.test(all);
  if (ski) {
    raw.push(/japan/i.test(destination) ? "onsen" : "spa");
    raw.push("après-ski bars");
  }
  const out: Array<{ interest: string; search: InterestSearch }> = [];
  const seen = new Set<string>();
  for (let interest of raw) {
    if (/^friend pick:/i.test(interest)) interest = interest.replace(/^friend pick:\s*/i, "");
    if (NOT_ACTIVITY.test(interest)) continue;
    const fromTripList = (a.interests || []).includes(interest) || (plan.vibe || []).includes(interest);
    if (!fromTripList && !isGenericInterest(interest, context) && !/après-ski bars|onsen|spa/.test(interest)) continue;
    if (["hotel"].includes(interest.toLowerCase())) continue;
    const search = interestSearch(interest, /japan/i.test(destination) ? "JP" : null);
    if (!search.query || seen.has(search.query.toLowerCase())) continue;
    seen.add(search.query.toLowerCase());
    out.push({ interest, search });
  }
  if (ski) {
    // Keep the defining ski activities even when the traveler listed many other interests.
    for (const interest of [/japan/i.test(destination) ? "onsen" : "spa", "après-ski bars"]) {
      const idx = out.findIndex((x) => x.interest === interest);
      if (idx >= 5) {
        const [entry] = out.splice(idx, 1);
        out.splice(4, 0, entry!);
      }
    }
  }
  // Broad or classic requests, and trips with no stated vibe, mix iconic highlights with local hidden gems.
  // A specific profile keeps its own focus.
  const focus = curationFocus(raw);
  if (focus.mode === "mix") {
    const mix = [
      { interest: "iconic highlights", search: { query: "top attractions and landmarks", osmTerms: "attraction", tags: ["tourism:attraction", "tourism:museum", "historic"], category: "activity" as const } },
      { interest: "local hidden gems", search: { query: "local hidden gems and neighborhood spots", osmTerms: "viewpoint", tags: ["tourism:viewpoint", "tourism:artwork", "amenity:marketplace"], category: "activity" as const } },
    ];
    const front = mix.filter((entry) => !seen.has(entry.search.query.toLowerCase()));
    out.unshift(...front);
  }
  if (!out.length) {
    out.push({ interest: "sightseeing", search: interestSearch("sightseeing") });
    out.push({ interest: "food", search: interestSearch("food") });
  }
  return out.slice(0, 6);
}

type PhotonFeature = {
  geometry?: { coordinates?: number[] };
  properties?: {
    osm_type?: string; osm_id?: number; osm_key?: string; osm_value?: string;
    name?: string; city?: string; district?: string; locality?: string;
    state?: string; country?: string; countrycode?: string; street?: string; housenumber?: string;
  };
};

function osmType(key: string, value: string): string {
  if (key === "landuse" && value === "winter_sports") return "ski_resort";
  if (key === "amenity" && value === "public_bath") return "public_bath";
  if (key === "natural" && value === "hot_spring") return "hot_spring";
  if (value === "bar" || value === "pub") return value === "bar" ? "bar" : "pub";
  if (key === "historic") return "historical_landmark";
  if (key === "shop") return "shopping";
  return value;
}

const LODGING = /^(hotel|hostel|guest_house|apartment|motel|chalet|resort_hotel|lodging|alpine_hut)$/;

function acceptPhoton(f: PhotonFeature, search: InterestSearch): boolean {
  const p = f.properties || {};
  if (!p.name || !p.osm_key || !p.osm_value) return false;
  if (["place", "highway", "boundary", "railway", "building", "office"].includes(p.osm_key)) {
    if (!(p.osm_key === "office" && p.osm_value === "coworking")) return false;
  }
  if (p.osm_key === "tourism" && ["hotel", "hostel", "guest_house", "apartment", "motel", "chalet", "alpine_hut"].includes(p.osm_value)) return false;
  if (!search.tags.length) return ["tourism", "amenity", "leisure", "natural", "historic", "shop", "landuse"].includes(p.osm_key);
  if (p.osm_key === "leisure" && p.osm_value === "resort" && search.query === "ski resort") return /ski|snow|winter|resort/i.test(p.name);
  return search.tags.some((t) => {
    const [k, v] = t.split(":");
    return k === p.osm_key && (!v || v === p.osm_value);
  });
}

async function fetchPhoton(search: InterestSearch, lat: number, lng: number, query = search.osmTerms): Promise<PhotonFeature[]> {
  const u = new URL("https://photon.komoot.io/api/");
  u.searchParams.set("q", query);
  u.searchParams.set("lat", String(lat));
  u.searchParams.set("lon", String(lng));
  const dLat = 0.4;
  const dLon = Math.min(1, 0.4 / Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  u.searchParams.set("bbox", [lng - dLon, lat - dLat, lng + dLon, lat + dLat].map((n) => n.toFixed(4)).join(","));
  u.searchParams.set("limit", "15");
  u.searchParams.set("lang", "en");
  for (const t of search.tags) u.searchParams.append("osm_tag", t);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(u, {
        headers: { Accept: "application/json", "User-Agent": "Travis/1.0 (travel planning)" },
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) return ((await res.json()) as { features?: PhotonFeature[] }).features || [];
      if (res.status < 500 && res.status !== 429) return [];
    } catch {
      // Retry once below.
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
  }
  return [];
}

type OverpassElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

async function fetchOverpass(searches: InterestSearch[], lat: number, lng: number, city: string): Promise<OverpassElement[]> {
  const tags = [...new Set(searches.flatMap((s) => s.tags))].filter((t) => /^[a-z_]+:?[a-z_]*$/.test(t));
  if (!tags.length) return [];
  const around = "(around:25000," + lat + "," + lng + ")";
  const parts = tags.map((t) => {
    const [k, v] = t.split(":");
    return "nwr" + around + "[" + JSON.stringify(k) + (v ? "=" + JSON.stringify(v) : "") + ']["name"];';
  });
  const query = "[out:json][timeout:12];(" + parts.join("") + ");out center tags 400;";
  try {
    return await cacheGetOrSet(
      normalizeCacheKey(["interest-overpass", "v1", lat, lng, tags.join("|"), city]),
      6 * 3600,
      async () => {
        const res = await fetch("https://overpass-api.de/api/interpreter", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
            "User-Agent": "Travis/1.0 (travel planning)",
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: AbortSignal.timeout(14000),
        });
        if (!res.ok) throw new Error("Overpass HTTP " + res.status);
        const data = (await res.json()) as { elements?: OverpassElement[] };
        return data.elements || [];
      },
    );
  } catch {
    return [];
  }
}

function overpassFeatures(elements: OverpassElement[], search: InterestSearch): PhotonFeature[] {
  const out: PhotonFeature[] = [];
  for (const e of elements) {
    const tags = e.tags || {};
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    if (typeof lat !== "number" || typeof lng !== "number" || !tags.name) continue;
    const matched = search.tags.map((t) => t.split(":")).find(([k, v]) => k && tags[k] && (!v || tags[k] === v));
    if (!matched) continue;
    const key = matched[0]!;
    const name = tags["name:en"] || tags.int_name || tags.name;
    const specific = ["ramen", "sushi", "tapas", "tacos", "pizza", "seafood", "vegan", "vegetarian", "dessert"].includes(search.osmTerms);
    if (specific && !(tags.cuisine || "").toLowerCase().includes(search.osmTerms) && !(tags.name + " " + name).toLowerCase().includes(search.osmTerms)) continue;
    {
      out.push({
        geometry: { coordinates: [lng, lat] },
        properties: {
          osm_type: e.type === "node" ? "N" : e.type === "way" ? "W" : "R",
          osm_id: e.id,
          osm_key: key,
          osm_value: tags[key],
          name,
          city: tags["addr:city"],
          street: tags["addr:street"],
          housenumber: tags["addr:housenumber"],
        },
      });
    }
  }
  return out;
}

export async function searchTripInterests(input: {
  plan: InterestPlan;
  destination: string;
  country?: string | null;
  extra?: string[];
  latitude?: number | null;
  longitude?: number | null;
}): Promise<InterestPlace[]> {
  const searches = collectTripInterestSearches(input.plan, input.destination, input.extra);
  let center =
    typeof input.latitude === "number" && typeof input.longitude === "number"
      ? { latitude: input.latitude, longitude: input.longitude, countryCode: input.country || null }
      : null;
  if (!center) {
    center = await cacheGetOrSet(
      normalizeCacheKey(["geo", "interest-destination", "v1", input.destination, input.country || ""]),
      7 * 24 * 3600,
      () => resolveDestinationPoint(input.destination, input.country),
    ).catch(() => null);
  }

  // Google Places first. Stop calling it after an access or configuration failure.
  let googleBlocked = !isGoogleMapsConfigured();
  const city = input.destination.split(",")[0]!.trim() || input.destination;

  let overpassPromise: Promise<OverpassElement[]> | null = null;
  const overpass = () => {
    if (!center) return Promise.resolve([] as OverpassElement[]);
    overpassPromise ??= fetchOverpass(searches.map((s) => s.search), center.latitude, center.longitude, city);
    return overpassPromise;
  };

  const runOne = async ({ interest, search }: { interest: string; search: InterestSearch }): Promise<InterestPlace[]> => {
    const cacheKey = normalizeCacheKey(["interest-places", "v1", input.destination, search.query, center?.latitude ?? "", center?.longitude ?? ""]);
    return cacheGetOrSet(cacheKey, 6 * 3600, async () => {
      const within = (lat: number | null, lng: number | null) =>
        typeof lat === "number" && typeof lng === "number" &&
        (!center || distanceKm(center.latitude, center.longitude, lat, lng) <= 60);

      if (!googleBlocked) {
        try {
          const hits = await searchPlaces({
            q: city + " " + search.query,
            ...(center ? { lat: center.latitude, lng: center.longitude } : {}),
          });
          const real = hits.filter((h) =>
            h.name && within(h.lat, h.lng) &&
            !isGenericInterest(h.name, { destination: input.destination }) &&
            !(h.types || []).some((t) => LODGING.test(t)));
          if (real.length) {
            return real.slice(0, 4).map((h) => ({
              ...h,
              source: "google_places" as const,
              matchedInterest: interest,
              exploreCategory: search.category,
            }));
          }
          // An empty Google response can still be served by OpenStreetMap.
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (/403|401|not configured|not enabled|denied|rate limit|429/i.test(message)) googleBlocked = true;
        }
      }

      if (!center) return [];
      const c = center;
      let features = await fetchPhoton(search, c.latitude, c.longitude);
      if (search.query === "ski resort") {
        // Add resorts named after the destination, which a generic search can miss.
        features = [...(await fetchPhoton(search, c.latitude, c.longitude, city)), ...features];
      }
      features = [...features, ...overpassFeatures(await overpass(), search)];
      if (!features.length && search.osmTerms !== search.query) {
        features = await fetchPhoton(search, c.latitude, c.longitude, search.query);
      }
      const specificTerms: Record<string, RegExp> = {
        ramen: /ramen|ラーメン|らーめん|拉麺|麺/i,
        sushi: /sushi|寿司|鮨|すし/i,
      };
      const specific = specificTerms[search.osmTerms];
      const overpassIds = new Set(overpassFeatures(await overpass(), search).map((f) => String(f.properties?.osm_type) + String(f.properties?.osm_id)));
      if (specific) {
        const verified = features.filter((f) => overpassIds.has(String(f.properties?.osm_type) + String(f.properties?.osm_id)) || specific.test(f.properties?.name || ""));
        if (verified.length) features = verified;
      }
      features = features.filter((f) => {
        const p = f.properties || {};
        if (/^[\d\s.-]+$/.test(p.name || "")) return false;
        if (p.osm_key === "historic" && ["locomotive", "memorial", "wayside_cross", "boundary_stone"].includes(p.osm_value || "")) return false;
        return true;
      });
      // Keep recommendations close to the destination; widen only when there are too few nearby.
      const dist = (f: PhotonFeature) => {
        const [lng, lat] = f.geometry?.coordinates || [];
        return typeof lat === "number" && typeof lng === "number" ? distanceKm(c.latitude, c.longitude, lat, lng) : Infinity;
      };
      features = features.filter((f) => acceptPhoton(f, search));
      const near = features.filter((f) => dist(f) <= 30);
      if (new Set(near.map((f) => f.properties?.name?.toLowerCase())).size >= 2) features = near;
      features.sort((a, b) => {
        const named = (f: PhotonFeature) => (f.properties?.name || "").toLowerCase().includes(city.toLowerCase()) ? 1 : 0;
        return (dist(a) - named(a) * 8) - (dist(b) - named(b) * 8);
      });
      const found: InterestPlace[] = [];
      const names = new Set<string>();
      for (const f of features) {
        if (!acceptPhoton(f, search)) continue;
        const p = f.properties!;
        const [lng, lat] = f.geometry?.coordinates || [];
        if (typeof lat !== "number" || typeof lng !== "number" || !within(lat, lng)) continue;
        if (c.countryCode && p.countrycode && c.countryCode.toUpperCase() !== p.countrycode.toUpperCase()) continue;
        const name = p.name!.trim();
        if (isGenericInterest(name, { destination: input.destination }) || names.has(name.toLowerCase())) continue;
        names.add(name.toLowerCase());
        const type = osmType(p.osm_key!, p.osm_value!);
        const address = [
          [p.street, p.housenumber].filter(Boolean).join(" "),
          p.district || p.locality, p.city, p.state, p.country,
        ].filter(Boolean).join(", ");
        const osmPath = ({ N: "node", W: "way", R: "relation" } as Record<string, string>)[p.osm_type || ""] || "";
        found.push({
          placeId: "osm:" + (p.osm_type || "X") + String(p.osm_id || name),
          name,
          address: address || input.destination,
          lat,
          lng,
          rating: null,
          types: [type, p.osm_key + ":" + p.osm_value],
          source: "openstreetmap",
          matchedInterest: interest,
          exploreCategory: search.category,
          handoff: {
            mapsUrl: osmPath && p.osm_id
              ? "https://www.openstreetmap.org/" + osmPath + "/" + p.osm_id
              : "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(name + " " + input.destination),
          },
        });
        if (found.length >= 4) break;
      }
      return found;
    }).catch(() => [] as InterestPlace[]);
  };

  const results: InterestPlace[][] = new Array(searches.length);
  // Probe once so a refusing Google key does not get called for every interest.
  if (searches.length) results[0] = await runOne(searches[0]!);
  let next = 1;
  await Promise.all(Array.from({ length: Math.min(2, Math.max(0, searches.length - 1)) }, async () => {
    while (next < searches.length) {
      const i = next++;
      results[i] = await runOne(searches[i]!);
    }
  }));

  // Interleave interests so each one is represented near the top.
  const out: InterestPlace[] = [];
  const seen = new Set<string>();
  for (let rank = 0; rank < 4; rank++) {
    for (const lane of results) {
      const p = lane?.[rank];
      if (!p) continue;
      const key = p.name.toLowerCase();
      if (seen.has(key) || seen.has(p.placeId)) continue;
      seen.add(key);
      seen.add(p.placeId);
      out.push(p);
    }
  }
  return out;
}

/** Resolve a named place through OpenStreetMap when Google Places is unavailable. */
export async function findNamedOsmPlace(name: string, destination: string, country?: string | null): Promise<InterestPlace | null> {
  const center = await resolveDestinationPoint(destination, country).catch(() => null);
  if (!center) return null;
  const features = await fetchPhoton({ query: name, osmTerms: name, tags: [] }, center.latitude, center.longitude, name);
  const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const wanted = normalize(name);
  for (const f of features) {
    const p = f.properties || {};
    const [lng, lat] = f.geometry?.coordinates || [];
    if (!p.name || typeof lat !== "number" || typeof lng !== "number") continue;
    const actual = normalize(p.name);
    if (!actual || !(actual === wanted || actual.includes(wanted) || wanted.includes(actual))) continue;
    if (distanceKm(center.latitude, center.longitude, lat, lng) > 60) continue;
    return {
      placeId: "osm:" + (p.osm_type || "X") + String(p.osm_id || name),
      name: p.name,
      address: [p.street, p.city, p.state, p.country].filter(Boolean).join(", ") || destination,
      lat, lng, rating: null,
      types: [osmType(p.osm_key || "", p.osm_value || "")],
      source: "openstreetmap",
      matchedInterest: "",
    };
  }
  return null;
}

