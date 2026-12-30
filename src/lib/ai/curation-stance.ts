/**
 * When the traveler gives Travis the lead, names a broad or classic experience,
 * or answers a choice question without picking a side, Travis decides and curates
 * instead of asking another clarifying question.
 */
type Msg = { role: string; content: string };

const norm = (s: string) => String(s || "").replace(/[\u2019]/g, "'").trim();

/** "You take the lead", "you pick", "up to you". Not "take the lead and build". */
export function handsOverLead(text: string): boolean {
  const t = norm(text);
  return /\b(?:take the lead|take the wheel|take over|you pick|you decide|you choose|up to you|your call|surprise me|t[uú] decides)\b/i.test(t) &&
    !/\b(?:take the lead|take the wheel|take over)\b.{0,20}\b(?:build|create)\b/i.test(t);
}

/** Broad or classic asks: "classic Portugal experience", "the usual", "just wanna live there for a bit". */
export function isBroadExperienceRequest(text: string): boolean {
  const t = norm(text);
  return /\b(?:classic|classics|typical|the usual|traditional|authentic|highlights|best of|iconic|must[- ]sees?|top (?:sights|spots|experiences)|everything|a bit of everything|the works)\b/i.test(t) ||
    /\b(?:just )?(?:wanna|want to|want) (?:live|be) there\b/i.test(t) ||
    /\blive like a local\b/i.test(t);
}

/** A specific profile the traveler named, which narrows the curation. */
export function specificProfile(text: string): string | null {
  const t = norm(text).toLowerCase();
  const profiles: Array<[string, RegExp]> = [
    ["relaxed coastal", /\b(?:relax\w*|chill|slow|laid[- ]back|calm)\b[^.]*\b(?:coast\w*|beach\w*|seaside|sea|ocean)\b|\b(?:coast\w*|beach\w*|seaside)\b[^.]*\b(?:relax\w*|chill|slow|laid[- ]back|calm)\b/],
    ["beach", /\b(?:beach\w*|coast\w*|seaside)\b/],
    ["nightlife", /\b(?:nightlife|party\w*|clubs?|clubbing|bars?)\b/],
    ["food", /\b(?:food\w*|foodie|restaurants?|eat\w*|cuisine|wine|markets?)\b/],
    ["nature and adventure", /\b(?:hik\w*|nature|adventure|outdoor\w*|surf\w*|trek\w*|mountains?)\b/],
    ["culture", /\b(?:museums?|history|historic\w*|culture|cultural|art)\b/],
    ["relaxed", /\b(?:relax\w*|chill|slow|laid[- ]back|calm|quiet)\b/],
  ];
  if (isBroadExperienceRequest(t)) return null;
  for (const [name, re] of profiles) if (re.test(t)) return name;
  return null;
}

/** An assistant question that offers alternatives: "A, or B?". */
export function isChoiceQuestion(text: string): boolean {
  const t = norm(text);
  return /\?/.test(t) && /\bor\b/i.test(t);
}

