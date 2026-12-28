/**
 * Curation Source Library: trusted editorial & local guides Travis checks
 * for the "real sauce." Global authorities plus place-tagged regional lists
 * (e.g. La Guia del Taco in Mexico). Zero long em dashes.
 */

import type {
  DietaryProfile,
  TripArchetype,
} from "@/lib/ai/taste-engine";

export type CurationScope = "global" | "country" | "city";

export type CurationCategory =
  | "fine_dining"
  | "street_food"
  | "bars_nightlife"
  | "coffee_bakery"
  | "design_hotels"
  | "insider_gems"
  | "vegan_plant_based"
  | "music_clubs"
  | "social_tastemakers";

/** How a diner / activity / stay can be booked once taste picks it. */
export type BookingChannel =
  | "direct_travis"
  | "opentable"
  | "resy"
  | "sevenrooms"
  | "thefork"
  | "tock"
  | "official_site"
  | "walk_in";

export type DiningBookingLink = {
  channel: BookingChannel;
  /** Deep link or search URL for the regional table engine / official site. */
  bookingUrl: string;
  label: string;
  regionHint: string;
};

export type CuratedPickHandoff = {
  name: string;
  city?: string;
  country?: string;
  /** Never block a great gem just because it is off Nuitee/Duffel/Travala. */
  bookableInEngine: boolean;
  bookingChannel: BookingChannel;
  bookingUrl: string;
  mapsUrl?: string;
  officialSiteUrl?: string;
  source?: "editorial" | "social_tastemaker" | "friend_rec" | "engine";
  discoveryTier?: "iconic" | "insider" | "friend_pick";
};

export type CurationSource = {
  id: string;
  name: string;
  /** Real domain / address to check. */
  url: string;
  scope: CurationScope;
  /** ISO country codes when scope is country or city (e.g. ["MX"]). */
  countries: string[];
  /** City names when more relevant to specific places. */
  cities: string[];
  categories: CurationCategory[];
  /** Archetypes that especially benefit from this source. Empty = broadly useful. */
  archetypes: TripArchetype[];
  /** One-line note on why savvy travelers trust it. */
  trustSignal: string;
};

export type CurationLookupInput = {
  destination?: string;
  country?: string;
  archetype?: TripArchetype;
  dietary?: DietaryProfile[];
  categories?: CurationCategory[];
  limit?: number;
};

export type RankedCurationSource = CurationSource & {
  score: number;
  matchReasons: string[];
};

