/**
 * Wish-list ideas + locked anchor events for intake → trip create.
 * Anchors are untouchable; the planner builds around them.
 * Persona rules: docs/TRAVIS.md
 */

import type { ExploreItemInsert } from "@/lib/trips/explore-persist";
import {
  mergeAnchorEvents,
  mergeWishList,
  type AnchorEvent,
  type TripProfile,
  type WishListItem,
} from "@/lib/ai/trip-profile";

export { mergeAnchorEvents, mergeWishList };

export type ItinerarySeedSlot = {
  id: string;
  dayDate?: string;
  slotLabel: string;
  title: string;
  location?: string;
  time?: string;
  locked: boolean;
  kind: "anchor" | "wish";
  status?: WishListItem["status"];
  notes?: string;
};

function slugId(prefix: string, title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${prefix}:${base || "item"}`;
}

/**
 * Build day slots from trip window + locked anchors + active wish-list ideas.
 * Locked anchors always win their day/time; free suggestions must not overwrite them.
 */
export function scheduleAroundAnchors(input: {
  startDate?: string;
  endDate?: string;
  anchors?: AnchorEvent[];
  wishList?: WishListItem[];
}): ItinerarySeedSlot[] {
  const anchors = (input.anchors || []).filter((a) => a.locked);
  const wishes = (input.wishList || []).filter(
    (w) => w.status !== "dropped",
  );
  const slots: ItinerarySeedSlot[] = [];

  for (const anchor of anchors) {
    slots.push({
      id: anchor.id || slugId("anchor", anchor.title),
      dayDate: anchor.date,
      slotLabel: anchor.time || "Anchor",
      title: anchor.title,
      location: anchor.location,
      time: anchor.time,
      locked: true,
      kind: "anchor",
      notes: anchor.notes,
    });
  }

  const lockedDates = new Set(
    anchors.map((a) => a.date).filter((d): d is string => Boolean(d)),
  );

  for (const wish of wishes) {
    slots.push({
      id: wish.id || slugId("wish", wish.title),
      // Wish ideas sit on the trip agenda without stealing locked anchor days.
      dayDate: undefined,
      slotLabel: "Wish list",
      title: wish.title,
      locked: false,
      kind: "wish",
      status: wish.status,
      notes: wish.notes,
    });
  }

  // Stable order: dated anchors first (by date/time), then undated anchors, then wishes.
  slots.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "anchor" ? -1 : 1;
    if (a.locked !== b.locked) return a.locked ? -1 : 1;
    const da = a.dayDate || "";
    const db = b.dayDate || "";
    if (da !== db) return da.localeCompare(db);
    return (a.time || "").localeCompare(b.time || "");
  });

  void lockedDates;
  void input.startDate;
  void input.endDate;
  return slots;
}

/** True when a proposed free slot would collide with a locked anchor. */
export function conflictsWithLockedAnchor(
  proposal: { dayDate?: string; time?: string; title?: string },
  anchors: AnchorEvent[] = [],
): boolean {
  for (const anchor of anchors) {
    if (!anchor.locked) continue;
    if (anchor.date && proposal.dayDate && anchor.date === proposal.dayDate) {
      if (!anchor.time || !proposal.time) return true;
      if (anchor.time === proposal.time) return true;
    }
    if (
      proposal.title &&
      proposal.title.trim().toLowerCase() === anchor.title.trim().toLowerCase()
    ) {
      return true;
    }
  }
  return false;
}

/** Seed explore_items + itinerary metadata from profile wish list / anchors. */
export function itinerarySeedFromProfile(profile: TripProfile): {
  slots: ItinerarySeedSlot[];
  exploreItems: ExploreItemInsert[];
} {
  const slots = scheduleAroundAnchors({
    startDate: profile.dates.start,
    endDate: profile.dates.end,
    anchors: profile.anchorEvents,
    wishList: profile.wishList,
  });

  // Suggestions for celebrations the traveler openly shared; surprises stay private to the Captain.
  if (!profile.skippedCategories?.includes("activities") && !profile.groupProfile?.keyPeople.some((k) => k.surprise)) {
    for (const k of profile.groupProfile?.keyPeople || []) {
      const occasion = `${k.occasion || ""} ${k.role}`;
      const start = profile.dates.start;
      const end = profile.dates.end;
      if (!k.date || !start || !end || k.date < start || k.date > end) continue;
      let title = "";
      if (/birthday|cumplea/i.test(occasion)) title = "Birthday dinner";
      else if (/anniversary|aniversario/i.test(occasion)) title = "Anniversary dinner";
      else if (/bachelor/i.test(occasion)) title = /bachelorette/i.test(occasion) ? "Bachelorette night out" : "Bachelor night out";
      else if (/honeymoon/i.test(occasion)) title = "Honeymoon dinner";
      if (!title) continue;
      const words = /dinner/i.test(title) ? /birthday|anniversary|honeymoon|celebration dinner/i : /bachelor|night out/i;
      if (slots.some((s) => s.dayDate === k.date && words.test(s.title))) continue;
      slots.push({
        id: slugId("celebration", `${title} ${k.date}`),
        dayDate: k.date,
        slotLabel: "Evening",
        title,
        locked: false,
        kind: "wish",
        status: "open",
      });
    }
  }

  const exploreItems: ExploreItemInsert[] = slots.map((slot) => ({
    category: "activity",
    provider: "intake",
    externalId: slot.id,
    title: slot.title,
    priceMinor: null,
    currency: profile.budget?.currency || "USD",
    cancellationPolicy: null,
    location: slot.location
      ? { label: slot.location, dayDate: slot.dayDate || null }
      : slot.dayDate
        ? { dayDate: slot.dayDate }
        : null,
    metadata: {
      locked: slot.locked,
      kind: slot.kind,
      status: slot.status || null,
      itinerary: slot,
      ui: {
        id: slot.id,
        name: slot.title,
        locked: slot.locked,
        kind: slot.kind,
        dayDate: slot.dayDate || null,
        time: slot.time || null,
        location: slot.location || null,
        slotLabel: slot.slotLabel,
      },
    },
  }));

  return { slots, exploreItems };
}

/**
 * Local extract for wedding / fixed anchors and soft wish ideas from user text.
 */
export function extractAnchorsAndWishesFromText(
  text: string,
  prior: TripProfile,
): Partial<TripProfile> {
  const raw = text.trim();
  if (!raw) return {};
  const lower = raw.toLowerCase();
  const patch: Partial<TripProfile> = {};
  const anchors: AnchorEvent[] = [];
  const wishes: WishListItem[] = [];

  const pushAnchor = (title: string, extra?: Partial<AnchorEvent>) => {
    anchors.push({
      id: slugId("anchor", title),
      title,
      locked: true,
      ...extra,
    });
  };

  if (/\brehearsal(?: dinner)?\b/i.test(lower)) {
    const date =
      raw.match(
        /\brehearsal(?: dinner)?\b[^.]{0,40}?\b((?:20\d{2}-\d{2}-\d{2})|(?:fri(?:day)?|sat(?:urday)?|sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?))\b/i,
      )?.[1] || undefined;
    pushAnchor(
      /\brehearsal dinner\b/i.test(lower) ? "Wedding rehearsal dinner" : "Wedding rehearsal",
      {
        date: /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : undefined,
        time: undefined,
        notes: date && !/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined,
      },
    );
  }
  if (/\b(?:wedding )?ceremony\b/i.test(lower) || /\bthe wedding\b/i.test(lower)) {
    const iso = raw.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
    const loc =
      raw.match(
        /\b(?:at|@)\s+([A-ZÀ-Ü][\wÀ-ÿ'&.\-]*(?:\s+[A-ZÀ-Ü0-9][\wÀ-ÿ'&.\-]*){0,4})/,
      )?.[1];
    pushAnchor("Wedding ceremony", {
      date: iso,
      location: loc?.trim(),
    });
  }
  if (/\bwedding (?:reception|dinner|party)\b/i.test(lower)) {
    pushAnchor(
      /\breception\b/i.test(lower) ? "Wedding reception" : "Wedding dinner",
    );
  }

  // Soft wish ideas: "we want to do X", "I'd love to see X", "hoping to hit X"
  const wishPatterns = [
    /\b(?:we(?:'d| would)? |i(?:'d| would)? )?(?:want to|wanna|hoping to|would love to|love to|should)\s+(?:do|see|hit|visit|try)\s+([^,.!?]+)/gi,
    /\balready (?:thinking|planning)(?: about| of)?\s+([^,.!?]+)/gi,
    /\bon (?:the |our )?list[:\s]+([^,.!?]+)/gi,
  ];
  for (const re of wishPatterns) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(raw)) !== null) {
      const title = match[1]!.trim().replace(/\s+/g, " ");
      if (title.length < 3 || title.length > 80) continue;
      if (/everything|something|anything|stuff|things\b/i.test(title)) continue;
      wishes.push({
        id: slugId("wish", title),
        title,
        status: "open",
      });
    }
  }

  // Explicit drop / change language for prior wishes.
  if (/\b(?:scratch|drop|skip|never ?mind)\b/i.test(lower) && prior.wishList?.length) {
    for (const priorWish of prior.wishList) {
      if (new RegExp(priorWish.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(raw)) {
        wishes.push({ ...priorWish, status: "dropped" });
      }
    }
  }
  if (/\b(?:instead|actually|rather)\b/i.test(lower) && prior.wishList?.length) {
    // Mark overlapping prior wishes changed when user pivots.
    for (const priorWish of prior.wishList) {
      if (new RegExp(priorWish.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(raw)) {
        wishes.push({ ...priorWish, status: "changed" });
      }
    }
  }

  if (anchors.length) {
    patch.anchorEvents = anchors;
    patch.plannedSchedule = {
      hasPlans: true,
      notes:
        anchors.map((a) => a.title).join(", ") ||
        prior.plannedSchedule?.notes,
    };
  }
  if (wishes.length) patch.wishList = wishes;
  return patch;
}
