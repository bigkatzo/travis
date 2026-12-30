/**
 * Options Travis offered in an either/or question are not traveler interests
 * unless the traveler picked or mentioned them.
 */
type Msg = { role: string; content: string };

const fold = (s: string) =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const LEAD = /^(?:are you (?:all |guys )?(?:thinking|hoping|into|keen on|looking for|more into)?|do you (?:all )?want|would you (?:all )?(?:like|prefer)|is it|more like|or more like|or|maybe|like|thinking|hoping for|keen on|still keen on hitting|hitting|exploring|enjoying|checking out|check out|some of the more|the)\s+/i;

function optionPhrases(question: string): string[] {
  const q = question.replace(/[?¿]/g, " ");
  const parts = q.split(/,|\bor\b|\//i).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (let part of parts) {
    let prev = "";
    while (prev !== part) {
      prev = part;
      part = part.replace(LEAD, "").trim();
    }
    part = part.replace(/\b(?:too|instead|just in a relaxed way|in a relaxed way)\b/gi, "").trim();
    for (const piece of part.split(/\band\b/i)) {
      const f = fold(piece);
      if (f.length >= 3) out.push(f);
    }
    const f = fold(part);
    if (f.length >= 3) out.push(f);
  }
  return out;
}

function choiceQuestions(messages: Msg[]): string[] {
  return messages
    .filter((m) => m.role === "assistant" && /\?/.test(m.content) && /\bor\b/i.test(m.content))
    .flatMap((m) => (m.content.match(/[^.!?]*\?/g) || []).filter((q) => /\bor\b/i.test(q)));
}

function userText(messages: Msg[]): string {
  return " " + messages.filter((m) => m.role === "user").map((m) => fold(m.content)).join(" ") + " ";
}

function saidByUser(term: string, users: string): boolean {
  const f = fold(term);
  if (!f) return true;
  if (users.includes(" " + f + " ")) return true;
  // Singular/plural and close variants: "cafe culture" vs "cafes".
  const head = f.split(" ")[0]!;
  return head.length >= 4 && new RegExp(" " + head.replace(/s$/, "") + "s? ").test(users);
}

function offeredOnly(term: string, options: string[], users: string): boolean {
  const f = fold(term);
  if (!f || saidByUser(term, users)) return false;
  return options.some((o) => o === f || o.includes(f) || (f.includes(o) && o.length >= 4));
}

type GroupLike = {
  people?: Array<{ interests?: string[]; preferences?: Record<string, unknown> }>;
  shared?: Record<string, unknown>;
};

function cleanList(list: unknown, options: string[], users: string): unknown {
  if (!Array.isArray(list)) return list;
  return list.filter((x) => typeof x !== "string" || !offeredOnly(x, options, users));
}

/** Drop interests that only came from the options in Travis's either/or questions. */
export function dropUnchosenOptions<T extends { activities?: string[]; groupProfile?: unknown; userRecommendations?: string[] }>(
  profile: T,
  messages: Msg[],
): T {
  const questions = choiceQuestions(messages);
  if (!questions.length) return profile;
  const options = questions.flatMap(optionPhrases);
  const users = userText(messages);
  const next: T = { ...profile };
  if (Array.isArray(profile.activities)) {
    next.activities = profile.activities.filter((a) => !offeredOnly(a, options, users));
  }
  const group = profile.groupProfile as GroupLike | undefined;
  if (group && typeof group === "object") {
    const g: GroupLike = { ...group };
    if (Array.isArray(group.people)) {
      g.people = group.people.map((p) => {
        const copy = { ...p, interests: cleanList(p.interests, options, users) as string[] | undefined };
        if (p.preferences) {
          const prefs: Record<string, unknown> = { ...p.preferences };
          for (const k of ["interests", "activities", "nightlife", "food"]) prefs[k] = cleanList(prefs[k], options, users);
          copy.preferences = prefs;
        }
        return copy;
      });
    }
    if (group.shared) {
      const shared: Record<string, unknown> = { ...group.shared };
      for (const k of ["interests", "activities", "nightlife", "food"]) shared[k] = cleanList(shared[k], options, users);
      g.shared = shared;
    }
    next.groupProfile = g;
  }
  return next;
}
