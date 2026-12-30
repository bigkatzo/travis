import { prefetchHash } from "@/lib/cache/intake-prefetch-cache";

/**
 * Query gate: decides whether a provider search or LLM analysis may run.
 * Only normalized inputs that matter (route, dates, party, cabin, area, hard constraints,
 * and for analysis the preferences) can trigger work. Wording, casing and repeats do not.
 * Every decision logs one line so spend can be audited.
 */

export type GateDecision = "fired" | "cache-hit" | "unchanged" | "debounced" | "trivial" | "budget";

export function logGate(scope: string, decision: GateDecision, detail = ""): void {
  console.info("[travis/query-gate] " + scope + " " + (decision === "fired" ? "fired" : "skipped: " + decision) + (detail ? " " + detail : ""));
}

const fold = (v: unknown): unknown => {
  if (typeof v === "string") return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  if (Array.isArray(v)) {
    const items = v.map(fold).filter((x) => x !== null && x !== "" && x !== undefined);
    return [...new Set(items.map((x) => JSON.stringify(x)))].sort().map((x) => JSON.parse(x) as unknown);
  }
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const f = fold(val);
      if (f === null || f === undefined || f === "" || (Array.isArray(f) && !f.length)) continue;
      out[k] = f;
    }
    return out;
  }
  return v ?? null;
};

/** Stable hash of inputs after casing, accents, spacing, order and duplicates are normalized. */
export function normalizedHash(value: unknown): string {
  return prefetchHash(fold(value));
}

/** Provider request inputs, normalized so equivalent requests share one cache entry. */
export function normalizeProviderInput(input: unknown): unknown {
  return fold(input);
}

type ProfileLike = {
  purpose?: unknown; occasion?: unknown; vibe?: unknown; activities?: unknown; preferredArea?: unknown;
  stayStyle?: unknown; stayDynamic?: unknown; dailyRhythm?: unknown; dietary?: unknown; budget?: unknown;
  mustHaves?: unknown; nonNegotiables?: unknown; mustNots?: unknown; searchExclusions?: unknown;
  travelerMix?: { travelerCount?: number; couples?: number; solos?: number; shared?: number };
  attendees?: { travelerCount?: number; childrenAges?: number[]; couples?: number; solos?: number; shared?: number };
  groupProfile?: { relationship?: unknown; shared?: { dealbreakers?: unknown } | null; people?: Array<{ relation?: unknown; interests?: unknown; preferences?: { dealbreakers?: unknown } | null }> } | null;
  decisionInsights?: Array<{ topic: string; status: string; answer?: string }>;
  skippedCategories?: unknown;
};

/** Hard constraints stated in the traveler's own words. Only these words from chat text matter. */
const HARD_PATTERNS: Array<[string, RegExp]> = [
  ["nonstop", /\b(?:nonstop|non-stop|direct flights?|no layovers?|no stops?|sin escalas?)\b/],
  ["refundable", /\brefundable|free cancellation|cancelacion gratuita\b/],
  ["breakfast", /\bbreakfast|desayuno\b/],
  ["business", /\bbusiness[- ]class\b/],
  ["premium_economy", /\bpremium[- ]economy\b/],
  ["first", /\bfirst[- ]class\b/],
  ["morning", /\bmorning flights?|early flights?\b/],
  ["evening", /\bevening flights?|afternoon flights?|night flights?|red.?eye\b/],
  ["cheaper", /\bcheaper|cheapest|budget|barato|mas barato\b/],
  ["closer", /\bcloser|near|cerca\b/],
];