/** Seeded library: global + regional / local authorities. */
export const CURATION_SOURCES: CurationSource[] = [
  // --- Global ---
  {
    id: "michelin",
    name: "Michelin Guide / Bib Gourmand",
    url: "https://guide.michelin.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["fine_dining", "insider_gems"],
    archetypes: ["food_culture", "honeymoon_romance", "friends_couples"],
    trustSignal:
      "Editorial stars and Bib Gourmand value picks, not review-count popularity.",
  },
  {
    id: "worlds_50_best",
    name: "World's 50 Best / 50 Best Discovery",
    url: "https://www.theworlds50best.com/discovery",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["fine_dining", "insider_gems"],
    archetypes: ["food_culture", "honeymoon_romance"],
    trustSignal: "Global craft signal plus emerging Discovery kitchens.",
  },
  {
    id: "eater",
    name: "Eater",
    url: "https://www.eater.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["fine_dining", "street_food", "insider_gems", "bars_nightlife"],
    archetypes: ["food_culture", "friends_weekend", "party_nightlife"],
    trustSignal: "City heat maps edited by people who eat for a living.",
  },
  {
    id: "infatuation",
    name: "The Infatuation",
    url: "https://www.theinfatuation.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["fine_dining", "bars_nightlife", "insider_gems"],
    archetypes: [
      "friends_weekend",
      "friends_couples",
      "food_culture",
      "party_nightlife",
    ],
    trustSignal: "Opinionated city guides with clear vibe matching.",
  },
  {
    id: "conde_nast_traveler",
    name: "Conde Nast Traveler",
    url: "https://www.cntraveler.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["design_hotels", "fine_dining", "insider_gems"],
    archetypes: ["honeymoon_romance", "food_culture", "solo"],
    trustSignal: "Strong hotel and destination craft signal for once-in-a-trip picks.",
  },
  {
    id: "monocle",
    name: "Monocle",
    url: "https://monocle.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["design_hotels", "coffee_bakery", "insider_gems"],
    archetypes: ["food_culture", "solo", "honeymoon_romance"],
    trustSignal: "Design, retail, and city-quality lens beyond tourist funnels.",
  },
  {
    id: "resident_advisor",
    name: "Resident Advisor",
    url: "https://ra.co",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["music_clubs", "bars_nightlife"],
    archetypes: ["party_nightlife", "bachelor_bachelorette"],
    trustSignal: "Trusted electronic and club calendar for real nightlife, not tourist pubs.",
  },
  {
    id: "happycow",
    name: "HappyCow",
    url: "https://www.happycow.net",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["vegan_plant_based", "insider_gems"],
    archetypes: ["food_culture", "friends_weekend", "solo", "family"],
    trustSignal:
      "Best first pass for vegan and mixed-group plant options in meat-heavy cities.",
  },
  {
    id: "localized_social_tastemakers",
    name: "Localized social tastemakers (TikTok / IG)",
    url: "https://www.instagram.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["social_tastemakers", "insider_gems", "street_food", "bars_nightlife"],
    archetypes: [
      "friends_weekend",
      "party_nightlife",
      "food_culture",
      "bachelor_bachelorette",
      "solo",
    ],
    trustSignal:
      "Neighborhood food, nightlife, and creator signals that editorial lists often miss; verify on Places before locking.",
  },

  // --- Mexico ---
  {
    id: "guia_del_taco",
    name: "La Guia del Taco / Tacopedia",
    url: "https://www.laguiadeltaco.com",
    scope: "country",
    countries: ["MX"],
    cities: ["Mexico City", "Tulum", "Oaxaca", "Guadalajara", "Monterrey", "Puebla"],
    categories: ["street_food", "insider_gems"],
    archetypes: ["food_culture", "friends_weekend", "solo", "adventure"],
    trustSignal: "The real taco map of Mexico, not tourist-corridor stands.",
  },
  {
    id: "guia_mexico_gastronomico",
    name: "Guia Mexico Gastronomico",
    url: "https://www.culinariamexicana.com.mx",
    scope: "country",
    countries: ["MX"],
    cities: ["Mexico City", "Oaxaca", "Merida", "Guadalajara", "Puebla"],
    categories: ["fine_dining", "street_food", "insider_gems"],
    archetypes: ["food_culture", "friends_couples", "honeymoon_romance"],
    trustSignal: "National culinary authority for Mexico beyond hotel recommendations.",
  },
  {
    id: "marco_beteta",
    name: "Marco Beteta",
    url: "https://www.marcobeteta.com",
    scope: "country",
    countries: ["MX"],
    cities: ["Mexico City", "Tulum", "Cancun", "Los Cabos", "Guadalajara"],
    categories: ["fine_dining", "design_hotels", "insider_gems"],
    archetypes: ["food_culture", "honeymoon_romance", "friends_couples"],
    trustSignal: "Long-running Mexico restaurant authority with city-level taste.",
  },
  {
    id: "local_mx",
    name: "Local.mx",
    url: "https://local.mx",
    scope: "country",
    countries: ["MX"],
    cities: ["Mexico City", "Tulum", "Oaxaca", "Guadalajara"],
    categories: ["insider_gems", "bars_nightlife", "coffee_bakery", "street_food"],
    archetypes: ["friends_weekend", "food_culture", "party_nightlife", "solo"],
    trustSignal: "Neighborhood-level Mexico City and regional culture picks.",
  },
  {
    id: "chilango",
    name: "Chilango",
    url: "https://www.chilango.com",
    scope: "city",
    countries: ["MX"],
    cities: ["Mexico City"],
    categories: ["street_food", "bars_nightlife", "insider_gems", "music_clubs"],
    archetypes: ["friends_weekend", "party_nightlife", "food_culture"],
    trustSignal: "CDMX local desk for food, bars, and what is actually happening.",
  },

  // --- Spain ---
  {
    id: "guia_repsol",
    name: "Guia Repsol & Soletes",
    url: "https://www.guiarepsol.com",
    scope: "country",
    countries: ["ES"],
    cities: ["Madrid", "Barcelona", "Seville", "Valencia", "San Sebastian", "Bilbao"],
    categories: ["fine_dining", "street_food", "insider_gems"],
    archetypes: ["food_culture", "friends_weekend", "friends_couples", "family"],
    trustSignal: "Spain's trusted national guide; Soletes flag exceptional value.",
  },
  {
    id: "macarfi",
    name: "Macarfi",
    url: "https://www.macarfi.com",
    scope: "country",
    countries: ["ES"],
    cities: ["Madrid", "Barcelona", "Valencia"],
    categories: ["fine_dining", "insider_gems"],
    archetypes: ["food_culture", "friends_couples", "honeymoon_romance"],
    trustSignal: "Independent Spanish restaurant ranking loved by locals.",
  },
  {
    id: "tapas_magazine",
    name: "Tapas Magazine",
    url: "https://www.tapasmagazine.es",
    scope: "country",
    countries: ["ES"],
    cities: ["Madrid", "Barcelona", "San Sebastian", "Seville"],
    categories: ["fine_dining", "street_food", "insider_gems"],
    archetypes: ["food_culture", "friends_weekend"],
    trustSignal: "Spanish gastronomy editorial with regional depth.",
  },

  // --- Argentina ---
  {
    id: "pickup_the_fork",
    name: "Pick Up The Fork",
    url: "https://pickupthefork.com",
    scope: "country",
    countries: ["AR"],
    cities: ["Buenos Aires", "Mendoza"],
    categories: ["fine_dining", "insider_gems", "bars_nightlife"],
    archetypes: ["food_culture", "friends_weekend", "honeymoon_romance"],
    trustSignal: "English-friendly BA dining authority beyond tourist parrillas.",
  },
  {
    id: "fondo_de_olla",
    name: "Fondo de Olla",
    url: "https://fondodeolla.com",
    scope: "country",
    countries: ["AR"],
    cities: ["Buenos Aires"],
    categories: ["fine_dining", "insider_gems", "street_food"],
    archetypes: ["food_culture", "friends_weekend"],
    trustSignal: "Local BA food writing that tracks where porteños actually eat.",
  },
  {
    id: "guia_oleo",
    name: "Guia Oleo",
    url: "https://www.guiaoleo.com.ar",
    scope: "country",
    countries: ["AR"],
    cities: ["Buenos Aires", "Cordoba", "Rosario", "Mendoza"],
    categories: ["fine_dining", "insider_gems"],
    archetypes: ["food_culture", "friends_couples", "family"],
    trustSignal: "Argentina's long-running restaurant guide with local ratings.",
  },

  // --- France ---
  {
    id: "le_fooding",
    name: "Le Fooding",
    url: "https://lefooding.com",
    scope: "country",
    countries: ["FR"],
    cities: ["Paris", "Lyon", "Marseille", "Bordeaux", "Nice"],
    categories: ["fine_dining", "insider_gems", "bars_nightlife"],
    archetypes: ["food_culture", "friends_weekend", "honeymoon_romance", "solo"],
    trustSignal: "Independent French tables beyond the tourist bistrot loop.",
  },
  {
    id: "paris_by_mouth",
    name: "Paris by Mouth",
    url: "https://parisbymouth.com",
    scope: "city",
    countries: ["FR"],
    cities: ["Paris"],
    categories: ["fine_dining", "street_food", "coffee_bakery", "insider_gems"],
    archetypes: ["food_culture", "honeymoon_romance", "friends_couples"],
    trustSignal: "Hyperlocal Paris food desk for markets, bakeries, and real reservations.",
  },

  // --- Japan ---
  {
    id: "tabelog",
    name: "Tabelog",
    url: "https://tabelog.com",
    scope: "country",
    countries: ["JP"],
    cities: ["Tokyo", "Osaka", "Kyoto", "Fukuoka", "Sapporo"],
    categories: ["fine_dining", "street_food", "insider_gems", "coffee_bakery"],
    archetypes: ["food_culture", "solo", "friends_weekend"],
    trustSignal: "Japan's local rating system; often sharper than global review sites.",
  },
  {
    id: "pocket_concierge",
    name: "Pocket Concierge",
    url: "https://www.pocket-concierge.jp",
    scope: "country",
    countries: ["JP"],
    cities: ["Tokyo", "Osaka", "Kyoto"],
    categories: ["fine_dining"],
    archetypes: ["food_culture", "honeymoon_romance", "friends_couples"],
    trustSignal: "Reliable path to hard-to-book Tokyo and Kyoto tables.",
  },

  // --- Italy ---
  {
    id: "gambero_rosso",
    name: "Gambero Rosso",
    url: "https://www.gamberorosso.it",
    scope: "country",
    countries: ["IT"],
    cities: ["Rome", "Milan", "Florence", "Naples", "Turin", "Bologna"],
    categories: ["fine_dining", "insider_gems"],
    archetypes: ["food_culture", "friends_couples", "honeymoon_romance"],
    trustSignal: "Italy's authoritative wine and restaurant scoring tradition.",
  },
  {
    id: "slow_food_osterie",
    name: "Osterie d'Italia / Slow Food",
    url: "https://www.slowfood.it",
    scope: "country",
    countries: ["IT"],
    cities: ["Rome", "Florence", "Bologna", "Turin", "Naples", "Palermo"],
    categories: ["street_food", "insider_gems", "fine_dining"],
    archetypes: ["food_culture", "family", "adventure", "friends_weekend"],
    trustSignal: "Slow Food osterie list for honest regional cooking over tourist menus.",
  },

  // --- Portugal ---
  {
    id: "mesa_marcada",
    name: "Mesa Marcada",
    url: "https://www.mesamarcada.pt",
    scope: "country",
    countries: ["PT"],
    cities: ["Lisbon", "Porto", "Faro"],
    categories: ["fine_dining", "insider_gems"],
    archetypes: ["food_culture", "friends_weekend", "honeymoon_romance"],
    trustSignal: "Portuguese restaurant writing locals actually follow.",
  },
  {
    id: "boa_cama_boa_mesa",
    name: "Boa Cama Boa Mesa",
    url: "https://boacamaboamesa.expresso.pt",
    scope: "country",
    countries: ["PT"],
    cities: ["Lisbon", "Porto", "Algarve", "Funchal"],
    categories: ["fine_dining", "design_hotels", "insider_gems"],
    archetypes: ["food_culture", "honeymoon_romance", "friends_couples"],
    trustSignal: "Expresso group guide covering stays and tables across Portugal.",
  },

  // --- UK ---
  {
    id: "vittles",
    name: "Vittles",
    url: "https://www.vittlesmagazine.com",
    scope: "country",
    countries: ["GB"],
    cities: ["London", "Manchester", "Birmingham", "Glasgow"],
    categories: ["street_food", "insider_gems", "fine_dining"],
    archetypes: ["food_culture", "friends_weekend", "solo"],
    trustSignal: "Sharp UK food writing that digs past West End tourist maps.",
  },
  {
    id: "hot_dinners",
    name: "Hot Dinners",
    url: "https://www.hot-dinners.com",
    scope: "city",
    countries: ["GB"],
    cities: ["London"],
    categories: ["fine_dining", "insider_gems", "bars_nightlife"],
    archetypes: ["food_culture", "friends_couples", "party_nightlife"],
    trustSignal: "London openings and bookings radar for people who eat out constantly.",
  },

  // --- Israel ---
  {
    id: "secret_tel_aviv",
    name: "Secret Tel Aviv",
    url: "https://secrettelaviv.com",
    scope: "city",
    countries: ["IL"],
    cities: ["Tel Aviv", "Jaffa"],
    categories: ["insider_gems", "bars_nightlife", "fine_dining", "street_food"],
    archetypes: ["friends_weekend", "food_culture", "party_nightlife", "solo"],
    trustSignal: "Local Tel Aviv desk for new openings and neighborhood energy.",
  },
  {
    id: "timeout_tel_aviv",
    name: "Time Out Tel Aviv",
    url: "https://www.timeout.com/israel/tel-aviv",
    scope: "city",
    countries: ["IL"],
    cities: ["Tel Aviv", "Jaffa"],
    categories: ["bars_nightlife", "insider_gems", "street_food", "music_clubs"],
    archetypes: ["friends_weekend", "party_nightlife", "food_culture"],
    trustSignal: "Local Time Out editors for what is on now in Tel Aviv.",
  },
];

