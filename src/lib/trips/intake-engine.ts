/**
 * Dynamic Create Trip intake engine.
 *
 * Extracts what the user already shared, asks only for missing context, and
 * returns generic widget payloads (never per-city screens). Destination /
 * occasion knowledge is used only to seed chip *options* for the reusable
 * DynamicChipsWidget.
 */

import { extractTripFromText } from "@/lib/intake";
import { ModelRouter } from "@/lib/trips/model-router";
import {
  EMPTY_INTAKE_CONTEXT,
  KEEP_OPEN_DESTINATION,
  deriveDestinationLabel,
  mergeIntakeContext,
  type BudgetFeel,
  type DateFlexibility,
  type GroupMakeup,
  type IntakeChatMessage,
  type IntakeChipOption,
  type IntakeTurnRequest,
  type IntakeTurnResponse,
  type IntakeWidgetPayload,
  type StayStyle,
  type TripIntakeContext,
} from "@/lib/trips/intake-types";
import {
  detectIntakeConflicts,
  hydrateTripMemoryProvider,
  mergeContextWithMemories,
  persistIntakePatchToMemory,
  persistTripConcept,
  type TripMemorySnapshot,
} from "@/lib/trips/trip-memory";

/** Data-driven interest hints. Feeds chip options only. Not UI screens. */
const INTEREST_CATALOG: Array<{
  match: RegExp;
  occasion?: RegExp;
  interests: string[];
}> = [
  {
    match: /vegas|las vegas/,
    interests: ["Casinos", "Buffets", "Shows", "Nightlife", "Pools", "Day clubs"],
  },
  {
    match: /mexico|cancún|cancun|tulum|cdmx|mexico city|cabo|oaxaca|puerto vallarta/,
    interests: [
      "Food markets",
      "Beaches",
      "Ruins",
      "Nightlife",
      "Cenotes",
      "Street food",
    ],
  },
  {
    match: /caribbean|bahamas|barbados|jamaica|aruba|st\.?\s*lucia|dominican|curaçao|curacao/,
    interests: ["Scuba / snorkel", "Relaxation", "Beaches", "Sailing", "Rum bars"],
  },
  {
    match: /galapagos|patagonia|iceland|nepal|peru|machu/,
    interests: ["Adventure", "Wildlife", "Hiking", "Photography", "Nature"],
  },
  {
    match: /tokyo|kyoto|osaka|japan/,
    interests: ["Food", "Temples", "Neighborhood walks", "Nightlife", "Day trips"],
  },
  {
    match: /lisbon|lisboa|porto|portugal/,
    interests: ["Food", "Viewpoints", "Day trips", "Wine", "Neighborhoods"],
  },
  {
    match: /madrid|barcelona|spain|seville|granada/,
    interests: ["Food", "Museums", "Day trips", "Nightlife", "Neighborhoods"],
  },
  {
    match: /bali|thailand|vietnam|phuket|bangkok/,
    interests: ["Beaches", "Temples", "Food", "Wellness", "Adventure"],
  },
];

const OCCASION_INTERESTS: Array<{ match: RegExp; interests: string[] }> = [
  {
    match: /bachelor|bachelorette|hen\b|stag\b/,
    interests: ["Party", "Nightlife", "Clubs", "Group dinners", "Pools"],
  },
  {
    match: /wedding/,
    interests: ["Ceremony", "Group dinners", "Day trips", "Photos", "Downtime"],
  },
  {
    match: /honeymoon|anniversary/,
    interests: ["Romance", "Fine dining", "Spa", "Sunsets", "Private stays"],
  },
  {
    match: /family|kids|with children/,
    interests: ["Family-friendly", "Easy logistics", "Downtime", "Activities"],
  },
  {
    match: /food|culinary|ramen|sushi/,
    interests: ["Restaurants", "Markets", "Food tours", "Neighborhood eats"],
  },
];

const DEFAULT_INTERESTS = [
  "Food",
  "Neighborhoods",
  "Nightlife",
  "Day trips",
  "Downtime",
  "Adventure",
];

/**
 * Vibe-first destination catalogs. Options feed DynamicChipsWidget only.
 * Not per-city UI screens.
 */