export function hardConstraintWords(userText: string): string[] {
  const text = String(userText || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const out = HARD_PATTERNS.filter(([, re]) => re.test(text)).map(([k]) => k);
  for (const m of text.matchAll(/\b(?:remove|avoid|no|without|not|never|exclude|hate|sin|evita)\s+([a-z][a-z ]{1,30}?)(?=[.,;!?\n]|$|\s+(?:and|or|but|please)\b)/g)) {
    out.push("exclude:" + m[1]!.trim());
  }
  return [...new Set(out)].sort();
}

/** Preferences that drive analysis, without the raw chat wording. */
export function analysisPreferences(p: ProfileLike, userText = ""): Record<string, unknown> {
  const g = p.groupProfile;
  return fold({
    purpose: p.purpose, occasion: p.occasion, vibe: p.vibe, activities: p.activities, area: p.preferredArea,
    stayStyle: p.stayStyle, stayDynamic: p.stayDynamic, rhythm: p.dailyRhythm, dietary: p.dietary, budget: p.budget,
    mustHaves: p.mustHaves, nonNegotiables: p.nonNegotiables, mustNots: p.mustNots, exclusions: p.searchExclusions,
    travelers: p.travelerMix?.travelerCount || p.attendees?.travelerCount || null,
    childrenAges: p.attendees?.childrenAges || [],
    rooming: [p.travelerMix?.couples ?? p.attendees?.couples ?? 0, p.travelerMix?.solos ?? p.attendees?.solos ?? 0, p.travelerMix?.shared ?? p.attendees?.shared ?? 0],
    group: g ? {
      relationship: g.relationship,
      dealbreakers: g.shared?.dealbreakers,
      people: (g.people || []).map((person) => ({ relation: person.relation, interests: person.interests, dealbreakers: person.preferences?.dealbreakers })),
    } : null,
    decisions: (p.decisionInsights || []).filter((i) => i.status === "answered" && i.answer).map((i) => ({ topic: i.topic, answer: i.answer })),
    skipped: p.skippedCategories,
    words: hardConstraintWords(userText),
  }) as Record<string, unknown>;
}

export function analysisProfileHash(p: ProfileLike, userText = ""): string {
  return prefetchHash(analysisPreferences(p, userText));
}

const HARD_PREF_KEYS = new Set(["area", "budget", "mustHaves", "nonNegotiables", "mustNots", "exclusions", "dietary", "childrenAges", "travelers", "rooming", "skipped", "decisions", "words"]);

/**
 * Compare two preference sets. "same" when nothing relevant changed, "trivial" when only soft
 * preferences changed (these only reorder cached results), "material" when a hard constraint changed.
 */
export function preferenceDelta(prev: Record<string, unknown> | null | undefined, next: Record<string, unknown>): "same" | "trivial" | "material" {
  if (!prev) return "material";
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  let soft = false;
  for (const k of keys) {
    if (JSON.stringify(prev[k] ?? null) === JSON.stringify(next[k] ?? null)) continue;
    if (HARD_PREF_KEYS.has(k)) return "material";
    soft = true;
  }
  return soft ? "trivial" : "same";
}

/** Debounce: a burst of calls for the same key runs once, with the latest arguments. */
type DebounceEntry = { timer: ReturnType<typeof setTimeout>; latest: () => Promise<unknown>; waiters: Array<() => void> };
const g = globalThis as typeof globalThis & { __queryGateDebounce?: Map<string, DebounceEntry> };
const debounces = (g.__queryGateDebounce ??= new Map());

export const PREFETCH_DEBOUNCE_MS = 1500;

export function debounceLatest(key: string, run: () => Promise<void>, ms = PREFETCH_DEBOUNCE_MS): Promise<void> {
  return new Promise<void>((resolve) => {
    const existing = debounces.get(key);
    if (existing) {
      clearTimeout(existing.timer);
      existing.latest = run;
      existing.waiters.push(resolve);
      logGate(key, "debounced", "burst merged into pending run");
    }
    const entry: DebounceEntry = existing || { timer: undefined as unknown as ReturnType<typeof setTimeout>, latest: run, waiters: [resolve] };
    entry.timer = setTimeout(() => {
      debounces.delete(key);
      entry.latest().catch(() => undefined).finally(() => entry.waiters.forEach((w) => w()));
    }, ms);
    debounces.set(key, entry);
  });
}
