import { asc, eq } from "drizzle-orm";
import { schema, type requireDb } from "@/db";
import type { TripChatItem } from "@/lib/ai/trip-chat";
import type { ChatCard } from "@/lib/ai/trip-chat-search";
import type { TripProfile } from "@/lib/ai/trip-profile";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";

type Db = ReturnType<typeof requireDb>;
type Meta = Record<string, any>;

export type ChatPlanEntry = {
  id: string;
  title: string;
  date: string;
  start: string;
  place: string;
  category: "food" | "activity";
  createdByMemberId?: string;
};

export type ClientPlanEntry = { id: string; date: string; start: string; title: string; locked: boolean };

const str = (v: unknown, max = 140) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function chatPlanEntries(meta: Meta): ChatPlanEntry[] {
  return Array.isArray(meta.chatPlanEntries) ? (meta.chatPlanEntries as ChatPlanEntry[]).filter((e) => e && e.id && e.date && e.title) : [];
}

export function clientPlanEntries(raw: unknown): ClientPlanEntry[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 60).flatMap((e: any) =>
    e && typeof e.id === "string" && typeof e.title === "string"
      ? [{ id: e.id.slice(0, 120), date: str(e.date, 10), start: str(e.start, 8), title: str(e.title, 100), locked: Boolean(e.locked) }]
      : []);
}

type Anchor = { id: string; title: string; date: string; start: string; place: string };

/** Fixed events from the create seed and locked explore items. These are never moved by chat. */
export function tripAnchors(meta: Meta, explore: Array<{ id: string; externalId: string | null; title: string; location: unknown; metadata: unknown }>): Anchor[] {
  const slots = Array.isArray(meta.itinerarySlots) ? meta.itinerarySlots : [];
  const fromSlots = slots
    .filter((s: any) => s && (s.locked || s.kind !== "wish"))
    .map((s: any) => ({
      id: String(s.id || "ev-" + String(s.title || "anchor").toLowerCase().replace(/\s+/g, "-")),
      title: str(s.title, 100),
      date: str(s.dayDate || s.date, 10),
      start: str(s.time || s.start, 8),
      place: str(s.location || s.place, 100),
    }));
  const fromExplore = explore.flatMap((item) => {
    const m = (item.metadata || {}) as Meta;
    if (!(m.locked || m.kind === "anchor")) return [];
    const ui = (m.ui || m.itinerary || {}) as Meta;
    const loc = (item.location || {}) as Meta;
    return [{
      id: String(ui.id || item.externalId || item.id),
      title: str(item.title, 100),
      date: str(ui.dayDate || loc.dayDate, 10),
      start: str(ui.time, 8),
      place: str(ui.location || loc.label, 100),
    }];
  });
  const seen = new Set<string>();
  return [...fromSlots, ...fromExplore].filter((a) => {
    const key = (a.id || a.title).toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return Boolean(a.title);
  });
}

const uiId = (row: { externalId: string | null; metadata: unknown }) => {
  const m = (row.metadata || {}) as Meta;
  const ui = (m.ui || {}) as Meta;
  return String(ui.id || row.externalId || "");
};

/** Items the client list can miss: date proposals, anchors, plan entries, tab expenses, plus server copies of explore rows. */
export function extraChatItems(input: {
  explore: Array<{ id: string; category: string; provider: string | null; externalId: string | null; title: string; location: unknown; metadata: unknown }>;
  anchors: Anchor[];
  planEntries: ChatPlanEntry[];
  clientPlan: ClientPlanEntry[];
  expenses: Array<{ id: string; note: string | null; amountCents: number; currency: string }>;
}): TripChatItem[] {
  const out: TripChatItem[] = [];
  for (const row of input.explore) {
    const m = (row.metadata || {}) as Meta;
    if (row.provider === "date_proposal") {
      const d = (m.dateProposal || {}) as Meta;
      out.push({ id: "date:" + row.id, kind: "date", name: row.title, detail: [d.depart, d.return].filter(Boolean).join(" to ") });
      continue;
    }
    if (m.locked || m.kind === "anchor" || m.kind === "wish") continue;
    if (row.category === "flight" || row.category === "stay") {
      const id = uiId(row) || row.id;
      out.push({ id: row.category + ":" + id, kind: row.category, name: row.title });
    } else if (row.category === "food" || row.category === "activity") {
      out.push({ id: row.category + ":" + row.id, kind: row.category, name: row.title });
    }
  }
  for (const a of input.anchors) out.push({ id: "plan:" + a.id, kind: "plan", name: a.title, detail: ["Anchor, fixed", a.date, a.start, a.place].filter(Boolean).join(" · ") });
  for (const e of input.planEntries) out.push({ id: "plan:" + e.id, kind: "plan", name: e.title, detail: [e.date, e.start].filter(Boolean).join(" ") });
  for (const e of input.clientPlan) out.push({ id: "plan:" + e.id, kind: "plan", name: e.title, detail: [e.locked ? "Anchor, fixed" : "", e.date, e.start].filter(Boolean).join(" ") });
  for (const x of input.expenses) out.push({ id: "expense:" + x.id, kind: "expense", name: x.note || "Expense", detail: (x.amountCents / 100).toFixed(2) + " " + x.currency });
  return out;
}

