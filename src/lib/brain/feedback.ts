/**
 * Group votes and removals feedback loop for TripState.
 * Computes empirical consensus per option and learns soft/hard preferences
 * from real ballots and removals so Travis's picks and chat replies reflect the group.
 */
import type { SearchExclusions } from "@/lib/ai/trip-chat-search";

export type VoteInput = {
  exploreItemId: string;
  externalId?: string | null;
  category?: string;
  title?: string;
  memberId: string;
  value: "yes" | "maybe" | "no";
  note?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type RemovedItemInput = {
  category?: string;
  title?: string;
  metadata?: Record<string, unknown> | null;
};

export type ConsensusStatus = "consensus" | "leading" | "divisive" | "vetoed" | "neutral";

export type ConsensusSummary = {
  exploreItemId: string;
  externalId: string | null;
  category: string;
  title: string;
  upvotes: number;
  maybes: number;
  downvotes: number;
  votesCast: number;
  totalMembers: number;
  /** (upvotes - 1.5 * downvotes) / max(1, totalMembers) */
  netScore: number;
  /** votesCast / max(1, totalMembers) */
  confidence: number;
  status: ConsensusStatus;
};

export type LearnedPreferences = {
  preferredAreas: string[];
  preferredAirlines: string[];
  avoidRedEyes: boolean;
  avoidLayovers: boolean;
  excludedNames: string[];
  maxPrice: number | null;
};

export type FeedbackState = {
  totalMembers: number;
  items: ConsensusSummary[];
  byExternalId: Record<string, ConsensusSummary>;
  consensusPicks: ConsensusSummary[];
  divisivePicks: ConsensusSummary[];
  learned: LearnedPreferences;
};

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function extractHour(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const iso = value.match(/T(\d{2}):/);
  if (iso) return Number(iso[1]);
  const clock = value.match(/^(\d{2}):\d{2}/);
  if (clock) return Number(clock[1]);
  return null;
}

function isRedEyeMetadata(meta: Record<string, unknown> | null | undefined): boolean {
  if (!meta) return false;
  const ui = (meta.ui || {}) as Record<string, unknown>;
  const depHour = extractHour(ui.outDep) ?? extractHour(ui.retDep);
  if (depHour !== null && (depHour >= 22 || depHour < 5)) return true;
  const legs = Array.isArray(ui.legs) ? (ui.legs as Array<{ dep?: unknown }>) : [];
  return legs.some((l) => {
    const h = extractHour(l.dep);
    return h !== null && (h >= 22 || h < 5);
  });
}

function stayAreaFromMeta(meta: Record<string, unknown> | null | undefined): string | null {
  if (!meta) return null;
  const ui = (meta.ui || {}) as Record<string, unknown>;
  const raw = typeof ui.hood === "string" ? ui.hood : typeof ui.area === "string" ? ui.area : null;
  const clean = raw?.trim();
  return clean && clean.length >= 2 ? clean : null;
}

function flightAirlineFromMeta(meta: Record<string, unknown> | null | undefined, title?: string): string | null {
  const ui = ((meta || {}).ui || {}) as Record<string, unknown>;
  const raw = typeof ui.airline === "string" ? ui.airline : title || null;
  const clean = raw?.trim();
  return clean && clean.length >= 2 ? clean : null;
}

function flightStopsFromMeta(meta: Record<string, unknown> | null | undefined): number | null {
  const ui = ((meta || {}).ui || {}) as Record<string, unknown>;
  return typeof ui.stops === "number" && Number.isFinite(ui.stops) ? ui.stops : null;
}

/**
 * Compute group consensus per item from real votes.
 * - Consensus pick: upvotes >= ceil(0.6 * totalMembers) and downvotes === 0 (and at least 2 upvotes when totalMembers >= 2)
 * - Divisive: upvotes >= 2 and downvotes >= 2
 * - Vetoed: downvotes > 0 and upvotes === 0
 * - Leading: netScore > 0 and downvotes === 0
 */
export function computeConsensus(votes: VoteInput[], totalMembers: number): ConsensusSummary[] {
  const members = Math.max(1, Math.round(totalMembers || 1));
  const groups = new Map<string, {
    exploreItemId: string;
    externalId: string | null;
    category: string;
    title: string;
    upvotes: number;
    maybes: number;
    downvotes: number;
    voters: Set<string>;
  }>();

  for (const v of votes) {
    if (!v.exploreItemId || !v.memberId) continue;
    let g = groups.get(v.exploreItemId);
    if (!g) {
      g = {
        exploreItemId: v.exploreItemId,
        externalId: v.externalId ?? null,
        category: v.category || "",
        title: v.title || "",
        upvotes: 0,
        maybes: 0,
        downvotes: 0,
        voters: new Set(),
      };
      groups.set(v.exploreItemId, g);
    }
    if (g.voters.has(v.memberId)) continue;
    g.voters.add(v.memberId);
    if (v.value === "yes") g.upvotes += 1;
    else if (v.value === "maybe") g.maybes += 1;
    else if (v.value === "no") g.downvotes += 1;
  }

  const consensusFloor = members === 1 ? 1 : Math.max(2, Math.ceil(0.6 * members));
  const out: ConsensusSummary[] = [];
  for (const g of groups.values()) {
    const votesCast = g.voters.size;
    const netScore = round3((g.upvotes - 1.5 * g.downvotes) / members);
    const confidence = round3(Math.min(1, votesCast / members));
    let status: ConsensusStatus = "neutral";
    if (g.upvotes >= consensusFloor && g.downvotes === 0) status = "consensus";
    else if (g.upvotes >= 2 && g.downvotes >= 2) status = "divisive";
    else if (g.downvotes > 0 && g.upvotes === 0) status = "vetoed";
    else if (netScore > 0 && g.downvotes === 0) status = "leading";
    out.push({
      exploreItemId: g.exploreItemId,
      externalId: g.externalId,
      category: g.category,
      title: g.title,
      upvotes: g.upvotes,
      maybes: g.maybes,
      downvotes: g.downvotes,
      votesCast,
      totalMembers: members,
      netScore,
      confidence,
      status,
    });
  }
  return out.sort((a, b) => b.netScore - a.netScore || b.upvotes - a.upvotes || a.downvotes - b.downvotes);
}

/** Build the complete FeedbackState (consensus + learned preferences) from votes and removals. */
export function buildFeedbackState(input: {
  votes: VoteInput[];
  totalMembers: number;
  exclusions?: SearchExclusions | null;
  removedItems?: RemovedItemInput[];
}): FeedbackState {
  const items = computeConsensus(input.votes, input.totalMembers);
  const byExternalId: Record<string, ConsensusSummary> = {};
  const metaByItemId = new Map<string, Record<string, unknown> | null | undefined>();
  for (const v of input.votes) {
    if (!metaByItemId.has(v.exploreItemId) && v.metadata) metaByItemId.set(v.exploreItemId, v.metadata);
  }
  for (const item of items) {
    if (item.externalId) byExternalId[item.externalId] = item;
  }

  // Learn preferred areas from upvoted stays (0 downvotes).
  const areaUpvotes = new Map<string, number>();
  const airlineUpvotes = new Map<string, number>();
  let negativeRedEyes = 0;
  let negativeStops = 0;
  let positiveNonstop = 0;

  for (const item of items) {
    const meta = metaByItemId.get(item.exploreItemId);
    if (item.category === "stay" && item.upvotes > 0 && item.downvotes === 0) {
      const area = stayAreaFromMeta(meta);
      if (area) areaUpvotes.set(area, (areaUpvotes.get(area) || 0) + item.upvotes);
    }
    if (item.category === "flight") {
      if (item.upvotes > 0 && item.downvotes === 0) {
        const airline = flightAirlineFromMeta(meta, item.title);
        if (airline) airlineUpvotes.set(airline, (airlineUpvotes.get(airline) || 0) + item.upvotes);
        if (flightStopsFromMeta(meta) === 0) positiveNonstop += item.upvotes;
      }
      if (item.downvotes > 0 && item.upvotes === 0) {
        if (isRedEyeMetadata(meta)) negativeRedEyes += 1;
        const stops = flightStopsFromMeta(meta);
        if (stops !== null && stops > 0) negativeStops += 1;
      }
    }
  }

  for (const rem of input.removedItems || []) {
    if (rem.category === "flight") {
      if (isRedEyeMetadata(rem.metadata)) negativeRedEyes += 1;
      const stops = flightStopsFromMeta(rem.metadata);
      if (stops !== null && stops > 0) negativeStops += 1;
    }
  }

  const preferredAreas = [...areaUpvotes.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([area]) => area)
    .slice(0, 3);

  const preferredAirlines = [...airlineUpvotes.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([airline]) => airline)
    .slice(0, 3);

  const vetoedNames = items
    .filter((i) => i.status === "vetoed" && i.downvotes >= 2 && i.title)
    .map((i) => i.title);
  const excludedNames = [...new Set([...(input.exclusions?.names || []), ...vetoedNames])];

  return {
    totalMembers: Math.max(1, Math.round(input.totalMembers || 1)),
    items,
    byExternalId,
    consensusPicks: items.filter((i) => i.status === "consensus" || i.status === "leading").slice(0, 6),
    divisivePicks: items.filter((i) => i.status === "divisive").slice(0, 4),
    learned: {
      preferredAreas,
      preferredAirlines,
      avoidRedEyes: negativeRedEyes >= 2,
      avoidLayovers: Boolean(input.exclusions?.noLayovers) || (negativeStops >= 2 && positiveNonstop > 0),
      excludedNames,
      maxPrice: typeof input.exclusions?.maxPrice === "number" ? input.exclusions.maxPrice : null,
    },
  };
}

/** Compact factual summary for Travis's chat prompt so it can cite real group consensus. */
function consensusRef(p: ConsensusSummary): string {
  if (p.category === "flight" || p.category === "stay") return p.category + ":" + (p.externalId || p.exploreItemId);
  return p.category + ":" + p.exploreItemId;
}

export function formatConsensusForChat(feedback: FeedbackState | null | undefined): Record<string, unknown> | null {
  if (!feedback || (!feedback.items.length && !feedback.learned.avoidRedEyes && !feedback.learned.excludedNames.length)) {
    return null;
  }
  return {
    totalMembers: feedback.totalMembers,
    consensusPicks: feedback.consensusPicks.map((p) => ({
      ref: consensusRef(p),
      title: p.title,
      category: p.category,
      yes: p.upvotes,
      no: p.downvotes,
      of: p.totalMembers,
      status: p.status,
    })),
    divisivePicks: feedback.divisivePicks.map((p) => ({
      ref: consensusRef(p),
      title: p.title,
      category: p.category,
      yes: p.upvotes,
      no: p.downvotes,
      of: p.totalMembers,
    })),
    learnedPreferences: feedback.learned,
  };
}