const DESTINATION_VIBE_CATALOG: Array<{
  match: RegExp;
  vibe: string;
  picks: string[];
  interests?: string[];
}> = [
  {
    match: /\bski\b|\bskiing\b|\bsnowboard|\bpowder\b|\balps\b/,
    vibe: "ski",
    picks: ["Aspen", "Chamonix", "Zermatt", "Niseko", "Whistler"],
    interests: ["Skiing", "Apres", "Mountain views", "Cabins"],
  },
  {
    match:
      /\bbeach\b|\bwarm\b|\btropical\b|\bsun\b|\bocean\b|\bswim\b|\bisland getaway/,
    vibe: "beach",
    picks: ["Tulum", "Bali", "Maldives", "Greek Islands", "Hawaii"],
    interests: ["Beaches", "Relaxation", "Snorkel", "Sunsets"],
  },
  {
    match: /\beurotrip\b|\beurope\b|\beu trip\b|\bbackpack(?:ing)? europe/,
    vibe: "europe",
    picks: ["Paris", "Rome", "Barcelona", "Amsterdam", "Berlin", "Lisbon"],
    interests: ["Cities", "Food", "Trains", "Nightlife", "Museums"],
  },
  {
    match: /\badventure\b|\bhike\b|\btrek\b|\bnature escape/,
    vibe: "adventure",
    picks: ["Patagonia", "Iceland", "Nepal", "New Zealand", "Peru"],
    interests: ["Adventure", "Hiking", "Wildlife", "Photography"],
  },
  {
    match: /\bfood trip\b|\bcull?inary\b|\bgastronomy/,
    vibe: "food",
    picks: ["Tokyo", "Mexico City", "Bangkok", "Paris", "Lima"],
    interests: ["Food", "Markets", "Restaurants", "Street food"],
  },
  {
    match: /\bsomewhere\b|\bnot sure where\b|\bopen destination\b|\bany(?:where)?\b/,
    vibe: "open",
    picks: ["Lisbon", "Mexico City", "Tokyo", "Barcelona", "Bali"],
  },
];

const CORE_FIELDS = [
  "destination",
  "timing",
  "travelerCount",
  "stayStyle",
  "interests",
] as const;

type CoreField = (typeof CORE_FIELDS)[number];

export { mergeIntakeContext };

export function createEmptyIntakeContext(): TripIntakeContext {
  return {
    ...EMPTY_INTAKE_CONTEXT,
    destinations: [],
    interests: [],
    notes: [],
  };
}

function detectDestinationVibe(lower: string): (typeof DESTINATION_VIBE_CATALOG)[number] | null {
  for (const row of DESTINATION_VIBE_CATALOG) {
    if (row.match.test(lower)) return row;
  }
  return null;
}

/** Parse multi-stop lists: "Tokyo + Kyoto + Osaka", "Paris, Rome, and Barcelona". */
function parseMultiStops(raw: string): string[] {
  const cleaned = raw
    .replace(/\beurotrip\b/gi, "")
    .replace(/\btrip\b/gi, "");

  // Explicit separators: +, →, ->, /
  if (/[+/]|→|->/.test(cleaned) || /\bthen\b/i.test(cleaned)) {
    const parts = cleaned
      .split(/\s*(?:\+|→|->|\/|,|\band\b|\bthen\b)\s*/i)
      .map((p) => p.trim())
      .filter(
        (p) =>
          p.length >= 2 &&
          (/^[A-ZÀ-Ü]/.test(p) || /^[A-Za-zà-ü]{3,}$/.test(p)),
      )
      .map((p) => p.replace(/[^A-Za-zà-ü\s-]/g, "").trim())
      .filter(Boolean)
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1));
    const unique: string[] = [];
    for (const p of parts) {
      if (!unique.some((u) => u.toLowerCase() === p.toLowerCase())) {
        unique.push(p);
      }
    }
    if (unique.length >= 2) return unique.slice(0, 8);
  }

  // Comma city lists with capitals
  const caps = [
    ...cleaned.matchAll(/\b([A-Z][a-zà-ü]+(?:\s+[A-Z][a-zà-ü]+)?)\b/g),
  ].map((m) => m[1]);
  const skip = /^(Family|Trip|Bachelor|Friends|Wedding|We|Want|Somewhere|Europe|Eurotrip)$/i;
  const cities = caps.filter((c) => !skip.test(c));
  if (cities.length >= 2 && /eurotrip|europe|,|\band\b/i.test(raw)) {
    return cities.slice(0, 8);
  }
  return [];
}

export function destinationPicksFor(ctx: TripIntakeContext): IntakeChipOption[] {
  const vibeKey = (ctx.destinationVibe || "").toLowerCase();
  const row =
    DESTINATION_VIBE_CATALOG.find((r) => r.vibe === vibeKey) ||
    (ctx.destinationVibe
      ? null
      : null);

  const picks = row?.picks || DESTINATION_VIBE_CATALOG[2]?.picks || [
    "Lisbon",
    "Tokyo",
    "Barcelona",
  ];

  const options: IntakeChipOption[] = picks.map((label) => ({
    id: slug(label),
    label,
  }));
  options.push({
    id: "keep_open",
    label: KEEP_OPEN_DESTINATION,
  });
  return options;
}

