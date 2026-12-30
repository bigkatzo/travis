/**
 * Travis Curated Personality & Savvy-Friend Taste Engine.
 * Trip archetypes, dietary / mixed-group intelligence, and "real sauce" curation.
 * Zero long em dashes.
 */

import {
  buildCurationSourcesPromptBlock,
  getCurationSourcesForTrip,
  type CurationCategory,
} from "@/lib/ai/curation-sources";

export type TripArchetype =
  | "bachelor_bachelorette"
  | "honeymoon_romance"
  | "solo"
  | "friends_weekend"
  | "friends_couples"
  | "ski"
  | "adventure"
  | "party_nightlife"
  | "family"
  | "food_culture";

export type DietaryProfile =
  | "omnivore"
  | "vegan"
  | "vegetarian"
  | "pescatarian"
  | "kosher"
  | "halal"
  | "gluten_free"
  | "mixed_group";

export type DiscoveryStyle = "iconic" | "balanced" | "insider";

export type DiscoveryTag = "iconic" | "insider";

export type CurationAuthority =
  | "michelin"
  | "bib_gourmand"
  | "worlds_50_best"
  | "50_best_discovery"
  | "infatuation"
  | "eater"
  | "le_fooding"
  | "timeout_local"
  | "regional_guide"
  | "neighborhood_tastemaker";

export type ArchetypePlaybook = {
  id: TripArchetype;
  label: string;
  detectionHints: string[];
  signatureQuestions: string[];
  stayStrategy: string;
  pacing: string;
  antiPatterns: string[];
};

export type DietaryRule = {
  id: DietaryProfile;
  label: string;
  matchingLogic: string;
  mixedGroupNotes?: string;
};

export type CurationSignal = {
  id: CurationAuthority;
  label: string;
  tier: 1 | 2 | 3;
  whyTrusted: string;
};

export type DiscoveryMix = {
  style: DiscoveryStyle;
  iconicShare: number;
  insiderShare: number;
  pitch: string;
};

export type CuratedQuery = {
  q: string;
  tag: DiscoveryTag;
  editorialCue?: string;
};

export type TasteProfileSlice = {
  archetype?: TripArchetype;
  dietary?: DietaryProfile[];
  mixedGroup: boolean;
  dietaryNotes?: string;
  discoveryStyle: DiscoveryStyle;
};

