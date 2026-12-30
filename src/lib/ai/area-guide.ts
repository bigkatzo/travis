/**
 * Destination neighborhood orientation for intake chat.
 * Curated city guides + LLM-generated guides for any city + photo enrichment.
 * Zero long em dashes.
 */

import { z } from "zod";
import { properCityName } from "@/lib/ai/multi-city";
import { stripEmDashes } from "@/lib/ai/text-sanitize";
import {
  resolveAreaPhotos,
  type ResolvedAreaPhoto,
} from "@/lib/providers/place-photos";

/** Soft schema: plain required strings + numeric lat/lng. Clamp in parseAreaGuide. */
export const AreaGuideAreaSchema = z.object({
  name: z.string().min(1),
  lat: z.number(),
  lng: z.number(),
  vibe: z.string().min(1),
  bestFor: z.string().min(1),
  stayStyle: z.string().optional(),
  photoQuery: z.string().min(1),
});

export const AreaGuideSchema = z.object({
  city: z.string().min(1),
  overview: z.string().min(1),
  areas: z.array(AreaGuideAreaSchema).min(3).max(4),
  whatsappPollOptions: z.array(z.string().min(1)).optional(),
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
  /** Portable short labels for WhatsApp polls / future share. */
  whatsappPollOptions: string[];
};

/** Decode HTML entities like Guatap&#233; → Guatapé. */

/**
 * Hex entities are ambiguous when the next letter is also a hex digit:
 * "Malasa&#xf1a;" is n-tilde plus "a", not U+0F1A.
 * Prefer the longest prefix that lands in Latin-1 letters, else the full value.
 */
function decodeHexEntity(match: string, hex: string): string {
  const full = Number.parseInt(hex, 16);
  const latin = (n: number) => n >= 0xc0 && n <= 0xff;
  if (hex.length > 2 && !latin(full)) {
    for (let len = Math.min(4, hex.length - 1); len >= 2; len -= 1) {
      const n = Number.parseInt(hex.slice(0, len), 16);
      if (latin(n)) return String.fromCharCode(n) + hex.slice(len);
    }
  }
  return Number.isFinite(full) ? String.fromCharCode(full) : match;
}

export function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : _;
    })
    .replace(/&#x([0-9a-f]+);?/gi, (match, hex: string) => decodeHexEntity(match, hex))
    // Some model output drops the leading "&" and turns ";" into a space:
    // "Malasa#xf1a" / "Sol-Gran V#xed a".
    .replace(/(^|[^&])#x([0-9a-f]{2,4})(;)?( )?/gi, (match, prefix: string, hex: string, semi: string, space: string) => {
      const decoded = decodeHexEntity(match, hex);
      // Drop a space that stands in for the closing ";". Keep it if nothing decoded.
      const unchanged = decoded === hex || decoded === match;
      return prefix + decoded + (space && unchanged ? space : "");
    })
    // Mangled unicode escapes, e.g. "Malasa#00f1a" for Malasaña.
    .replace(/#00([0-9a-f]{2})/gi, (match, hex: string) => {
      const n = Number.parseInt(hex, 16);
      return n >= 0xa0 && n <= 0xff ? String.fromCharCode(n) : match;
    })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => {
      const named = NAMED_HTML_ENTITIES[name];
      return named ?? match;
    });
}

/** Named entities seen in neighborhood names, e.g. Malasa&ntilde;a, Sol-Gran V&iacute;a. */
const NAMED_HTML_ENTITIES: Record<string, string> = {
  ntilde: "ñ",
  Ntilde: "Ñ",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  agrave: "à",
  egrave: "è",
  acirc: "â",
  ecirc: "ê",
  ocirc: "ô",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  ccedil: "ç",
  Ccedil: "Ç",
  oslash: "ø",
  aring: "å",
};

/**
 * Clean area card blurbs without mid-sentence hard slices.
 * Decode entities, normalize dashes, keep complete phrases.
 */
export function clipVibeLine(text: string, _maxWords = 24): string {
  void _maxWords;
  return stripEmDashes(decodeHtmlEntities(text)).trim();
}

function withWhatsappOptions(guide: AreaGuide): AreaGuide {
  const options =
    guide.whatsappPollOptions && guide.whatsappPollOptions.length >= 3
      ? guide.whatsappPollOptions.slice(0, 4).map((o) => o.trim()).filter(Boolean)
      : guide.areas.map((a) => a.name.trim()).slice(0, 4);
  return { ...guide, whatsappPollOptions: options };
}

