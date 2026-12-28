/**
 * Conversational brain-picking intake for /app/create.
 * Builds a TripProfile across turns, sparks ideas mid-chat, and gates
 * readyForApproval until search fields + user alignment are present.
 */

import {
  buildIntakeChatSystemPrompt,
} from "@/lib/ai/prompts";
import {
  generateStructured,
  isAiGatewayConfigured,
  type IntelligenceTier,
} from "@/lib/ai/gateway";
import {
  buildTasteSlice,
  getArchetypePlaybook,
  type DietaryProfile,
  type DiscoveryStyle,
  type TripArchetype,
} from "@/lib/ai/taste-engine";
import {
  ensureFutureDateRange,
  resolveFuzzyMonthRange,
} from "@/lib/ai/trip-planner";
import {
  buildTripBrief,
  createEmptyTripProfile,
  extractUserRecommendations,
  isSearchReady,
  mergeTripProfile,
  missingSearchFields,
  userSignalsApproval,
  type TripBrief,
  type TripProfile,
} from "@/lib/ai/trip-profile";
import { z } from "zod";

export type IntakeChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type IntakeChatRequest = {
  messages: IntakeChatMessage[];
  profile?: TripProfile;
  /** Force the approval card even without an explicit GOT IT signal. */
  forceApproval?: boolean;
};

export type IntakeChatResponse = {
  assistantMessage: string;
  profile: TripProfile;
  profilePatch: Partial<TripProfile>;
  missingFields: string[];
  readyForApproval: boolean;
  tripBrief: TripBrief | null;
  suggestions: string[];
  meta: {
    usedLlm: boolean;
    model: string;
    tier: IntelligenceTier | null;
  };
};

const TripArchetypeSchema = z.enum([
  "bachelor_bachelorette",
  "honeymoon_romance",
  "solo",
  "friends_weekend",
  "friends_couples",
  "ski",
  "adventure",
  "party_nightlife",
  "family",
  "food_culture",
]);

const DietaryProfileSchema = z.enum([
  "omnivore",
  "vegan",
  "vegetarian",
  "pescatarian",
  "kosher",
  "halal",
  "gluten_free",
  "mixed_group",
]);

const IntakeLlmSchema = z.object({
  assistantMessage: z.string().min(1),
  profilePatch: z
    .object({
      purpose: z.string().optional(),
      vibe: z.string().optional(),
      archetype: TripArchetypeSchema.optional(),
      dietary: z
        .object({
          profiles: z.array(DietaryProfileSchema).default([]),
          mixedGroup: z.boolean().default(false),
          notes: z.string().optional(),
        })
        .optional(),
      discoveryStyle: z.enum(["iconic", "balanced", "insider"]).optional(),
      activities: z.array(z.string()).optional(),
      audience: z.string().optional(),
      attendees: z
        .object({
          travelerCount: z.number().int().positive().optional(),
          couples: z.number().int().min(0).optional(),
          solos: z.number().int().min(0).optional(),
          adults: z.number().int().positive().optional(),
          childrenAges: z.array(z.number().int()).optional(),
          notes: z.string().optional(),
        })
        .optional(),
      origin: z.string().optional(),
      origins: z.array(z.string()).optional(),
      destination: z.string().optional(),
      destinations: z.array(z.string()).optional(),
      destinationOpen: z.boolean().optional(),
      dates: z
        .object({
          start: z.string().optional(),
          end: z.string().optional(),
          label: z.string().optional(),
          nights: z.number().int().positive().optional(),
          flexibility: z
            .enum([
              "strict",
              "plus_minus_1",
              "plus_minus_2",
              "plus_minus_3",
              "open",
            ])
            .optional(),
        })
        .optional(),
      budget: z
        .object({
          tier: z.string().optional(),
          perPerson: z.number().nullable().optional(),
          currency: z.string().optional(),
        })
        .optional(),
      stayStyle: z.string().optional(),
      nonNegotiables: z.array(z.string()).optional(),
      userRecommendations: z.array(z.string()).optional(),
      title: z.string().optional(),
    })
    .default({}),
  suggestions: z.array(z.string()).default([]),
  readyForApproval: z.boolean().default(false),
});

