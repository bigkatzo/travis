import { nanoid } from "nanoid";
import type { OptionType, TripOption } from "./types";

export type GuideTarget = "activities" | "stays";

export type ScannedSpot = {
  name: string;
  area: string;
  tag: string;
  kind: "eat" | "drink" | "coffee" | "activity" | "stay";
  note?: string;
  photo?: string;
  guideBadge: string;
};

const IG_SPOTS: Omit<ScannedSpot, "guideBadge">[] = [
  { name: "Sala de Despiece", area: "Chamberí", tag: "Creative Spanish", kind: "eat", note: "Seasonal tasting from an IG food guide." },
  { name: "Mo de Movimiento", area: "Chamberí", tag: "Wood-fired", kind: "eat", note: "Wood-fired picks from the reel." },
  { name: "Jack’s Library", area: "Salesas", tag: "Speakeasy", kind: "drink", note: "Hidden bar callout from the guide." },
  { name: "Casa Dani", area: "Salamanca", tag: "Tortilla", kind: "eat", note: "Classic tortilla stop." },
];

const EATER_SPOTS: Omit<ScannedSpot, "guideBadge">[] = [
  { name: "DiverXO", area: "Casa de Campo", tag: "Fine dining", kind: "eat", note: "From Eater’s Madrid map." },
  { name: "Lakasa", area: "Chamberí", tag: "Spanish", kind: "eat", note: "Neighborhood favorite on the list." },
  { name: "Juana La Loca", area: "La Latina", tag: "Tapas", kind: "eat", note: "Tapas classic from the guide." },
  { name: "Café Comercial", area: "Bilbao", tag: "Cafe", kind: "coffee", note: "Historic cafe stop." },
];

const STAY_SPOTS: Omit<ScannedSpot, "guideBadge">[] = [
  { name: "Casa de la Bonita", area: "Malasaña", tag: "Boutique", kind: "stay", note: "Boutique stay from a guide list." },
  { name: "Only YOU Boutique", area: "Salesas", tag: "Hotel", kind: "stay", note: "Hotel callout from the stay guide." },
];

const GENERIC: Omit<ScannedSpot, "guideBadge">[] = [
  { name: "Barra Alta", area: "Chueca", tag: "Tapas", kind: "eat", note: "Pulled from your guide link." },
  { name: "HanSo Café", area: "Malasaña", tag: "Coffee", kind: "coffee", note: "Cafe stop from the scan." },
  { name: "Malasaña vintage loop", area: "Malasaña", tag: "Walk", kind: "activity", note: "Neighborhood picks from the scan." },
];

export function extractUrls(text: string): string[] {
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text || ""))) {
    out.push(m[0].replace(/[.,;:!?)]+$/, ""));
  }
  return out;
}

export function isGuideImportIntent(text: string): boolean {
  const q = String(text || "").trim();
  if (!q) return false;
  if (/add spots from a guide/i.test(q)) return true;
  const urls = extractUrls(q);
  if (urls.length) {
    return (
      /add|import|scan|guide|list|spots?|activit|stay|stays|food|to (the )?list/i.test(q) ||
      isGuideLikeUrl(urls[0])
    );
  }
  if (/^(scan|import)\b/i.test(q) && /guide|list|url|ig|instagram|blog|tiktok|maps/i.test(q)) {
    return true;
  }
  if (/\b(scan|import)\b.{0,40}\b(guide|ig|instagram|blog|tiktok|maps)\b/i.test(q)) return true;
  if (/\badd (these|this|them|it)\b.{0,30}\b(list|activit|stay|food|guide)/i.test(q)) return true;
  return false;
}

function isGuideLikeUrl(url: string): boolean {
  const u = String(url || "").toLowerCase();
  return /instagram\.com|instagr\.am|tiktok\.com|eater\.com|maps\.app\.goo\.gl|google\.[^/]+\/maps|tripadvisor\.com|timeout\.com|blog/.test(
    u,
  );
}