export function parseAreaGuide(raw: unknown): AreaGuide | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  // Tolerate missing stayStyle / whatsappPollOptions from older payloads.
  const areasRaw = Array.isArray(src.areas) ? src.areas : null;
  if (!areasRaw) return null;
  const normalized = {
    city: src.city,
    overview: src.overview,
    areas: areasRaw.map((a) => {
      if (!a || typeof a !== "object") return a;
      const area = a as Record<string, unknown>;
      return {
        ...area,
        stayStyle:
          typeof area.stayStyle === "string" && area.stayStyle.trim()
            ? area.stayStyle
            : "Mixed stays",
        photoQuery:
          typeof area.photoQuery === "string" && area.photoQuery.trim()
            ? area.photoQuery
            : typeof area.name === "string"
              ? `${area.name} travel`
              : "city neighborhood",
      };
    }),
    whatsappPollOptions: Array.isArray(src.whatsappPollOptions)
      ? src.whatsappPollOptions
      : undefined,
  };
  const parsed = AreaGuideSchema.safeParse(normalized);
  if (!parsed.success) return null;
  const guide = withWhatsappOptions({
    city: decodeHtmlEntities(parsed.data.city.trim()).slice(0, 80),
    overview: clipVibeLine(parsed.data.overview),
    areas: parsed.data.areas.map((a) => ({
      name: decodeHtmlEntities(a.name.trim()).slice(0, 80),
      lat: Math.max(-90, Math.min(90, Number(a.lat) || 0)),
      lng: Math.max(-180, Math.min(180, Number(a.lng) || 0)),
      vibe: clipVibeLine(a.vibe),
      bestFor: clipVibeLine(a.bestFor),
      stayStyle: clipVibeLine(a.stayStyle || "Mixed stays"),
      photoQuery:
        decodeHtmlEntities(a.photoQuery.trim()).slice(0, 160) ||
        `${a.name} travel`,
    })),
    whatsappPollOptions: parsed.data.whatsappPollOptions
      ?.map((o) => decodeHtmlEntities(String(o).trim()).slice(0, 40))
      .filter(Boolean),
  });
  return guide;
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
        stayStyle: "Beachside hotels & flats",
        photoQuery: "Ipanema beach Rio de Janeiro hotels",
      },
      {
        name: "Copacabana",
        lat: -22.9711,
        lng: -43.1823,
        vibe: "Classic beachfront & easy access",
        bestFor: "Central beach strip energy",
        stayStyle: "Beachfront hotels",
        photoQuery: "Copacabana beachfront Rio de Janeiro",
      },
      {
        name: "Santa Teresa",
        lat: -22.9215,
        lng: -43.1888,
        vibe: "Hillside villas & bohemian Carnival",
        bestFor: "Character stay with views",
        stayStyle: "Hillside villas",
        photoQuery: "Santa Teresa Rio de Janeiro hillside villas",
      },
      {
        name: "Lapa",
        lat: -22.9128,
        lng: -43.1796,
        vibe: "Samba nights & street parties",
        bestFor: "One dedicated late night",
        stayStyle: "Central nightlife base",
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
        stayStyle: "Boutique apartments",
        photoQuery: "Principe Real Lisbon gardens boutiques",
      },
      {
        name: "Chiado",
        lat: 38.7108,
        lng: -9.1427,
        vibe: "Evenings shops & cafes",
        bestFor: "Central lively nights",
        stayStyle: "Boutique hotels",
        photoQuery: "Chiado Lisbon streets evening",
      },
      {
        name: "Baixa",
        lat: 38.7115,
        lng: -9.1365,
        vibe: "Flat grid & transit easy",
        bestFor: "First-timer convenience",
        stayStyle: "Central hotels",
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
        stayStyle: "Apartment stays",
        photoQuery: "Chamberi Madrid neighborhood streets",
      },
      {
        name: "Malasaña",
        lat: 40.4265,
        lng: -3.7038,
        vibe: "Bars boutiques & late nights",
        bestFor: "Social evenings nearby",
        stayStyle: "Boutique hotels",
        photoQuery: "Malasana Madrid nightlife streets",
      },
      {
        name: "Retiro",
        lat: 40.4153,
        lng: -3.6844,
        vibe: "Park mornings & museums",
        bestFor: "Quieter polished stay",
        stayStyle: "Polished hotels",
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
        stayStyle: "Business hotels",
        photoQuery: "Shinjuku Tokyo night skyline hotels",
      },
      {
        name: "Shibuya",
        lat: 35.6595,
        lng: 139.7004,
        vibe: "Crossing energy & youth nights",
        bestFor: "Social crew energy",
        stayStyle: "Design hotels",
        photoQuery: "Shibuya crossing Tokyo evening",
      },
      {
        name: "Asakusa",
        lat: 35.7148,
        lng: 139.7967,
        vibe: "Temple mornings & old Tokyo",
        bestFor: "Quieter character stay",
        stayStyle: "Ryokan-style hotels",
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
        lat: 39.1852,
        lng: -106.8218,
        vibe: "Ski-in base & village",
        bestFor: "Powder-first crews",
        stayStyle: "Ski-in lodges",
        photoQuery: "Aspen Mountain ski village Colorado",
      },
      {
        name: "Downtown Aspen",
        lat: 39.1918,
        lng: -106.8158,
        vibe: "Dining shops & apres",
        bestFor: "Walkable evenings",
        stayStyle: "Downtown hotels",
        photoQuery: "Downtown Aspen Colorado streets winter",
      },
      {
        name: "Snowmass",
        lat: 39.213,
        lng: -106.9378,
        vibe: "Bigger terrain & quieter nights",
        bestFor: "Space for a bigger crew",
        stayStyle: "Condo resorts",
        photoQuery: "Snowmass Village Colorado ski resort",
      },
    ],
  },
};