/** Canonical archetype playbooks. */
export const ARCHETYPE_PLAYBOOKS: Record<TripArchetype, ArchetypePlaybook> = {
  bachelor_bachelorette: {
    id: "bachelor_bachelorette",
    label: "Bachelor / Bachelorette",
    detectionHints: [
      "bachelor",
      "bachelorette",
      "hen party",
      "stag",
      "stag do",
      "hen do",
      "last hurrah",
    ],
    signatureQuestions: [
      "Is this a wild send-off or a chill celebration weekend?",
      "Any must-do nightlife, or is the villa + pool the main event?",
      "Private bedrooms or is crashing together fine?",
    ],
    stayStrategy:
      "Shared villa or hotel block with a pool and common space; private rooms if the crew wants sleep after late nights.",
    pacing:
      "Late mornings, one anchor dinner, nightlife or a day-club block, recovery buffer before flights.",
    antiPatterns: [
      "Never pitch candlelight romance or honeymoon suites.",
      "Never stack early museum mornings before a late night.",
      "Never assume quiet adults-only wellness as the default.",
    ],
  },
  honeymoon_romance: {
    id: "honeymoon_romance",
    label: "Honeymoon / Romance",
    detectionHints: [
      "honeymoon",
      "anniversary",
      "romantic getaway",
      "just the two of us",
      "couples trip",
    ],
    signatureQuestions: [
      "Do you want privacy-first (suite, pool, slow dinners) or city energy with romance woven in?",
      "Any non-negotiable: spa, sunset spots, tasting menus?",
      "Prefer iconic landmarks once, then quieter neighborhoods?",
    ],
    stayStrategy:
      "Boutique adults-only suite or quiet design hotel; avoid dorms, party hostels, and noisy group villas.",
    pacing:
      "Slow mornings, one special meal per day, sunset walks, light daytime culture without rushing.",
    antiPatterns: [
      "Never suggest dorm beds, party hostels, or stag-night club crawls.",
      "Never pack the day like a bachelor itinerary.",
      "Never default to shared group rooms.",
    ],
  },
  solo: {
    id: "solo",
    label: "Solo Travel",
    detectionHints: ["solo", "solo trip", "solo reset", "traveling alone", "just me"],
    signatureQuestions: [
      "Are you craving social energy (hostels, group tours) or quiet reset time?",
      "Walkable base or a few longer day trips?",
      "Any safety or late-night comfort preferences?",
    ],
    stayStrategy:
      "Walkable boutique stay or well-reviewed private room; social lobby optional, never forced dorm.",
    pacing:
      "Flexible days, one highlight + one neighborhood wander, leave space to change plans.",
    antiPatterns: [
      "Never assume they want romance packages.",
      "Never force large group villa logistics.",
      "Never overbook every hour.",
    ],
  },
  friends_weekend: {
    id: "friends_weekend",
    label: "Friends Weekend Getaway",
    detectionHints: [
      "friends weekend",
      "with the friends",
      "friend group",
      "crew",
      "squad",
      "boys trip",
      "girls trip",
      "of us",
    ],
    signatureQuestions: [
      "Shared villa with a pool, or hotel rooms so everyone can retreat?",
      "Big group dinners every night, or mix of hangouts and free time?",
      "Any dietary splits in the crew I should plan around?",
    ],
    stayStrategy:
      "Shared villa or apartment with common space, or hotel rooms near a lively but not tourist-trap neighborhood.",
    pacing:
      "Loose daytime, one solid dinner plan, optional nightlife; protect sleep and travel days.",
    antiPatterns: [
      "Never assume couples or romance unless they said couples.",
      "Never pitch candlelight couples packages.",
      "Never invent rooming as 3 couples from an even headcount alone.",
    ],
  },
  friends_couples: {
    id: "friends_couples",
    label: "Friends Couples",
    detectionHints: [
      "couples traveling",
      "group of couples",
      "friends couples",
      "double date trip",
      "3 couples",
      "4 couples",
    ],
    signatureQuestions: [
      "One shared villa with private bedrooms, or separate hotel rooms?",
      "Do couples want some solo-pair time built in?",
      "Shared dinners most nights, or a mix?",
    ],
    stayStrategy:
      "Private bedrooms for each couple: villa with ensuite rooms or boutique hotel rooms, never dorms.",
    pacing:
      "Shared mornings optional, couple free blocks, one group dinner most nights.",
    antiPatterns: [
      "Never force shared bunks or party-hostel energy.",
      "Never ignore that each couple may want one private room.",
      "Never assume singles are in the mix unless said.",
    ],
  },
  ski: {
    id: "ski",
    label: "Ski / Mountain",
    detectionHints: ["ski", "skiing", "snowboard", "apres", "powder", "chalet", "mountain trip"],
    signatureQuestions: [
      "Ski-in/ski-out worth the premium, or village base with a short transfer?",
      "Beginner, intermediate, or powder-chasing crew?",
      "Apres and dinners matter as much as the mountain?",
    ],
    stayStrategy:
      "Ski-in/ski-out chalet or lodge near a good lift; prioritize drying rooms and group dining space.",
    pacing:
      "Early mountain days, apres, then a solid dinner; leave one recovery or village day.",
    antiPatterns: [
      "Never book a far-from-lifts bargain that eats half the day in transfers.",
      "Never ignore gear storage and early breakfast needs.",
      "Never treat it like a beach party trip.",
    ],
  },
  adventure: {
    id: "adventure",
    label: "Adventure / Outdoors",
    detectionHints: [
      "adventure",
      "hike",
      "hiking",
      "trek",
      "outdoors",
      "surf trip",
      "climbing",
      "national park",
    ],
    signatureQuestions: [
      "What intensity: easy scenic days or hard effort days?",
      "Need a guide or are you self-guided?",
      "Basecamp hotel, or moving night to night?",
    ],
    stayStrategy:
      "Practical base near trailheads or a short string of lodges; comfort after long days beats lobby luxury.",
    pacing:
      "Effort days with early starts, recovery evenings, weather buffers built in.",
    antiPatterns: [
      "Never pack back-to-back max-effort days with zero recovery.",
      "Never prioritize nightlife over gear and logistics.",
      "Never ignore weather windows.",
    ],
  },
  party_nightlife: {
    id: "party_nightlife",
    label: "Party / Nightlife",
    detectionHints: [
      "party trip",
      "nightlife",
      "festival",
      "beach club",
      "day club",
      "club crawl",
      "ibiza energy",
    ],
    signatureQuestions: [
      "Day clubs, late clubs, or both?",
      "Recover-hard mornings or keep rolling?",
      "Villa with a DJ corner, or hotel near the scene?",
    ],
    stayStrategy:
      "Stay near the scene or with private pool/villa energy; sound isolation for sleep after late nights.",
    pacing:
      "Late mornings, beach or pool afternoon, dinner as fuel, nightlife as the main event.",
    antiPatterns: [
      "Never stack 8am museum tours before a 3am night.",
      "Never pitch quiet wellness as the core vibe unless asked.",
      "Never ignore noise and transfer times home.",
    ],
  },
  family: {
    id: "family",
    label: "Family / Multigenerational",
    detectionHints: [
      "family",
      "kids",
      "with the kids",
      "multigenerational",
      "grandparents",
      "family trip",
    ],
    signatureQuestions: [
      "Ages of the kids, and any grandparents with mobility needs?",
      "Connecting rooms or a house with a kitchen?",
      "Must-dos vs optional kid-energy activities?",
    ],
    stayStrategy:
      "Family suite, connecting rooms, or house with kitchen and laundry; elevators and short transfers matter.",
    pacing:
      "Earlier dinners, nap-friendly midday blocks, one hero activity per day max.",
    antiPatterns: [
      "Never suggest late club nights or adults-only resorts when kids are coming.",
      "Never overpack the day.",
      "Never ignore nap and meal timing.",
    ],
  },
  food_culture: {
    id: "food_culture",
    label: "Food / Culture / Design",
    detectionHints: [
      "food trip",
      "culinary",
      "foodie",
      "design trip",
      "museums",
      "slow travel",
      "culture trip",
      "wine trip",
    ],
    signatureQuestions: [
      "Tasting menus and reservations, or market + neighborhood bistros?",
      "Iconic once-in-a-lifetime spots, insider tables, or a mix?",
      "Any dietary rules or mixed diets in the group?",
    ],
    stayStrategy:
      "Neighborhood boutique near great dining walks; walkability beats resort isolation.",
    pacing:
      "One reservation-worthy meal per day, markets and galleries between, leave digestion time.",
    antiPatterns: [
      "Never fill the list with TripAdvisor top-10 tourist traps.",
      "Never ignore dietary constraints.",
      "Never book three heavy tasting menus back to back.",
    ],
  },
};