export { extractUserRecommendations };

function lastUserMessage(messages: IntakeChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]!.role === "user") return messages[i]!.content;
  }
  return "";
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Local extractor so CI / demos work without AI Gateway keys. */
export function extractProfilePatchFromText(
  text: string,
  prior: TripProfile,
  options: { today?: string } = {},
): Partial<TripProfile> {
  const raw = text.trim();
  if (!raw) return {};
  const lower = raw.toLowerCase();
  const today = options.today || new Date().toISOString().slice(0, 10);
  const patch: Partial<TripProfile> = {};

  const toMatch = raw.match(
    /\b([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?)\s+to\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24}(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ.'-]{1,24})?)\b/,
  );
  const skipPlace =
    /^(We|I|You|They|Want|Need|Family|Trip|Bachelor|Friends|Wedding|Somewhere|Europe|Plan)$/i;
  if (
    toMatch &&
    !skipPlace.test(toMatch[1]!.trim()) &&
    !skipPlace.test(toMatch[2]!.trim())
  ) {
    // Explicit "City to City" always wins so tweaks can replace an earlier guess.
    patch.origin = toMatch[1]!.trim();
    patch.origins = [toMatch[1]!.trim()];
    patch.destination = toMatch[2]!.trim();
    patch.destinations = [toMatch[2]!.trim()];
    patch.destinationOpen = false;
  } else {
    const destOnly = raw.match(
      /\b(?:to|in)\s+([A-ZÀ-Ü][A-Za-zÀ-ÿ\s-]{2,40}?)(?:\s+for|\s+in|\s+with|,|\.|$)/,
    );
    if (destOnly && !prior.destination && !prior.destinations.length) {
      const dest = destOnly[1]!.trim();
      if (!/^(Family|Trip|Bachelor|Friends|Wedding|Somewhere|Europe)$/i.test(dest)) {
        patch.destination = dest;
        patch.destinations = [dest];
      }
    }
  }

  if (/\bopen (?:to ideas|destination)|not sure where|somewhere warm\b/i.test(lower)) {
    patch.destinationOpen = true;
  }

  const dates = raw.match(/\d{4}-\d{2}-\d{2}/g) || [];
  if (dates.length >= 2) {
    const guarded = ensureFutureDateRange(dates[0]!, dates[1]!, today);
    patch.dates = {
      ...(prior.dates || {}),
      start: guarded.start,
      end: guarded.end,
    };
  } else if (dates.length === 1) {
    const guarded = ensureFutureDateRange(
      dates[0]!,
      dates[0]!,
      today,
    );
    patch.dates = { ...(prior.dates || {}), start: guarded.start };
  }

  const nights =
    raw.match(/\b(\d{1,2})\s*nights?\b/i) ||
    raw.match(/\b(\d{1,2})\s*days?\b/i);
  const nightCount = nights
    ? Number(nights[1])
    : /\blong weekend\b/i.test(lower)
      ? 3
      : undefined;
  if (nightCount) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      nights: nightCount,
    };
  }

  // Yearless month language -> next upcoming future ISO range.
  if (!patch.dates?.start || !patch.dates?.end) {
    const fuzzy = resolveFuzzyMonthRange(raw, {
      today,
      nights: nightCount || prior.dates.nights,
    });
    if (fuzzy) {
      patch.dates = {
        ...(patch.dates || prior.dates || {}),
        start: fuzzy.start,
        end: fuzzy.end,
        label: fuzzy.label,
        nights: nightCount || prior.dates.nights || 4,
      };
    }
  }

  const month =
    lower.match(
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/,
    )?.[1] ||
    lower.match(/\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/)?.[1];
  const year = lower.match(/\b(20\d{2})\b/)?.[1];
  if (month && !patch.dates?.label && !prior.dates.label) {
    const label = [month[0]!.toUpperCase() + month.slice(1), year]
      .filter(Boolean)
      .join(" ");
    patch.dates = { ...(patch.dates || prior.dates || {}), label };
  }

  if (/exact dates|locked dates|fixed dates/i.test(lower)) {
    patch.dates = { ...(patch.dates || prior.dates || {}), flexibility: "strict" };
  } else if (/\+\/-?\s*3|±\s*3|three days (?:either|flex)/i.test(lower)) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      flexibility: "plus_minus_3",
    };
  } else if (/\+\/-?\s*2|±\s*2|two days (?:either|flex)/i.test(lower)) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      flexibility: "plus_minus_2",
    };
  } else if (
    /\+\/-?\s*1|±\s*1|give or take|a day or two|flex(?:ible)?\s*(?:by\s*)?1/i.test(
      lower,
    )
  ) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      flexibility: "plus_minus_1",
    };
  } else if (/flexible|dates open|still figuring/i.test(lower)) {
    patch.dates = { ...(patch.dates || prior.dates || {}), flexibility: "open" };
  }

  const couplesMatch = lower.match(/(\d+)\s+couples?/);
  const friendsMatch = lower.match(/(\d+)\s+(?:friends?|solos?|singles?)/);
  const peopleMatch =
    lower.match(/\b(\d{1,2})\s*(?:people|of us|travelers|pax|friends)\b/) ||
    lower.match(/\b(?:group of|party of|crew of)\s*(\d{1,2})\b/) ||
    lower.match(/\bfor\s+(\d{1,2})\b/);

  const attendees: TripProfile["attendees"] = {
    childrenAges: prior.attendees.childrenAges || [],
  };
  let touchedAttendees = false;
  if (couplesMatch) {
    attendees.couples = Number(couplesMatch[1]);
    touchedAttendees = true;
  }
  if (friendsMatch) {
    attendees.solos = Number(friendsMatch[1]);
    touchedAttendees = true;
  }
  if (peopleMatch) {
    attendees.travelerCount = Number(peopleMatch[1]);
    touchedAttendees = true;
  } else if (/\bsolo\b/i.test(lower)) {
    attendees.travelerCount = 1;
    attendees.solos = 1;
    touchedAttendees = true;
  } else if (/\bcouple\b/i.test(lower) && !couplesMatch) {
    attendees.travelerCount = 2;
    attendees.couples = 1;
    touchedAttendees = true;
  }
  if (touchedAttendees) {
    if (
      attendees.travelerCount == null &&
      (attendees.couples != null || attendees.solos != null)
    ) {
      attendees.travelerCount =
        (attendees.couples || 0) * 2 + (attendees.solos || 0);
    }
    patch.attendees = attendees;
  }

  if (/\bwedding\b/i.test(lower)) patch.purpose = "wedding";
  else if (/bachelor|boys trip/i.test(lower)) patch.purpose = "boys_trip";
  else if (/bachelorette|girls trip|hen\b/i.test(lower)) {
    patch.purpose = "girls_trip";
  } else if (/honeymoon|romantic|anniversary/i.test(lower)) {
    patch.purpose = "romantic_getaway";
  } else if (/birthday/i.test(lower)) patch.purpose = "birthday";
  else if (/workation|remote work/i.test(lower)) patch.purpose = "workation";
  else if (/family/i.test(lower)) patch.purpose = "family_trip";
  else if (/solo reset|solo trip/i.test(lower)) patch.purpose = "solo_reset";

  if (/nightlife|party|clubs/i.test(lower)) patch.vibe = "nightlife";
  else if (/food|wine|culinary|ramen/i.test(lower)) patch.vibe = "food_and_wine";
  else if (/beach|chill|relax/i.test(lower)) patch.vibe = "chill_beach";
  else if (/luxury|minimalist/i.test(lower)) patch.vibe = "luxury_minimalist";
  else if (/museum|culture|design/i.test(lower)) {
    patch.vibe = "culture_and_design";
  } else if (/hike|adventure|nature|ski/i.test(lower)) {
    patch.vibe = "nature_adventure";
  }

  if (/\bresort\b/i.test(lower)) patch.stayStyle = "resort";
  else if (/\bairbnb\b|\bvilla\b|\bapartment\b/i.test(lower)) {
    patch.stayStyle = "airbnb_villa";
  } else if (/\bhostel\b/i.test(lower)) patch.stayStyle = "hostel";
  else if (/\bboutique\b|\bhotel\b/i.test(lower)) {
    patch.stayStyle = "boutique_hotel";
  }

  if (/\bsplurge\b|\bluxury\b/i.test(lower)) {
    patch.budget = { ...(prior.budget || {}), tier: "splurge" };
  } else if (/\bbudget\b|\bcheap\b|\bsmart\b/i.test(lower)) {
    patch.budget = { ...(prior.budget || {}), tier: "smart" };
  } else if (/\bbalanced\b|\bmoderate\b/i.test(lower)) {
    patch.budget = { ...(prior.budget || {}), tier: "balanced" };
  }
  const currency = raw.match(/\b(USD|EUR|GBP|ILS|AED|CAD|AUD)\b/i)?.[1];
  if (currency) {
    patch.budget = {
      ...(patch.budget || prior.budget || {}),
      currency: currency.toUpperCase(),
    };
  }

  const nonNeg: string[] = [];
  if (/nonstop|non-stop|direct flight/i.test(lower)) nonNeg.push("nonstop flights");
  if (/free cancellation|refundable/i.test(lower)) {
    nonNeg.push("free cancellation");
  }
  if (/kosher/i.test(lower)) nonNeg.push("kosher");
  if (/near (?:the )?venue|close to (?:the )?venue/i.test(lower)) {
    nonNeg.push("near the venue");
  }
  if (nonNeg.length) patch.nonNegotiables = nonNeg;

  const activities: string[] = [];
  if (/toledo/i.test(lower)) activities.push("Toledo day trip");
  if (/tapas|dinner|dining/i.test(lower)) activities.push("group dinners");
  if (/museum/i.test(lower)) activities.push("museums");
  if (/beach/i.test(lower)) activities.push("beach time");
  if (/ski/i.test(lower)) activities.push("skiing");
  if (activities.length) patch.activities = activities;

  const friendRecs = extractUserRecommendations(raw);
  if (friendRecs.length) {
    patch.userRecommendations = friendRecs;
    // Also keep them visible in activities without losing the dedicated list.
    patch.activities = uniqueStrings([
      ...(activities || []),
      ...friendRecs.map((p) => `friend pick: ${p}`),
    ]);
  }

  // Taste engine: archetype, dietary, discovery.
  const taste = buildTasteSlice({
    text: raw,
    purpose: patch.purpose || prior.purpose,
    vibe: patch.vibe || prior.vibe,
    prior: {
      archetype: prior.archetype,
      dietary: prior.dietary?.profiles,
      mixedGroup: prior.dietary?.mixedGroup,
      dietaryNotes: prior.dietary?.notes,
      discoveryStyle: prior.discoveryStyle,
    },
  });
  if (taste.archetype) patch.archetype = taste.archetype as TripArchetype;
  if (taste.dietary?.length || taste.mixedGroup) {
    patch.dietary = {
      profiles: (taste.dietary || []) as DietaryProfile[],
      mixedGroup: taste.mixedGroup,
      notes: taste.dietaryNotes,
    };
  }
  if (taste.discoveryStyle) {
    patch.discoveryStyle = taste.discoveryStyle as DiscoveryStyle;
  }
  if (
    /with the friends|friend group|friends weekend|\bof us\b/i.test(lower) &&
    !couplesMatch
  ) {
    patch.audience = patch.audience || "friends";
  }

  // Never invent couples from headcount alone.
  if (patch.attendees && !couplesMatch && !/\bcouple\b/i.test(lower)) {
    if (patch.attendees.couples && patch.attendees.couples > 0) {
      const count =
        patch.attendees.travelerCount ||
        patch.attendees.couples * 2 + (patch.attendees.solos || 0);
      patch.attendees = {
        ...patch.attendees,
        couples: 0,
        solos: patch.attendees.solos || count,
        travelerCount: count,
      };
    }
  }

  return patch;
}