export function mergeChatItems(client: TripChatItem[], extra: TripChatItem[], limit = 90): TripChatItem[] {
  const seen = new Set<string>();
  const out: TripChatItem[] = [];
  for (const item of [...client, ...extra]) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

export type TravelerContext = { name: string; role: string; you?: boolean; type?: string; interests?: string[]; dietary?: string; notes?: string; learned?: Record<string, unknown> };

/** Travelers and what is known about them. Private contact details are never included. */
export function travelerContext(input: {
  members: Array<{ id: string; displayName: string; role: string | null; travelerType: string | null }>;
  roster: GuestRosterEntry[];
  viewerId: string;
  memberPrefs: Record<string, Record<string, unknown>>;
}): TravelerContext[] {
  const roster = Array.isArray(input.roster) ? input.roster : [];
  const out: TravelerContext[] = input.members.map((m) => {
    const r = roster.find((g) => g.memberId === m.id) || roster.find((g) => g.name && m.displayName && g.name.toLowerCase() === m.displayName.toLowerCase());
    const learned = input.memberPrefs[m.id];
    return {
      name: m.displayName,
      role: m.role || "guest",
      ...(m.id === input.viewerId ? { you: true } : {}),
      ...(m.travelerType || r?.travelerType ? { type: String(m.travelerType || r?.travelerType) } : {}),
      ...(r?.interests?.length ? { interests: r.interests.slice(0, 8) } : {}),
      ...(r?.dietary ? { dietary: r.dietary } : {}),
      ...(r?.notes ? { notes: r.notes.slice(0, 200) } : {}),
      ...(learned && Object.keys(learned).length ? { learned } : {}),
    };
  });
  for (const r of roster) {
    if (r.placeholder || !r.name) continue;
    if (out.some((t) => t.name.toLowerCase() === r.name.toLowerCase())) continue;
    out.push({
      name: r.name,
      role: "invited",
      ...(r.travelerType ? { type: String(r.travelerType) } : {}),
      ...(r.interests?.length ? { interests: r.interests.slice(0, 8) } : {}),
      ...(r.dietary ? { dietary: r.dietary } : {}),
      ...(r.notes ? { notes: r.notes.slice(0, 200) } : {}),
    });
  }
  return out.slice(0, 30);
}

const PREF_KEYS = ["dietary", "activities", "vibe", "budget", "discoveryStyle", "mustHaves"] as const;

/** Preferences a member stated in their own chat, kept per member so the group profile stays the captain's. */
export function learnedMemberPrefs(before: TripProfile, after: TripProfile): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of PREF_KEYS) {
    const a = (after as Record<string, unknown>)[key];
    const b = (before as Record<string, unknown>)[key];
    if (a != null && JSON.stringify(a) !== JSON.stringify(b)) out[key] = a;
  }
  return out;
}

export async function loadChatContext(db: Db, tripId: string, meta: Meta) {
  const [explore, members, expenses] = await Promise.all([
    db.select({ id: schema.exploreItems.id, category: schema.exploreItems.category, provider: schema.exploreItems.provider, externalId: schema.exploreItems.externalId, title: schema.exploreItems.title, location: schema.exploreItems.location, metadata: schema.exploreItems.metadata })
      .from(schema.exploreItems).where(eq(schema.exploreItems.tripId, tripId)).catch(() => []),
    db.select({ id: schema.tripMembers.id, displayName: schema.tripMembers.displayName, role: schema.tripMembers.role, travelerType: schema.tripMembers.travelerType })
      .from(schema.tripMembers).where(eq(schema.tripMembers.tripId, tripId)).catch(() => []),
    db.select({ id: schema.ledgerEntries.id, note: schema.ledgerEntries.note, amountCents: schema.ledgerEntries.amountCents, currency: schema.ledgerEntries.currency })
      .from(schema.ledgerEntries).where(eq(schema.ledgerEntries.tripId, tripId)).orderBy(asc(schema.ledgerEntries.createdAt)).catch(() => []),
  ]);
  return { explore, members, expenses: expenses.slice(-20) };
}

