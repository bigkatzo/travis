import type { TripProfile } from "@/lib/ai/trip-profile";
import { explicitlyFullPlanning, nextIntakeScope, updateEngagement } from "@/lib/ai/engagement";

export type TripCategory = "flights" | "stays" | "activities";

const CAT: Record<string, TripCategory> = {
  flights: "flights",
  flight: "flights",
  airfare: "flights",
  stays: "stays",
  stay: "stays",
  hotels: "stays",
  hotel: "stays",
  lodging: "stays",
  accommodation: "stays",
  accommodations: "stays",
  activities: "activities",
  activity: "activities",
  tours: "activities",
  experiences: "activities",
};

const CAT_WORDS =
  "places to stay|where to stay|things to do|accommodations|accommodation|activities|activity|flights|flight|airfare|hotels|hotel|lodging|stays|stay|tours|experiences";

function catOf(word: string): TripCategory | null {
  const key = word.toLowerCase().replace(/\s+/g, " ").trim();
  if (CAT[key]) return CAT[key];
  if (/stay|hotel/.test(key)) return "stays";
  if (/things to do/.test(key)) return "activities";
  return null;
}

const ALL: TripCategory[] = ["flights", "stays", "activities"];

/** Categories dismissed or re-enabled by one user message. */
export function detectCategoryIntent(text: string, allowDirect = true): {
  skip: TripCategory[];
  enable: TripCategory[];
} {
  // Duration statements such as "we only want to stay for three nights"
  // do not limit the trip to finding accommodation.
  const t = String(text || "").toLowerCase().replace(
    /\b(?:only|just)\s+(?:(?:want|need|plan|going|would like|can|will)\s+(?:to\s+)?)?stay(?:ing)?\s+(?:for\s+)?(?:\d+|one|two|three|four|five|six|seven|a|a few|a couple of)\s+(?:days?|nights?|weeks?)\b/gi,
    "",
  );
  const skip = new Set<TripCategory>();
  const enable = new Set<TripCategory>();
  if (!t.trim()) return { skip: [], enable: [] };

  const only =
    t.match(
      new RegExp(
        "\\b(?:only|just|jsut|juts)\\s+(?:need|want|care about|looking for|look for|look at|search for|find|help with|help)?\\s*(?:to\\s+)?(?:help\\s+with\\s+|looking for\\s+|look for\\s+|look at\\s+|search for\\s+|find\\s+)?(?:the\\s+|a\\s+|an\\s+|my\\s+|some\\s+)?(?:(?:one[- ]?way|round[- ]?trip|return|cheap|good)\\s+)?(" +
          CAT_WORDS +
          ")\\b",
        "i",
      ),
    ) || t.match(new RegExp("\\b(" + CAT_WORDS + ")\\s+only\\b", "i"));
  if (only) {
    const keep = catOf(only[1]!);
    if (keep) for (const c of ALL) if (c !== keep) skip.add(c);
  }
  // "only interested in travel" / "just travel" / "travel only": keep flights + stays, skip activities.
  if (
    /\b(?:only|just|solely)\s+(?:interested in|care about|want|need|here for|looking for)?\s*(?:the\s+)?(?:travel|logistics|transport(?:ation)?|getting there and staying)\b|\btravel\s+only\b|\bs[oó]lo\s+(?:el\s+)?viaje\b/i.test(
      t,
    ) &&
    !skip.has("flights") &&
    !skip.has("stays")
  ) {
    skip.add("activities");
  }

  const dismiss = new RegExp(
    "(?:don'?t care (?:about|for)|do not care (?:about|for)|not interested in|no need for|don'?t need|do not need|skip(?: the)?|forget(?: about)?(?: the)?|ignore(?: the)?|without)\\s+(?:the\\s+|any\\s+)?(" +
      CAT_WORDS +
      ")\\b|\\bno (?:hotels?|stays?|activities|flights)\\b",
    "gi",
  );
  for (const m of t.matchAll(dismiss)) {
    const raw = m[1] || m[0].replace(/^no\s+/i, "");
    const c = catOf(raw);
    if (c) skip.add(c);
  }
  if (
    /\b(?:already (?:have|booked|got)) (?:a |my |our )?(?:place|hotel|stay|accommodation|airbnb|apartment)\b/i.test(
      t,
    )
  ) {
    skip.add("stays");
  }
  if (/\balready (?:in|at) (?:the city|the destination)\b|\balready (?:have|booked|got) (?:my |our |the )?(?:flights?|tickets?)\b/i.test(t)) {
    skip.add("flights");
  }

  // Other ways to limit the request: "all I need is flights", "solo quiero vuelos".
  const extraCategories: Array<[TripCategory, string]> = [
    ["flights", "flights?|airfare|plane tickets?|vuelos?|avi[oó]n"],
    ["stays", "hotels?|stays?|lodging|accommodations?|airbnbs?|rooms?|place to stay|somewhere to stay|alojamiento|hospedaje"],
    ["activities", "activities|activity|things to do|tours?|experiences|restaurants?|actividades|restaurantes"],
  ];
  const normalized = t.replace(/’/g, "'");
  const requested = new Set<TripCategory>();
  for (const [category, words] of extraCategories) {
    const prefix = "(?:\\b(?:only|just)\\s+(?:(?:i|we)\\s+)?(?:(?:need|want|care about|interested in|looking for|searching for|am looking for|are looking for|want to (?:find|book|see))\\s+)?|\\ball (?:i|we) (?:need|want|care about)(?: is| are)?\\s+|\\b(?:i|we) (?:only (?:care (?:about|for)|am interested in|are interested in)|(?:care only (?:about|for)|(?:am|are) interested only in))\\s+|\\bs[oó]lo\\s+(?:(?:quiero|queremos|necesito|necesitamos|busco|buscamos|me interesa|me interesan|nos interesa|nos interesan)\\s+)?)";
    const pattern = new RegExp(prefix + "(?:the\\s+|a\\s+|an\\s+|some\\s+|my\\s+|cheapest\\s+|cheap\\s+|good\\s+|el\\s+|los\\s+|un\\s+|una\\s+)*(?:" + words + ")\\b", "i");
    if (pattern.test(normalized)) requested.add(category);
  }
  // "just stay for three nights" describes duration, not a request for hotels.
  const durationOnly = /\b(?:only|just)\s+stay(?:ing)?\s+(?:for\s+)?(?:\d+|one|two|three|four|five|a few|a couple|in\b)/i.test(normalized);
  if (durationOnly) {
    requested.delete("stays");
    skip.delete("stays");
  }

  if (requested.size) {
    if (only) {
      const existing = catOf(only[1]!);
      if (existing && !durationOnly) requested.add(existing);
    }
    // Include coordinated categories: "only flights and hotels".
    for (const [category, words] of extraCategories) {
      if (new RegExp("\\b(?:and|or|y|plus)\\s+(?:the\\s+|a\\s+|some\\s+)?(?:" + words + ")\\b", "i").test(normalized)) {
        requested.add(category);
      }
    }
    for (const category of ALL) {
      if (requested.has(category)) skip.delete(category);
      else skip.add(category);
    }
  }

  const reenable = new RegExp(
    "(?:actually|also)\\s+(?:i\\s+)?(?:want|need|add|include|look at)?\\s*(?:the\\s+)?(" +
      CAT_WORDS +
      ")\\b|\\b(?:add|include)\\s+(?:the\\s+)?(" +
      CAT_WORDS +
      ")\\b|\\bwhat about (?:the\\s+)?(" +
      CAT_WORDS +
      ")\\b",
    "gi",
  );
  for (const m of t.matchAll(reenable)) {
    const c = catOf(m[1] || m[2] || m[3] || "");
    if (c && !skip.has(c)) enable.add(c);
  }
  if (explicitlyFullPlanning(t)) {
    for (const category of ALL) if (!skip.has(category)) enable.add(category);
  } else if (!requested.size && !only) {
    // Allow the traveler to bring another category up later in their own words.
    const later = /\b(?:find|show|recommend|suggest|need|want|look for|help (?:me|us) with|any good|where (?:should|can) (?:i|we)|can you|could you|also|now|actualmente|tambi[eé]n|recomienda)\b/i;
    if (later.test(normalized)) {
      for (const [category, words] of extraCategories) {
        if (!skip.has(category) && new RegExp("\\b(?:" + words + ")\\b", "i").test(normalized)) enable.add(category);
      }
    }
  }
  return { skip: [...skip], enable: [...enable] };
}

