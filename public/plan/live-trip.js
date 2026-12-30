/**
 * Pure helpers for Postgres-backed trips in the plan workspace.
 */

import { computeExpenseShares } from "./tab-math.js";

const MEMBER_COLORS = [
  "#19C76B", "#65B8F5", "#A58BF6", "#FF9B62",
  "#FFDA55", "#073B30", "#E85D75", "#2BBBAD",
];

const MADRID_LEAK =
  /\b(?:rafa|maia|r\s*&\s*m|oktoberhouse|wedding weekend)\b|madrid-group/i;

/**
 * Escape text for splash titleHtml (plan workspace has no DOM here).
 */
export function escapeSplashHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Splash chrome for a live Postgres trip.
 * Never falls back to Rafa & Maia / Madrid wedding branding.
 */
export function buildLiveSplashConfig(input = {}) {
  const loading = Boolean(input.loading);
  const rawName = String(input.name || "").trim();
  const rawLocation = String(input.location || "").trim();
  const location =
    rawLocation && !MADRID_LEAK.test(rawLocation)
      ? rawLocation.split(",")[0].trim()
      : "";
  const name =
    rawName && !MADRID_LEAK.test(rawName)
      ? rawName
      : location || (loading ? "Your trip" : "Trip");
  const dateLabel = String(input.dateLabel || "").trim();
  const safeDate =
    dateLabel && !MADRID_LEAK.test(dateLabel) ? dateLabel : loading ? "" : "Dates TBD";
  const cover =
    typeof input.coverUrl === "string" &&
    input.coverUrl &&
    !/madrid-group|madrid-wedding-cover|destination-coast|og-image|travis-body|\.svg$/i.test(input.coverUrl)
      ? input.coverUrl
      : "";
  const badgeBits = [location || (loading ? "Travis" : "Trip"), safeDate].filter(
    Boolean,
  );
  return {
    ariaLabel: `${name}. Tap to continue`,
    badge: badgeBits.join(" · ") || "Travis",
    kicker: location || (loading ? "Travis" : "Trip"),
    titleHtml: escapeSplashHtml(name.slice(0, 28)),
    tagline: loading ? "Getting your trip ready" : "Live recommendations",
    backdrop: "#073B30",
    titleColor: "#F4FBF7",
    video: "",
    poster: cover,
  };
}

/** True when splash/header copy still smells like the Madrid wedding demo. */
export function splashConfigLeaksMadridDemo(splash) {
  if (!splash || typeof splash !== "object") return false;
  const blob = [
    splash.ariaLabel,
    splash.badge,
    splash.kicker,
    splash.titleHtml,
    splash.title,
    splash.tagline,
    splash.video,
    splash.poster,
  ]
    .filter(Boolean)
    .join(" ");
  return MADRID_LEAK.test(blob) || /madrid-group|madrid-wedding-cover/i.test(blob);
}

/** Covers that should be replaced by a generated image for this trip. */
export function needsLiveCover(metadata = {}) {
  const meta = metadata || {};
  const url = meta.coverImageUrl || meta.cover_image_url || "";
  const source = meta.coverSource || meta.cover_source || "";
  if (source === "upload" && url) return false;
  if (!url || typeof url !== "string") return true;
  if (source === "curated_fallback" || source === "default") return true;
  return url.startsWith("/images/") || url.startsWith("/plan/splash/") ||
    /madrid-wedding-cover|madrid-group/i.test(url);
}

export function liveProfilesFromMembers(members) {
  return (Array.isArray(members) ? members : [])
    .filter((m) => m && m.id)
    .map((m, i) => {
      const label = String(m.displayName || "Traveler").trim() || "Traveler";
      const initials = label.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
      return {
        id: m.id,
        label,
        initials: initials || "?",
        people: 1,
        tag: m.role === "captain" ? "Captain" : "Member",
        roomType: "solo",
        color: MEMBER_COLORS[i % MEMBER_COLORS.length],
        avatar: m.avatarUrl || "",
      };
    });
}

/** Map between Explore UI ids and explore_items UUIDs. */
export function buildExploreIdMap(payload) {
  const toDb = new Map();
  const toUi = new Map();
  const link = (ui, db) => {
    if (!ui || !db) return;
    toDb.set(String(ui), db);
    toDb.set(db, db);
    if (!toUi.has(db)) toUi.set(db, String(ui));
  };
  for (const row of [...(payload?.flights || []), ...(payload?.stays || [])]) {
    link(row?.id, row?.exploreItemId);
  }
  for (const item of payload?.exploreItems || []) {
    if (item?.id && !toUi.has(item.id)) link(item.id, item.id);
  }
  return { toDb, toUi };
}

export function liveVotesToUi(votes, idMap) {
  const out = {};
  for (const [memberId, ballot] of Object.entries(votes || {})) {
    const next = {};
    for (const [dbId, entry] of Object.entries(ballot || {})) {
      next[idMap?.toUi.get(dbId) || dbId] = entry;
    }
    out[memberId] = next;
  }
  return out;
}

const NOTE_PREFIX = "tab1:";

export function encodeTabNote(row) {
  return NOTE_PREFIX + JSON.stringify({
    d: row.description || "Expense",
    c: row.category || "general",
    t: row.expenseDate || "",
    n: row.notes || "",
    m: row.splitMode || "equal",
    ...(row.shareWeights ? { w: row.shareWeights } : {}),
    ...(row.percents ? { p: row.percents } : {}),
  });
}