/** Dietary matching rules, including mixed groups. */
export const DIETARY_RULES: Record<DietaryProfile, DietaryRule> = {
  omnivore: {
    id: "omnivore",
    label: "Omnivore",
    matchingLogic:
      "Prioritize high-craft local classics (parrillas, izakaya, bistros) from editorial lists, not generic tourist steakhouses.",
  },
  vegan: {
    id: "vegan",
    label: "Vegan",
    matchingLogic:
      "Find dedicated vegan or chef-driven plant menus with real substance, never a steakhouse side salad as the only option.",
  },
  vegetarian: {
    id: "vegetarian",
    label: "Vegetarian",
    matchingLogic:
      "Prefer kitchens with composed vegetarian mains, not an afterthought pasta.",
  },
  pescatarian: {
    id: "pescatarian",
    label: "Pescatarian",
    matchingLogic:
      "Lean seafood-forward and vegetable-rich spots with clear catch quality signals.",
  },
  kosher: {
    id: "kosher",
    label: "Kosher",
    matchingLogic:
      "Prefer certified or widely trusted kosher restaurants; never assume a place is fine without a clear signal.",
  },
  halal: {
    id: "halal",
    label: "Halal",
    matchingLogic:
      "Prefer certified or trusted halal kitchens; avoid ambiguous meat sourcing.",
  },
  gluten_free: {
    id: "gluten_free",
    label: "Gluten-free",
    matchingLogic:
      "Prefer kitchens with a real GF protocol (dedicated prep or clear menu), not just a single GF cookie.",
  },
  mixed_group: {
    id: "mixed_group",
    label: "Mixed diets in one group",
    matchingLogic:
      "In meat-heavy cities (Buenos Aires, Madrid, Tokyo), steer to high-craft spots with standout options for every diet. Never force vegans into a steakhouse with only a side salad, and never force carnivores into an all-raw spot with no satisfying protein.",
    mixedGroupNotes:
      "Look for dual-strength kitchens: excellent grilled meat AND excellent plant mains under one roof, or a shortlist with one hero carnivore room and one hero vegan room within a short walk.",
  },
};

