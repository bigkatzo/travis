/**
 * Travis Guide Import: client-side scan/parse for IG, blogs, Maps lists, and pasted text.
 * Used by the Travis chat drawer in /plan (no separate import modal).
 */

export const GUIDE_IMPORT_KEY = "travis_guide_imports_v1";

function guideImportStorageKey() {
  const id = (typeof window !== "undefined" && window.__TRAVIS_ACTIVE_TRIP_ID) ||
    (typeof location !== "undefined" && new URLSearchParams(location.search).get("trip")) ||
    "rafa-maia-madrid-2027";
  const aliases = ["rafa-maia-madrid-2027", "trip_demo_madrid", "madrid-2027", "mad-9k4x7p2q", "madr27"];
  const tid = aliases.includes(String(id)) || aliases.includes(String(id).toLowerCase())
    ? "rafa-maia-madrid-2027"
    : String(id);
  return "travis_trip_" + tid + "_guide_imports_v1";
}

const DEMO_PHOTOS = {
  dining: "/plan/activities/1555396273-367ea4eb4db5.jpg",
  plated: "/plan/activities/1414235077428-338989a2e8.jpg",
  pizza: "/plan/activities/1565299624946-b28f40a0ae.jpg",
  steak: "/plan/activities/1544025162-d76694265947.jpg",
  seafood: "/plan/activities/1559847844-5315695dadae.jpg",
  sushi: "/plan/activities/1579871494447-9811cf80d6.jpg",
  coffee: "/plan/activities/1495474472287-4d71bcdd20.jpg",
  cocktail: "/plan/activities/1514933651103-005eec06c0.jpg",
  museum: "/plan/activities/1578662996442-48f60103fc.jpg",
  park: "/plan/activities/1441974231531-c6227db76b.jpg",
  sunset: "/plan/activities/1506905925346-21bda4d32d.jpg",
  malasana: "/plan/activities/Tejiendo_Malasaa_2014_14223976313.jpg",
  retiro: "/plan/activities/MADRID_051116_MXALX_041.jpg",
  centro: "/plan/activities/Madrid_-_Sky_Bar_360_Hotel_Riu_Plaza_Esp.jpg",
  stay: "/plan/stays/hotel-centro.jpg",
  stay2: "/plan/stays/casa-granada.jpg",
};

const IG_MADRIDFOODIES = [
  { name: "Sala de Despiece", area: "Chamberí", tag: "Creative Spanish", kind: "eat", photo: DEMO_PHOTOS.steak, note: "Seasonal tasting from an IG food guide." },
  { name: "Mo de Movimiento", area: "Chamberí", tag: "Wood-fired", kind: "eat", photo: DEMO_PHOTOS.pizza, note: "Wood-fired picks from the reel." },
  { name: "Jack’s Library", area: "Salesas", tag: "Speakeasy", kind: "drink", photo: DEMO_PHOTOS.cocktail, note: "Hidden bar callout from the guide." },
  { name: "Casa Dani", area: "Salamanca", tag: "Tortilla", kind: "eat", photo: DEMO_PHOTOS.plated, note: "Classic tortilla stop." },
];

const EATER_MADRID = [
  { name: "DiverXO", area: "Casa de Campo", tag: "Fine dining", kind: "eat", photo: DEMO_PHOTOS.dining, note: "From Eater’s Madrid map." },
  { name: "Lakasa", area: "Chamberí", tag: "Spanish", kind: "eat", photo: DEMO_PHOTOS.plated, note: "Neighborhood favorite on the list." },
  { name: "Sala de Despiece", area: "Chamberí", tag: "Creative Spanish", kind: "eat", photo: DEMO_PHOTOS.steak, note: "Mapped in the Eater 38." },
  { name: "Juana La Loca", area: "La Latina", tag: "Tapas", kind: "eat", photo: DEMO_PHOTOS.plated, note: "Tapas classic from the guide." },
  { name: "Café Comercial", area: "Bilbao", tag: "Cafe", kind: "coffee", photo: DEMO_PHOTOS.coffee, note: "Historic cafe stop." },
];

const MAPS_LIST = [
  { name: "El Retiro Park", area: "Retiro", tag: "Park", kind: "activity", section: "outdoors", photo: DEMO_PHOTOS.park, note: "Pinned on a Maps list." },
  { name: "Temple of Debod", area: "Parque del Oeste", tag: "Sunset", kind: "activity", section: "outdoors", photo: DEMO_PHOTOS.sunset, note: "Sunset pin from the list." },
  { name: "Museo del Prado", area: "Retiro", tag: "Museum", kind: "activity", section: "culture", photo: DEMO_PHOTOS.museum, note: "Culture pin." },
];

