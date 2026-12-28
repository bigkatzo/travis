/**
 * Regional / leisure airports that rarely have direct commercial inventory.
 * When a destination resolves here and live offers are empty, search the hub(s).
 */

/** Destination IATA -> nearest major commercial hub IATA codes (ordered). */
export const FLIGHT_HUB_FALLBACKS: Readonly<Record<string, readonly string[]>> = {
  // Mexico Caribbean / Riviera Maya
  TQO: ["CUN"], // Tulum International -> Cancun
  CZM: ["CUN"], // Cozumel -> Cancun (ferry + short hop)
  // Mexico Pacific / other leisure
  PVR: ["GDL"], // Puerto Vallarta often thinner than Guadalajara for some origins
  SJD: ["TIJ"], // Los Cabos <-> Tijuana corridor when SJD is empty
  // US mountain / ski resorts
  ASE: ["DEN", "EGE"], // Aspen -> Denver, Eagle/Vail
  EGE: ["DEN"], // Eagle County / Vail -> Denver
  HDN: ["DEN"], // Hayden / Steamboat -> Denver
  MTJ: ["DEN"], // Montrose / Telluride -> Denver
  JAC: ["SLC"], // Jackson Hole -> Salt Lake City
  SUN: ["BOI"], // Sun Valley / Friedman -> Boise
  BZN: ["SLC"], // Bozeman / Big Sky -> Salt Lake City
  RDM: ["PDX"], // Redmond / Bend -> Portland
  // Alps / European mountain
  GVA: ["LYS", "ZRH"], // Geneva ski gateway -> Lyon / Zurich when thin
  TRN: ["MXP", "LIN"], // Turin / Alps -> Milan
  INN: ["MUC", "VIE"], // Innsbruck -> Munich / Vienna
  SZG: ["MUC", "VIE"], // Salzburg -> Munich / Vienna
  // Europe leisure / regional
  IBZ: ["BCN"], // Ibiza -> Barcelona
  PMI: ["BCN"], // Palma -> Barcelona
  FAO: ["LIS"], // Faro -> Lisbon
  SPU: ["ZAG"], // Split -> Zagreb
  SPL: ["ZAG"], // legacy alias still seen in older plans
  DBV: ["ZAG"], // Dubrovnik -> Zagreb
  // SE Asia / islands
  USM: ["HKT"], // Koh Samui -> Phuket
  UTH: ["BKK"], // Udon Thani -> Bangkok
};

/** Human labels for hub notes in search results. */
const HUB_LABELS: Readonly<Record<string, string>> = {
  CUN: "Cancun (CUN)",
  GDL: "Guadalajara (GDL)",
  TIJ: "Tijuana (TIJ)",
  DEN: "Denver (DEN)",
  EGE: "Eagle/Vail (EGE)",
  SLC: "Salt Lake City (SLC)",
  BOI: "Boise (BOI)",
  PDX: "Portland (PDX)",
  BCN: "Barcelona (BCN)",
  LIS: "Lisbon (LIS)",
  ZAG: "Zagreb (ZAG)",
  HKT: "Phuket (HKT)",
  BKK: "Bangkok (BKK)",
  LYS: "Lyon (LYS)",
  ZRH: "Zurich (ZRH)",
  MXP: "Milan Malpensa (MXP)",
  LIN: "Milan Linate (LIN)",
  MUC: "Munich (MUC)",
  VIE: "Vienna (VIE)",
};

function normalizeIata(iata: string | null | undefined): string | null {
  if (!iata) return null;
  const code = iata.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : null;
}

/** Resolve commercial hub IATA codes for a regional destination, if any. */
export function flightHubsFor(iata: string | null | undefined): string[] {
  const code = normalizeIata(iata);
  if (!code) return [];
  return [...(FLIGHT_HUB_FALLBACKS[code] ?? [])];
}

/** First hub only (legacy helper). */
export function flightHubFor(iata: string | null | undefined): string | null {
  return flightHubsFor(iata)[0] ?? null;
}

/** Friendly label for an IATA hub code. */
export function flightHubLabel(iata: string | null | undefined): string {
  const code = normalizeIata(iata);
  if (!code) return "";
  return HUB_LABELS[code] || code;
}

/**
 * Search destinations for a flight query: primary IATA first, then hub(s).
 * Dedupes so a hub is not searched twice when it is already the destination.
 */
export function flightSearchDestinations(
  iata: string | null | undefined,
): string[] {
  const primary = normalizeIata(iata);
  if (!primary) return [];
  const hubs = flightHubsFor(primary).filter((hub) => hub !== primary);
  const seen = new Set<string>([primary]);
  const out = [primary];
  for (const hub of hubs) {
    if (seen.has(hub)) continue;
    seen.add(hub);
    out.push(hub);
  }
  return out;
}

/** Concierge note when results came from a nearby hub instead of the primary airport. */
export function flightHubFallbackNote(
  primaryIata: string | null | undefined,
  usedIata: string | null | undefined,
): string | null {
  const primary = normalizeIata(primaryIata);
  const used = normalizeIata(usedIata);
  if (!primary || !used || primary === used) return null;
  const hubs = flightHubsFor(primary);
  if (!hubs.includes(used)) return null;
  return `Flying into ${flightHubLabel(used)} instead of ${primary}: more airline options, then ground transfer to the resort.`;
}