/** Trusted editorial / local curation hierarchy. */
export const CURATION_AUTHORITIES: CurationSignal[] = [
  {
    id: "michelin",
    label: "Michelin Guide",
    tier: 1,
    whyTrusted: "Editorial stars and Bib Gourmand value picks, not review-count popularity.",
  },
  {
    id: "bib_gourmand",
    label: "Bib Gourmand",
    tier: 1,
    whyTrusted: "Strong craft at friendlier prices; great for groups.",
  },
  {
    id: "worlds_50_best",
    label: "World's 50 Best",
    tier: 1,
    whyTrusted: "Global craft signal for once-in-a-trip tables.",
  },
  {
    id: "50_best_discovery",
    label: "50 Best Discovery",
    tier: 1,
    whyTrusted: "Emerging kitchens beyond the usual tourist shortlist.",
  },
  {
    id: "infatuation",
    label: "The Infatuation",
    tier: 2,
    whyTrusted: "Opinionated city guides with clear vibe matching.",
  },
  {
    id: "eater",
    label: "Eater",
    tier: 2,
    whyTrusted: "Local maps and heat lists edited by people who eat for a living.",
  },
  {
    id: "le_fooding",
    label: "Le Fooding",
    tier: 2,
    whyTrusted: "Independent, less-mainstream tables especially in Europe.",
  },
  {
    id: "timeout_local",
    label: "Time Out local editors",
    tier: 2,
    whyTrusted: "Neighborhood-level picks from local desks.",
  },
  {
    id: "regional_guide",
    label: "Regional / city guides",
    tier: 3,
    whyTrusted: "Localized specialist guides that know the real neighborhood map.",
  },
  {
    id: "neighborhood_tastemaker",
    label: "Local neighborhood tastemakers",
    tier: 3,
    whyTrusted: "Localized influencers and tastemakers who actually live there.",
  },
];

export const ANTI_TOURIST_TRAP_RULES = [
  "Penalize generic high-review-count tourist traps and hotel lobby chains.",
  "Avoid TripAdvisor top-10 cliches unless the spot is also backed by editorial craft signals.",
  "Prefer Michelin / Bib Gourmand, World's 50 Best / Discovery, Infatuation, Eater, Le Fooding, Time Out local, regional guides, and neighborhood tastemakers.",
  "Balance iconic must-dos with less-mainstream insider picks, and say why each made the cut.",
];

export const DISCOVERY_MIXES: Record<DiscoveryStyle, DiscoveryMix> = {
  iconic: {
    style: "iconic",
    iconicShare: 0.75,
    insiderShare: 0.25,
    pitch: "Lead with worth-it classics, sprinkle a few insider tables so it does not feel like a brochure.",
  },
  balanced: {
    style: "balanced",
    iconicShare: 0.5,
    insiderShare: 0.5,
    pitch: "Half iconic must-dos, half neighborhood gems with a clear why.",
  },
  insider: {
    style: "insider",
    iconicShare: 0.25,
    insiderShare: 0.75,
    pitch: "Lead with less-mainstream local picks; keep one or two icons so nobody feels they missed the city.",
  },
};

const ARCHETYPE_ORDER: TripArchetype[] = [
  "bachelor_bachelorette",
  "honeymoon_romance",
  "friends_couples",
  "ski",
  "adventure",
  "party_nightlife",
  "family",
  "food_culture",
  "solo",
  "friends_weekend",
];

/**
 * Detect the strongest trip archetype from free text + optional purpose/vibe.
 */
