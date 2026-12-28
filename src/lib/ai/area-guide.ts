/**
 * Destination neighborhood orientation for intake chat.
 * Curated city guides + schema validation + photo enrichment.
 * Zero long em dashes.
 */

import { z } from "zod";
import {
  resolveAreaPhotos,
  type ResolvedAreaPhoto,
} from "@/lib/providers/place-photos";

export const AreaGuideAreaSchema = z.object({
  name: z.string().min(1).max(80),
  lat: z.number().finite().gte(-90).lte(90),
  lng: z.number().finite().gte(-180).lte(180),
  vibe: z.string().min(1).max(60),
  bestFor: z.string().min(1).max(60),
  photoQuery: z.string().min(1).max(160),
});

export const AreaGuideSchema = z.object({
  city: z.string().min(1).max(80),
  overview: z.string().min(1).max(220),
  areas: z.array(AreaGuideAreaSchema).min(3).max(4),
});

export type AreaGuideArea = z.infer<typeof AreaGuideAreaSchema>;
export type AreaGuide = z.infer<typeof AreaGuideSchema>;

export type AreaGuideAreaWithPhoto = AreaGuideArea & {
  photoUrl: string | null;
  photoSource: ResolvedAreaPhoto["source"];
};

export type AreaGuideWithPhotos = {
  city: string;
  overview: string;
  areas: AreaGuideAreaWithPhoto[];
  /** Mapbox static proxy URL (server token never exposed). */
  mapImageUrl: string | null;
};

/** Tight word budget so vibe lines stay visual-card friendly. */
export function clipVibeLine(text: string, maxWords = 5): string {
  const words = text
    .replace(/\u2014/g, "-")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.slice(0, maxWords).join(" ");
}

export function parseAreaGuide(raw: unknown): AreaGuide | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = AreaGuideSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    city: parsed.data.city.trim(),
    overview: parsed.data.overview.replace(/\u2014/g, "-").trim(),
    areas: parsed.data.areas.map((a) => ({
      name: a.name.trim(),
      lat: a.lat,
      lng: a.lng,
      vibe: clipVibeLine(a.vibe),
      bestFor: clipVibeLine(a.bestFor),
      photoQuery: a.photoQuery.trim(),
    })),
  };
}

type CuratedGuide = AreaGuide;

const CURATED: Record<string, CuratedGuide> = {
  rio: {
    city: "Rio de Janeiro",
    overview:
      "Beach Zona Sul is the default home base; Lapa and Santa Teresa own the late nights inland.",
    areas: [
      {
        name: "Ipanema & Leblon",
        lat: -22.9838,
        lng: -43.2096,
        vibe: "Beach blocos & upscale clubs",
        bestFor: "Home base for the crew",
        photoQuery: "Ipanema beach Rio de Janeiro hotels",
      },
      {
        name: "Copacabana",
        lat: -22.9711,
        lng: -43.1823,
        vibe: "Classic beachfront & easy access",
        bestFor: "Central beach strip energy",
        photoQuery: "Copacabana beachfront Rio de Janeiro",
      },
      {
        name: "Santa Teresa",
        lat: -22.9151,
        lng: -43.1799,
        vibe: "Hillside villas & bohemian Carnival",
        bestFor: "Character stay with views",
        photoQuery: "Santa Teresa Rio de Janeiro hillside villas",
      },
      {
        name: "Lapa",
        lat: -22.9133,
        lng: -43.1801,
        vibe: "Samba nights & street parties",
        bestFor: "One dedicated late night",
        photoQuery: "Lapa Rio de Janeiro nightlife arches",
      },
    ],
  },
  lisbon: {
    city: "Lisbon",
    overview:
      "Hills of walkable neighborhoods around Baixa; pick a base by night energy vs quiet mornings.",
    areas: [
      {
        name: "Príncipe Real",
        lat: 38.7169,
        lng: -9.1486,
        vibe: "Quiet leafy & walkable base",
        bestFor: "Calm crew home base",
        photoQuery: "Principe Real Lisbon gardens boutiques",
      },
      {
        name: "Chiado",
        lat: 38.7108,
        lng: -9.1427,
        vibe: "Evenings shops & cafes",
        bestFor: "Central lively nights",
        photoQuery: "Chiado Lisbon streets evening",
      },
      {
        name: "Baixa",
        lat: 38.7115,
        lng: -9.1365,
        vibe: "Flat grid & transit easy",
        bestFor: "First-timer convenience",
        photoQuery: "Baixa Lisbon plaza architecture",
      },
    ],
  },
  madrid: {
    city: "Madrid",
    overview:
      "A compact core: stay walkable to Malasaña or Chamberí and treat Sol as transit, not home.",
    areas: [
      {
        name: "Chamberí",
        lat: 40.4342,
        lng: -3.6985,
        vibe: "Residential calm & dinners",
        bestFor: "Group home base",
        photoQuery: "Chamberi Madrid neighborhood streets",
      },
      {
        name: "Malasaña",
        lat: 40.4265,
        lng: -3.7038,
        vibe: "Bars boutiques & late nights",
        bestFor: "Social evenings nearby",
        photoQuery: "Malasana Madrid nightlife streets",
      },
      {
        name: "Retiro",
        lat: 40.4153,
        lng: -3.6844,
        vibe: "Park mornings & museums",
        bestFor: "Quieter polished stay",
        photoQuery: "Retiro Park Madrid hotels",
      },
    ],
  },
  tokyo: {
    city: "Tokyo",
    overview:
      "Pick one hub and day-trip: Shinjuku or Shibuya for nights, quieter stays one train out.",
    areas: [
      {
        name: "Shinjuku",
        lat: 35.6938,
        lng: 139.7034,
        vibe: "Transit hub & neon nights",
        bestFor: "First-timer home base",
        photoQuery: "Shinjuku Tokyo night skyline hotels",
      },
      {
        name: "Shibuya",
        lat: 35.6595,
        lng: 139.7004,
        vibe: "Crossing energy & youth nights",
        bestFor: "Social crew energy",
        photoQuery: "Shibuya crossing Tokyo evening",
      },
      {
        name: "Asakusa",
        lat: 35.7148,
        lng: 139.7967,
        vibe: "Temple mornings & old Tokyo",
        bestFor: "Quieter character stay",
        photoQuery: "Asakusa Tokyo Sensoji temple",
      },
    ],
  },
  aspen: {
    city: "Aspen",
    overview:
      "Mountain grid is tiny: stay near the lifts if powder is the point, or downtown for evenings.",
    areas: [
      {
        name: "Ajax / Aspen Mountain",
        lat: 39.1867,
        lng: -106.8182,
        vibe: "Ski-in base & village",
        bestFor: "Powder-first crews",
        photoQuery: "Aspen Mountain ski village Colorado",
      },
      {
        name: "Downtown Aspen",
        lat: 39.1911,
        lng: -106.8175,
        vibe: "Dining shops & apres",
        bestFor: "Walkable evenings",
        photoQuery: "Downtown Aspen Colorado streets winter",
      },
      {
        name: "Snowmass",
        lat: 39.213,
        lng: -106.9378,
        vibe: "Bigger terrain & quieter nights",
        bestFor: "Space for a bigger crew",
        photoQuery: "Snowmass Village Colorado ski resort",
      },
    ],
  },
};