function hasResolvedDestination(ctx: TripIntakeContext): boolean {
  if (ctx.destinations?.length) return true;
  // Explicitly left open for group vote (confirmed via Destination Picks)
  if (
    ctx.destinationMode === "open" &&
    ctx.destination &&
    /^Open\b/i.test(ctx.destination)
  ) {
    return true;
  }
  if (
    ctx.destinationMode !== "open" &&
    ctx.destinationMode !== "multi" &&
    ctx.destination &&
    ctx.destination !== "Somewhere Great" &&
    !ctx.destinationVibe
  ) {
    return true;
  }
  if (
    ctx.destinationMode === "single" &&
    ctx.destination &&
    ctx.destination !== "Somewhere Great"
  ) {
    return true;
  }
  return false;
}

function needsDestinationPicks(ctx: TripIntakeContext): boolean {
  if (ctx.destinations?.length) return false;
  if (
    ctx.destinationMode === "open" &&
    ctx.destination &&
    /^Open\b/i.test(ctx.destination)
  ) {
    return false;
  }
  // Vibe-first or multi/open without locked stops → Destination Picks turn
  if (ctx.destinationVibe) return true;
  if (ctx.destinationMode === "multi" || ctx.destinationMode === "open") {
    return true;
  }
  return false;
}

/** Extract structured patch from free text without inventing unanswered fields. */
export function extractIntakePatchFromText(
  text: string,
  prior: TripIntakeContext,
): Partial<TripIntakeContext> {
  const raw = text.trim();
  if (!raw) return {};
  const lower = raw.toLowerCase();
  const patch: Partial<TripIntakeContext> = {};
  const extracted = extractTripFromText(raw);

  // --- Destination: multi / vibe-open / single ---
  const multiStops = parseMultiStops(raw);
  if (!prior.destinations?.length && multiStops.length >= 2) {
    patch.destinations = multiStops;
    patch.destinationMode = "multi";
  } else {
    const vibeHit = detectDestinationVibe(lower);
    const hasConcreteCity =
      extracted.destination &&
      extracted.destination !== "Somewhere Great" &&
      !/somewhere|europe|eurotrip/i.test(extracted.destination);

    if (vibeHit && !hasConcreteCity && !prior.destinations?.length) {
      // Seed vibe only. Do NOT lock destination or interests yet.
      // Destination Picks widget comes next.
      patch.destinationMode =
        vibeHit.vibe === "europe" || /\beurotrip\b/i.test(lower)
          ? "multi"
          : "open";
      patch.destinationVibe = vibeHit.vibe;
      if (/\beurotrip\b/i.test(lower)) {
        patch.destinationMode = "multi";
        patch.destinationVibe = "europe";
      }
    } else if (
      !prior.destination &&
      !prior.destinations?.length &&
      hasConcreteCity
    ) {
      patch.destinations = [extracted.destination];
      patch.destinationMode = "single";
    } else if (!prior.destination && !prior.destinations?.length) {
      const dest =
        raw.match(
          /\b(?:to|in)\s+([A-Z][A-Za-zà-ü\s]{2,40}?)(?:\s+for|\s+in|\s+with|,|\.|$)/,
        )?.[1]?.trim();
      if (
        dest &&
        !/^(Family|Trip|Bachelor|Friends|Wedding|Somewhere|Europe)$/i.test(dest)
      ) {
        patch.destinations = [dest];
        patch.destinationMode = "single";
      }
    }
  }

  // Only derive destination label once stops are chosen or keep-open confirmed.
  // Vibe-only open mode leaves destination unset so Destination Picks can run.
  if (patch.destinations?.length) {
    patch.destination = deriveDestinationLabel({ ...prior, ...patch });
  } else if (
    patch.destinationMode === "open" &&
    prior.destination &&
    /^Open\b/i.test(prior.destination)
  ) {
    patch.destination = deriveDestinationLabel({ ...prior, ...patch });
  }

  if (!prior.occasion && extracted.occasion && extracted.occasion !== "group trip") {
    patch.occasion = extracted.occasion;
  } else if (!prior.occasion && /\beurotrip\b/i.test(lower)) {
    patch.occasion = "multi-city trip";
  }

  if (!prior.travelerCount) {
    const count =
      raw.match(
        /\b(\d{1,2})\s*(?:people|friends|guys|girls|of us|travelers|pax)\b/i,
      ) ||
      raw.match(/\b(?:group of|party of|crew of)\s*(\d{1,2})\b/i) ||
      raw.match(/\bfor\s+(\d{1,2})\b/i);
    if (count) {
      patch.travelerCount = clamp(Number(count[1]), 1, 24);
    } else if (/\bsolo\b/i.test(lower)) {
      patch.travelerCount = 1;
      patch.groupMakeup = "solo";
    } else if (extracted.groupSize && extracted.groupSize !== 6) {
      // extractTripFromText defaults to 6; only trust when text had a signal.
      const hadDigit = /\b\d{1,2}\b/.test(raw);
      if (hadDigit) patch.travelerCount = extracted.groupSize;
    }
  }

  if (!prior.durationDays) {
    const days =
      raw.match(/\b(\d{1,2})\s*[-–]?\s*(?:to|-)?\s*\d{0,2}\s*days?\b/i) ||
      raw.match(/\b(\d{1,2})\s*nights?\b/i) ||
      raw.match(/\blong weekend\b/i);
    if (days) {
      if (/long weekend/i.test(raw)) patch.durationDays = 3;
      else patch.durationDays = clamp(Number(days[1]), 1, 30);
    }
  }

  if (!prior.dateFlexibility) {
    if (/\b(exact|locked|fixed|strict)\b.*\bdates?\b|\bdates?\b.*\b(exact|locked|fixed|strict)\b/i.test(lower)) {
      patch.dateFlexibility = "strict";
    } else if (/\b\+\/-?\s*1\b|\b±\s*1\b|\ba day or two\b|\bflex(?:ible)?\s*(?:by\s*)?(?:1|2)\b/i.test(lower)) {
      patch.dateFlexibility = "flexible_1_2";
    } else if (/\bflexible\b|\bopen dates\b|\bstill figuring\b|\bno fixed dates\b/i.test(lower)) {
      patch.dateFlexibility = "open";
    }
  }

  // Only lock a date label when the user mentioned a month (not inferred year alone).
  if (!prior.dateRange?.label && extracted.monthHint) {
    const month =
      extracted.monthHint.charAt(0).toUpperCase() + extracted.monthHint.slice(1);
    const label = [month, extracted.yearHint].filter(Boolean).join(" ");
    if (label) {
      patch.dateRange = { label };
    }
  }

  if (!prior.groupMakeup) {
    if (/\bfamily\b/i.test(lower)) patch.groupMakeup = "family";
    else if (/\bcouples?\b/i.test(lower)) patch.groupMakeup = "couples";
    else if (/\bsolo\b/i.test(lower)) patch.groupMakeup = "solo";
    else if (/bachelor|bachelorette|wedding|celebration|birthday/i.test(lower)) {
      patch.groupMakeup = "celebration";
    } else if (/\bfriends?\b|\bguys\b|\bgirls\b/i.test(lower)) {
      patch.groupMakeup = "friends";
    }
  }

  if (!prior.stayStyle) {
    if (/\bresort\b/i.test(lower)) patch.stayStyle = "resort";
    else if (/\bairbnb\b|\bvilla\b|\bapartment\b|\brental\b/i.test(lower)) {
      patch.stayStyle = "airbnb_villa";
    } else if (/\bhostel\b/i.test(lower)) patch.stayStyle = "hostel";
    else if (/\bboutique\b|\bhotel\b/i.test(lower)) patch.stayStyle = "boutique_hotel";
    else if (/\bmix (?:of )?stays?\b|\bmix it up\b/i.test(lower)) {
      patch.stayStyle = "mix";
    }
  }

  if (!prior.budgetFeel) {
    if (/\bsplurge\b|\bluxury\b|\bno limit\b/i.test(lower)) patch.budgetFeel = "splurge";
    else if (/\bbudget\b|\bcheap\b|\bsave\b|\bsmart\b/i.test(lower)) {
      patch.budgetFeel = "smart";
    } else if (/\bbalanced\b|\bmoderate\b/i.test(lower)) {
      patch.budgetFeel = "balanced";
    }
  }

  const interestHits = detectInterestMentions(lower, prior);
  if (interestHits.length) {
    patch.interests = interestHits;
  }

  if (
    !prior.name &&
    extracted.name &&
    (patch.destination || patch.destinations?.length)
  ) {
    // Avoid "Somewhere Great" style names for vibe-first prompts
    if (!/Somewhere Great/i.test(extracted.name)) {
      patch.name = extracted.name;
    }
  }

  return patch;
}

