/**
 * Local IATA aliases for ski / mountain destinations and common hubs.
 * Used when Duffel /places/suggestions is empty, slow, or misconfigured so
 * plan-from-chat can still resolve Aspen (ASE) and Mexico City (MEX).
 */

export type LocalIataPlace = {
  name: string;
  iataCode: string;
  type: "city" | "airport";
  airportCodes: string[];
  iataCountryCode: string;
};

type AliasRow = {
  match: RegExp;
  place: LocalIataPlace;
};

const ASPEN: LocalIataPlace = {
  name: "Aspen",
  iataCode: "ASE",
  type: "airport",
  airportCodes: ["ASE"],
  iataCountryCode: "US",
};

const MEXICO_CITY: LocalIataPlace = {
  name: "Mexico City",
  iataCode: "MEX",
  type: "city",
  airportCodes: ["MEX"],
  iataCountryCode: "MX",
};

const ALIASES: AliasRow[] = [
  { match: /^aspen(?:[,\s]+co(?:lorado)?)?$/i, place: ASPEN },
  { match: /^ase$/i, place: ASPEN },
  {
    match: /^mexico\s*city(?:[,\s]+mexico)?$/i,
    place: MEXICO_CITY,
  },
  { match: /^(mex|cdmx|cmx)$/i, place: MEXICO_CITY },
];

/** Normalize a free-text place query for alias matching. */
export function normalizePlaceQuery(query: string): string {
  return query
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.]/g, "");
}

/** Resolve a known leisure / hub place to IATA without calling Duffel. */
export function lookupLocalIataPlace(query: string): LocalIataPlace | null {
  const normalized = normalizePlaceQuery(query);
  if (!normalized) return null;
  for (const row of ALIASES) {
    if (row.match.test(normalized)) return row.place;
  }
  return null;
}