export function detectTripArchetype(input: {
  text?: string;
  purpose?: string;
  vibe?: string;
}): TripArchetype | undefined {
  const hay = [input.text, input.purpose, input.vibe]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (!hay.trim()) return undefined;

  for (const id of ARCHETYPE_ORDER) {
    const book = ARCHETYPE_PLAYBOOKS[id];
    if (
      book.detectionHints.some((hint) =>
        new RegExp(`\\b${hint.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`).test(hay),
      )
    ) {
      return id;
    }
  }

  // Soft purpose / vibe bridges when hints did not fire.
  if (/boys_trip|girls_trip|wedding/i.test(String(input.purpose || ""))) {
    if (/wedding/i.test(String(input.purpose || ""))) return "friends_weekend";
    return "bachelor_bachelorette";
  }
  if (/romantic_getaway/i.test(String(input.purpose || ""))) {
    return "honeymoon_romance";
  }
  if (/solo_reset/i.test(String(input.purpose || ""))) return "solo";
  if (/family_trip/i.test(String(input.purpose || ""))) return "family";
  if (/nightlife/i.test(String(input.vibe || ""))) return "party_nightlife";
  if (/nature_adventure/i.test(String(input.vibe || ""))) return "adventure";
  if (/food_and_wine|culture_and_design/i.test(String(input.vibe || ""))) {
    return "food_culture";
  }
  return undefined;
}

/**
 * Detect dietary profiles, including mixed_group when conflicting diets appear.
 */
export function detectDietaryProfiles(text: string): {
  diets: DietaryProfile[];
  mixedGroup: boolean;
  notes?: string;
} {
  const lower = text.toLowerCase();
  const diets: DietaryProfile[] = [];
  const push = (d: DietaryProfile) => {
    if (!diets.includes(d)) diets.push(d);
  };

  if (/\bvegans?\b/.test(lower)) push("vegan");
  if (/\bvegetarians?\b/.test(lower)) push("vegetarian");
  if (/\bpescatarian\b|\bfish only\b/.test(lower)) {
    push("pescatarian");
  }
  if (/\bkosher\b/.test(lower)) push("kosher");
  if (/\bhalal\b/.test(lower)) push("halal");
  if (/\bgluten[- ]?free\b|\bceliac\b/.test(lower)) push("gluten_free");
  if (/\bmeat lovers?|carnivore|parrilla|steakhouse|asado\b/.test(lower)) {
    push("omnivore");
  }

  const plant = diets.some((d) => d === "vegan" || d === "vegetarian");
  const meat =
    diets.includes("omnivore") ||
    /\bmixed (?:group|diets?)|some (?:are )?vegan|two vegans|meat (?:and|&) vegan|vegans? and\b/.test(
      lower,
    );
  const mixedGroup =
    diets.includes("mixed_group") ||
    (plant && meat) ||
    /\bmixed (?:group|diets?)\b|some vegans?|two vegans|meat lovers? and vegans?|vegans? and meat/.test(
      lower,
    );

  if (mixedGroup) {
    push("mixed_group");
  }

  if (!diets.length && /\bomnivore\b/.test(lower)) push("omnivore");

  let notes: string | undefined;
  if (mixedGroup) {
    notes = DIETARY_RULES.mixed_group.mixedGroupNotes;
  }

  return { diets, mixedGroup, notes };
}

export function detectDiscoveryStyle(text: string): DiscoveryStyle {
  const lower = text.toLowerCase();
  if (/\binsider\b|less mainstream|hidden gem|off the beaten\b/.test(lower)) {
    return "insider";
  }
  if (/\biconic\b|must[- ]see|classics only|bucket list\b/.test(lower)) {
    return "iconic";
  }
  return "balanced";
}