function detectInterestMentions(
  lower: string,
  prior: TripIntakeContext,
): string[] {
  const catalog = interestOptionsFor(prior);
  const hits: string[] = [];
  for (const opt of catalog) {
    const needle = opt.label.toLowerCase();
    if (lower.includes(needle) || lower.includes(needle.replace(/\s+/g, ""))) {
      hits.push(opt.label);
    }
  }
  // Casual keywords
  const aliases: Array<[RegExp, string]> = [
    [/\bcasino/, "Casinos"],
    [/\bbuffet/, "Buffets"],
    [/\bscuba|\bsnorkel/, "Scuba / snorkel"],
    [/\brelax|chill|downtime/, "Relaxation"],
    [/\badventure|hike|trek/, "Adventure"],
    [/\bnightlife|club|party/, "Nightlife"],
    [/\bfood|ramen|sushi|buffet/, "Food"],
  ];
  for (const [re, label] of aliases) {
    if (re.test(lower)) hits.push(label);
  }
  return hits;
}

export function interestOptionsFor(ctx: TripIntakeContext): IntakeChipOption[] {
  const dest = (
    ctx.destinations?.join(" ") ||
    ctx.destination ||
    ctx.destinationVibe ||
    ""
  ).toLowerCase();
  const occasion = (ctx.occasion || "").toLowerCase();
  const labels: string[] = [];

  for (const row of DESTINATION_VIBE_CATALOG) {
    if (row.vibe === ctx.destinationVibe && row.interests) {
      labels.push(...row.interests);
    }
  }
  for (const row of INTEREST_CATALOG) {
    if (row.match.test(dest)) labels.push(...row.interests);
  }
  for (const row of OCCASION_INTERESTS) {
    if (row.match.test(occasion) || row.match.test(dest)) {
      labels.push(...row.interests);
    }
  }
  if (!labels.length) labels.push(...DEFAULT_INTERESTS);

  const seen = new Set<string>();
  const options: IntakeChipOption[] = [];
  for (const label of labels) {
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ id: slug(label), label });
    if (options.length >= 8) break;
  }
  return options;
}