/** Country aliases from free-text destinations. */
const COUNTRY_HINTS: Array<{ match: RegExp; code: string }> = [
  { match: /\bmexico\b|\bcmx\b|\btulum\b|\boaxaca\b|\bcancun\b|\bguadalajara\b|\bpuebla\b|\bmonterrey\b|\bmerida\b|\blos cabos\b/i, code: "MX" },
  { match: /\bspain\b|\bmadrid\b|\bbarcelona\b|\bseville\b|\bsevilla\b|\bvalencia\b|\bsan sebastian\b|\bbilbao\b/i, code: "ES" },
  { match: /\bargentina\b|\bbuenos aires\b|\bmendoza\b|\bcordoba\b|\brosario\b/i, code: "AR" },
  { match: /\bfrance\b|\bparis\b|\blyon\b|\bmarseille\b|\bbordeaux\b|\bnice\b/i, code: "FR" },
  { match: /\bjapan\b|\btokyo\b|\bosaka\b|\bkyoto\b|\bfukuoka\b|\bsapporo\b|\bniseko\b/i, code: "JP" },
  { match: /\bitaly\b|\brome\b|\bmilan\b|\bflorence\b|\bnaples\b|\bturin\b|\bbologna\b|\bpalermo\b/i, code: "IT" },
  { match: /\bportugal\b|\blisbon\b|\blisboa\b|\bporto\b|\balgarve\b|\bfaro\b|\bfunchal\b/i, code: "PT" },
  { match: /\bunited kingdom\b|\buk\b|\blondon\b|\bmanchester\b|\bbirmingham\b|\bglasgow\b|\bengland\b|\bscotland\b/i, code: "GB" },
  { match: /\bisrael\b|\btel aviv\b|\bjaffa\b|\byaffo\b/i, code: "IL" },
];

