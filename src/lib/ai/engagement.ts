
import type { TripProfile } from "@/lib/ai/trip-profile";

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
  /\b(?:in a hurry|hurry up|no time|make it quick|keep it (?:quick|short|simple)|too many questions|stop asking|no more questions|just (?:build|do|find|show|give|book|search|plan)|take the lead|you take over|skip (?:this|that|it|the questions)|prefer not to|rather not (?:say|share)|none of your business|get to the point|let'?s move on|enough questions|no quiero contestar|r[aá]pido|date prisa|ap[uú]rate)\b/i;

const BUILD =
  /\b(?:build|create) (?:it|this|that|the trip|my trip|our trip|now)\b|^(?:(?:ok(?:ay)?|yes|sure)[,!. ]+)?(?:build|proceed|go ahead|do it)[.! ]*$/i;

const DISMISSIVE =
  /^(?:idk|i don'?t know|dunno|no idea|not sure|whatever|nah|nope|pass|skip|meh|k|nothing much|doesn'?t matter|don'?t care|no s[eé]|da igual|who cares)[.! ]*$/i;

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
  if (IMPATIENT.test(last) || BUILD.test(last) || DISMISSIVE.test(last.trim())) {
    return scope?.mode === "business" ? scope : { mode: "quick" };
  }

  const prevAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.content || "";
  if (
    (prior.groupQuestions || 0) > 0 &&
    prevAssistant.includes("?") &&
    /^(?:no|nah|idk|whatever|pass|skip|not really|nothing)[.! ]*$/i.test(last.trim())
  ) {
    return { mode: "quick" };
  }

  // Repeated one- or two-word dismissals after Travis started learning about the group.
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

function messageEngagement(text: string, messages: Message[]): { score: Engagement["score"]; signals: string[] } {
  const t = text.replace(/’/g, "'").trim();
  const words = t.split(/\s+/).filter(Boolean).length;
  const signals: string[] = [];

  if (IMPATIENT.test(t) || BUILD.test(t)) return { score: 0, signals: ["wants to act or skip questions"] };
  if (DISMISSIVE.test(t)) return { score: 0, signals: ["skipped or dismissed question"] };

  let score = 1;
  if (words >= 18) {
    score = 2;
    signals.push("detailed message");
  } else if (words >= 7) {
    score = 2;
    signals.push("informative message");
  } else {
    signals.push("short message");
  }

  const details = DETAIL_PATTERNS.filter((p) => p.test(t)).length;
  const enthusiastic =
    /!{1,}|\b(?:obsessed|can'?t wait|so excited|excited|amazing|absolutely love|we love|i love|she loves|he loves|they love|huge fan|adoramos|nos encanta|me encanta)\b|[😍🤩🥰❤️]/iu.test(t);
  if (enthusiastic) signals.push("enthusiasm");
  if (details >= 2) signals.push("shared preferences or personal context");

  const previous = [...messages.slice(0, -1)].reverse().find((m) => m.role === "assistant")?.content || "";
  const volunteered =
    details >= 2 &&
    (!previous || DETAIL_PATTERNS[2]!.test(t)) &&
    words >= 8;
  if (volunteered) signals.push("volunteered extra information");

  if (details >= 2 && (enthusiastic || words >= 18 || details >= 3) && words >= 8) score = 3;
  else if (details >= 1 && enthusiastic && words >= 5) score = 3;

  if (words <= 3) score = 1;
  return { score: score as Engagement["score"], signals };
}

/** Update once per user turn, from the profile saved before that turn. */
export function updateEngagement(
  prior: TripProfile,
  messages: Message[],
  categoryChange?: { limited: boolean; reopened: boolean },
): { engagement: Engagement; intakeScope?: IntakeScope } {
  const users = messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content || "";
  const scope = prior.intakeScope;
  const current = messageEngagement(last, messages);
  let score: number = current.score;
  const signals = [...current.signals];

  const partial = scope?.mode === "partial";
  const lowPartial =
    partial &&
    (!categoryChange ||
      categoryChange.limited ||
      (!categoryChange.reopened && (!prior.engagement || prior.engagement.score === 0 || current.score <= 1)));
  if (lowPartial) {
    score = 0;
    signals.push("limited request scope");
  } else if (score === 1 && prior.engagement) {
    const previous = prior.engagement.score;
    // Short factual answers lower engagement gradually; they are not an explicit refusal.
    score = previous === 3 ? 2 : previous === 2 && /\d/.test(last) ? 2 : previous === 0 ? 0 : 1;
  }
  if ((scope?.mode === "business" || scope?.mode === "quick") && score > 1) {
    score = 1;
  }
  if (scope?.mode === "business") signals.push("business trip");
  if (scope?.mode === "quick" && !signals.includes("wants to act or skip questions")) signals.push("previously chose a quick plan");

  const cleanSignals = signals.filter((signal) => {
    if (signal === "short message" && last.trim().split(/\s+/).length > 6) return false;
    if (signal === "informative message" && scope?.mode === "partial" && score === 0) return false;
    if (signal === "previously chose a quick plan" && DISMISSIVE.test(last.trim())) return false;
    return true;
  });
  const bounded = Math.max(0, Math.min(3, score)) as Engagement["score"];
  return {
    engagement: {
      score: bounded,
      level: bounded <= 1 ? "low" : bounded === 2 ? "medium" : "high",
      signals: cleanSignals,
    },
    ...(scope ? { intakeScope: scope } : {}),
  };
}