function missingCoreFields(ctx: TripIntakeContext): CoreField[] {
  const missing: CoreField[] = [];
  if (!hasResolvedDestination(ctx) || needsDestinationPicks(ctx)) {
    missing.push("destination");
  }

  const hasTiming =
    Boolean(ctx.durationDays) ||
    Boolean(ctx.dateRange?.label) ||
    Boolean(ctx.dateFlexibility);
  if (!hasTiming) missing.push("timing");

  if (!ctx.travelerCount) missing.push("travelerCount");
  if (!ctx.stayStyle) missing.push("stayStyle");
  if (!ctx.interests?.length) missing.push("interests");
  return missing;
}

function isReadyForCard(ctx: TripIntakeContext, missing: CoreField[]): boolean {
  if (needsDestinationPicks(ctx)) return false;
  if (!hasResolvedDestination(ctx)) return false;
  // Core snappy turns: timing, people, stay, and focus/interests.
  const need = missing.filter(
    (f) =>
      f === "timing" ||
      f === "travelerCount" ||
      f === "stayStyle" ||
      f === "interests",
  );
  return need.length === 0;
}

function nextWidget(
  ctx: TripIntakeContext,
  missing: CoreField[],
): { widget: IntakeWidgetPayload | null; assistantMessage: string } | null {
  const destLabel =
    deriveDestinationLabel(ctx) ||
    ctx.destinationVibe ||
    "the trip";

  // Destination picks for vibe-first / eurotrip / open
  if (missing.includes("destination") || needsDestinationPicks(ctx)) {
    if (ctx.destinationVibe || ctx.destinationMode === "open" || ctx.destinationMode === "multi") {
      const options = destinationPicksFor(ctx);
      const vibe = ctx.destinationVibe || "this trip";
      const multi = ctx.destinationMode === "multi" || vibe === "europe";
      return {
        assistantMessage: multi
          ? "Which stops should we hit? Pick a few or leave it open."
          : `Best fits for ${vibe}. Pick one or leave it open for the group.`,
        widget: {
          kind: multi ? "multi_select_chips" : "multi_select_chips",
          prompt: "Destination picks",
          field: "destinations",
          multi: true,
          options,
          confirmLabel: "Continue",
        },
      };
    }
    return {
      assistantMessage: "Where are we headed?",
      widget: null,
    };
  }

  if (missing.includes("timing")) {
    return {
      assistantMessage: `Nice. How long for ${destLabel}, and how locked are the dates?`,
      widget: {
        kind: "date_flexibility",
        prompt: "Dates & length",
        field: "dateFlexibility",
        confirmLabel: "Continue",
      },
    };
  }

  if (missing.includes("travelerCount")) {
    return {
      assistantMessage: "Who's coming along?",
      widget: {
        kind: "group_size",
        prompt: "People",
        field: "travelerCount",
        confirmLabel: "Continue",
      },
    };
  }

  if (missing.includes("stayStyle")) {
    return {
      assistantMessage: "Where should everyone stay?",
      widget: {
        kind: "stay_style",
        prompt: "Stay & budget",
        field: "stayStyle",
        confirmLabel: "Continue",
      },
    };
  }

  if (missing.includes("interests")) {
    const options = interestOptionsFor(ctx);
    const occasion = (ctx.occasion || "").toLowerCase();
    const vibeHint = /bachelor|bachelorette|party/.test(occasion)
      ? "What should we lean into?"
      : `What matters most for ${destLabel}?`;
    return {
      assistantMessage: vibeHint,
      widget: {
        kind: "multi_select_chips",
        prompt: "Focus",
        field: "interests",
        multi: true,
        options,
        confirmLabel: "Looks good",
      },
    };
  }

  return null;
}