const CITY_ALIASES: Array<{ match: RegExp; city: string; code: string }> = [
  { match: /\bmexico city\b|\bcmx\b|\bciudad de mexico\b/i, city: "Mexico City", code: "MX" },
  { match: /\btulum\b/i, city: "Tulum", code: "MX" },
  { match: /\boaxaca\b/i, city: "Oaxaca", code: "MX" },
  { match: /\bmadrid\b/i, city: "Madrid", code: "ES" },
  { match: /\bbarcelona\b/i, city: "Barcelona", code: "ES" },
  { match: /\bbuenos aires\b|\bba\b/i, city: "Buenos Aires", code: "AR" },
  { match: /\bparis\b/i, city: "Paris", code: "FR" },
  { match: /\btokyo\b/i, city: "Tokyo", code: "JP" },
  { match: /\bkyoto\b/i, city: "Kyoto", code: "JP" },
  { match: /\blisbon\b|\blisboa\b/i, city: "Lisbon", code: "PT" },
  { match: /\blondon\b/i, city: "London", code: "GB" },
  { match: /\btel aviv\b/i, city: "Tel Aviv", code: "IL" },
];

export function inferCountryCode(input: {
  destination?: string;
  country?: string;
}): string | undefined {
  const country = (input.country || "").trim().toUpperCase();
  if (country.length === 2) return country;
  const hay = [input.destination, input.country].filter(Boolean).join(" ");
  if (!hay) return undefined;
  for (const row of CITY_ALIASES) {
    if (row.match.test(hay)) return row.code;
  }
  for (const row of COUNTRY_HINTS) {
    if (row.match.test(hay)) return row.code;
  }
  return undefined;
}

