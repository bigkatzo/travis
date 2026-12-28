/**
 * Regional / leisure airports that rarely have direct commercial inventory.
 * When a destination resolves here and live offers are empty, search the hub.
 */

/** Destination IATA -> nearest major commercial hub IATA. */
export const FLIGHT_HUB_FALLBACKS: Readonly<Record<string, string>> = {
  // Mexico Caribbean / Riviera Maya
  TQO: "CUN", // Tulum International -> Cancun
  CZM: "CUN", // Cozumel -> Cancun (ferry + short hop)
  // Mexico Pacific / other leisure
  PVR: "GDL", // Puerto Vallarta often thinner than Guadalajara for some origins
  SJD: "TIJ", // Los Cabos <-> Tijuana corridor when SJD is empty
  // Europe leisure / regional
  IBZ: "BCN", // Ibiza -> Barcelona
  PMI: "BCN", // Palma -> Barcelona
  FAO: "LIS", // Faro -> Lisbon
  SPL: "ZAG", // Split -> Zagreb
  DBV: "ZAG", // Dubrovnik -> Zagreb
  // SE Asia / islands
  USM: "HKT", // Koh Samui -> Phuket
  UTH: "BKK", // Udon Thani -> Bangkok
};

/** Resolve the commercial hub for a regional destination IATA, if any. */
export function flightHubFor(iata: string | null | undefined): string | null {
  if (!iata) return null;
  const code = iata.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  return FLIGHT_HUB_FALLBACKS[code] ?? null;
}

/**
 * Search destinations for a flight query: primary IATA first, then hub.
 * Dedupes so CUN is not searched twice when it is already the destination.
 */
export function flightSearchDestinations(
  iata: string | null | undefined,
): string[] {
  if (!iata) return [];
  const primary = iata.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(primary)) return [];
  const hub = flightHubFor(primary);
  if (hub && hub !== primary) return [primary, hub];
  return [primary];
}