function draftName(ctx: TripIntakeContext): string | undefined {
  if (ctx.name) return ctx.name;
  const year = ctx.dateRange?.label?.match(/\b(20\d{2})\b/)?.[1] || "";
  if (ctx.destinationMode === "multi" && ctx.destinations?.length) {
    return `Eurotrip${year ? ` ${year}` : ""}`.replace(
      /^Eurotrip/,
      ctx.destinationVibe === "europe" || /\beurope\b/i.test(ctx.destination || "")
        ? "Eurotrip"
        : `${ctx.destinations[0]} Route`,
    );
  }
  if (ctx.destinationMode === "open" && ctx.destinationVibe) {
    const vibe =
      ctx.destinationVibe.charAt(0).toUpperCase() + ctx.destinationVibe.slice(1);
    return `${vibe} Trip${year ? ` ${year}` : ""}`;
  }
  if (!ctx.destination && !ctx.destinations?.length) return undefined;
  const place =
    ctx.destinations?.[0] ||
    ctx.destination?.split("·")[0]?.trim() ||
    ctx.destination?.split(",")[0];
  if (!place) return undefined;
  if (ctx.occasion && /wedding/i.test(ctx.occasion)) {
    return `${place} Wedding${year ? ` ${year}` : ""}`;
  }
  if (ctx.occasion && /bachelor/i.test(ctx.occasion)) {
    return `${place} Bachelor Trip${year ? ` ${year}` : ""}`;
  }
  return `${place} Trip${year ? ` ${year}` : ""}`;
}

function readyMessage(ctx: TripIntakeContext): string {
  const place = deriveDestinationLabel(ctx) || "this trip";
  return `Love this trip. Here's your starting plan for ${place}.`;
}

function conflictAck(conflicts: string[]): string {
  if (!conflicts.length) return "";
  if (conflicts.includes("date_flexibility")) {
    return "Updated the dates. ";
  }
  if (conflicts.includes("stay_style")) {
    return "Updated the stay. ";
  }
  if (conflicts.includes("group_makeup") || conflicts.includes("traveler_count")) {
    return "Updated the group. ";
  }
  return "Got the update. ";
}

/** Local data-driven planner used when no LLM key is configured. */
export function planIntakeTurnLocal(
  request: IntakeTurnRequest,
): IntakeTurnResponse {
  const memories = (request.memories || []) as TripMemorySnapshot[];
  // Recall first: fill gaps from prior trip memory, then apply live context.
  let context = mergeContextWithMemories(
    { ...EMPTY_INTAKE_CONTEXT, ...request.context },
    memories,
  );
  // Snapshot prior (memory-backed) context for conflict detection.
  const priorForConflicts = { ...context };

  if (request.skipToPlan && context.destination) {
    const patch: Partial<TripIntakeContext> = {
      name: draftName(context),
    };
    context = mergeIntakeContext(context, patch);
    return {
      assistantMessage: readyMessage(context),
      extractedPatch: patch,
      widget: null,
      missingFields: missingCoreFields(context),
      readyForCard: true,
      context,
    };
  }

  const lastUser = [...request.messages]
    .reverse()
    .find((m) => m.role === "user");
  const fromText = lastUser
    ? extractIntakePatchFromText(lastUser.content, context)
    : {};
  context = mergeIntakeContext(context, fromText);

  // Also parse structured answers encoded as JSON in user messages (widget submits).
  if (lastUser?.content.startsWith("{") && lastUser.content.endsWith("}")) {
    try {
      const structured = JSON.parse(lastUser.content) as Partial<TripIntakeContext>;
      context = mergeIntakeContext(context, structured);
      Object.assign(fromText, structured);
    } catch {
      /* ignore */
    }
  }

  const conflicts = detectIntakeConflicts(priorForConflicts, fromText);

  const name = draftName(context);
  if (name && !context.name) {
    context = { ...context, name };
    fromText.name = name;
  }

  const missing = missingCoreFields(context);
  const ack = conflictAck(conflicts);

  if (isReadyForCard(context, missing)) {
    return {
      assistantMessage: `${ack}${readyMessage(context)}`,
      extractedPatch: fromText,
      widget: null,
      missingFields: missing,
      readyForCard: true,
      conflicts,
      context,
    };
  }

  const next = nextWidget(context, missing);
  if (!next) {
    return {
      assistantMessage: `${ack}${readyMessage(context)}`,
      extractedPatch: fromText,
      widget: null,
      missingFields: missing,
      readyForCard: true,
      conflicts,
      context,
    };
  }

  return {
    assistantMessage: `${ack}${next.assistantMessage}`,
    extractedPatch: fromText,
    widget: next.widget,
    missingFields: missing,
    readyForCard: false,
    conflicts,
    context,
  };
}