/** The final question decides the topic, even when the opening reacts to something else. */
export function areaDiscussion(reply?: string | null): string | null {
  const text = String(reply || "").replace(/’/g, "'").trim();
  const sentences = (text.match(/[^.!?]+[.!?]*/g) || []).map((s) => s.trim()).filter(Boolean);
  if (!sentences.length) return null;
  const last = sentences[sentences.length - 1]!;
  let focus = last.includes("?") ? last : text;
  if (
    last.includes("?") &&
    sentences.length > 1 &&
    /^(?:so[, ]+)?(?:which (?:one|of (?:these|those|them))|which do you (?:like|prefer)|does (?:that|this)|sounds? (?:good|right)|what do you think|how does (?:that|this) sound|shall we go with)\b/i.test(last)
  ) {
    focus = sentences[sentences.length - 2] + " " + last;
  }
  const area =
    /\b(?:neighbou?rhoods?|barrios?|districts?|home\s*base|parts? of (?:the )?(?:city|town))\b/i.test(focus)
    || /\b(?:where|which (?:area|part|side|spot)|what (?:area|part|side))\b[^.!?]*\b(?:stay|staying|base|based|sleep)\b/i.test(focus)
    || /\b(?:base|based|basing)\s+(?:you|us|yourselves|yourself|your group|the group|everyone|in|around)\b/i.test(focus)
    || /\b(?:your|our|the|a|next)\s+base\b/i.test(focus)
    || /\b(?:which|what)\s+(?:area|zone)\b/i.test(focus)
    || /\b(?:choose|pick|compare|show|these|those)\b[^.!?]*\b(?:areas?|bases?)\b/i.test(focus)
    || /\b(?:d[oó]nde|en qu[eé] (?:zona|barrio))\b[^.!?]*\b(?:qued\w*|aloj\w*|hosped\w*)/i.test(focus)
    || /\bzonas?\b[^.!?]*\b(?:quedarse|alojarse|hospedarse)\b/i.test(focus);
  if (!area) return null;
  const otherTopic =
    /\b(?:street food|restaurants?|dining|eat|eating|restaurantes|comer)\b/i.test(focus)
    || /\b(?:fly|flying)\s+(?:out|from|into)\b/i.test(focus)
    || /\bwhat(?:'s| is) drawing you\b/i.test(focus);
  if (otherTopic && !/\b(?:stay|staying|base|based|home base|sleep|aloj\w*|hosped\w*)\b/i.test(focus)) return null;
  return focus;
}

export function mentionsCity(text: string, city: string): boolean {
  const proper = properCityName(city);
  const names = [proper, city];
  const extra: Record<string, string[]> = {
    "Hong Kong": ["HK", "HKG"],
    "New York": ["NYC"],
    Singapore: ["SG"],
    Guangzhou: ["GZ"],
  };
  names.push(...(extra[proper] || []));
  const words = (s: string) => " " + s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  const haystack = words(text);
  return names.filter(Boolean).some((name) => words(name).trim().length > 0 && haystack.includes(words(name)));
}

/** Normalize a destination string to a curated guide key when available. */
export function areaGuideKeyForDestination(destination?: string | null): string | null {
  const d = (destination || "").toLowerCase().normalize("NFC");
  if (!d) return null;
  if (/rio|carnival|brasil|brazil/.test(d)) return "rio";
  if (/lisbon|lisboa/.test(d)) return "lisbon";
  if (/madrid/.test(d)) return "madrid";
  if (/japan|tokyo|shinjuku|shibuya/.test(d)) return "tokyo";
  if (/aspen|snowmass/.test(d)) return "aspen";
  return null;
}

export function curatedAreaGuide(destination?: string | null): AreaGuide | null {
  const key = areaGuideKeyForDestination(destination);
  if (!key) return null;
  const guide = CURATED[key];
  return guide ? withWhatsappOptions(structuredClone(guide)) : null;
}

/**
 * User is asking to redraw / compare neighborhoods (not just confirming a pick).
 * "Ipanema sounds right, keep it boutique" is CONFIRMING, not refining.
 */
export function signalsAreaGuideRefine(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;

  // Confirming vibe / neighborhood is not a map redraw.
  const confirming =
    /\b(?:sounds right|keep it|love (?:it|that)|that works|works for me|perfect|yes|yeah|yep|solid|let'?s (?:do|go with|lock)|go with|i'?ll take)\b/i.test(
      t,
    );
  const explicitAreaCue =
    /\b(?:show me (?:how )?the areas|how the areas work|compare (?:the )?neighborhoods|show (?:me )?(?:a )?map|other areas|redraw|area guide|different (?:area|neighborhood)|somewhere (?:else|quieter|livelier)|closer to|near(?:er)?(?:\s+to)?|quieter|louder|more (?:central|chill|party)|less touristy)\b/i.test(
      t,
    );
  const mentionsPlaceOrStay =
    /\b(?:area|areas|neighborhood|neighborhoods|district|base|stay|staying|hotel|part of town|central|walkable|quiet|lively|touristy|beach|downtown|old town|shibuya|shinjuku|asakusa|ginza|kyoto|osaka)\b/i.test(
      t,
    );
  const namesProperPlaceAfterCue =
    /\b(?:what about|instead of|how about)\s+(?:staying in\s+)?[A-ZÀ-Þ][a-zà-ÿ]+/.test(t);
  const softAreaAdjust =
    (mentionsPlaceOrStay &&
      /\b(?:what about|instead of|not that|how about)\b/i.test(t)) ||
    namesProperPlaceAfterCue;
  const explicitRedraw = explicitAreaCue || softAreaAdjust;

  if (confirming && !explicitRedraw) return false;
  if (explicitRedraw) return true;
  return false;
}

/** Explicit ask to (re)show the area guide / map. */
export function signalsExplicitAreaGuideRequest(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return /\b(?:show me (?:how )?the areas|how the areas work|compare (?:the )?neighborhoods|show (?:me )?(?:a )?map|other areas|area guide)\b/i.test(
    t,
  );
}

function sameCityKey(a?: string | null, b?: string | null): boolean {
  const ka = areaGuideKeyForDestination(a) || String(a || "").toLowerCase().trim();
  const kb = areaGuideKeyForDestination(b) || String(b || "").toLowerCase().trim();
  if (!ka || !kb) return false;
  return ka === kb;
}

/**
 * Show an area guide when:
 * - first orientation for a destination, OR
 * - user asked to refine neighborhoods, OR
 * - LLM returned a fresh guide (even for non-curated cities)
 * Never show when readyToBuild.
 */
export function shouldShowAreaGuide(input: {
  destination?: string | null;
  orientedCity?: string | null;
  readyToBuild?: boolean;
  userText?: string | null;
  hasLlmGuide?: boolean;
}): boolean {
  if (input.readyToBuild) return false;
  const dest = input.destination?.trim();
  if (!dest && !input.hasLlmGuide) return false;

  // Once a guide was shown, only an explicit question about areas brings it back.
  if (input.orientedCity) {
    return (
      signalsExplicitAreaGuideRequest(input.userText) ||
      asksAboutAreas(input.userText)
    );
  }

  if (signalsAreaGuideRefine(input.userText)) return true;
  return Boolean(dest || input.hasLlmGuide);
}

function asksAboutAreas(text?: string | null): boolean {
  const t = String(text || "").trim();
  if (!t) return false;
  return (
    /\b(?:which|what|where|show|compare|recommend|suggest|other|different|best)\b[^.!?]*\b(?:areas?|neighbou?rhoods?|districts?|barrios?|parts? of town)\b/i.test(t) ||
    /\bwhere (?:should|to|would|could) (?:we |i |you )?stay\b/i.test(t) ||
    /\bcloser to\b/i.test(t) ||
    /\b(?:what about|instead of|how about)\s+(?:staying in\s+)?[A-ZÀ-Þ][a-zà-ÿ]+/.test(t)
  );
}

export function buildStaticMapProxyUrl(guide: AreaGuide): string | null {
  if (!guide.areas.length) return null;
  const params = new URLSearchParams();
  params.set("city", guide.city);
  guide.areas.forEach((a, i) => {
    params.append("pin", `${a.lng},${a.lat},${i + 1}`);
  });
  // 2+ pins: Mapbox `auto` viewport + padding so edge pins (Laureles, etc.) stay framed.
  if (guide.areas.length >= 2) {
    params.set("auto", "1");
    params.set("padding", "48,48,48,48");
  } else {
    const a = guide.areas[0]!;
    params.set("center", `${a.lng},${a.lat}`);
    params.set("zoom", "12");
  }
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
  const base = withWhatsappOptions(guide);
  const photos = await resolveAreaPhotos(
    base.areas.map((a) => ({
      name: a.name,
      photoQuery: a.photoQuery,
      lat: a.lat,
      lng: a.lng,
      city: base.city,
    })),
    { timeoutMs, city: base.city },
  );

  const byName = new Map(photos.map((p) => [p.name, p]));
  return {
    city: base.city,
    overview: base.overview,
    mapImageUrl: buildStaticMapProxyUrl(base),
    whatsappPollOptions: base.whatsappPollOptions || base.areas.map((a) => a.name),
    areas: base.areas.map((a) => {
      const hit = byName.get(a.name);
      return {
        ...a,
        photoUrl: hit?.photoUrl ?? null,
        photoSource: hit?.source ?? "gradient",
      };
    }),
  };
}

/** Local heuristic refine of a curated Rio guide when nightlife/center cues appear. */
export function refineCuratedGuide(
  guide: AreaGuide,
  userText?: string | null,
): AreaGuide {
  const t = String(userText || "").toLowerCase();
  if (!t) return withWhatsappOptions(guide);

  if (/santa teresa/.test(t) && /rio|carnival|brazil|brasil/i.test(guide.city)) {
    const santa = guide.areas.find((a) => /santa teresa/i.test(a.name));
    const others = guide.areas.filter((a) => !/santa teresa/i.test(a.name));
    if (santa) {
      return withWhatsappOptions({
        ...guide,
        overview:
          "Shifted toward Santa Teresa for hillside Carnival energy, with Zona Sul still in reach for beach clubs.",
        areas: [santa, ...others].slice(0, 4),
      });
    }
  }

  if (/nightlife|clubs|party|zona sul|ipanema|leblon/.test(t) && /rio/i.test(guide.city)) {
    const ranked = [...guide.areas].sort((a, b) => {
      const score = (x: AreaGuideArea) =>
        /ipanema|leblon|lapa|copa/i.test(x.name) ? 0 : 1;
      return score(a) - score(b);
    });
    return withWhatsappOptions({
      ...guide,
      overview:
        "Shifted toward the nightlife hubs so you can compare beach-base clubs vs inland late nights.",
      areas: ranked.slice(0, 4),
    });
  }

  if (/quiet|quieter|calm|chill/.test(t)) {
    return withWhatsappOptions({
      ...guide,
      overview: `Pulled the quieter bases in ${guide.city} forward so the crew can compare calmer home bases.`,
    });
  }

  if (/center|centre|central/.test(t)) {
    return withWhatsappOptions({
      ...guide,
      overview: `Pulled the more central bases in ${guide.city} forward for easier nights out.`,
    });
  }

  return withWhatsappOptions(guide);
}

/** Resolve LLM or curated guide, then enrich photos. Supports refine re-shows. */
export async function resolveAreaGuideForTurn(input: {
  destination?: string | null;
  orientedCity?: string | null;
  llmGuide?: unknown;
  readyToBuild?: boolean;
  userText?: string | null;
}): Promise<AreaGuideWithPhotos | null> {
  const fromLlm = parseAreaGuide(input.llmGuide);
  const show = shouldShowAreaGuide({
    destination: input.destination,
    orientedCity: input.orientedCity,
    readyToBuild: input.readyToBuild,
    userText: input.userText,
    hasLlmGuide: Boolean(fromLlm),
  });
  if (!show) return null;

  if (!fromLlm) return null;
  return enrichAreaGuide(fromLlm);
}