/** Apply this turn's category intent on top of the stored skipped list. */
export function nextSkippedCategories(
  prior: TripProfile,
  messages: Array<{ role: string; content: string }>,
  allowDirect = true,
): TripCategory[] {
  const set = new Set<TripCategory>(
    (prior.skippedCategories || []) as TripCategory[],
  );
  const last =
    [...messages].reverse().find((m) => m.role === "user")?.content || "";
  // A normal request for a flight or hotel later in the conversation should not
  // turn an existing full trip into a single-category request.
  const first = messages.filter((m) => m.role === "user").length <= 1 && !prior.engagement;
  const intent = detectCategoryIntent(last, first && allowDirect);
  for (const c of intent.skip) set.add(c);
  for (const c of intent.enable) set.delete(c);
  return ALL.filter((c) => set.has(c));
}

/** Compute scope and engagement together before the intake or trip reply. */
export function nextEngagementState(
  prior: TripProfile,
  messages: Array<{ role: string; content: string }>,
  allowDirect = true,
) {
  const skippedCategories = nextSkippedCategories(prior, messages, allowDirect);
  const intakeScope = nextIntakeScope(prior, messages, skippedCategories);
  const first = messages.filter((m) => m.role === "user").length <= 1 && !prior.engagement;
  const intent = detectCategoryIntent([...messages].reverse().find((m) => m.role === "user")?.content || "", first && allowDirect);
  const reopened = (prior.skippedCategories || []).some((c) => !skippedCategories.includes(c));
  const state = updateEngagement({ ...prior, intakeScope }, messages, {
    limited: intent.skip.length > 0 && skippedCategories.length >= 2,
    reopened,
  });
  return { skippedCategories, ...state };
}