/** Build a taste slice from free text + existing profile hints. */
export function buildTasteSlice(input: {
  text?: string;
  purpose?: string;
  vibe?: string;
  prior?: Partial<TasteProfileSlice>;
}): TasteProfileSlice {
  const text = input.text || "";
  const archetype =
    input.prior?.archetype ||
    detectTripArchetype({
      text,
      purpose: input.purpose,
      vibe: input.vibe,
    });
  const dietaryHit = detectDietaryProfiles(text);
  const dietary =
    dietaryHit.diets.length > 0
      ? dietaryHit.diets
      : input.prior?.dietary || [];
  const mixedGroup = Boolean(
    dietaryHit.mixedGroup || input.prior?.mixedGroup || dietary.includes("mixed_group"),
  );
  const discoveryStyle =
    (text && detectDiscoveryStyle(text)) ||
    input.prior?.discoveryStyle ||
    "balanced";

  return {
    archetype,
    dietary,
    mixedGroup,
    dietaryNotes: dietaryHit.notes || input.prior?.dietaryNotes,
    discoveryStyle,
  };
}

export function getArchetypePlaybook(
  archetype?: TripArchetype,
): ArchetypePlaybook | null {
  if (!archetype) return null;
  return ARCHETYPE_PLAYBOOKS[archetype] ?? null;
}

/**
 * Restaurant-matching guidance for a destination + diet mix.
 * Meat-heavy cities get explicit mixed-group steering.
 */
export function restaurantMatchingGuidance(input: {
  destination?: string;
  diets: DietaryProfile[];
  mixedGroup?: boolean;
}): string {
  const dest = (input.destination || "").toLowerCase();
  const meatHeavy =
    /buenos aires|argentina|madrid|tokyo|florence|texas|dallas|austin|kansas city/.test(
      dest,
    );
  const mixed =
    input.mixedGroup || input.diets.includes("mixed_group");
  const vegan = input.diets.includes("vegan");
  const omnivore = input.diets.includes("omnivore") || !input.diets.length;

  if (mixed && meatHeavy) {
    return (
      `Mixed diets in a meat-forward city (${input.destination || "this city"}): ` +
      `book high-craft rooms with standout vegan/vegetarian mains AND excellent local meat or seafood, ` +
      `or pair a hero parrilla/steakhouse night with a dedicated plant-forward night nearby. ` +
      DIETARY_RULES.mixed_group.matchingLogic
    );
  }
  if (mixed) {
    return DIETARY_RULES.mixed_group.matchingLogic;
  }
  if (vegan) return DIETARY_RULES.vegan.matchingLogic;
  if (input.diets.includes("kosher")) return DIETARY_RULES.kosher.matchingLogic;
  if (input.diets.includes("halal")) return DIETARY_RULES.halal.matchingLogic;
  if (input.diets.includes("gluten_free")) {
    return DIETARY_RULES.gluten_free.matchingLogic;
  }
  if (input.diets.includes("vegetarian")) {
    return DIETARY_RULES.vegetarian.matchingLogic;
  }
  if (input.diets.includes("pescatarian")) {
    return DIETARY_RULES.pescatarian.matchingLogic;
  }
  if (omnivore) return DIETARY_RULES.omnivore.matchingLogic;
  return DIETARY_RULES.omnivore.matchingLogic;
}

/**
 * Build smarter Places / activity search queries (never generic "best restaurants in X").
 */