/** Strip fabricated couples from an LLM patch unless the user said couples. */
export function sanitizeCouplesFromPatch(
  patch: Partial<TripProfile>,
  userText: string,
): Partial<TripProfile> {
  const lower = userText.toLowerCase();
  const explicit =
    /\b\d+\s+couples?\b/.test(lower) ||
    (/\bcouple\b/.test(lower) && !/\bof us\b/.test(lower)) ||
    /\bhoneymoon\b|\banniversary\b/.test(lower);
  if (explicit || !patch.attendees) return patch;
  if ((patch.attendees.couples || 0) <= 0) return patch;
  const count =
    patch.attendees.travelerCount ||
    (patch.attendees.couples || 0) * 2 + (patch.attendees.solos || 0);
  return {
    ...patch,
    attendees: {
      ...patch.attendees,
      couples: 0,
      solos: patch.attendees.solos || count,
      travelerCount: count || patch.attendees.travelerCount,
    },
  };
}

function nextQuestion(profile: TripProfile): {
  message: string;
  suggestions: string[];
} {
  const missing = missingSearchFields(profile);
  const suggestions: string[] = [];
  const playbook = getArchetypePlaybook(profile.archetype);

  if (missing.includes("destination") && !profile.destinationOpen) {
    if (profile.archetype === "ski" || /ski|snow/i.test(JSON.stringify(profile))) {
      suggestions.push("Aspen", "Chamonix", "Niseko");
      return {
        message:
          "Ski trip energy. Want a specific mountain, or should I float a few?",
        suggestions,
      };
    }
    return {
      message:
        "Where are we headed? A city works, or say you're open and I'll pitch angles.",
      suggestions: ["Lisbon", "Mexico City", "somewhere warm"],
    };
  }

  if (missing.includes("origin")) {
    return {
      message: "Where is everyone flying out of?",
      suggestions: ["Tel Aviv", "New York", "London"],
    };
  }

  if (missing.includes("dates")) {
    return {
      message:
        "When are we thinking, and how long? Exact dates, a month, or a night count all work.",
      suggestions: ["long weekend", "5 nights in May", "flexible +/- 2 days"],
    };
  }

  if (missing.includes("travelers")) {
    return {
      message:
        "Who's coming? Solo, a couple, or a crew. Say couples only if people are actually paired for rooms.",
      suggestions: ["just us two", "3 couples", "6 friends"],
    };
  }

  if (
    profile.dietary?.mixedGroup &&
    !profile.dietary.notes &&
    playbook
  ) {
    return {
      message:
        playbook.signatureQuestions.find((q) => /diet/i.test(q)) ||
        "Any dietary splits in the crew I should plan around (vegan + meat lovers, kosher, etc.)?",
      suggestions: ["mixed vegan + meat", "all omnivore", "mostly vegetarian"],
    };
  }

  if (!profile.purpose && !profile.vibe && !profile.archetype) {
    return {
      message:
        "Got the skeleton. What's the vibe: wedding, food trip, chill beach, nightlife, something else?",
      suggestions: ["food & wine", "chill beach", "nightlife"],
    };
  }

  if (playbook && !profile.stayStyle) {
    return {
      message: playbook.signatureQuestions[0] || playbook.stayStrategy,
      suggestions: ["shared villa", "boutique hotel", "mix"],
    };
  }

  if (!profile.stayStyle) {
    const place =
      profile.destination || profile.destinations[0] || "the city";
    suggestions.push("boutique hotel", "Airbnb / villa", "mix");
    return {
      message: `For ${place}, are we thinking boutique hotel, Airbnb, or a mix?`,
      suggestions,
    };
  }

  if (
    !profile.dietary &&
    (profile.archetype === "food_culture" ||
      profile.archetype === "friends_weekend" ||
      profile.archetype === "friends_couples")
  ) {
    return {
      message:
        "Any dietary needs in the group? Mixed vegan + meat lovers changes the restaurant shortlist a lot.",
      suggestions: ["all omnivore", "two vegans", "mixed group"],
    };
  }

  if (!profile.activities.length) {
    if (playbook?.signatureQuestions[1]) {
      return {
        message: playbook.signatureQuestions[1],
        suggestions: ["group dinners", "day trip", "downtime"],
      };
    }
    return {
      message:
        "Anything non-negotiable on the agenda, or should I start sketching a few ideas?",
      suggestions: ["group dinners", "day trip", "downtime"],
    };
  }

  const brief = buildTripBrief(profile);
  return {
    message: `Here's what I'm hearing: ${brief.route}, ${brief.datesLabel}, ${brief.travelersLabel}. Say "got it" when you want me to search, or tweak anything.`,
    suggestions: ["got it", "tweak the dates", "change the stay"],
  };
}