/** Cards for refs that are not explore rows: date proposals, anchors, plan entries and expenses. */
export function linkedCards(input: {
  explore: Array<{ id: string; provider: string | null; title: string; metadata: unknown }>;
  anchors: Anchor[];
  planEntries: ChatPlanEntry[];
  clientPlan: ClientPlanEntry[];
  expenses: Array<{ id: string; note: string | null; amountCents: number; currency: string }>;
}): ChatCard[] {
  const cards: ChatCard[] = [];
  for (const row of input.explore) {
    if (row.provider !== "date_proposal") continue;
    const d = (((row.metadata || {}) as Meta).dateProposal || {}) as Meta;
    cards.push({ ref: "date:" + row.id, kind: "date", title: row.title, sub: d.memberName ? "Proposed by " + d.memberName : "", tag: "Date option" });
  }
  for (const a of input.anchors) cards.push({ ref: "plan:" + a.id, kind: "plan", title: a.title, sub: [a.date, a.start, a.place].filter(Boolean).join(" · "), tag: "Anchor" });
  for (const e of input.planEntries) cards.push({ ref: "plan:" + e.id, kind: "plan", title: e.title, sub: [e.date, e.start, e.place].filter(Boolean).join(" · "), tag: "Plan" });
  for (const e of input.clientPlan) cards.push({ ref: "plan:" + e.id, kind: "plan", title: e.title, sub: [e.date, e.start].filter(Boolean).join(" · "), tag: e.locked ? "Anchor" : "Plan" });
  for (const x of input.expenses) cards.push({ ref: "expense:" + x.id, kind: "expense", title: x.note || "Expense", sub: "", price: (x.amountCents / 100).toFixed(2) + " " + x.currency, tag: "Tab" });
  return cards;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Save chat plan adds on the trip. Skips anything that would land on a fixed anchor. */
export function planChatAdds(
  existing: ChatPlanEntry[],
  adds: Array<{ title: string; date: string; time: string | null; place: string | null; kind: "food" | "activity" }>,
  anchors: Anchor[],
  memberId: string,
  newId: () => string,
): { entries: ChatPlanEntry[]; saved: ChatPlanEntry[]; skipped: string[] } {
  const entries = [...existing];
  const saved: ChatPlanEntry[] = [];
  const skipped: string[] = [];
  for (const a of adds) {
    const title = a.title.trim().slice(0, 100);
    const start = (a.time || (a.kind === "food" ? "20:00" : "19:00")).slice(0, 5);
    const clash = anchors.find((x) => x.date === a.date && (x.start ? x.start.slice(0, 5) === start : norm(x.title) === norm(title)));
    if (clash) { skipped.push(title); continue; }
    const dup = entries.find((e) => e.date === a.date && norm(e.title) === norm(title));
    if (dup) { saved.push(dup); continue; }
    const entry: ChatPlanEntry = { id: newId(), title, date: a.date, start, place: (a.place || "").slice(0, 100), category: a.kind, createdByMemberId: memberId };
    entries.push(entry);
    saved.push(entry);
  }
  return { entries: entries.slice(-200), saved, skipped };
}

/** Vote leaders use explore row ids for flights and stays; chat cards use the UI ids. */
export function alignConsensusRefs(consensus: Record<string, unknown> | null, explore: Array<{ id: string; category: string; externalId: string | null; metadata: unknown }>): Record<string, unknown> | null {
  if (!consensus) return null;
  const fix = (list: unknown) => Array.isArray(list) ? list.map((p: any) => {
    const ref = String(p?.ref || "");
    const i = ref.indexOf(":");
    const kind = ref.slice(0, i), id = ref.slice(i + 1);
    if (kind !== "flight" && kind !== "stay") return p;
    const row = explore.find((r) => r.id === id || (r.externalId && r.externalId === id));
    return row ? { ...p, ref: kind + ":" + (uiId(row) || row.id) } : p;
  }) : list;
  return { ...consensus, consensusPicks: fix(consensus.consensusPicks), divisivePicks: fix(consensus.divisivePicks) };
}