export function inferCityName(destination?: string): string | undefined {
  if (!destination) return undefined;
  for (const row of CITY_ALIASES) {
    if (row.match.test(destination)) return row.city;
  }
  // Fall back to first comma-separated token.
  const token = destination.split(",")[0]?.trim();
  return token || undefined;
}

function categoriesForDietary(diets?: DietaryProfile[]): CurationCategory[] {
  const out: CurationCategory[] = [];
  if (!diets?.length) return out;
  if (
    diets.includes("vegan") ||
    diets.includes("vegetarian") ||
    diets.includes("mixed_group")
  ) {
    out.push("vegan_plant_based");
  }
  return out;
}

function categoriesForArchetype(
  archetype?: TripArchetype,
): CurationCategory[] {
  switch (archetype) {
    case "party_nightlife":
    case "bachelor_bachelorette":
      return ["bars_nightlife", "music_clubs", "insider_gems", "social_tastemakers"];
    case "honeymoon_romance":
      return ["fine_dining", "design_hotels", "insider_gems"];
    case "food_culture":
      return [
        "fine_dining",
        "street_food",
        "insider_gems",
        "coffee_bakery",
        "social_tastemakers",
      ];
    case "ski":
    case "adventure":
      return ["insider_gems", "design_hotels"];
    case "family":
      return ["insider_gems", "street_food"];
    case "friends_weekend":
    case "friends_couples":
      return [
        "insider_gems",
        "fine_dining",
        "bars_nightlife",
        "social_tastemakers",
      ];
    case "solo":
      return ["insider_gems", "coffee_bakery", "street_food", "social_tastemakers"];
    default:
      return ["insider_gems", "fine_dining", "social_tastemakers"];
  }
}