/** Normalize a destination string to a curated guide key. */
export function areaGuideKeyForDestination(destination?: string | null): string | null {
  const d = (destination || "").toLowerCase().normalize("NFC");
  if (!d) return null;
  if (/rio|carnival|brasil|brazil/.test(d)) return "rio";
  if (/lisbon|lisboa/.test(d)) return "lisbon";
  if (/madrid/.test(d)) return "madrid";
  if (/tokyo|shinjuku|shibuya/.test(d)) return "tokyo";
  if (/aspen|snowmass/.test(d)) return "aspen";
  return null;
}

export function curatedAreaGuide(destination?: string | null): AreaGuide | null {
  const key = areaGuideKeyForDestination(destination);
  if (!key) return null;
  const guide = CURATED[key];
  return guide ? structuredClone(guide) : null;
}

/** Whether this turn should surface an area guide (once per city). */
export function shouldShowAreaGuide(input: {
  destination?: string | null;
  orientedCity?: string | null;
  readyToBuild?: boolean;
}): boolean {
  if (input.readyToBuild) return false;
  const key = areaGuideKeyForDestination(input.destination);
  if (!key) return false;
  const already =
    input.orientedCity &&
    areaGuideKeyForDestination(input.orientedCity) === key;
  return !already;
}

export function buildStaticMapProxyUrl(guide: AreaGuide): string | null {
  if (!guide.areas.length) return null;
  const params = new URLSearchParams();
  params.set("city", guide.city);
  guide.areas.forEach((a, i) => {
    params.append("pin", `${a.lng},${a.lat},${i + 1}`);
  });
  // Center on mean of pins.
  const lat =
    guide.areas.reduce((sum, a) => sum + a.lat, 0) / guide.areas.length;
  const lng =
    guide.areas.reduce((sum, a) => sum + a.lng, 0) / guide.areas.length;
  params.set("center", `${lng},${lat}`);
  params.set("zoom", "11");
  params.set("w", "720");
  params.set("h", "360");
  return `/api/maps/static?${params.toString()}`;
}

/**
 * Enrich an area guide with parallel photo lookups (2.5s budget)
 * and a static map proxy URL.
 */
export async function enrichAreaGuide(
  guide: AreaGuide,
  options: { timeoutMs?: number } = {},
): Promise<AreaGuideWithPhotos> {
  const timeoutMs = options.timeoutMs ?? 2500;
  const photos = await resolveAreaPhotos(
    guide.areas.map((a) => ({
      name: a.name,
      photoQuery: a.photoQuery,
      lat: a.lat,
      lng: a.lng,
    })),
    { timeoutMs },
  );

  const byName = new Map(photos.map((p) => [p.name, p]));
  return {
    city: guide.city,
    overview: guide.overview,
    mapImageUrl: buildStaticMapProxyUrl(guide),
    areas: guide.areas.map((a) => {
      const hit = byName.get(a.name);
      return {
        ...a,
        photoUrl: hit?.photoUrl ?? null,
        photoSource: hit?.source ?? "gradient",
      };
    }),
  };
}

/** Resolve LLM or curated guide, then enrich photos. Never repeats oriented city. */
export async function resolveAreaGuideForTurn(input: {
  destination?: string | null;
  orientedCity?: string | null;
  llmGuide?: unknown;
  readyToBuild?: boolean;
}): Promise<AreaGuideWithPhotos | null> {
  if (!shouldShowAreaGuide(input)) return null;

  const fromLlm = parseAreaGuide(input.llmGuide);
  const guide = fromLlm || curatedAreaGuide(input.destination);
  if (!guide) return null;

  return enrichAreaGuide(guide);
}