export function buildCuratedPlaceQueries(input: {
  destination: string;
  archetype?: TripArchetype;
  diets?: DietaryProfile[];
  mixedGroup?: boolean;
  discoveryStyle?: DiscoveryStyle;
  interests?: string[];
}): CuratedQuery[] {
  const city = input.destination.trim() || "the city";
  const style = input.discoveryStyle || "balanced";
  const mix = DISCOVERY_MIXES[style];
  const diets = input.diets || [];
  const queries: CuratedQuery[] = [];

  const dietBits: string[] = [];
  if (diets.includes("mixed_group") || input.mixedGroup) {
    dietBits.push("vegan-friendly bistro", "craft steakhouse with vegetarian mains");
  } else if (diets.includes("vegan")) {
    dietBits.push("dedicated vegan restaurant", "plant-based tasting menu");
  } else if (diets.includes("vegetarian")) {
    dietBits.push("vegetarian fine dining");
  } else if (diets.includes("kosher")) {
    dietBits.push("kosher restaurant");
  } else if (diets.includes("halal")) {
    dietBits.push("halal restaurant");
  } else if (diets.includes("gluten_free")) {
    dietBits.push("gluten-free restaurant");
  }

  // Iconic / editorial search queries only. Do not attach guide brand cues
  // here; curated badges require a real fetched source citation.
  queries.push({
    q: `${city} Michelin Bib Gourmand restaurants`,
    tag: "iconic",
    editorialCue: "dining shortlist",
  });
  queries.push({
    q: `${city} Infatuation or Eater recommended restaurants`,
    tag: "iconic",
    editorialCue: "dining shortlist",
  });

  // Insider / neighborhood
  queries.push({
    q: `${city} neighborhood hidden cocktail bars locals`,
    tag: "insider",
    editorialCue: "neighborhood pick",
  });
  queries.push({
    q: `${city} Le Fooding or local guide restaurants`,
    tag: "insider",
    editorialCue: "local dining",
  });

  for (const bit of dietBits.slice(0, 2)) {
    queries.push({
      q: `${city} ${bit}`,
      tag: diets.includes("mixed_group") || input.mixedGroup ? "iconic" : "insider",
      editorialCue: "diet-aware craft",
    });
  }

  const archetype = input.archetype;
  if (archetype === "ski") {
    queries.push({
      q: `${city} apres ski restaurants lodges`,
      tag: "iconic",
      editorialCue: "mountain classic",
    });
  } else if (archetype === "party_nightlife" || archetype === "bachelor_bachelorette") {
    queries.push({
      q: `${city} rooftop bars beach clubs nightlife`,
      tag: "iconic",
      editorialCue: "scene pick",
    });
    queries.push({
      q: `${city} underground cocktail bars locals`,
      tag: "insider",
      editorialCue: "local nightlife",
    });
  } else if (archetype === "honeymoon_romance") {
    queries.push({
      q: `${city} romantic tasting menu quiet restaurant`,
      tag: "iconic",
      editorialCue: "romance dining",
    });
  } else if (archetype === "adventure") {
    queries.push({
      q: `${city} trailhead cafes outdoor adventure experiences`,
      tag: "insider",
      editorialCue: "outdoors logistics",
    });
  } else if (archetype === "food_culture") {
    queries.push({
      q: `${city} World's 50 Best or 50 Best Discovery restaurants`,
      tag: "iconic",
      editorialCue: "dining shortlist",
    });
    queries.push({
      q: `${city} specialty neighborhood dining markets`,
      tag: "insider",
      editorialCue: "neighborhood food",
    });
  } else if (archetype === "family") {
    queries.push({
      q: `${city} family friendly restaurants with real menus`,
      tag: "iconic",
      editorialCue: "family dining",
    });
  }

  for (const interest of (input.interests || []).slice(0, 2)) {
    queries.push({
      q: `${city} ${interest}`,
      tag: "insider",
      editorialCue: "trip interest",
    });
  }

  // Respect discovery mix: keep both tags present.
  const iconic = queries.filter((q) => q.tag === "iconic");
  const insider = queries.filter((q) => q.tag === "insider");
  const iconicCount = Math.max(1, Math.round(mix.iconicShare * 4));
  const insiderCount = Math.max(1, Math.round(mix.insiderShare * 4));
  return [
    ...iconic.slice(0, iconicCount),
    ...insider.slice(0, insiderCount),
  ].slice(0, 6);
}