export function decodeTabNote(note) {
  const raw = String(note || "");
  if (raw.startsWith(NOTE_PREFIX)) {
    try {
      const parsed = JSON.parse(raw.slice(NOTE_PREFIX.length));
      return {
        description: String(parsed.d || "Expense"),
        category: String(parsed.c || "general"),
        expenseDate: String(parsed.t || ""),
        notes: String(parsed.n || ""),
        splitMode: parsed.m,
        shareWeights: parsed.w,
        percents: parsed.p,
      };
    } catch { /* fall through to plain text */ }
  }
  return { description: raw || "Expense", category: "general", expenseDate: "", notes: "" };
}

export function tabVoidKey(tripId, entryId) {
  return `tab:${tripId}:void:${entryId}`;
}

export function ledgerEntriesToTabExpenses(entries, tripId) {
  const list = Array.isArray(entries) ? entries : [];
  const voidPrefix = tabVoidKey(tripId, "");
  const voided = new Set(
    list
      .filter((e) => e?.entryType === "refund" && String(e.idempotencyKey || "").startsWith(voidPrefix))
      .map((e) => e.idempotencyKey.slice(voidPrefix.length)),
  );
  return list
    .filter((e) => e && e.entryType === "group_expense" && !voided.has(e.id))
    .map((e) => {
      const splits = Array.isArray(e.splitsJson) ? e.splitsJson : [];
      const exactMinors = {};
      for (const s of splits) {
        exactMinors[s.memberId] = (exactMinors[s.memberId] || 0) + Math.trunc(Number(s.amountCents) || 0);
      }
      const meta = decodeTabNote(e.note);
      const amountMinor = Math.abs(Math.trunc(Number(e.amountCents) || 0));
      const splitIds = Object.keys(exactMinors);
      let split = { splitMode: "exact", exactMinors };
      if (["equal", "shares", "percent"].includes(meta.splitMode)) {
        const candidate = {
          splitMode: meta.splitMode,
          ...(meta.splitMode === "shares" ? { shareWeights: meta.shareWeights || {} } : {}),
          ...(meta.splitMode === "percent" ? { percents: meta.percents || {} } : {}),
        };
        const shares = computeExpenseShares({ ...candidate, amountMinor, splitIds }, () => 1);
        // Ledger cents stay authoritative; reuse the original mode only when it reproduces them.
        if (shares.every((x) => x.amountMinor === exactMinors[x.id])) split = candidate;
      }
      return {
        id: e.id,
        description: meta.description,
        category: meta.category,
        amountMinor,
        nativeAmountMinor: amountMinor,
        currency: e.currency,
        entryCurrency: e.currency,
        payerId: e.payerMemberId,
        splitIds,
        ...split,
        splitMinors: { ...exactMinors },
        expenseDate: meta.expenseDate || String(e.createdAt || "").slice(0, 10),
        ...(meta.notes ? { notes: meta.notes } : {}),
        ledgerSplits: splits.map((s) => ({ memberId: s.memberId, amountCents: s.amountCents })),
      };
    })
    .reverse();
}

export function tabExpenseToLedgerBody(row, tripId, key) {
  const amountCents = Math.trunc(Number(row.amountMinor) || 0);
  const splits = (row.splitIds || []).map((memberId) => ({
    memberId,
    amountCents: Math.trunc(Number(row.splitMinors?.[memberId]) || 0),
  }));
  const sum = splits.reduce((s, x) => s + x.amountCents, 0);
  if (!(amountCents > 0) || sum !== amountCents) {
    throw new Error("Splits must add up to the expense total");
  }
  return {
    entryType: "group_expense",
    payerMemberId: row.payerId,
    currency: String(row.currency || "USD").toUpperCase(),
    amountCents,
    splits,
    note: encodeTabNote(row),
    idempotencyKey: `tab:${tripId}:${key}`,
  };
}

export function tabVoidLedgerBody(expense, tripId) {
  return {
    entryType: "refund",
    payerMemberId: expense.payerId,
    currency: expense.currency,
    amountCents: expense.amountMinor,
    splits: expense.ledgerSplits,
    note: `Removed: ${expense.description}`,
    idempotencyKey: tabVoidKey(tripId, expense.id),
  };
}

/**
 * Poll while the document is visible. Pausing or stopping aborts the in-flight request.
 */
export function createVisiblePoller({ intervalMs = 5000, run, doc = document, win = window }) {
  let timer = null;
  let controller = null;
  let stopped = false;

  const pause = () => {
    if (timer) clearInterval(timer);
    timer = null;
    controller?.abort();
    controller = null;
  };
  const tick = async () => {
    if (stopped || controller || doc.visibilityState !== "visible") return;
    const current = new AbortController();
    controller = current;
    try {
      await run(current.signal);
    } catch {
      /* transient failures retry on the next tick */
    } finally {
      if (controller === current) controller = null;
    }
  };
  const resume = () => {
    if (stopped || timer || doc.visibilityState !== "visible") return;
    timer = setInterval(tick, intervalMs);
  };
  const onVisibility = () => {
    if (doc.visibilityState === "visible") {
      resume();
      void tick();
    } else {
      pause();
    }
  };
  const onPageShow = (e) => {
    if (e?.persisted) onVisibility();
  };

  doc.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("pagehide", pause);
  win.addEventListener("pageshow", onPageShow);
  resume();

  return {
    stop() {
      stopped = true;
      pause();
      doc.removeEventListener("visibilitychange", onVisibility);
      win.removeEventListener("pagehide", pause);
      win.removeEventListener("pageshow", onPageShow);
    },
  };
}
