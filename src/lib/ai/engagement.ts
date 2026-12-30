
import type { TripProfile } from "@/lib/ai/trip-profile";
import { NAME_QUESTION, travelerCuration } from "@/lib/ai/traveler-curation";
import { askedAboutFriends, friendsNamed, handsOffToTravis, shouldCurateNow, vibeSettled } from "@/lib/ai/curation-stance";

export type IntakeScope = {
  mode: "full" | "partial" | "business" | "quick";
};

export type Engagement = {
  /** 0 = act now, 1 = limited, 2 = willing to share, 3 = sharing a lot. */
  score: 0 | 1 | 2 | 3;
  level: "low" | "medium" | "high";
  /** Observable signals from the latest user message. */
  signals: string[];
};

type Message = { role: string; content: string };

export const FULL_PLANNING =
  /\b(?:plan|organize|organise|build|help (?:me|us) (?:with|plan)|want help with)\s+(?:(?:me|us|the|my|our|a|an)\s+)*(?:whole|entire|full|complete|rest of (?:the|my|our))\s*(?:trip|vacation|holiday|week|itinerary)?\b|\b(?:let'?s|now|actually)\s+(?:plan|do)\s+(?:the\s+)?(?:whole trip|entire trip|full trip|rest of the trip|everything)\b|\bplan the whole thing\b|\bplanea(?:r|mos)? (?:todo|todo el viaje)\b/i;

const BUSINESS =
  /\b(?:business trip|work trip|work travel|travell?ing for (?:work|business)|going (?:there )?for (?:work|business)|trip for (?:work|business)|business travel|corporate trip|work conference|attending a conference|conference trip|viaje de (?:negocios|trabajo)|voy por trabajo)\b/i;

const IMPATIENT =
  /\b(?:in a hurry|hurry up|make it quick|keep it (?:quick|short|simple)|too many questions|stop asking|no more questions|just (?:build|do it|find|search)|take the lead (?:and|to) (?:build|create)|skip (?:this|that|it|the questions|the rest)|prefer not to (?:answer|say|share)|rather not (?:say|share)|none of your business|get to the point|enough questions|no quiero contestar|date prisa|ap[uú]rate)\b|^(?:(?:ok(?:ay)?|please)[,!. ]+)?skip[.! ]*$/i;

const BUILD =
  /\b(?:build|create) (?:it|this|that|the trip|my trip|our trip|now)\b|\bbuild (?:my|the|this|our|your) (?:[\wÀ-ÿ'&.-]+\s+){1,4}trip\b|^(?:(?:ok(?:ay)?|yes|sure)[,!. ]+)?(?:build|proceed|go ahead|do it)[.! ]*$/i;

const DISMISSIVE =
  /^(?:idk|i don'?t know|dunno|no idea|not sure|whatever|nah|nope|no|pass|skip|meh|k|nothing much|nothing|doesn'?t matter|don'?t care|no s[eé]|da igual|who cares|not really)[.! ]*$/i;

const DETAIL_PATTERNS = [
  /\b(?:friends?|wife|husband|partner|girlfriend|boyfriend|family|kids?|children|parents|mom|dad|brother|sister|colleagues|couple|amigos?|esposa|familia)\b/i,
  /\b(?:birthday|honeymoon|anniversary|wedding|bachelor|bachelorette|celebrat\w*|surprise|vacation|holiday|cumplea[nñ]os)\b/i,
  /\b(?:loves?|likes?|into|obsessed|enjoys?|favou?rite|hates?|hobb(?:y|ies)|interested in|le encanta|nos encanta|me encanta|adora)\b/i,
  /\b(?:food|restaurants?|street food|seafood|sushi|tapas|museums?|art|jazz|music|hiking|beach(?:es)?|nightlife|bars?|cocktails?|dancing|relax(?:ed|ing)?|adventure|culture)\b/i,
  /\b(?:budget|affordable|cheap|splurge|luxury|upscale|casual|tasting menus?)\b/i,
];

export function explicitlyFullPlanning(text: string): boolean {
  const t = text.replace(/’/g, "'");
  return FULL_PLANNING.test(t) && /\b(?:trip|vacation|holiday|week|itinerary|everything|whole thing|todo)\b/i.test(t);
}

/** Persist the traveler's scope until they explicitly broaden or change it. */
export function nextIntakeScope(
  prior: TripProfile,
  messages: Message[],
  skipped: Array<"flights" | "stays" | "activities">,
): IntakeScope | undefined {
  const users = messages.filter((m) => m.role === "user").map((m) => m.content.replace(/’/g, "'"));
  const last = users[users.length - 1] || "";
  let scope = prior.intakeScope;

  if (explicitlyFullPlanning(last)) return { mode: "full" };

  if (skipped.length >= 2) return { mode: "partial" };
  // "only interested in travel" keeps flights and stays but skips activities: still a limited scope.
  if (
    skipped.includes("activities") &&
    users.some((u) =>
      /\b(?:only|just|solely)\s+(?:interested in|care about|want|need|here for|looking for)?\s*(?:the\s+)?(?:travel|logistics|transport(?:ation)?|getting there and staying)\b|\btravel\s+only\b|\bs[oó]lo\s+(?:el\s+)?viaje\b/i.test(u),
    )
  ) {
    return { mode: "partial" };
  }
  if (scope?.mode === "partial") {
    // Help with a newly requested category without restarting broad intake discovery.
    return scope;
  }

  if (BUSINESS.test(last) && !/\b(?:not|isn'?t|no es) (?:a |un )?(?:business trip|work trip|viaje de negocios)\b/i.test(last)) {
    return { mode: "business" };
  }
  if (wantsQuickPlan(last, messages)) {
    return scope?.mode === "business" ? scope : { mode: "quick" };
  }

  if (scope?.mode === "quick" || scope?.mode === "business") {
    const current = messageEngagement(last, messages);
    if (
      current.score === 3 &&
      DETAIL_PATTERNS[2]!.test(last) &&
      (scope.mode === "quick" || /\b(?:leisure|vacation|holiday|after (?:the )?(?:work|conference)|extend|full trip|plan activities)\b/i.test(last))
    ) {
      return { mode: "full" };
    }
  }
  return scope;
}


const norm = (s: string | null | undefined) => String(s || "").replace(/[’‘]/g, "'").trim();
const questionsOf = (s: string) => (norm(s).match(/[^.!?¿]*\?/g) || []).join(" ");

export type CurationTopic = "purpose" | "interests" | "food" | "vibe" | "pace" | "budget" | "key people";
export type RequiredField = "destination" | "origin" | "dates" | "duration" | "party";

const TOPIC_QUESTIONS: Array<[CurationTopic, RegExp]> = [
  ["purpose", /\b(?:occasion|celebrat\w*|birthday|anniversary|honeymoon|wedding|purpose|reason for (?:the|this|your) trip|what(?:'s| is) (?:bringing|taking) you|what brings you|just because|getaway|escape|qu[eé] celebran|motivo)\b/i],
  ["food", /\b(?:food|foodie|eat(?:ing)?|cuisine|restaurants?|seafood|sushi|tapas|wine|coffee|vegan|vegetarian|kosher|dietary|dining|comida|comer)\b/i],
  ["budget", /\b(?:budget|spend(?:ing)?|afford|price range|splurge|presupuesto)\b/i],
  ["pace", /\b(?:pace|slow mornings|early mornings|laid[- ]back|packed days|slow days|rhythm|take it slow|ritmo)\b/i],
  ["key people", /\b(?:tell me (?:more )?about (?:him|her|them|your)|what does (?:he|she) (?:love|like|enjoy)|what do (?:they|your friends) (?:love|like|enjoy))\b/i],
  ["vibe", /\b(?:vibe|atmosphere|feel of|kind of (?:trip|place|stay|hotel)|type of (?:trip|stay)|lively|nightlife|quiet|romantic|ambiente)\b/i],
  ["interests", /\b(?:interests?|love(?:s)?|like(?:s)? to|enjoy\w*|excited|activities|hobb\w*|museums?|hiking|beach(?:es)?|what do you (?:want|like)|what would you (?:love|like)|looking forward|te gusta|les gusta)\b/i],
];

const PARTY_QUESTION = /\b(?:who(?:'s| is| are| else)?\b.*\b(?:coming|going|joining|travel\w*|with you)|how many (?:of you|people|travel\w*|passengers|adults|guests|are you)|(?:travel\w*|going|flying|coming) (?:solo|alone)|solo,? or|alone,? or|anyone (?:else|coming|joining)|who(?:m)? (?:are|will) you|with (?:anyone|someone|friends|family)|your crew|the crew|party size|con qui[eé]n(?:es)?|cu[aá]ntos? (?:son|van|viajan))\b/i;
const DATE_QUESTION = /\b(?:when|what (?:dates?|month|days?)|which (?:dates?|month|days?|week)|dates?|time of (?:the )?year|month|cu[aá]ndo|fechas?)\b/i;
const ORIGIN_QUESTION = /\b(?:flying (?:out )?(?:of|from)|fly(?:ing)? out|depart(?:ing|ure)?|leaving from|start(?:ing)? from|where from|home airport|desde)\b/i;

export function isAdviceOnly(text: string): boolean {
  const t = norm(text);
  return /\b(?:take the lead|take the wheel|take over|you pick|you decide|you choose|up to you|t[uú] decides)\b/i.test(t) &&
    !/\b(?:take the lead|take the wheel|take over)\b.{0,20}\b(?:build|create)\b/i.test(t);
}

export function requestsImmediateBuild(text: string): boolean {
  const t = norm(text);
  if (!t || isAdviceOnly(t)) return false;
  if (/\b(?:don'?t|do not|dont|not ready to|never|before you|without)\s+(?:\w+\s+){0,2}(?:build|create|search|proceed)\b/i.test(t)) return false;
  return BUILD.test(t) ||
    /\b(?:just|please|go ahead and|let'?s)\s+(?:build|create)(?:\s+(?:it|this|that|(?:the|my|our|this)?\s*trip))?(?:\s+now)?(?:[.!,]|$)/i.test(t) ||
    /^(?:(?:yes|yeah|yep|ok(?:ay)?|sure|please)[,!. ]+)?(?:let'?s )?(?:build|create|proceed|move forward)(?: it| now)?[.!]*$/i.test(t) ||
    /\btake the lead (?:and|to) (?:build|create)\b/i.test(t) ||
    /\b(?:cr[eé]alo|arma el viaje|crea el viaje)\b/i.test(t);
}

const MORE_PARTY_QUESTIONS = /\b(?:just (?:you|yourself)|only you|on your own|by yourself|someone (?:else )?(?:coming|joining)|others (?:coming|joining)|(?:travel\w*|going) with a group|with a group,? or|headcount|how many (?:will be|are there|of them)|solo or|alone or|is it just)\b/i;
function asksParty(questions: string): boolean {
  if (/\b(?:are you|will you be|you're)\s+(?:going|traveling|travelling|coming|flying)\s+with\s+your\s+(?:wife|husband|partner|girlfriend|boyfriend|fiancée|fiancé|spouse)\s*\?/i.test(questions)) return true;
  return PARTY_QUESTION.test(questions) || MORE_PARTY_QUESTIONS.test(questions);
}

function askedTopics(assistant: string): CurationTopic[] {
  const q = questionsOf(assistant);
  if (!q) return [];
  if (NAME_QUESTION.test(q)) return ["key people"];
  return TOPIC_QUESTIONS.filter(([, re]) => re.test(q)).map(([topic]) => topic);
}

function isDismissal(text: string, previous: string): boolean {
  const q = questionsOf(previous);
  if (!q || !(asksParty(q) || askedTopics(previous).length)) return false;
  const t = norm(text);
  return DISMISSIVE.test(t) || /\b(?:skip this|skip that|pass on this|prefer not to|rather not (?:say|share|talk)|none of your business|don'?t want to (?:answer|talk about)|who cares)\b/i.test(t);
}

function previousAssistant(messages: Message[]): string {
  let i = messages.length - 1;
  while (i >= 0 && messages[i]!.role !== "user") i -= 1;
  for (let j = i - 1; j >= 0; j -= 1) {
    if (messages[j]!.role === "assistant") return norm(messages[j]!.content);
  }
  return "";
}

function dismissalCount(messages: Message[]): number {
  let count = 0;
  let previous = "";
  for (const m of messages) {
    if (m.role === "assistant") previous = norm(m.content);
    else if (m.role === "user") {
      if (explicitlyFullPlanning(m.content)) count = 0;
      else if (isDismissal(m.content, previous)) count += 1;
      previous = "";
    }
  }
  return count;
}

function wantsQuickPlan(text: string, messages: Message[]): boolean {
  const t = norm(text);
  if (!t || isAdviceOnly(t)) return false;
  if (/\b(?:don'?t|do not|dont|not ready to)\s+(?:\w+\s+){0,2}(?:build|create)\b/i.test(t)) return false;
  return IMPATIENT.test(t) || requestsImmediateBuild(t) ||
    (isDismissal(t, previousAssistant(messages)) && dismissalCount(messages) >= 2);
}

function messageEngagement(text: string, messages: Message[]): { score: Engagement["score"]; signals: string[] } {
  const t = norm(text);
  const signals: string[] = [];

  if (wantsQuickPlan(t, messages)) {
    return {
      score: 0,
      signals: [isDismissal(t, previousAssistant(messages)) && !IMPATIENT.test(t)
        ? "repeatedly dismissed topic questions"
        : "wants to act or skip questions"],
    };
  }
  if (isDismissal(t, previousAssistant(messages))) {
    return { score: 2, signals: ["dismissed one topic question"] };
  }

  // Length says nothing about interest: short answers to logistics are still answers.
  let score: Engagement["score"] = 2;
  const details = DETAIL_PATTERNS.filter((p) => p.test(t)).length;
  const enthusiastic =
    /!{1,}|\b(?:obsessed|can'?t wait|so excited|excited|amazing|absolutely love|we love|i love|she loves|he loves|they love|huge fan|adoramos|nos encanta|me encanta)\b|[😍🤩🥰❤️]/iu.test(t);
  if (enthusiastic) signals.push("enthusiasm");
  if (details >= 2) signals.push("shared preferences or personal context");
  if ((enthusiastic && details >= 1) || details >= 3) score = 3;
  return { score, signals };
}

/** Update once per user turn, from the profile saved before that turn. */
export function updateEngagement(
  prior: TripProfile,
  messages: Message[],
  _categoryChange?: { limited: boolean; reopened: boolean },
): { engagement: Engagement; intakeScope?: IntakeScope } {
  const users = messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content || "";
  const scope = prior.intakeScope;
  const current = messageEngagement(last, messages);
  let score: number = current.score;
  const signals = [...current.signals];

  if (scope?.mode === "partial") {
    score = 0;
    signals.push("limited request scope");
  } else if (score > 0) {
    if (scope?.mode === "business" || scope?.mode === "quick") {
      score = 0;
      signals.push(scope.mode === "business" ? "business trip" : "previously chose a quick plan");
    } else if (prior.engagement?.score === 3 && !isDismissal(last, previousAssistant(messages))) {
      score = 3;
    }
  }
  const bounded = score as Engagement["score"];
  return {
    engagement: {
      score: bounded,
      level: bounded <= 1 ? "low" : bounded === 2 ? "medium" : "high",
      signals,
    },
    ...(scope ? { intakeScope: scope } : {}),
  };
}

const MONTH = String.raw`(?:january|february|march|april|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)`;
const MONTH_ALL = String.raw`(?:january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)`;
const ABBR = "(?:jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec|may)";
const DAY = "\\d{1,2}(?:st|nd|rd|th)?";
const WEEKDAY = "(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)";
const SEP = "\\s*(?:-|–|—|to|through|until|till|al)\\s*";
const TIMING = new RegExp(
  "\\b(?:" +
  [MONTH,
    ABBR + "\\.?\\s+\\d{1,2}",
    "\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?" + ABBR,
    "(?:in|during|early|mid|late|next|this|for|around|until|before|after|from|en)\\s+" + ABBR,
    "\\d{4}-\\d{2}-\\d{2}",
    "today|tonight|tomorrow|hoy|mañana|manana",
    "(?:this|next|coming|following)\\s+(?:few days|week|weekend|month|spring|summer|fall|autumn|winter)",
    "in\\s+(?:a|an|one|two|three|four|a few|a couple of|\\d+)\\s+(?:days?|weeks?|months?)",
    "spring break|spring|summer|autumn|winter|(?:in|this|next|early|late)\\s+fall",
    "christmas|xmas|new year(?:'?s)?|easter|thanksgiving|hanukkah|navidad|año nuevo|semana santa|halloween",
    WEEKDAY,
    "pr[oó]xim[oa]\\s+(?:semana|mes|fin de semana)|esta semana|este fin de semana",
  ].join("|") +
  ")\\b",
  "i",
);
const NUMERIC_DATE = /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/;
const DATE_RANGE = new RegExp(
  "\\b(?:" + [
    MONTH_ALL + "\\.?\\s+" + DAY + "(?:,?\\s*\\d{4})?" + SEP + "(?:" + MONTH_ALL + "\\.?\\s+)?" + DAY,
    DAY + SEP + DAY + "\\s+(?:of\\s+)?" + MONTH_ALL,
    DAY + "\\s+" + MONTH_ALL + SEP + DAY + "\\s+" + MONTH_ALL,
    "\\d{4}-\\d{2}-\\d{2}" + SEP + "\\d{4}-\\d{2}-\\d{2}",
    WEEKDAY + SEP + WEEKDAY,
  ].join("|") + ")\\b",
  "i",
);
const COUNT = "(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)";
const DURATION = new RegExp(
  "\\b(?:(?:" + COUNT + "|a|an|half a|a couple(?: of)?|couple of|a few|few)\\s*[- ]?\\s*(?:nights?|days?|weeks?|noches|d[ií]as|semanas?)|fortnight|long weekend|weekend|(?:a|one|\\d+) month)\\b",
  "i",
);

function hasTiming(text: string, previous = ""): boolean {
  const t = norm(text);
  if (TIMING.test(t) || NUMERIC_DATE.test(t)) return true;
  const q = questionsOf(previous);
  if (DATE_QUESTION.test(q) || TIMING.test(q)) {
    return new RegExp("^\\s*(?:" + MONTH_ALL + "|any time|anytime|whatever dates?|dates are flexible|i'?m flexible|we'?re flexible)\\b", "i").test(t) ||
      /\b(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\b/i.test(t);
  }
  return false;
}

function hasDuration(text: string): boolean {
  const t = norm(text)
    .replace(new RegExp("\\bin\\s+(?:a|an|" + COUNT + "|a few|few|a couple of)\\s+(?:days?|weeks?|months?)\\b", "gi"), " ");
  return DURATION.test(t) || DATE_RANGE.test(t);
}

const ACCEPT = /^(?:yes|yeah|yea|yep|yup|ya|sure|ok(?:ay)?|perfect|great|sounds good|sounds great|works|that works|those work|those dates work|that date works|fine|good|love it|love that|let'?s do (?:it|that)|do that|go with (?:that|those)|absolutely|definitely|deal|correct|exactly|please|s[ií]|dale|va|me late|perfecto)\b/i;
const REJECT_DATES = /\b(?:(?:those|these|that) dates? (?:don'?t|do not|won'?t) work|(?:different|other|change the) dates|i (?:don'?t|do not) know (?:when|the dates)|not sure (?:when|about the dates))\b/i;
const BUILD_OFFER = /\b(?:want me to (?:build|move forward|go ahead|start|put (?:it|this) together|create|search|find|pull)|shall i (?:build|lock|move forward|go ahead|start|create|search|find|pull)|should i (?:build|move forward|go ahead|start|create|search)|ready (?:for me )?to build|want to build|quieres que (?:arme|cree|busque))\b/i;

function proposedTiming(assistant: string): boolean {
  const t = norm(assistant);
  if (!hasTiming(t)) return false;
  const sentences = t.match(/[^.!?]+[.!?]*/g) || [t];
  return sentences.some((s) =>
    hasTiming(s) &&
    (s.includes("?") || /\b(?:suggest|propose|recommend|how about|what about|could (?:go|fly|leave|travel)|would work|good time|best time)\b/i.test(s)),
  ) || /\b(?:work for you|works for you|suit you|those dates|that window)\b/i.test(questionsOf(t));
}

const NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
};
const numberOf = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUMBERS[s.toLowerCase()] || 0);

const SOLO = /\b(?:solo|alone|just me|only me|by myself|just myself|on my own|myself only|voy sol[oa]|s[oó]lo yo)\b/i;
const COUPLE = /\b(?:(?:with|and)\s+(?:my\s+)?(?:wife|husband|partner|girlfriend|boyfriend|fianc[eé]e?|gf|bf|spouse)|(?:my\s+)?(?:wife|husband|partner|girlfriend|boyfriend|fianc[eé]e?|spouse)\s+and\s+(?:i|me)|(?:the\s+)?two of us|just us two|(?:we(?:'re| are)|as)\s+a couple|^a couple$|honeymoon|con mi (?:esposa|esposo|pareja|novia|novio))\b/i;
const GROUP_WHO = /\b(?:friends?|family|kids?|children|wife|husband|partner|girlfriend|boyfriend|parents|mom|mum|dad|mother|father|brothers?|sisters?|siblings|colleagues|coworkers|team|crew|boys|girls|guys|amigos?|amigas?|familia|we|somos)\b/i;

/** Number of travelers the user actually stated; inferred profile defaults do not count. */
function statedParty(text: string, previous: string): number {
  const t = norm(text).toLowerCase();
  const n = (pattern: string) => {
    const match = t.match(new RegExp(pattern.split("#").join("(" + COUNT + ")"), "i"));
    return match ? numberOf(match[1]!) : 0;
  };
  const known =
    n("\\bfamily of #\\b") ||
    n("\\b#\\s+(?:of us|people|persons|travel+ers|travellers|passengers|guests|pax|seats|tickets|boys|girls|guys|personas|viajeros)\\b") ||
    n("\\b(?:group of|party of|crew of)\\s+#\\b") ||
    n("\\b(?:we are|we're|there are|there will be|it'll be|total of|somos|seremos)\\s+#\\b(?!\\s*(?:nights?|days?|weeks?|months?|couples?))") ||
    n("\\b#\\s+of\\s+(?:the\\s+)?(?:boys|girls|guys|friends|crew)\\b");
  if (known) return known;
  const couples = n("\\b#\\s+couples?\\b");
  if (couples) return couples * 2;
  const friends = n("\\b(?:with|and)\\s+#\\s+(?:of my\\s+)?(?:friends?|buddies|colleagues|coworkers|amigos?|amigas?)\\b");
  if (friends) return friends + 1;

  const ages = [...t.matchAll(new RegExp("\\b(" + COUNT + ")\\s+(adults?|children|child|kids?|babies|baby|infants?|toddlers?|teenagers?)\\b", "gi"))];
  if (ages.length) {
    const total = ages.reduce((sum, x) => sum + numberOf(x[1]!), 0);
    if (!ages.some((x) => /^adult/i.test(x[2]!)) && /\b(?:me and|with)\b/.test(t)) return total + 1;
    return total;
  }
  const bareFriends = n("\\b#\\s+friends?\\b");
  if (bareFriends) return bareFriends;
  if (COUPLE.test(t) || /^(?:a |the )?couple[.! ]*$/i.test(t)) return 2;
  if (SOLO.test(t) && !/\b(?:not|don'?t want to go)\s+(?:solo|alone)\b/i.test(t)) return 1;
  if (asksParty(questionsOf(previous))) {
    if (/^(?:just you|just myself|me|myself|me myself and i|nobody|no one|no one else|nobody else|none|personal adventure|a personal (?:trip|adventure)|for myself|personal trip)[.! ]*$/.test(t)) return 1;
    return n("^(?:just |only )?#(?: of us| total| in total)?[.! ]*$");
  }
  return 0;
}

const OTHERS_QUESTION = /\b(?:anyone else|anybody else|anyone (?:coming|joining|with you)|someone (?:else )?(?:coming|joining|with you)|others (?:coming|joining)|bringing (?:anyone|someone)|with (?:anyone|someone)|(?:travel\w*|going) with (?:a group|others|friends))\b/i;

function binaryAnswer(text: string): "yes" | "no" | null {
  const t = norm(text).toLowerCase();
  if (/^(?:yes|yeah|yea|yep|yup|ya|sure|correct|right|exactly|that'?s right|that'?s correct|absolutely|definitely|mhm|s[ií]|true|ok(?:ay)?)(?:[,.!\s]+(?:yes|exactly|correct|right|that's right|i am|please))?[.! ]*$/.test(t)) return "yes";
  if (/^(?:no|nope|nah|not really|no there isn't|no there aren't)[.! ]*$/.test(t)) return "no";
  return null;
}

/** Resolve a bare yes or no against the previous assistant message about the party. */
function partyFromBinary(text: string, previous: string): number {
  const answer = binaryAnswer(text);
  const q = questionsOf(previous);
  const singlePartner = /\b(?:are you|will you be|you're)\s+(?:going|traveling|travelling|coming|flying)\s+with\s+your\s+(?:wife|husband|partner|girlfriend|boyfriend|fiancée|fiancé|spouse)\s*\?/i.test(q);
  if (answer && singlePartner && !BUILD_OFFER.test(q)) return answer === "yes" ? 2 : 0;
  if (!answer || !asksParty(q) || BUILD_OFFER.test(q)) return 0;
  const alternatives = /\bor\b|\bo\b/i.test(q) && /\b(?:solo|alone|just you|yourself|group|someone|anyone|couple|friends|others)\b/i.test(q);
  const companionQuestion = OTHERS_QUESTION.test(q) || asksParty(q) && /\bwith (?:anyone|someone|friends|family)\b/i.test(q);
  if (answer === "no") {
    return !alternatives && companionQuestion && !statedParty(q, "") ? 1 : 0;
  }
  if (!alternatives) {
    const questionCount = statedParty(q, "");
    if (questionCount) return questionCount;
  }
  // The traveler may confirm a party described just before an open question.
  const openQuestion = /\b(?:who|who'?s|whom|with whom|con qui[eé]n)\b/i.test(q);
  if (!openQuestion) return 0;
  const statements = (norm(previous).match(/[^.!?]+[.!?]*/g) || [])
    .filter((s) => !s.trim().endsWith("?") && !/\b(?:solo|single) (?:rooms?|beds?)\b/i.test(s));
  const counts = new Set(statements.map((s) => statedParty(s, "")).filter((c) => c > 0));
  return counts.size === 1 ? [...counts][0]! : 0;
}

const TOPIC_WORDS: Record<CurationTopic, RegExp> = {
  purpose: /\b(?:birthday|bday|honeymoon|anniversary|wedding|bachelor(?:ette)?|celebrat\w*|surprise|business trip|work trip|conference|vacation|holiday|getaway|just because|no special occasion|escape|reunion|graduation|workation|cumplea[nñ]os|boda|luna de miel|vacaciones|f1|grand prix|carnival|carnaval|d[ií]a de muertos|ski(?:ing)? trip)\b/i,
  interests: /\b(?:interests?|hobb(?:y|ies)|museums?|art|jazz|music|hiking|hike|beach(?:es)?|surfing|sports?|shopping|photography|history|nature|cooking|concerts?|skiing|ski|diving|sightseeing|outdoors?|temples?|ruins|galleries|football|soccer|golf|yoga|museos|playas?)\b/i,
  food: /\b(?:food|foodie|eat(?:ing)?|cuisine|restaurants?|seafood|sushi|tacos|tapas|vegan|vegetarian|kosher|halal|coffee|wine|street food|dining|pastries|comida|comer)\b/i,
  vibe: /\b(?:vibe|nightlife|nightclubs?|bars?|cocktails?|party|partying|dancing|romantic|chill(?:ed|ing)?|quiet|lively|luxury|luxurious|cozy|upscale|boutique|bohemian|trendy|laid[- ]back|relax(?:ed|ing)?|adventure|adventurous|tranquilo)\b/i,
  pace: /\b(?:pace|slow(?:ly)?|laid[- ]back|lazy|packed|busy days|early mornings?|sleep(?:ing)? in|late starts?|take it easy)\b/i,
  budget: /(?:[$€£]\s?\d|\b\d[\d,.]*\s?(?:usd|eur|mxn|dollars|euros|pesos)\b|\b(?:budget|affordable|cheap|splurge|expensive|save money|tight on money|mid[- ]range|presupuesto|barato)\b)/i,
  "key people": /\b(?:he|she|they|wife|husband|partner|girlfriend|boyfriend|mom|dad|mother|father|son|daughter)\s+(?:really\s+)?(?:loves?|likes?|enjoys?|hates?|is into|are into)\b/i,
};

function confirmsBuild(text: string): boolean {
  const t = norm(text);
  if (!t || isAdviceOnly(t)) return false;
  if (requestsImmediateBuild(t)) return true;
  if (/\b(?:but|except|change|instead|before)\b/i.test(t)) return false;
  return /^(?:yes|yeah|yea|yep|yup|sure|ok(?:ay)?|please|absolutely|definitely|perfect|sounds good|sounds great|looks good|love it|let'?s (?:go|do it|dive in)|dive in|do it|go ahead|go for it|make it|lock it in|approve(?:d)?|s[ií]|dale|vamos|[oó]rale)\b/i.test(t);
}

function placeFromText(text: string, kind: "origin" | "destination"): boolean {
  const pattern = kind === "destination"
    ? /\b(?:going to|trip to|travel(?:l?ing)? to|headed to|head(?:ing)? to|fly(?:ing)? to|flights? to|visit(?:ing)?|getaway to|vacation in|holiday in|voy a|viaje a)\s+([\p{L}][\p{L}'-]*)/iu
    : /\b(?:flying (?:out of|from)|leaving from|depart(?:ing)? from|flights? from|from|desde)\s+([\p{L}][\p{L}'-]*)/iu;
  const word = norm(text).match(pattern)?.[1];
  if (!word) return false;
  return !new RegExp("^(?:the|a|an|go|see|some|somewhere|find|plan|be|do|have|get|take|here|there|then|now|today|tomorrow|next|this|" + WEEKDAY + "|" + MONTH_ALL + ")$", "i").test(word);
}

export type IntakeNextAction = "ask_required" | "ask_curation" | "ask_insight" | "confirm_build" | "build";

export type IntakeReadiness = {
  nextAction: IntakeNextAction;
  /** The required field or curation topic to ask about next. */
  field?: RequiredField | CurationTopic;
  reason: string;
  required: Record<RequiredField, boolean>;
  missing: RequiredField[];
  curation: { score: number; known: CurationTopic[]; missing: CurationTopic[] };
  partySize?: number;
  /** The traveler gave an unresolved yes/no answer; one closed clarification is allowed. */
  partyClarification?: boolean;
  /** Message in which Travis proposed dates that the traveler accepted. */
  acceptedDateProposal?: string;
  prefetch: { flights: boolean; stays: boolean };
  insight?: import("@/lib/ai/trip-profile").DecisionInsight;
};

/** The single deterministic decision for every intake turn. */
export function intakeReadiness(
  profile: TripProfile,
  messages: Message[],
  options: { forceApproval?: boolean } = {},
): IntakeReadiness {
  const readiness = baseIntakeReadiness(profile, messages, options);
  if (readiness.nextAction !== "ask_curation" && readiness.nextAction !== "confirm_build") return readiness;
  const score = profile.engagement?.score ?? 2;
  if (score < 2 || (profile.intakeScope && profile.intakeScope.mode !== "full")) return readiness;
  const users = messages.filter((m) => m.role === "user");
  const last = norm(users[users.length - 1]?.content);
  if (isAdviceOnly(last) || /^(?:no|nope|not yet|wait|hold on|keep (?:going|chatting)|not now)\b/i.test(last)) return readiness;

  // Let the traveler stay with an exciting topic they are already discussing.
  const excited = /!|\b(?:obsessed|can't wait|so excited|excited|amazing|love|loves|huge fan|adoramos|nos encanta|me encanta)\b|[😍🤩🥳]/iu.test(last);
  if (excited) return readiness;

  // Establish the purpose before moving to travel tradeoffs.
  if (!readiness.curation.known.includes("purpose") && readiness.nextAction === "ask_curation" && readiness.field === "purpose") return readiness;

  const insights = profile.decisionInsights || [];
  const turn = users.length;
  if (insights.some((i) => typeof i.askedTurn === "number" && turn - i.askedTurn < 2)) return readiness;

  const insight = insights
    .filter((i) => i.status === "unasked")
    .filter((i) => {
      if (profile.skippedCategories?.includes("flights") && ["nonstop", "dates", "time", "refundable_flights"].includes(i.topic)) return false;
      if (profile.skippedCategories?.includes("stays") && ["area", "refundable_stays", "board"].includes(i.topic)) return false;
      return true;
    })
    .sort((a, b) => b.priority - a.priority)[0];
  if (!insight) return readiness;
  return {
    ...readiness,
    nextAction: "ask_insight",
    field: undefined,
    insight,
    reason: "Real search results show a tradeoff that depends on the traveler's preference.",
  };
}

function baseIntakeReadiness(
  profile: TripProfile,
  messages: Message[],
  options: { forceApproval?: boolean },
): IntakeReadiness {
  let previous = "";
  let dates = false;
  let duration = false;
  let partySize = 0;
  let groupMentioned = false;
  let partyClarifications = 0;
  let partyClarification = false;
  let partyDeferred = false;
  let destinationMentioned = false;
  let originMentioned = false;
  let originFlexible = Boolean(profile.originFlexible);
  let acceptedDateProposal: string | undefined;
  const known = new Set<CurationTopic>();
  const asked = new Map<CurationTopic, number>();
  let pendingBuild = false;
  let last = "";
  let lastPrevious = "";
  const decline = /^(?:no|nope|not yet|wait|hold on|keep (?:going|chatting)|not now)\b/i;

  for (const message of messages) {
    if (message.role === "assistant") {
      previous = norm(message.content);
      if (!BUILD_OFFER.test(previous)) {
        const q = questionsOf(previous);
        const topic = askedTopics(previous)[0];
        // Logistics questions are not curation questions, even if they mention a related word.
        const logistics = !NAME_QUESTION.test(q) && (asksParty(q) || ORIGIN_QUESTION.test(q) ||
          /\b(?:how many (?:days|nights|weeks)|how long|when (?:are|do|would|will)|what dates|which dates)\b/i.test(q));
        if (topic && !logistics) asked.set(topic, (asked.get(topic) || 0) + 1);
      }
      continue;
    }
    if (message.role !== "user") continue;
    const text = norm(message.content);
    const q = questionsOf(previous);
    const dismissed = isDismissal(text, previous);

    if (REJECT_DATES.test(text)) {
      dates = false;
      acceptedDateProposal = undefined;
    }
    if (hasTiming(text, previous)) {
      dates = true;
      acceptedDateProposal = undefined;
    } else if (proposedTiming(previous) && (ACCEPT.test(text) || (BUILD_OFFER.test(q) && confirmsBuild(text)))) {
      if (!dates || !BUILD_OFFER.test(q)) {
        dates = true;
        acceptedDateProposal = previous;
      }
    }
    if (hasDuration(text)) duration = true;
    if (/\b(?:how long|how many (?:days|nights|weeks)|cu[aá]ntos (?:d[ií]as|noches))\b/i.test(q)) {
      if (new RegExp("^(?:about |around |maybe )?" + COUNT + "[.! ]*$", "i").test(text)) duration = true;
    }
    if (binaryAnswer(text) === "yes" && /\b(?:would|will|does|do|is|how about|what about|could)\b/i.test(q) &&
        /\b(?:days|nights|weeks|week|weekend|month)\b/i.test(q) && hasDuration(q) && !/\bor\b/i.test(q) && !asksParty(q)) {
      duration = true;
    }
    if (acceptedDateProposal && acceptedDateProposal === previous && hasDuration(previous)) duration = true;

    let count = statedParty(text, previous);
    if (!count) count = partyFromBinary(text, previous);
    // Bringing a partner to an established larger group describes rooming,
    // and does not reduce that group to two travelers.
    if (count === 2 && partySize > 2 && COUPLE.test(text) &&
        !/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(text) &&
        !/\b(?:just us|just the two|only us|only the two|on our own|alone|solo)\b/i.test(text)) {
      count = partySize;
    }
    if (!count && asksParty(q) && ACCEPT.test(text) && !binaryAnswer(text) && !/\bor\b/i.test(q) && !/\b(?:but|except|actually|instead)\b/i.test(text)) {
      count = statedParty(q, "");
    }
    if (count > 0) {
      partySize = count;
      partyClarification = false;
      partyDeferred = false;
    } else if (!partySize && asksParty(q)) {
      const answer = binaryAnswer(text);
      if (answer === "yes" && OTHERS_QUESTION.test(q) && !/\bor\b/i.test(q)) {
        groupMentioned = true;
        partyClarification = false;
      } else if (answer) {
        if (partyClarifications === 0) {
          partyClarifications += 1;
          partyClarification = true;
        } else {
          partyClarification = false;
          partyDeferred = true;
        }
      } else if (text) {
        partyClarification = false;
      }
    }
    if (/\b(?:not|no longer)\s+(?:going\s+)?(?:solo|alone)\b/i.test(text)) {
      if (partySize === 1 && !count) partySize = 0;
    }
    if (GROUP_WHO.test(text)) groupMentioned = true;

    if (ORIGIN_QUESTION.test(q) && !asksParty(q) && text &&
        /^[\p{L}][\p{L}.'-]*(?:\s+[\p{L}][\p{L}.'-]*){0,2}$/u.test(text) &&
        !ACCEPT.test(text) && !DISMISSIVE.test(text) &&
        !/^(?:no|nope|nah|not|later|flexible|unsure|maybe|somewhere|help|what|why|how|where|when|skip|idk)\b/i.test(text) &&
        !TIMING.test(text) && !hasDuration(text) && !statedParty(text, "") &&
        !requestsImmediateBuild(text) && !isAdviceOnly(text)) {
      originMentioned = true;
    }

    if (placeFromText(text, "destination")) destinationMentioned = true;
    if (placeFromText(text, "origin")) originMentioned = true;
    if (ORIGIN_QUESTION.test(q) && text && !requestsImmediateBuild(text)) {
      if (/\b(?:flexible|any airport|anywhere|doesn'?t matter|not sure yet|later)\b/i.test(text)) originFlexible = true;
      else if (ACCEPT.test(text)) originMentioned = true;
      else if (/^(?:no|nope|nah)\b/i.test(text)) originMentioned = false;
    }

    for (const topic of Object.keys(TOPIC_WORDS) as CurationTopic[]) {
      if (TOPIC_WORDS[topic].test(text)) known.add(topic);
    }
    if (!dismissed && text && !requestsImmediateBuild(text) && !isAdviceOnly(text) && !BUILD_OFFER.test(previous)) {
      const topic = askedTopics(previous)[0];
      const logistics = !NAME_QUESTION.test(q) && (asksParty(q) || ORIGIN_QUESTION.test(q));
      if (topic && !logistics) known.add(topic);
    }

    if (explicitlyFullPlanning(text) || decline.test(text)) pendingBuild = false;
    if (requestsImmediateBuild(text)) pendingBuild = true;
    else if (isAdviceOnly(text)) pendingBuild = false;
    lastPrevious = previous;
    last = text;
    previous = "";
  }

  const skipped = profile.skippedCategories || [];
  const limited = Boolean(
    (profile.intakeScope && profile.intakeScope.mode !== "full") ||
    skipped.length >= 2 ||
    profile.engagement?.score === 0 ||
    profile.engagement?.score === 1,
  );
  const flightsSkipped = skipped.includes("flights");
  const activitiesOnly = flightsSkipped && skipped.includes("stays") && !skipped.includes("activities");
  const oneWay = profile.flightType === "one_way";

  const required: Record<RequiredField, boolean> = {
    destination: Boolean(profile.destination || profile.destinations?.[0] || destinationMentioned),
    origin: flightsSkipped || originFlexible || Boolean(profile.origin || profile.origins?.[0] || originMentioned),
    dates,
    duration: duration || oneWay || activitiesOnly,
    party: partySize > 0,
  };
  const order: RequiredField[] = limited
    ? ["destination", "origin", "dates", "duration", "party"]
    : ["destination", "origin", "party", "duration", "dates"];
  const missing = order.filter((field) => !required[field]);

  const g = profile.groupProfile;
  if (g?.people?.some((p) => p.interests?.length || p.preferences?.activities?.length)) known.add("interests");
  const allTopics: CurationTopic[] = ["purpose", "interests", "food", "vibe", "pace", "budget", "key people"];
  const relevant = allTopics.filter((t) => t !== "key people" || partySize > 1 || Boolean(g?.keyPeople?.length));
  const curationKnown = relevant.filter((t) => known.has(t));
  const curationMissing = relevant.filter((t) => !known.has(t));

  const base = {
    required,
    missing,
    curation: { score: curationKnown.length, known: curationKnown, missing: curationMissing },
    ...(partySize ? { partySize } : {}),
    ...(partyClarification && !partySize ? { partyClarification: true } : {}),
    ...(acceptedDateProposal ? { acceptedDateProposal } : {}),
    prefetch: {
      flights: !flightsSkipped && required.destination && required.origin && !originFlexible && required.dates && required.party,
      stays: !skipped.includes("stays") && required.destination && required.dates && required.duration && required.party &&
        Boolean(profile.preferredArea || profile.stayStyle || profile.vibe || known.has("vibe") || flightsSkipped),
    },
  };

  if (missing.length) {
    const field = (partyDeferred && missing.find((f) => f !== "party")) || missing[0]!;
    const reason =
      field === "party" && partyClarification
        ? "The traveler's yes or no did not settle who is going. Ask once, as a closed choice, whether it is just them or someone is coming along."
        : field === "party"
        ? groupMentioned
          ? "The traveler mentioned other people but not how many are coming."
          : "The traveler has not said who is going or how many."
        : field === "dates"
          ? "No travel dates or window have been given or confirmed."
          : "Missing required " + field + ".";
    return { ...base, nextAction: "ask_required", field, reason };
  }

  const advice = isAdviceOnly(last);
  const declined = decline.test(last);
  const offered = Boolean(lastPrevious && BUILD_OFFER.test(lastPrevious));
  if (!advice && !declined) {
    if (requestsImmediateBuild(last)) return { ...base, nextAction: "build", reason: "The traveler asked to build and all required details are known." };
    if (options.forceApproval) return { ...base, nextAction: "build", reason: "The traveler approved the trip and all required details are known." };
    if (offered && confirmsBuild(last)) return { ...base, nextAction: "build", reason: "The traveler confirmed the offer to build." };
    if (pendingBuild && !offered) return { ...base, nextAction: "build", reason: "The traveler asked to build earlier and has now supplied every required detail." };
  }

  const ask = (field: CurationTopic, reason: string): IntakeReadiness => ({ ...base, nextAction: "ask_curation", field, reason });
  const available = (t: CurationTopic) => relevant.includes(t) && !known.has(t) && !asked.get(t);
  const another = curationMissing.find((t) => !asked.get(t)) || curationMissing[0] || "interests";

  const curateNow = shouldCurateNow(messages);
  const proposal = (reason: string): IntakeReadiness => ({ ...base, nextAction: "confirm_build", reason });

  if (limited) {
    if (advice) return proposal("The traveler handed over the lead; propose a confident curated plan and ask once whether to build it.");
    return { ...base, nextAction: "confirm_build", reason: "Required details are known and the traveler chose a limited or quick plan." };
  }

  const score = profile.engagement?.score ?? 2;
  const askedTotal = [...asked.values()].reduce((a, b) => a + b, 0);
  const excited = /!|\b(?:obsessed|can'?t wait|so excited|excited|amazing|love|loves|huge fan|adoramos|nos encanta|me encanta)\b|[😍🤩🥰]/iu.test(last);

  if (score >= 3 && excited && askedTotal < 5) {
    const current = (["food", "interests", "vibe", "pace", "key people", "budget"] as CurationTopic[])
      .find((t) => TOPIC_WORDS[t].test(last));
    if (current && (asked.get(current) || 0) < 2 && !available("purpose")) {
      return ask(current, "The traveler is excited about " + current + "; go deeper on that topic.");
    }
  }

  if (handsOffToTravis(messages) && !declined) {
    return proposal("The traveler handed over the lead; propose a confident curated plan and ask once whether to build it.");
  }
  if (curateNow && !declined) {
    const size = partySize || profile.travelerMix?.travelerCount || profile.attendees?.travelerCount || 0;
    const engaged = score >= 2;
    if (vibeSettled(messages) && size > 1 && engaged && !friendsNamed(profile) && !askedAboutFriends(messages)) {
      return ask("key people", "The vibe is settled, so do not ask about it. The friends are still unknown: ask one natural, optional question about who is coming, such as their names or what they are like.");
    }
    return proposal("The traveler described the trip well enough; propose a confident curated plan without clarifying the vibe, and ask once whether to build it.");
  }

  if (askedTotal < (score >= 3 ? 5 : 3)) {
    if (available("purpose")) return ask("purpose", "The occasion or purpose of the trip is still unknown.");
    const interestTopics: CurationTopic[] = ["interests", "food", "vibe", "pace"];
    if (!interestTopics.some((t) => known.has(t) || asked.get(t))) {
      return ask("interests", "Learn what the travelers enjoy before proposing the trip.");
    }
    const peopleTopic = travelerCuration(profile, messages, { partySize: partySize || profile.travelerMix?.travelerCount || profile.attendees?.travelerCount || 0 });
    if (peopleTopic && !declined) {
      const askedPeople = asked.get("key people") || 0;
      const wantsNames = !peopleTopic.subject && askedPeople === 0;
      const wantsDetail = Boolean(peopleTopic.subject) && score >= 3 && askedPeople < 2;
      if (wantsNames || wantsDetail) {
        if (!peopleTopic.subject || askedPeople > 0 || !known.has("key people")) {
          return ask("key people", peopleTopic.instruction);
        }
      }
    }
    if (score >= 3 && askedTotal < 4 && curationKnown.length < 5) {
      const preferred: CurationTopic[] = [
        ...(g?.keyPeople?.length ? ["key people" as const] : []),
        "food", "vibe", "pace", "key people", "interests", "budget",
      ];
      const next = preferred.find(available);
      if (next) return ask(next, "The traveler is sharing a lot; " + next + " would improve the curation.");
    }
  }

  if (advice) {
    return proposal("The traveler handed over the lead; propose a confident curated plan and ask once whether to build it.");
  }
  if (declined) {
    return ask(another, "The traveler wants to keep talking before building.");
  }
  return { ...base, nextAction: "confirm_build", reason: "Required details and enough curation context are known." };
}

export const INTAKE_READINESS_RULES =
  "Readiness: the input field readiness is the deterministic decision for this turn and overrides every other instruction about when to ask, suggest or build. " +
  "ask_required: ask ONE natural question about readiness.field. If field is dates, propose one concrete upcoming window or dates following the date proposal rules and ask whether it works for the traveler. If field is party, ask who is coming or, if the reason says so, how many people. If readiness.partyClarification is true, ask only one closed question offering two choices: just them, or them plus someone else. " +
  "ask_curation: react to what the traveler just said and ask ONE conversational question about readiness.field. If the traveler is excited about a topic, dig deeper into it. Never sound like a questionnaire. " +
  "On ask_required and ask_curation, set ready=false and aha=false and do not say you are building or starting the trip. " +
  "ask_insight: weave ONE natural question into your reply about readiness.insight, using only the real numbers in that insight. Phrase it yourself. Set ready=false and aha=false. " +
  "confirm_build: give your short, confident, specific take on this trip: what you will plan and a few concrete picks. For a broad or classic request, or when no vibe was given, mix the iconic highlights with local hidden gems; for a specific profile, focus on it. Do not ask a clarifying or either/or question. End by asking whether they want you to build it, using the words \"Want me to build it?\". Set ready=false and aha=true. " +
  "build: say briefly that you are putting the trip together now, ask nothing, and set ready=true. " +
  "Never mention readiness, scores or internal fields to the traveler.";

export const INTAKE_CONVERSATION_RULES =
  "Conversation consistency: the party stays unknown until the traveler says who is going or confirms it. Never assume one adult or a solo trip from first-person wording, a saved default, or your own earlier guess. " +
  "If readiness.answered.party is false, do not describe the number of travelers; ask about it only when readiness.field is party. " +
  "Interpret a short yes or no using the previous message. If the traveler confirms what you suggested, save it and move on. " +
  "Never ask again about a field in readiness.answered that is true. Once the traveler answers a question, move to the next missing detail. " +
  "Do not contradict yourself within one reply: do not state or assume a fact and then ask the same question. " +
  "No apologies or help-desk filler (no 'My apologies', 'Sorry', 'How can I help', 'Happy to help'). When the traveler corrects you, use the correction and move forward. " +
  "Do not restate the whole brief or recap the destination, origin, dates and party on every turn.";