const NON_ANSWER = /^(?:you take the lead|take the lead|you pick|you decide|up to you|idk|i don'?t know|not sure|whatever|anything|either|dunno|no idea|you choose)\b/i;

function pickedSide(answer: string, question: string): boolean {
  const a = norm(answer).toLowerCase();
  if (!a || NON_ANSWER.test(a) || handsOverLead(a)) return false;
  if (/\b(?:both|all of (?:them|it)|mix)\b/.test(a)) return true;
  if (/^(?:the )?(?:first|second|latter|former)\b/.test(a)) return true;
  // The answer repeats words from one side of the choice.
  const q = norm(question).toLowerCase();
  const words = a.split(/[^a-z]+/).filter((w) => w.length >= 4 && !STOP.has(w));
  return words.some((w) => q.includes(w));
}

const STOP = new Set(["just", "want", "wanna", "like", "more", "with", "that", "this", "there", "have", "some", "really", "maybe", "yeah", "also", "think", "going"]);

/**
 * True when this turn should end in a confident curated proposal:
 * the traveler handed over the lead, asked for a broad or classic experience,
 * named a specific profile, or did not pick a side of an earlier choice question.
 */
export function shouldCurateNow(messages: Msg[]): boolean {
  const users = messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content || "";
  if (!last) return false;
  if (handsOverLead(last) || isBroadExperienceRequest(last) || specificProfile(last)) return true;
  // Look back: an earlier choice question the traveler never answered by picking a side,
  // followed by a vague or handing-over reply.
  const idx = messages.map((m) => m.role).lastIndexOf("user");
  let prevAssistant = "";
  for (let j = idx - 1; j >= 0; j -= 1) {
    if (messages[j]!.role === "assistant") { prevAssistant = messages[j]!.content; break; }
  }
  if (prevAssistant && isChoiceQuestion(prevAssistant) && !pickedSide(last, prevAssistant)) return true;
  return false;
}

export type CurationFocus =
  | { mode: "mix" }
  | { mode: "focus"; profile: string };

/** Mix of iconic highlights and local hidden gems by default; a specific profile narrows it. */
export function curationFocus(texts: string[]): CurationFocus {
  if (texts.some((t) => isBroadExperienceRequest(t || ""))) return { mode: "mix" };
  for (let i = texts.length - 1; i >= 0; i -= 1) {
    const t = texts[i] || "";
    if (handsOverLead(t)) continue;
    const specific = specificProfile(t);
    if (specific) return { mode: "focus", profile: specific };
    if (isBroadExperienceRequest(t)) return { mode: "mix" };
  }
  return { mode: "mix" };
}

export const CURATOR_STANCE_RULES =
  "Curator stance: sound confident and decisive. A broad or classic request (\"classic Portugal experience\", \"the usual\", \"just wanna live there for a bit\") is enough signal: take the lead and curate a mix of the iconic highlights and local hidden gems, without asking which kind they meant. A specific profile (\"relaxed coastal life\") narrows the focus to that profile. When no vibe is given, use the same mix of classic bangers with local sauce. When the traveler says \"you take the lead\", \"you pick\" or similar, decide for them and present your picks. Do not ask either/or questions to clarify a vibe they already handed over or described broadly.";

/** Deflections that hand the planning to Travis without picking anything. */
export function isDeflection(text: string): boolean {
  const t = norm(text);
  return /\b(?:just )?(?:wanna|want to|want) (?:live|be) there\b/i.test(t) ||
    /^(?:bro[,! ]+)?(?:whatever|anything|either|idk|i don'?t know|not sure|no idea|dunno|surprise me)\b/i.test(t);
}

/** Explicit hand-off or deflection: go straight to the proposal. */
export function handsOffToTravis(messages: Msg[]): boolean {
  const last = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  return Boolean(last) && (handsOverLead(last) || isDeflection(last));
}

/**
 * The traveler settled the vibe without a hand-off: a broad or classic request,
 * a specific profile, or no picked side after a choice question.
 * Travis stops clarifying the vibe, but may still ask one natural question about the friends.
 */
export function vibeSettled(messages: Msg[]): boolean {
  return shouldCurateNow(messages) && !handsOffToTravis(messages);
}

const PEOPLE_QUESTION = /\b(?:who(?:'s| is| are)?(?: else)?(?: is| are)? (?:coming|going|joining)|who(?:'s| is| are) (?:the|your) (?:friends|crew|others)|names?|who are they|tell me about (?:them|your friends))\b/i;

/** Travis already asked who is coming or about the friends. */
export function askedAboutFriends(messages: Msg[]): boolean {
  return messages.some((m) => m.role === "assistant" && /[?¿]/.test(m.content) && PEOPLE_QUESTION.test(m.content));
}

/** Any friend is named, beyond the captain. */
export function friendsNamed(profile: { groupProfile?: { people?: Array<{ name?: string; relation?: string }> }; guestRoster?: Array<{ name?: string; placeholder?: boolean; claimStatus?: string }> }): boolean {
  const self = /^(?:self|me|myself|captain|organizer|organiser|user)$/i;
  if ((profile.guestRoster || []).some((g) => g.claimStatus !== "captain" && !g.placeholder && g.name && !/^Traveler\s+\d+$/i.test(g.name))) return true;
  return (profile.groupProfile?.people || []).some((p) => p.name && !(p.relation && self.test(p.relation)) && !/^(?:user|friend \d+|traveler \d+)$/i.test(p.name));
}
