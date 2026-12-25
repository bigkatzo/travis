import type { IntakeQuestion } from "./types";

export interface ExtractedTrip {
  name: string;
  destination: string;
  occasion?: string;
  honoree?: string;
  groupSize: number;
  monthHint?: string;
  yearHint?: number;
  lengthDays?: string;
  mustDo?: string[];
  fixedEvents?: string[];
  budgetLevel?: string;
  vibe?: string;
  flags?: string[];
}

/** Deterministic demo extractor. Swap for AI Gateway when credentials exist. */
export function extractTripFromText(raw: string): ExtractedTrip {
  const text = raw.trim();
  const lower = text.toLowerCase();

  const destination =
    matchDestination(lower) ??
    (text.match(/\b(?:to|in|for)\s+([A-Z][a-zA-Zà-ü\s]+?)(?:\s+for|\s+in|\s*,|\.|$)/)?.[1]?.trim() ||
      "Somewhere great");

  const occasion = /bachelor/.test(lower)
    ? "bachelor party"
    : /bachelorette|hen\b/.test(lower)
      ? "bachelorette"
      : /wedding/.test(lower)
        ? "wedding"
        : /birthday/.test(lower)
          ? "birthday"
          : /reunion/.test(lower)
            ? "reunion"
            : "group trip";

  const honoree =
    text.match(/(?:of|for)\s+(?:our\s+friend\s+)?([A-Z][a-z]+)/)?.[1] ??
    text.match(/([A-Z][a-z]+)'s\s+(?:bachelor|birthday|wedding)/)?.[1];

  const groupMatch =
    text.match(
      /\b(\d{1,2})\s*(?:people|friends|guys|of us|travelers|pax)\b/i,
    ) ||
    text.match(/\b(?:group of|party of|crew of)\s*(\d{1,2})\b/i) ||
    text.match(/\b(\d{1,2})\s*(?:of us)\b/i);
  const groupSize = groupMatch
    ? Math.min(24, Math.max(2, Number(groupMatch[1])))
    : 6;

  const length =
    text.match(/(\d+)\s*[-–]\s*(\d+)\s*days?/i)?.[0] ??
    text.match(/(\d+)\s*days?/i)?.[0] ??
    "3-4 days";

  const monthHint =
    lower.match(
      /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/,
    )?.[1] ?? undefined;

  const yearHint = Number(text.match(/\b(20\d{2})\b/)?.[1]) || undefined;

  const budgetLevel = /least|cheap|budget|save|minim/.test(lower)
    ? "minimize"
    : /luxury|splash|no limit/.test(lower)
      ? "flexible"
      : "moderate";

  const vibe = /party|wild|degen/.test(lower)
    ? "party / wild"
    : /chill|relax|beach/.test(lower)
      ? "chill"
      : /adventure|hike/.test(lower)
        ? "adventure"
        : "good times";

  const mustDo: string[] = [];
  if (/andres carne de res|andrés carne de res/i.test(text)) {
    mustDo.push("Andrés Carne de Res");
  }
  const mustHit = [...text.matchAll(/\bmust\s+(?:hit|do|visit)\s+([^,.]+)/gi)];
  for (const m of mustHit) mustDo.push(m[1].trim());

  const fixedEvents: string[] = [];
  const bday = text.match(/birthday on the (\d+)/i);
  if (bday) fixedEvents.push(`Friend's birthday on the ${bday[1]}`);

  const year = yearHint ?? inferYear(monthHint);
  const name = honoree
    ? `${honoree}'s ${capitalize(occasion.split(" ")[0])} in ${destination.split(",")[0]} ${year}`
    : `${destination.split(",")[0]} ${capitalize(occasion)} ${year}`;

  return {
    name,
    destination: capitalizeWords(destination),
    occasion,
    honoree,
    groupSize,
    monthHint,
    yearHint: year,
    lengthDays: length,
    mustDo,
    fixedEvents,
    budgetLevel,
    vibe,
    flags: [],
  };
}

export function buildFollowUpQuestions(
  extracted: ExtractedTrip,
  raw: string,
): IntakeQuestion[] {
  const lower = raw.toLowerCase();
  const questions: IntakeQuestion[] = [];

  if (!/fly(?:ing)? from|depart|origin city|mexico city|cdmx/i.test(lower)) {
    questions.push({
      id: "origin",
      question: "Is everyone flying from the same city?",
      options: ["Yes, same city", "Some of us", "No, different cities"],
      allowFreeText: true,
    });
  }

  if (!/hotel|hostel|airbnb|apartment|stay/i.test(lower)) {
    questions.push({
      id: "stay",
      question: "Any preferences for where you sleep?",
      options: ["Hotel", "Hostel", "Airbnb / apartment", "Mix it up"],
      allowFreeText: true,
    });
  }

  if (!/luggage|carry-on|backpack/i.test(lower)) {
    questions.push({
      id: "luggage",
      question: "Flying light or packing heavy?",
      options: ["Carry-on only", "Need checked bags", "Mix"],
      allowFreeText: true,
    });
  }

  if (extracted.fixedEvents?.length) {
    questions.push({
      id: "dates",
      question: `Dates around ${extracted.fixedEvents[0].replace(/^.*?(\d+).*$/, "$1")}. How flexible?`,
      options: ["Lock the weekend", "±2 days is fine", "Wide open"],
      allowFreeText: true,
    });
  } else if (!extracted.monthHint) {
    questions.push({
      id: "when",
      question: "When are we talking?",
      options: ["Next month", "In 2–3 months", "Later this year", "Still figuring it out"],
      allowFreeText: true,
    });
  }

  return questions.slice(0, 4);
}

function matchDestination(lower: string): string | null {
  const known: Array<[RegExp, string]> = [
    [/cali(?:\s|,|$)|colombia/, "Cali, Colombia"],
    [/mexico city|cdmx/, "Mexico City, Mexico"],
    [/madrid/, "Madrid, Spain"],
    [/tokyo/, "Tokyo, Japan"],
    [/lisbon|lisboa/, "Lisbon, Portugal"],
    [/barcelona/, "Barcelona, Spain"],
    [/bali/, "Bali, Indonesia"],
    [/tulum/, "Tulum, Mexico"],
    [/porto/, "Porto, Portugal"],
  ];
  for (const [re, name] of known) {
    if (re.test(lower)) return name;
  }
  return null;
}

function inferYear(month?: string): number {
  const now = new Date();
  if (!month) return now.getFullYear() + (now.getMonth() > 8 ? 1 : 0);
  const months = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  const idx = months.indexOf(month.toLowerCase());
  if (idx < 0) return now.getFullYear();
  return idx < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear();
}

function capitalize(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function capitalizeWords(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}