const LLM_SYSTEM = `You are Travis, a warm, sharp travel co-planner.
Return ONLY valid JSON matching this shape:
{
  "assistantMessage": string (one short sentence, no em dashes, no slang),
  "extractedPatch": object (only fields clearly stated by the user),
  "widget": null | {
    "kind": "date_flexibility" | "group_size" | "stay_style" | "multi_select_chips" | "single_select_chips",
    "prompt"?: string,
    "options"?: [{"id": string, "label": string}],
    "field"?: string,
    "multi"?: boolean,
    "confirmLabel"?: string
  },
  "missingFields": string[],
  "readyForCard": boolean,
  "conflicts": string[]
}
Rules:
- Read prior trip memory / context first. Never re-ask fields already known.
- Adapt interest chips to destination, occasion, and prior selections.
- If the user changes a prior choice, accept it, list the field in conflicts, and continue.
- Ask one focused question at a time via widget when possible.
- readyForCard only when destination, timing, traveler count, and stay or interests are known.
- Never invent per-city screens. Use generic widgets only.`;

async function persistTurnMemory(
  request: IntakeTurnRequest,
  response: IntakeTurnResponse,
): Promise<IntakeTurnResponse> {
  const tripId = request.tripId;
  if (!tripId) {
    return { ...response, context: response.context || request.context };
  }

  const merged = mergeIntakeContext(
    response.context || request.context,
    response.extractedPatch,
  );

  const writes: TripMemorySnapshot[] = [];

  // First user message with substance → save as trip concept.
  const userTurns = request.messages.filter((m) => m.role === "user");
  if (userTurns.length === 1 && userTurns[0].content.trim().length >= 8) {
    writes.push(
      await persistTripConcept(tripId, userTurns[0].content.trim()),
    );
  }

  if (Object.keys(response.extractedPatch || {}).length) {
    const patchWrites = await persistIntakePatchToMemory(
      tripId,
      response.extractedPatch,
      merged,
    );
    writes.push(...patchWrites);
  }

  return {
    ...response,
    context: merged,
    memoryWrites: writes,
  };
}

/** Run one intake turn: recall memory, plan, persist choices. */
export async function runIntakeTurn(
  request: IntakeTurnRequest,
): Promise<IntakeTurnResponse> {
  // Fold recalled memories into the request context before planning.
  const memories = (request.memories || []) as TripMemorySnapshot[];
  if (memories.length) {
    await hydrateTripMemoryProvider(memories);
  }
  const memoryBacked = mergeContextWithMemories(request.context, memories);
  const enriched: IntakeTurnRequest = {
    ...request,
    context: memoryBacked,
    memories,
  };

  let planned: IntakeTurnResponse;

  if (enriched.skipToPlan) {
    planned = { ...planIntakeTurnLocal(enriched), costMicrocents: 0 };
  } else if (ModelRouter.isConfigured()) {
    const llm = await ModelRouter.completeJson<IntakeTurnResponse>({
      task: "chat_triage",
      system: LLM_SYSTEM,
      user: JSON.stringify({
        messages: enriched.messages,
        context: enriched.context,
        memories: memories.map((m) => ({
          kind: m.kind,
          content: m.content,
          field: m.metadata?.intake_field,
          value: m.metadata?.value,
        })),
      }),
    });
    if (llm.ok && llm.data && typeof llm.data.assistantMessage === "string") {
      const data = llm.data;
      const lastUser = [...enriched.messages]
        .reverse()
        .find((m) => m.role === "user");
      const localPatch = lastUser
        ? extractIntakePatchFromText(lastUser.content, enriched.context)
        : {};
      const extractedPatch = mergeIntakeContext(
        { ...EMPTY_INTAKE_CONTEXT },
        { ...localPatch, ...data.extractedPatch },
      );
      const conflicts = detectIntakeConflicts(
        enriched.context,
        extractedPatch,
      );
      planned = {
        assistantMessage: data.assistantMessage,
        extractedPatch,
        widget: data.widget ?? null,
        missingFields: Array.isArray(data.missingFields)
          ? data.missingFields
          : [],
        readyForCard: Boolean(data.readyForCard),
        conflicts: data.conflicts?.length ? data.conflicts : conflicts,
        context: mergeIntakeContext(enriched.context, extractedPatch),
        costMicrocents: llm.costMicrocents,
      };
    } else {
      planned = { ...planIntakeTurnLocal(enriched), costMicrocents: 0 };
    }
  } else {
    planned = { ...planIntakeTurnLocal(enriched), costMicrocents: 0 };
  }

  return persistTurnMemory(enriched, planned);
}