function sparkIdeas(profile: TripProfile): string[] {
  const tips: string[] = [];
  const dest = (profile.destination || profile.destinations[0] || "").toLowerCase();
  if (/madrid/.test(dest)) {
    tips.push(
      "I'd check Guia Repsol Soletes and Macarfi for Madrid tables, not TripAdvisor top-10.",
    );
    tips.push("Chamberi or Malasana keeps you walkable without Sol chaos.");
  } else if (/mexico city|cdmx|tulum|oaxaca/.test(dest)) {
    tips.push(
      "For Mexico I'd lean La Guia del Taco, Guia Mexico Gastronomico, and Local.mx alongside Michelin.",
    );
  } else if (/buenos aires/.test(dest)) {
    tips.push(
      profile.dietary?.mixedGroup
        ? "BA mixed diets: pair a real parrilla night with a plant-forward room from Pick Up The Fork / HappyCow, not a steakhouse side salad."
        : "I'd use Pick Up The Fork and Guia Oleo for BA, not generic tourist parrillas.",
    );
  } else if (/lisbon|lisboa/.test(dest)) {
    tips.push("Principe Real or Chiado for walkable dinners; Alfama is prettier but steeper.");
  } else if (/paris/.test(dest)) {
    tips.push("Le Fooding and Paris by Mouth beat tourist-trap Marais lists.");
  } else if (/tokyo/.test(dest)) {
    tips.push("Shinjuku or Shibuya as a base; Tabelog often beats global review sites.");
  } else if (profile.destinationOpen || profile.archetype === "ski" || /ski/.test(String(profile.vibe || ""))) {
    tips.push("If powder matters more than nightlife, Niseko or Chamonix beat the flashy names.");
  }
  if (profile.dates.flexibility === "strict") {
    tips.push("Locked dates mean we hunt refundable fares harder.");
  } else if ((profile.dates.flexibility || "").startsWith("plus_minus")) {
    tips.push("With a day or two of flex I can run a date savings matrix.");
  }
  return tips.slice(0, 2);
}

