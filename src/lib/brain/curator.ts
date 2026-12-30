/**
 * Final pick curator with diversity slots.
 * Prevents 5 near-identical picks by spreading selections across distinct
 * strategic slots (best fit, value deal, fastest/closest, flexible/refundable,
 * distinct airline or area) while keeping fit high and reasons grounded.
 */
import type { SelectedOption } from "@/lib/ai/option-analysis";
import type { ConsensusSummary } from "@/lib/brain/feedback";

export type CuratedPick = {
  id: string;
  category: "flights" | "stays";
  reason: string;
  slot?: "best_fit" | "value_deal" | "fastest_or_location" | "flexible" | "distinct";
};

function fold(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function depHour(details: Record<string, unknown>): string {
  const m = String(details.dep || "").match(/T(\d{2})/);
  return m ? m[1]! : "";
}

function stayChainKey(details: Record<string, unknown>): string {
  const name = fold(details.n);
  const words = name.replace(/\b(hotel|the|boutique|suites?|resort|inn|by|de|del|la|el)\b/g, " ").trim().split(/\s+/).filter(Boolean);
  return words[0] || name.slice(0, 12);
}

function stayAreaKey(details: Record<string, unknown>): string {
  return fold(details.area).split(",")[0]!.trim();
}

/** Near-duplicate fingerprint so two nearly identical options do not take two top slots. */
function duplicateSignature(opt: SelectedOption): string {
  if (opt.category === "flights") {
    return [
      "f",
      fold(opt.details.r),
      fold(opt.details.air),
      depHour(opt.details),
      String(opt.details.st ?? ""),
    ].join("|");
  }
  const price = typeof opt.details.p === "number" ? Math.round(opt.details.p / 50) * 50 : 0;
  return ["s", stayChainKey(opt.details), stayAreaKey(opt.details), String(price)].join("|");
}

function cleanReason(reason: string, consensus?: ConsensusSummary): string {
  const base = reason.replace(/\u2014/g, ",").replace(/\s+/g, " ").trim();
  if (consensus && consensus.status === "consensus") {
    const note = "Group pick (" + consensus.upvotes + "/" + consensus.totalMembers + " yes)";
    if (!base.toLowerCase().includes("group pick")) {
      return (note + ". " + base).slice(0, 180);
    }
  }
  return base.slice(0, 180);
}

function effectiveFit(opt: SelectedOption, consensus?: ConsensusSummary): number {
  if (!consensus) return opt.fit;
  if (consensus.status === "consensus") return Math.min(100, opt.fit + 15);
  if (consensus.status === "leading") return Math.min(100, opt.fit + 8);
  if (consensus.status === "vetoed") return Math.max(0, opt.fit - 35);
  return opt.fit;
}

function diversifyCategory(
  category: "flights" | "stays",
  candidates: SelectedOption[],
  llmReasons: Map<string, string>,
  maxPicks: number,
  consensusByExternalId?: Record<string, ConsensusSummary>,
): CuratedPick[] {
  if (!candidates.length) return [];
  const scored = candidates
    .map((opt) => ({
      opt,
      consensus: consensusByExternalId?.[opt.id],
      score: effectiveFit(opt, consensusByExternalId?.[opt.id]),
      reason: cleanReason(llmReasons.get(opt.id) || opt.reason, consensusByExternalId?.[opt.id]),
      sig: duplicateSignature(opt),
    }))
    .filter((x) => x.consensus?.status !== "vetoed")
    .sort((a, b) => b.score - a.score || Number(a.opt.details.p ?? Infinity) - Number(b.opt.details.p ?? Infinity));

  const pool = scored.length ? scored : candidates.map((opt) => ({
    opt,
    consensus: consensusByExternalId?.[opt.id],
    score: opt.fit,
    reason: cleanReason(llmReasons.get(opt.id) || opt.reason, consensusByExternalId?.[opt.id]),
    sig: duplicateSignature(opt),
  }));

  const picks: CuratedPick[] = [];
  const usedIds = new Set<string>();
  const usedSigs = new Set<string>();
  const usedAirlines = new Set<string>();
  const usedAreas = new Set<string>();

  const take = (
    item: (typeof pool)[number] | undefined,
    slot: CuratedPick["slot"],
  ): boolean => {
    if (!item || usedIds.has(item.opt.id) || picks.length >= maxPicks) return false;
    usedIds.add(item.opt.id);
    usedSigs.add(item.sig);
    if (category === "flights" && item.opt.details.air) usedAirlines.add(fold(item.opt.details.air));
    if (category === "stays") {
      const a = stayAreaKey(item.opt.details);
      if (a) usedAreas.add(a);
    }
    picks.push({ id: item.opt.id, category, reason: item.reason, slot });
    return true;
  };

  const available = (fn: (x: (typeof pool)[number]) => boolean) =>
    pool.filter((x) => !usedIds.has(x.opt.id) && !usedSigs.has(x.sig) && fn(x));

  // Slot 1: Best Overall Fit (respecting LLM pick order when tied or consensus).
  const llmTop = pool.find((x) => llmReasons.has(x.opt.id));
  take(llmTop || pool[0], "best_fit");

  // Slot 2: Best Value Deal (lowest vm or lowest price among high-fit candidates).
  const valuePool = available((x) => x.score >= 65).sort((a, b) => {
    const avm = typeof a.opt.details.vm === "number" ? a.opt.details.vm : 0;
    const bvm = typeof b.opt.details.vm === "number" ? b.opt.details.vm : 0;
    return avm - bvm || Number(a.opt.details.p ?? Infinity) - Number(b.opt.details.p ?? Infinity);
  });
  take(valuePool[0], "value_deal");

  // Slot 3: Fastest / Nonstop (flights) or Closest to Preferred Area / Anchor (stays).
  if (category === "flights") {
    const fastPool = available(() => true).sort((a, b) =>
      Number(a.opt.details.st ?? 9) - Number(b.opt.details.st ?? 9) ||
      Number(a.opt.details.dur ?? Infinity) - Number(b.opt.details.dur ?? Infinity) ||
      b.score - a.score,
    );
    take(fastPool[0], "fastest_or_location");
  } else {
    const locPool = available((x) => typeof x.opt.details.km === "number").sort((a, b) =>
      Number(a.opt.details.km) - Number(b.opt.details.km) || b.score - a.score,
    );
    take(locPool[0], "fastest_or_location");
  }

  // Slot 4: Flexible / Refundable pick.
  const flexPool = available((x) => x.opt.details.rf === true);
  take(flexPool[0], "flexible");

  // Slot 5+: Distinct airline (flights) or distinct area (stays), then remaining non-duplicate high-fit options.
  while (picks.length < maxPicks) {
    const distinct = category === "flights"
      ? available((x) => Boolean(x.opt.details.air) && !usedAirlines.has(fold(x.opt.details.air)))[0]
      : available((x) => { const a = stayAreaKey(x.opt.details); return Boolean(a) && !usedAreas.has(a); })[0];
    if (distinct && take(distinct, "distinct")) continue;
    const nextUnique = available(() => true)[0];
    if (nextUnique && take(nextUnique, "distinct")) continue;
    // Only fall back to duplicates if the pool genuinely has fewer unique options than maxPicks.
    const anyLeft = pool.find((x) => !usedIds.has(x.opt.id));
    if (!anyLeft || !take(anyLeft, "distinct")) break;
  }

  return picks;
}

/**
 * Diversify curated picks per category (and per route/city when multi-city options exist),
 * spreading across price, airline/area, speed/location and refundability while keeping fit high.
 */
export function diversifyCuratedPicks(input: {
  candidates: SelectedOption[];
  llmPicks: Array<{ id: string; category: "flights" | "stays"; reason: string }>;
  maxPerCategory?: number;
  consensusByExternalId?: Record<string, ConsensusSummary>;
}): CuratedPick[] {
  const maxPerCategory = Math.max(1, input.maxPerCategory ?? 5);
  const flightReasons = new Map<string, string>();
  const stayReasons = new Map<string, string>();
  for (const p of input.llmPicks) {
    if (p.category === "flights" && !flightReasons.has(p.id)) flightReasons.set(p.id, p.reason);
    if (p.category === "stays" && !stayReasons.has(p.id)) stayReasons.set(p.id, p.reason);
  }

  const flights = input.candidates.filter((c) => c.category === "flights");
  const stays = input.candidates.filter((c) => c.category === "stays");

  // Multi-route flights or multi-city stays: diversify per distinct route or check-in window.
  const flightRoutes = new Map<string, SelectedOption[]>();
  for (const f of flights) {
    const r = String(f.details.r || "main");
    const list = flightRoutes.get(r) || [];
    list.push(f);
    flightRoutes.set(r, list);
  }
  const stayGroups = new Map<string, SelectedOption[]>();
  for (const s of stays) {
    const g = String(s.details.in || "main");
    const list = stayGroups.get(g) || [];
    list.push(s);
    stayGroups.set(g, list);
  }

  const perRoute = flightRoutes.size > 1 ? Math.min(3, maxPerCategory) : maxPerCategory;
  const perCity = stayGroups.size > 1 ? Math.min(3, maxPerCategory) : maxPerCategory;

  const out: CuratedPick[] = [];
  for (const group of flightRoutes.values()) {
    out.push(...diversifyCategory("flights", group, flightReasons, perRoute, input.consensusByExternalId));
  }
  for (const group of stayGroups.values()) {
    out.push(...diversifyCategory("stays", group, stayReasons, perCity, input.consensusByExternalId));
  }
  return out;
}