const STAY_GUIDE = [
  { name: "Casa de la Bonita", area: "Malasaña", tag: "Boutique", kind: "stay", photo: DEMO_PHOTOS.malasana, note: "Boutique stay from a guide list.", hood: "Malasaña", category: "boutique", categoryLabel: "Boutique", nightlyTotalUsd: 420, sevenNightUsd: 2940, setup: "Design rooms · walkable Centro", vinuelas: "~30 min Uber", rating: "9.1/10", reviews: "214", confirmed: false, statusLabel: "Guide pick" },
  { name: "Only YOU Boutique", area: "Salesas", tag: "Hotel", kind: "stay", photo: DEMO_PHOTOS.centro, note: "Hotel callout from the stay guide.", hood: "Salesas", category: "hotel", categoryLabel: "Hotel", nightlyTotalUsd: 510, sevenNightUsd: 3570, setup: "Boutique hotel · plaza views", vinuelas: "~28 min Uber", rating: "9.0/10", reviews: "1,102", confirmed: false, statusLabel: "Guide pick" },
  { name: "Líbere vibes · guide pick", area: "Chamberí", tag: "Aparthotel", kind: "stay", photo: DEMO_PHOTOS.stay2, note: "Apartment-style stay from the guide.", hood: "Chamberí", category: "aparthotel", categoryLabel: "Aparthotel", nightlyTotalUsd: 480, sevenNightUsd: 3360, setup: "Kitchenettes · group-friendly", vinuelas: "~25 min Uber", rating: "8.9/10", reviews: "640", confirmed: false, statusLabel: "Guide pick" },
];

const GENERIC_FOOD = [
  { name: "Barra Alta", area: "Chueca", tag: "Tapas", kind: "eat", photo: DEMO_PHOTOS.plated, note: "Pulled from your guide link." },
  { name: "HanSo Café", area: "Malasaña", tag: "Coffee", kind: "coffee", photo: DEMO_PHOTOS.coffee, note: "Cafe stop from the scan." },
  { name: "Fucus Bar", area: "Salesas", tag: "Cocktails", kind: "drink", photo: DEMO_PHOTOS.cocktail, note: "Nightcap from the guide." },
];

const GENERIC_ACT = [
  { name: "Gran Vía stroll", area: "Centro", tag: "Walk", kind: "activity", section: "entertainment", photo: DEMO_PHOTOS.centro, note: "Route pulled from the guide." },
  { name: "Malasaña vintage loop", area: "Malasaña", tag: "Neighborhood", kind: "activity", section: "entertainment", photo: DEMO_PHOTOS.malasana, note: "Neighborhood picks from the scan." },
];

export function emptyGuideImports() {
  return { version: 1, food: [], activities: [], stays: [] };
}

export function loadGuideImports() {
  try {
    const key = guideImportStorageKey();
    let text = localStorage.getItem(key);
    if (text == null && key === "travis_trip_rafa-maia-madrid-2027_guide_imports_v1") {
      text = localStorage.getItem(GUIDE_IMPORT_KEY);
    }
    const raw = JSON.parse(text || "null");
    if (!raw || typeof raw !== "object") return emptyGuideImports();
    return {
      version: 1,
      food: Array.isArray(raw.food) ? raw.food.filter(validSpot).slice(0, 80) : [],
      activities: Array.isArray(raw.activities) ? raw.activities.filter(validSpot).slice(0, 80) : [],
      stays: Array.isArray(raw.stays) ? raw.stays.filter(validStay).slice(0, 40) : [],
    };
  } catch {
    return emptyGuideImports();
  }
}