function localTurn(
  request: IntakeChatRequest,
  prior: TripProfile,
): IntakeChatResponse {
  const last = lastUserMessage(request.messages);
  const patch = extractProfilePatchFromText(last, prior);
  const profile = mergeTripProfile(prior, patch);
  const missing = missingSearchFields(profile);
  const searchReady = isSearchReady(profile);
  const approved =
    Boolean(request.forceApproval) ||
    (searchReady && userSignalsApproval(last));

  if (approved && searchReady) {
    const brief = buildTripBrief(profile);
    return {
      assistantMessage:
        "Locked. Here's the brief. Approve and I'll search live flights, stays, and dates.",
      profile,
      profilePatch: patch,
      missingFields: missing,
      readyForApproval: true,
      tripBrief: brief,
      suggestions: [],
      meta: { usedLlm: false, model: "local-heuristic", tier: null },
    };
  }

  const ideas = sparkIdeas(profile);
  const next = nextQuestion(profile);
  const ideaLine = ideas.length ? ` ${ideas[0]}` : "";
  const assistantMessage = `${next.message}${ideaLine}`.trim();

  return {
    assistantMessage,
    profile,
    profilePatch: patch,
    missingFields: missing,
    readyForApproval: false,
    tripBrief: searchReady ? buildTripBrief(profile) : null,
    suggestions: next.suggestions,
    meta: { usedLlm: false, model: "local-heuristic", tier: null },
  };
}