/**
 * Ranked global + destination-specific curation sources for a trip.
 * Mexico City / Tulum pull Michelin + Guia Mexico Gastronomico + La Guia del Taco / Local.mx.
 * Madrid pulls Michelin + Guia Repsol Soletes + Macarfi.
 * Vegan / mixed trips pull HappyCow alongside local food guides.
 */
export function getCurationSourcesForTrip(
  input: CurationLookupInput,
): RankedCurationSource[] {
  const country = inferCountryCode(input);
  const city = inferCityName(input.destination);
  const diets = input.dietary || [];
  const wantedCategories = new Set<CurationCategory>([
    ...(input.categories || []),
    ...categoriesForArchetype(input.archetype),
    ...categoriesForDietary(diets),
  ]);
  const limit = input.limit ?? 8;

  const ranked: RankedCurationSource[] = CURATION_SOURCES.map((source) => {
    let score = 0;
    const matchReasons: string[] = [];

    if (source.scope === "global") {
      score += 20;
      matchReasons.push("global authority");
    }

    if (source.scope !== "global") {
      if (country && source.countries.includes(country)) {
        score += source.scope === "city" ? 40 : 50;
        matchReasons.push(`country:${country}`);
      } else {
        // No destination country, or wrong country: keep regionals out of the shortlist.
        score -= 100;
      }
    }

    if (city && source.cities.some((c) => c.toLowerCase() === city.toLowerCase())) {
      score += 35;
      matchReasons.push(`city:${city}`);
    } else if (
      city &&
      source.cities.some((c) =>
        city.toLowerCase().includes(c.toLowerCase()) ||
        c.toLowerCase().includes(city.toLowerCase()),
      )
    ) {
      score += 25;
      matchReasons.push(`city-fuzzy:${city}`);
    }

    const categoryHits = source.categories.filter((c) => wantedCategories.has(c));
    if (categoryHits.length) {
      score += categoryHits.length * 8;
      matchReasons.push(`categories:${categoryHits.join(",")}`);
    }

    if (
      input.archetype &&
      source.archetypes.includes(input.archetype)
    ) {
      score += 12;
      matchReasons.push(`archetype:${input.archetype}`);
    }

    if (
      (diets.includes("vegan") ||
        diets.includes("vegetarian") ||
        diets.includes("mixed_group")) &&
      source.categories.includes("vegan_plant_based")
    ) {
      score += 30;
      matchReasons.push("dietary:plant");
    }

    if (
      (input.archetype === "party_nightlife" ||
        input.archetype === "bachelor_bachelorette") &&
      source.categories.includes("music_clubs")
    ) {
      score += 15;
      matchReasons.push("nightlife");
    }

    // Always boost core global authorities so they survive the limit.
    if (source.id === "michelin" || source.id === "worlds_50_best") {
      score += 25;
      matchReasons.push("core-global");
    }

    return { ...source, score, matchReasons };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  // Interleave locals + globals so Michelin / HappyCow are never crowded out.
  const globals = ranked.filter((s) => s.scope === "global");
  const locals = ranked.filter((s) => s.scope !== "global");
  const merged: RankedCurationSource[] = [];
  const maxLocals = Math.max(1, Math.ceil(limit * 0.6));
  const maxGlobals = Math.max(2, limit - maxLocals);
  merged.push(...locals.slice(0, maxLocals), ...globals.slice(0, maxGlobals));
  // If we still have room, fill from remaining ranked.
  for (const row of ranked) {
    if (merged.length >= limit) break;
    if (!merged.some((m) => m.id === row.id)) merged.push(row);
  }
  return merged.slice(0, limit);
}

/** Prompt-ready block listing authorities Travis should check for this trip. */
export function formatCurationSourcesForPrompt(
  sources: RankedCurationSource[],
): string {
  if (!sources.length) {
    return "Curation sources: use Michelin, World's 50 Best Discovery, Eater, Infatuation, and strong local guides for the destination.";
  }
  const lines = sources.map((s) => {
    const place =
      s.scope === "global"
        ? "global"
        : s.cities.slice(0, 3).join(", ") || s.countries.join(",");
    return `- ${s.name} (${s.url}) [${place}]: ${s.trustSignal}`;
  });
  return [
    "Check these curation sources for this trip (cite them when pitching picks):",
    ...lines,
  ].join("\n");
}

export function buildCurationSourcesPromptBlock(input: CurationLookupInput): string {
  const block = formatCurationSourcesForPrompt(getCurationSourcesForTrip(input));
  return [
    block,
    "Curated discovery pipeline:",
    "1) Taste engine + curation sources + localized social tastemakers decide WHAT to recommend.",
    "2) Resolve and verify those exact spots on Google Places and booking engines (never invent addresses).",
    "3) Never drop a great gem just because it is missing from Nuitee, Duffel, or Travala. Hand off via OpenTable, Resy, SevenRooms, TheFork, Tock, official site, or walk-in.",
    "4) Friend recommendations (userRecommendations) always float to the top tagged friend_pick.",
  ].join("\n");
}

function encodeQuery(value: string): string {
  return encodeURIComponent(value.trim());
}

/**
 * Regional dining-reservation helper.
 * Mexico/US/UK/global -> OpenTable (+ SevenRooms for beach-club cities).
 * Spain/France/Italy/Portugal -> TheFork.
 * US/London -> Resy as a strong alternate.
 * Tasting-menu energy -> Tock.
 * Always include official_site / maps-style walk_in fallbacks so off-engine gems stay bookable.
 */
export function getDiningBookingLinks(
  placeName: string,
  city?: string,
  country?: string,
): DiningBookingLink[] {
  const countryCode = inferCountryCode({ destination: city, country }) ||
    (country && country.length === 2 ? country.toUpperCase() : undefined);
  const place = placeName.trim();
  const where = [place, city].filter(Boolean).join(" ");
  const q = encodeQuery(where || place);
  const links: DiningBookingLink[] = [];

  const beachClubCity =
    /tulum|miami|ibiza|cancun|mykonos|santorini/i.test(`${city || ""} ${place}`);
  const tastingMenu =
    /tasting|omakase|kaiseki|counter|chef.?s table/i.test(place);

  const push = (link: DiningBookingLink) => {
    if (!links.some((l) => l.channel === link.channel)) links.push(link);
  };

  if (countryCode === "ES" || countryCode === "FR" || countryCode === "IT" || countryCode === "PT") {
    push({
      channel: "thefork",
      bookingUrl: `https://www.thefork.com/search?query=${q}`,
      label: "TheFork",
      regionHint: "Spain / France / Italy / Portugal",
    });
  }

  if (
    !countryCode ||
    countryCode === "MX" ||
    countryCode === "US" ||
    countryCode === "GB" ||
    countryCode === "CA" ||
    countryCode === "AU"
  ) {
    push({
      channel: "opentable",
      bookingUrl: `https://www.opentable.com/s?term=${q}`,
      label: "OpenTable",
      regionHint: "Mexico / US / UK / global",
    });
  }

  if (countryCode === "US" || countryCode === "GB" || /london|new york|nyc|los angeles/i.test(city || "")) {
    push({
      channel: "resy",
      bookingUrl: `https://resy.com/cities?query=${q}`,
      label: "Resy",
      regionHint: "US / London",
    });
  }

  if (beachClubCity || countryCode === "MX") {
    push({
      channel: "sevenrooms",
      bookingUrl: `https://www.sevenrooms.com/explore?query=${q}`,
      label: "SevenRooms",
      regionHint: "Beach clubs / hospitality (Tulum, Miami, Ibiza)",
    });
  }

  if (tastingMenu) {
    push({
      channel: "tock",
      bookingUrl: `https://www.exploretock.com/search?q=${q}`,
      label: "Tock",
      regionHint: "Tasting menus",
    });
  }

  // Always preserve off-engine handoff paths.
  push({
    channel: "official_site",
    bookingUrl: `https://www.google.com/search?q=${encodeQuery(`${where} official site reservation`)}`,
    label: "Official site",
    regionHint: "Direct",
  });
  push({
    channel: "walk_in",
    bookingUrl: `https://www.google.com/maps/search/?api=1&query=${q}`,
    label: "Google Maps / walk-in",
    regionHint: "Verify hours and pin",
  });

  return links;
}

/** Build a never-block handoff card for a curated dining/activity pick. */
export function buildCuratedPickHandoff(input: {
  name: string;
  city?: string;
  country?: string;
  bookableInEngine?: boolean;
  officialSiteUrl?: string;
  source?: CuratedPickHandoff["source"];
  discoveryTier?: CuratedPickHandoff["discoveryTier"];
  preferChannel?: BookingChannel;
}): CuratedPickHandoff {
  const links = getDiningBookingLinks(input.name, input.city, input.country);
  const preferred =
    (input.preferChannel &&
      links.find((l) => l.channel === input.preferChannel)) ||
    links[0]!;
  return {
    name: input.name,
    city: input.city,
    country: input.country,
    bookableInEngine: Boolean(input.bookableInEngine),
    bookingChannel: preferred.channel,
    bookingUrl: preferred.bookingUrl,
    mapsUrl: links.find((l) => l.channel === "walk_in")?.bookingUrl,
    officialSiteUrl:
      input.officialSiteUrl ||
      links.find((l) => l.channel === "official_site")?.bookingUrl,
    source: input.source || "editorial",
    discoveryTier: input.discoveryTier || "insider",
  };
}