export function saveGuideImports(store) {
  try {
    localStorage.setItem(
      guideImportStorageKey(),
      JSON.stringify({
        version: 1,
        food: (store.food || []).filter(validSpot).slice(0, 80),
        activities: (store.activities || []).filter(validSpot).slice(0, 80),
        stays: (store.stays || []).filter(validStay).slice(0, 40),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function validSpot(s) {
  return s && typeof s === "object" && s.id && s.name;
}

function validStay(s) {
  return s && typeof s === "object" && s.id && s.name;
}

/** True when message looks like a guide import request. */
export function isGuideImportIntent(text) {
  const q = String(text || "").trim();
  if (!q) return false;
  if (/add spots from a guide/i.test(q)) return true;
  if (extractUrls(q).length) {
    return /add|import|scan|guide|list|spots?|activit|stay|stays|food|to (the )?list/i.test(q)
      || isGuideLikeUrl(extractUrls(q)[0]);
  }
  if (/^(scan|import)\b/i.test(q) && /guide|list|url|ig|instagram|blog|tiktok|maps/i.test(q)) return true;
  if (/\b(scan|import)\b.{0,40}\b(guide|ig|instagram|blog|tiktok|maps)\b/i.test(q)) return true;
  if (/\badd (these|this|them|it)\b.{0,30}\b(list|activit|stay|food|guide)/i.test(q)) return true;
  // Pasted multi-line place list with import-ish framing
  if (looksLikePlaceList(q) && /add|import|scan|guide|list/i.test(q)) return true;
  return false;
}

export function detectGuideTarget(text) {
  const q = String(text || "").toLowerCase();
  if (/\bstays?\b|\bhotel\b|\bairbnb\b|\baparthotel\b/.test(q) && !/\bactivit/.test(q)) return "stays";
  if (/\bfood\b|\beat\b|\brestaurant|\bdinner|\blunch|\btapas/.test(q)) return "activities";
  return "activities";
}

export function extractUrls(text) {
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  const out = [];
  let m;
  while ((m = re.exec(String(text || "")))) {
    out.push(m[0].replace(/[.,;:!?)]+$/, ""));
  }
  return out;
}

function isGuideLikeUrl(url) {
  const u = String(url || "").toLowerCase();
  return /instagram\.com|instagr\.am|tiktok\.com|eater\.com|maps\.app\.goo\.gl|google\.[^/]+\/maps|tripadvisor\.com|timeout\.com|lonelyplanet|blog/.test(u);
}

function looksLikePlaceList(text) {
  const lines = String(text || "")
    .split(/\n|•|·|(?:\d+[.)]\s+)/)
    .map(s => s.trim())
    .filter(Boolean);
  if (lines.length < 2) return false;
  const placeish = lines.filter(l => /^[\p{L}][^:]{2,60}$/u.test(l.replace(/^[-*]\s*/, ""))).length;
  return placeish >= 2;
}

export function suggestBadgeFromSource(url, text) {
  const u = String(url || "").toLowerCase();
  const raw = String(text || "");
  if (/instagram\.com|instagr\.am/.test(u)) {
    const handle = u.match(/instagram\.com\/(?:p\/|reel\/|tv\/)?@?([a-z0-9._]+)/i)
      || u.match(/instagram\.com\/([a-z0-9._]+)/i);
    const h = handle && handle[1] && !/^(p|reel|tv|stories)$/i.test(handle[1]) ? handle[1] : null;
    if (h) return `IG · @${h}`;
    const fromText = raw.match(/@([a-z0-9._]{2,30})/i);
    if (fromText) return `IG · @${fromText[1]}`;
    return "IG guide";
  }
  if (/tiktok\.com/.test(u)) {
    const h = u.match(/tiktok\.com\/@([^/?#]+)/i);
    return h ? `TikTok · @${h[1]}` : "TikTok guide";
  }
  if (/eater\.com|timeout\.com|lonelyplanet|tripadvisor/.test(u) || /\bblog\b/i.test(u)) {
    if (/eater/.test(u)) return "Blog · Eater";
    if (/timeout/.test(u)) return "Blog · Time Out";
    return "Blog guide";
  }
  if (/maps\.app\.goo\.gl|google\.[^/]+\/maps/.test(u)) return "Maps list";
  if (!url && /@([a-z0-9._]+)/i.test(raw)) {
    return `IG · @${raw.match(/@([a-z0-9._]+)/i)[1]}`;
  }
  const who = raw.match(/\badded by\s+([A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*)?)/i);
  if (who) return `Added by ${who[1]}`;
  return "From guide";
}

function cloneSpots(list, badge, sourceUrl) {
  return list.map((s, i) => ({
    ...s,
    id: null, // filled by caller
    guideBadge: badge,
    fromGuide: true,
    guideSourceUrl: sourceUrl || "",
    _seed: i,
  }));
}

function parsePastedList(text) {
  const cleaned = String(text || "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\b(scan|import|add|these|this|to|the|list|activities|activity|stays|stay|food|guide|url|please|and)\b/gi, " ")
    .trim();
  const parts = cleaned
    .split(/\n+|•|\u2022|(?:\d+[.)]\s+)|(?:\s*[;|]\s*)/)
    .map(s => s.replace(/^[-*·]\s*/, "").trim())
    .filter(s => s.length >= 2 && s.length < 80 && /[\p{L}]/u.test(s));
  const uniq = [];
  const seen = new Set();
  for (const p of parts) {
    const name = p.replace(/\s*[·\-–—]\s*.+$/, "").replace(/\s*\([^)]+\)\s*$/, "").trim();
    const areaMatch = p.match(/\(([^)]+)\)/) || p.match(/[·\-–—]\s*(.+)$/);
    const area = areaMatch ? areaMatch[1].trim() : "Madrid";
    const key = name.toLowerCase();
    if (!name || seen.has(key) || /^(https?|www\.)/i.test(name)) continue;
    seen.add(key);
    uniq.push({
      name,
      area,
      tag: "Guide pick",
      kind: "eat",
      photo: DEMO_PHOTOS.dining,
      note: "Imported from your pasted list.",
    });
    if (uniq.length >= 8) break;
  }
  return uniq;
}

/**
 * Scan pasted URL/text and return structured spots + suggested badge.
 * Offline-friendly: known demo URLs map to curated Madrid spots; other URLs get smart stubs;
 * pasted lists are parsed client-side.
 */
export function scanGuideInput(text, opts = {}) {
  const target = opts.target || detectGuideTarget(text);
  const urls = extractUrls(text);
  const url = urls[0] || "";
  const badge = suggestBadgeFromSource(url, text);
  const u = url.toLowerCase();

  let spots = [];
  if (target === "stays") {
    spots = cloneSpots(STAY_GUIDE, badge, url);
  } else if (/instagram|madridfoodies|instagr\.am/.test(u) || /madridfoodies/i.test(text)) {
    spots = cloneSpots(IG_MADRIDFOODIES, badge.startsWith("IG") ? badge : "IG · @madridfoodies", url);
  } else if (/eater\.com|eater madrid/i.test(u + text)) {
    spots = cloneSpots(EATER_MADRID, badge.includes("Eater") ? badge : "Blog · Eater", url);
  } else if (/maps\.app\.goo\.gl|google\.[^/]+\/maps|maps list/i.test(u + text)) {
    spots = cloneSpots(MAPS_LIST, badge || "Maps list", url);
  } else if (looksLikePlaceList(text) || parsePastedList(text).length >= 2) {
    const parsed = parsePastedList(text);
    spots = cloneSpots(parsed.length ? parsed : GENERIC_FOOD, badge, url);
  } else if (url) {
    spots = cloneSpots(
      /stay|hotel|airbnb/i.test(text) ? STAY_GUIDE.slice(0, 2).map(s => ({ ...s, kind: "stay" })) : GENERIC_FOOD,
      badge,
      url,
    );
    if (target === "activities" && /activit|museum|park|do/i.test(text)) {
      spots = cloneSpots(GENERIC_ACT, badge, url);
    }
  } else {
    // Prompt-only: return empty so chat can ask for a URL
    return { badge, target, sourceUrl: "", spots: [], needsInput: true };
  }

  if (target === "stays") {
    spots = spots.map(s => ({ ...s, kind: "stay" }));
  }

  return { badge, target, sourceUrl: url, spots, needsInput: false };
}

/** Badge label for Explore cards: imported badge, curator-derived, or generic From guide. */
export function guideBadgeForItem(item) {
  if (!item) return "";
  if (item.guideBadge) return item.guideBadge;
  if (item.fromGuide) return "From guide";
  const curators = item.curators || [];
  for (const c of curators) {
    const blob = `${c.name || ""} ${c.label || ""} ${c.url || ""}`.toLowerCase();
    if (/instagram|ig\b/.test(blob)) return "IG guide";
    if (/eater|timeout|blog|tripadvisor/.test(blob) || /eater\.com|timeout\.com/.test(c.url || "")) {
      if (/eater/.test(blob) || /eater\.com/.test(c.url || "")) return "Blog · Eater";
      return "Blog guide";
    }
  }
  if (item.couple) return "From guide";
  return "";
}

export function isGuideSourced(item) {
  if (!item) return false;
  return !!(item.fromGuide || item.guideBadge || item.couple);
}
