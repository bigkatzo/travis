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
  buildTripBrief,
  createEmptyTripProfile,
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

const IntakeLlmSchema = z.object({
  assistantMessage: z.string().min(1),
  profilePatch: z
    .object({
      purpose: z.string().optional(),
      vibe: z.string().optional(),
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
      title: z.string().optional(),
    })
    .default({}),
  suggestions: z.array(z.string()).default([]),
  readyForApproval: z.boolean().default(false),
});

function lastUserMessage(messages: IntakeChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]!.role === "user") return messages[i]!.content;
  }
  return "";
}

/** Local extractor so CI / demos work without AI Gateway keys. */
export function extractProfilePatchFromText(
  text: string,
  prior: TripProfile,
): Partial<TripProfile> {
  const raw = text.trim();
  if (!raw) return {};
  const lower = raw.toLowerCase();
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
    patch.dates = {
      ...(prior.dates || {}),
      start: dates[0],
      end: dates[1],
    };
  } else if (dates.length === 1) {
    patch.dates = { ...(prior.dates || {}), start: dates[0] };
  }

  const month =
    lower.match(
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/,
    )?.[1] ||
    lower.match(/\b(jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b/)?.[1];
  const year = lower.match(/\b(20\d{2})\b/)?.[1];
  if (month && !prior.dates.label) {
    const label = [month[0]!.toUpperCase() + month.slice(1), year]
      .filter(Boolean)
      .join(" ");
    patch.dates = { ...(patch.dates || prior.dates || {}), label };
  }

  const nights =
    raw.match(/\b(\d{1,2})\s*nights?\b/i) ||
    raw.match(/\b(\d{1,2})\s*days?\b/i);
  if (nights) {
    patch.dates = {
      ...(patch.dates || prior.dates || {}),
      nights: Number(nights[1]),
    };
  } else if (/\blong weekend\b/i.test(lower)) {
    patch.dates = { ...(patch.dates || prior.dates || {}), nights: 3 };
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

  return patch;
}

function nextQuestion(profile: TripProfile): {
  message: string;
  suggestions: string[];
} {
  const missing = missingSearchFields(profile);
  const suggestions: string[] = [];

  if (missing.includes("destination") && !profile.destinationOpen) {
    if (/ski|snow/i.test(JSON.stringify(profile))) {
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
        "Who's coming? Solo, a couple, or a crew (couples vs singles helps with rooms).",
      suggestions: ["just us two", "3 couples", "6 friends"],
    };
  }

  if (!profile.purpose && !profile.vibe) {
    return {
      message:
        "Got the skeleton. What's the vibe: wedding, food trip, chill beach, nightlife, something else?",
      suggestions: ["food & wine", "chill beach", "nightlife"],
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

  if (!profile.activities.length) {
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
    tips.push("Chamberí or Malasaña keeps you walkable without Sol chaos.");
    tips.push("If there's a venue north of town, bake Uber time into the stay pick.");
  } else if (/lisbon|lisboa/.test(dest)) {
    tips.push("Príncipe Real or Chiado for walkable dinners; Alfama is prettier but steeper.");
  } else if (/paris/.test(dest)) {
    tips.push("Le Marais or the 11th for food + nightlife without tourist-trap pricing.");
  } else if (/tokyo/.test(dest)) {
    tips.push("Shinjuku or Shibuya as a base; day-trip Kyoto only if you have 7+ nights.");
  } else if (profile.destinationOpen || /ski/.test(String(profile.vibe || ""))) {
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
    const result = await generateStructured({
      schema: IntakeLlmSchema,
      system: buildIntakeChatSystemPrompt(),
      prompt: JSON.stringify({
        messages: request.messages,
        profile: prior,
        forceApproval: Boolean(request.forceApproval),
        notes: [
          "Ask at most 1-2 questions.",
          "Include suggestions array with short chip labels when helpful.",
          "readyForApproval only when origin, destination, dates/length, travelers are known AND user signaled alignment (unless forceApproval).",
        ],
      }),
      tier: "fast",
    });

    const patch = result.object.profilePatch as Partial<TripProfile>;
    const last = lastUserMessage(request.messages);
    const localPatch = extractProfilePatchFromText(last, prior);
    const mergedPatch = mergeTripProfile(
      createEmptyTripProfile(),
      { ...localPatch, ...patch },
    );
    // Convert merged empty profile back into a patch-like object for merge
    const profile = mergeTripProfile(
      prior,
      {
        ...localPatch,
        ...patch,
        activities: mergedPatch.activities,
        origins: mergedPatch.origins,
        destinations: mergedPatch.destinations,
        nonNegotiables: mergedPatch.nonNegotiables,
      },
    );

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
      profilePatch: { ...localPatch, ...patch },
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