/** Apply a widget confirmation into a patch (client helper). */
export function patchFromWidgetAnswer(
  widget: IntakeWidgetPayload,
  answer: Record<string, unknown>,
): Partial<TripIntakeContext> {
  const patch: Partial<TripIntakeContext> = {};

  if (widget.kind === "date_flexibility") {
    if (typeof answer.durationDays === "number") {
      patch.durationDays = answer.durationDays;
    }
    if (typeof answer.dateFlexibility === "string") {
      patch.dateFlexibility = answer.dateFlexibility as DateFlexibility;
    }
    if (typeof answer.dateLabel === "string" && answer.dateLabel.trim()) {
      patch.dateRange = { label: answer.dateLabel.trim() };
    }
  }

  if (widget.kind === "group_size") {
    if (typeof answer.travelerCount === "number") {
      patch.travelerCount = answer.travelerCount;
    }
    if (typeof answer.groupMakeup === "string") {
      patch.groupMakeup = answer.groupMakeup as GroupMakeup;
    }
  }

  if (widget.kind === "stay_style") {
    if (typeof answer.stayStyle === "string") {
      patch.stayStyle = answer.stayStyle as StayStyle;
    }
    if (typeof answer.budgetFeel === "string") {
      patch.budgetFeel = answer.budgetFeel as BudgetFeel;
    }
  }

  if (
    widget.kind === "multi_select_chips" ||
    widget.kind === "single_select_chips"
  ) {
    const selected = Array.isArray(answer.selected)
      ? (answer.selected as string[])
      : [];
    if (widget.field === "destinations") {
      const keepOpen = selected.some((s) =>
        /keep open|group vote/i.test(s),
      );
      const cities = selected.filter(
        (s) => !/keep open|group vote/i.test(s),
      );
      if (keepOpen && !cities.length) {
        patch.destinationMode = "open";
        patch.destinations = [];
      } else if (cities.length > 1) {
        patch.destinationMode = "multi";
        patch.destinations = cities;
      } else if (cities.length === 1) {
        patch.destinationMode = "single";
        patch.destinations = cities;
      }
      // destination label derived in mergeIntakeContext
    } else if (widget.field === "interests" || !widget.field) {
      patch.interests = selected;
    }
  }

  return patch;
}

export function formatWhenFlexibility(ctx: TripIntakeContext): string {
  const parts: string[] = [];
  if (ctx.dateRange?.label) parts.push(ctx.dateRange.label);
  else if (ctx.durationDays) parts.push(`${ctx.durationDays} days`);
  if (ctx.dateFlexibility === "strict") parts.push("exact dates");
  else if (ctx.dateFlexibility === "flexible_1_2") parts.push("+/- 1-2 days");
  else if (ctx.dateFlexibility === "flexible_window") parts.push("flexible window");
  else if (ctx.dateFlexibility === "open") parts.push("dates open");
  return parts.join(" · ") || "Dates TBD";
}

export function formatStaySummary(ctx: TripIntakeContext): string {
  const stayLabel: Record<StayStyle, string> = {
    boutique_hotel: "Boutique hotel",
    airbnb_villa: "Airbnb / Villa",
    resort: "Resort",
    hostel: "Hostel",
    mix: "Mix",
  };
  const budgetLabel: Record<BudgetFeel, string> = {
    smart: "Smart",
    balanced: "Balanced",
    splurge: "Splurge",
  };
  const bits: string[] = [];
  if (ctx.stayStyle) bits.push(stayLabel[ctx.stayStyle]);
  if (ctx.budgetFeel) bits.push(budgetLabel[ctx.budgetFeel]);
  return bits.join(" · ") || "TBD";
}

export function formatFocusSummary(ctx: TripIntakeContext): string {
  if (ctx.interests?.length) return ctx.interests.slice(0, 4).join(", ");
  if (ctx.occasion) return ctx.occasion;
  return "TBD";
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function slug(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export type { IntakeChatMessage };