const STAY_ASK =
  /\b(?:where (?:do|would|should) you (?:want to |like to )?stay|areas? to stay|neighbou?rhoods?|home base|what kind of (?:stay|hotel|place)|stay style|hotel or|villa or|one roof|rooming)\b/i;
const ACTIVITY_ASK =
  /\b(?:activities|things to do|what do you (?:want|like) to do|experiences|tours)\b/i;
const FLIGHT_ASK =
  /\b(?:flying (?:out )?from|fly(?:ing)? from|departure city|which city are you (?:flying|leaving)|flights?)\b/i;

/** Drop questions about dismissed categories from a reply. */
export function stripSkippedCategoryAsks(
  reply: string,
  skipped: TripCategory[],
): string {
  if (!skipped.length || !reply) return reply;
  const sentences = reply.match(/[^.!?]+[.!?]*\s*/g) || [reply];
  const kept = sentences.filter((sentence) => {
    if (skipped.includes("activities") && /\b(?:activities|things to do|experiences)\b/i.test(sentence)) return false;
    if (!sentence.includes("?")) return true;
    if (skipped.includes("stays") && STAY_ASK.test(sentence)) return false;
    if (skipped.includes("activities") && ACTIVITY_ASK.test(sentence)) return false;
    if (skipped.includes("flights") && FLIGHT_ASK.test(sentence)) return false;
    return true;
  });
  const out = kept.join("").trim();
  return out || reply;
}

export function chipMentionsSkipped(
  chip: string,
  skipped: TripCategory[],
): boolean {
  const c = String(chip || "");
  if (
    skipped.includes("stays") &&
    /\b(?:stays?|hotels?|neighbou?rhoods?|areas?|base|rooms?|villa)\b/i.test(c)
  ) {
    return true;
  }
  if (
    skipped.includes("activities") &&
    /\b(?:activit(?:y|ies)|things to do|tours?|experiences?)\b/i.test(c)
  ) {
    return true;
  }
  if (
    skipped.includes("flights") &&
    /\b(?:flights?|flying|fly)\b/i.test(c)
  ) {
    return true;
  }
  return false;
}