function stripEmDashes(text: string): string {
  return text.replace(/\u2014/g, "-").replace(/\s{2,}/g, " ").trim();
}

function tasteContextFromProfile(profile: TripProfile, text?: string) {
  const taste = buildTasteSlice({
    text,
    purpose: profile.purpose,
    vibe: profile.vibe,
    prior: {
      archetype: profile.archetype,
      dietary: profile.dietary?.profiles,
      mixedGroup: profile.dietary?.mixedGroup,
      dietaryNotes: profile.dietary?.notes,
      discoveryStyle: profile.discoveryStyle,
    },
  });
  return {
    taste,
    destination: profile.destination || profile.destinations[0],
  };
}

/** Run one intake-chat turn. */
export async function runIntakeChatTurn(
  request: IntakeChatRequest,
): Promise<IntakeChatResponse> {
  const prior = request.profile
    ? mergeTripProfile(createEmptyTripProfile(), request.profile)
    : createEmptyTripProfile();

  if (!isAiGatewayConfigured()) {
    return localTurn(request, prior);
  }

  try {
    const last = lastUserMessage(request.messages);
    const promptCtx = tasteContextFromProfile(prior, last);
    const result = await generateStructured({
      schema: IntakeLlmSchema,
      system: buildIntakeChatSystemPrompt(promptCtx),
      prompt: JSON.stringify({
        messages: request.messages,
        profile: prior,
        forceApproval: Boolean(request.forceApproval),
        notes: [
          "Ask at most 1-2 questions.",
          "Include suggestions array with short chip labels when helpful.",
          "readyForApproval only when origin, destination, dates/length, travelers are known AND user signaled alignment (unless forceApproval).",
          "Never invent couples from a headcount. Never resolve yearless months into past dates.",
        ],
      }),
      tier: "fast",
    });

    const rawPatch = result.object.profilePatch as Partial<TripProfile>;
    const localPatch = extractProfilePatchFromText(last, prior);
    const patch = sanitizeCouplesFromPatch(
      { ...localPatch, ...rawPatch },
      last,
    );
    // Guard LLM date ranges into the future.
    if (patch.dates?.start && patch.dates?.end) {
      const guarded = ensureFutureDateRange(patch.dates.start, patch.dates.end);
      patch.dates = {
        ...patch.dates,
        start: guarded.start,
        end: guarded.end,
      };
    }
    const mergedPatch = mergeTripProfile(createEmptyTripProfile(), patch);
    const profile = mergeTripProfile(prior, {
      ...patch,
      activities: mergedPatch.activities,
      origins: mergedPatch.origins,
      destinations: mergedPatch.destinations,
      nonNegotiables: mergedPatch.nonNegotiables,
      userRecommendations: mergedPatch.userRecommendations,
    });

    const missing = missingSearchFields(profile);
    const searchReady = isSearchReady(profile);
    const readyForApproval =
      searchReady &&
      (Boolean(request.forceApproval) ||
        result.object.readyForApproval ||
        userSignalsApproval(last));

    return {
      assistantMessage: stripEmDashes(result.object.assistantMessage),
      profile,
      profilePatch: patch,
      missingFields: missing,
      readyForApproval,
      tripBrief: readyForApproval || searchReady ? buildTripBrief(profile) : null,
      suggestions: result.object.suggestions || [],
      meta: {
        usedLlm: true,
        model: result.model,
        tier: result.tier,
      },
    };
  } catch {
    return localTurn(request, prior);
  }
}