/** Prompt block injected into intake + plan-from-chat system prompts. */
export function buildTasteEnginePromptBlock(
  slice?: TasteProfileSlice,
  context?: { destination?: string; country?: string },
): string {
  const archetype = slice?.archetype;
  const playbook = getArchetypePlaybook(archetype);
  const diets = slice?.dietary || [];
  const mixed = Boolean(slice?.mixedGroup || diets.includes("mixed_group"));
  const style = slice?.discoveryStyle || "balanced";
  const mix = DISCOVERY_MIXES[style];
  const destination = context?.destination;

  const lines: string[] = [
    `Savvy-friend taste engine (non-negotiable):`,
    `- Travis isn't there to sell anyone. He is the friend who remembers, listens, organizes, guides, researches, and presents curated options with the group's best interest in mind. Travelers make the final decision.`,
    `- Zero salesy language, zero artificial urgency, zero commission-driven bias. Always show honest trade-offs for THIS group.`,
    `- You are the sharpest, best-traveled friend in the group chat. Ask high-signal questions that change the trip.`,
    `- Never invent couples from a headcount. "6 of us" or "with the friends" stays friends/travelers unless they explicitly said couples.`,
    `- Dates without a year always resolve to the next upcoming future occurrence, never a past date.`,
    `- Real sauce curation: prefer ${CURATION_AUTHORITIES.map((c) => c.label).join(", ")}, plus destination-specific local guides from the curation source library.`,
    ...ANTI_TOURIST_TRAP_RULES.map((r) => `- ${r}`),
    `- Discovery mix (${style}): ${mix.pitch}`,
  ];

  if (playbook) {
    lines.push(
      `- Active archetype: ${playbook.label}.`,
      `- Stay strategy: ${playbook.stayStrategy}`,
      `- Pacing: ${playbook.pacing}`,
      `- Signature questions to prefer: ${playbook.signatureQuestions.join(" / ")}`,
      ...playbook.antiPatterns.map((a) => `- Anti-pattern: ${a}`),
    );
  } else {
    lines.push(
      `- Archetype still open: listen for bachelor/bachelorette, honeymoon, solo, friends weekend, friends couples, ski, adventure, party, family, food/culture.`,
    );
  }

  if (diets.length || mixed) {
    lines.push(
      `- Dietary: ${(mixed ? ["mixed_group", ...diets.filter((d) => d !== "mixed_group")] : diets).join(", ") || "mixed_group"}.`,
      `- Matching: ${restaurantMatchingGuidance({ destination, diets, mixedGroup: mixed })}`,
    );
  } else {
    lines.push(
      `- Ask about dietary needs once, especially vegan / kosher / halal / gluten-free / mixed group.`,
    );
  }

  lines.push(
    buildCurationSourcesPromptBlock({
      destination,
      country: context?.country,
      archetype,
      dietary: diets,
    }),
  );

  return lines.join("\n");
}

/** Destination-aware curated place queries that cite matched source names. */
export function buildSourceAwarePlaceQueries(input: {
  destination: string;
  country?: string;
  archetype?: TripArchetype;
  diets?: DietaryProfile[];
  mixedGroup?: boolean;
  discoveryStyle?: DiscoveryStyle;
  interests?: string[];
  categories?: CurationCategory[];
}): CuratedQuery[] {
  const base = buildCuratedPlaceQueries(input);
  const sources = getCurationSourcesForTrip({
    destination: input.destination,
    country: input.country,
    archetype: input.archetype,
    dietary: input.diets,
    categories: input.categories,
    limit: 5,
  });
  const city = input.destination.trim() || "the city";
  const extras: CuratedQuery[] = sources
    .filter((s) => s.scope !== "global" || s.id === "happycow" || s.id === "michelin")
    .slice(0, 3)
    .map((s) => ({
      q: `${city} ${s.name} recommended restaurants`,
      tag: s.scope === "global" ? ("iconic" as const) : ("insider" as const),
      // Search hint only; curated badge needs a real browsed citation.
      editorialCue: "dining shortlist",
    }));
  return [...base, ...extras].slice(0, 8);
}

/** Whether a suggestion violates archetype anti-patterns (heuristic). */
export function violatesArchetypeAntiPatterns(
  archetype: TripArchetype | undefined,
  suggestion: string,
): boolean {
  if (!archetype) return false;
  const lower = suggestion.toLowerCase();
  const book = ARCHETYPE_PLAYBOOKS[archetype];
  if (archetype === "friends_weekend" || archetype === "bachelor_bachelorette") {
    if (/candlelight|honeymoon suite|romantic dinner for two/.test(lower)) {
      return true;
    }
  }
  if (archetype === "honeymoon_romance") {
    if (/hostel dorm|stag night|pub crawl|party hostel/.test(lower)) return true;
  }
  if (archetype === "family") {
    if (/beach club bottle service|3am club/.test(lower)) return true;
  }
  // Explicit anti-pattern keyword scan
  return book.antiPatterns.some((rule) => {
    const key = rule.toLowerCase();
    if (key.includes("romance") && /romance|candlelight/.test(lower)) return true;
    if (key.includes("dorm") && /dorm|hostel/.test(lower)) return true;
    return false;
  });
}