export function detectGuideTarget(text: string): GuideTarget {
  const q = String(text || "").toLowerCase();
  if (/\bstays?\b|\bhotel\b|\bairbnb\b|\baparthotel\b/.test(q) && !/\bactivit/.test(q)) {
    return "stays";
  }
  return "activities";
}

export function suggestBadgeFromSource(url: string, text: string): string {
  const u = String(url || "").toLowerCase();
  const raw = String(text || "");
  if (/instagram\.com|instagr\.am/.test(u)) {
    const handle =
      u.match(/instagram\.com\/(?:p\/|reel\/|tv\/)?@?([a-z0-9._]+)/i) ||
      u.match(/instagram\.com\/([a-z0-9._]+)/i);
    const h = handle?.[1] && !/^(p|reel|tv|stories)$/i.test(handle[1]) ? handle[1] : null;
    if (h) return `IG · @${h}`;
    const fromText = raw.match(/@([a-z0-9._]{2,30})/i);
    if (fromText) return `IG · @${fromText[1]}`;
    return "IG guide";
  }
  if (/tiktok\.com/.test(u)) {
    const h = u.match(/tiktok\.com\/@([^/?#]+)/i);
    return h ? `TikTok · @${h[1]}` : "TikTok guide";
  }
  if (/eater\.com|timeout\.com|tripadvisor/.test(u) || /\bblog\b/i.test(u)) {
    if (/eater/.test(u)) return "Blog · Eater";
    return "Blog guide";
  }
  if (/maps\.app\.goo\.gl|google\.[^/]+\/maps/.test(u)) return "Maps list";
  return "From guide";
}

export function scanGuideInput(
  text: string,
  opts: { target?: GuideTarget } = {},
): { badge: string; target: GuideTarget; sourceUrl: string; spots: ScannedSpot[]; needsInput: boolean } {
  const target = opts.target || detectGuideTarget(text);
  const urls = extractUrls(text);
  const url = urls[0] || "";
  const badge = suggestBadgeFromSource(url, text);
  const u = url.toLowerCase();

  let base: Omit<ScannedSpot, "guideBadge">[] = [];
  if (target === "stays") base = STAY_SPOTS;
  else if (/instagram|madridfoodies|instagr\.am/.test(u) || /madridfoodies/i.test(text)) {
    base = IG_SPOTS;
  } else if (/eater\.com|eater madrid/i.test(u + text)) base = EATER_SPOTS;
  else if (url) base = GENERIC;
  else {
    return { badge, target, sourceUrl: url, spots: [], needsInput: true };
  }

  const finalBadge =
    /instagram|madridfoodies/i.test(u + text) && !badge.startsWith("IG")
      ? "IG · @madridfoodies"
      : /eater/i.test(u + text) && !badge.includes("Eater")
        ? "Blog · Eater"
        : badge;

  return {
    badge: finalBadge,
    target,
    sourceUrl: url,
    needsInput: false,
    spots: base.map((s) => ({
      ...s,
      kind: target === "stays" ? "stay" : s.kind,
      guideBadge: finalBadge,
    })),
  };
}

export function spotsToTripOptions(
  tripId: string,
  spots: ScannedSpot[],
  target: GuideTarget,
): TripOption[] {
  return spots.map((s) => {
    const type: OptionType =
      target === "stays" || s.kind === "stay"
        ? "stay"
        : s.kind === "activity"
          ? "activity"
          : "restaurant";
    return {
      id: `opt_guide_${nanoid(8)}`,
      tripId,
      type,
      title: s.name,
      subtitle: [s.area, s.tag].filter(Boolean).join(" · "),
      imageUrl: s.photo,
      addedBy: "travis-guide",
      dataJson: {
        fromGuide: true,
        guideBadge: s.guideBadge,
        note: s.note || "",
        area: s.area,
        tag: s.tag,
      },
      fetchedAt: new Date().toISOString(),
    };
  });
}

export function guideBadgeFromOption(opt: TripOption | undefined): string {
  if (!opt?.dataJson) return "";
  const badge = opt.dataJson.guideBadge;
  if (typeof badge === "string" && badge) return badge;
  if (opt.dataJson.fromGuide) return "From guide";
  return "";
}
