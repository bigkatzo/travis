import type { TripProfile } from "@/lib/ai/trip-profile";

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
export function detectCategoryIntent(text: string): {
  skip: TripCategory[];
  enable: TripCategory[];
} {
  const t = String(text || "").toLowerCase();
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
  return { skip: [...skip], enable: [...enable] };
}

/** Apply this turn's category intent on top of the stored skipped list. */
export function nextSkippedCategories(
  prior: TripProfile,
  messages: Array<{ role: string; content: string }>,
): TripCategory[] {
  const set = new Set<TripCategory>(
    (prior.skippedCategories || []) as TripCategory[],
  );
  const last =
    [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const intent = detectCategoryIntent(last);
  for (const c of intent.skip) set.add(c);
  for (const c of intent.enable) set.delete(c);
  return ALL.filter((c) => set.has(c));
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
