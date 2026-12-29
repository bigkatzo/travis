/**
 * Best-effort departure-city hint from the request (Vercel geo / locale).
 * Used as a one-tap confirm chip — never invents a hard origin.
 */

export type OriginHint = {
  city: string;
  countryCode?: string;
  source: "vercel_geo" | "accept_language";
};

const CITY_HEADER_KEYS = [
  "x-vercel-ip-city",
  "x-vercel-ip-city-name",
  "cf-ipcity",
] as const;

const COUNTRY_HEADER_KEYS = [
  "x-vercel-ip-country",
  "cf-ipcountry",
] as const;

/** Decode percent-encoded header values (Vercel city names). */
function decodeHeader(value: string | null): string {
  if (!value) return "";
  try {
    return decodeURIComponent(value.trim());
  } catch {
    return value.trim();
  }
}

function titleCaseCity(raw: string): string {
  return raw
    .replace(/\+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Pull a suggested flying-from city from request headers.
 * Prefers Vercel geo city; falls back to a coarse Accept-Language region only
 * when a well-known city mapping exists (never a country name alone).
 */
export function originHintFromHeaders(
  headers: Headers | { get(name: string): string | null },
): OriginHint | null {
  let city = "";
  for (const key of CITY_HEADER_KEYS) {
    const raw = decodeHeader(headers.get(key));
    if (raw && raw !== "null" && raw.length >= 2) {
      city = titleCaseCity(raw);
      break;
    }
  }

  let countryCode = "";
  for (const key of COUNTRY_HEADER_KEYS) {
    const raw = decodeHeader(headers.get(key)).toUpperCase();
    if (/^[A-Z]{2}$/.test(raw)) {
      countryCode = raw;
      break;
    }
  }

  if (city) {
    return {
      city,
      ...(countryCode ? { countryCode } : {}),
      source: "vercel_geo",
    };
  }

  const accept = headers.get("accept-language") || "";
  const region = accept.match(/^[a-z]{2}[-_]([A-Z]{2})/i)?.[1]?.toUpperCase();
  const localeCity = region ? LOCALE_REGION_CITY[region] : null;
  if (localeCity) {
    return {
      city: localeCity,
      countryCode: region,
      source: "accept_language",
    };
  }
  return null;
}

/** Coarse region → primary city for one-tap confirm (not a geo IP substitute). */
const LOCALE_REGION_CITY: Record<string, string> = {
  US: "New York",
  GB: "London",
  IL: "Tel Aviv",
  MX: "Mexico City",
  BR: "São Paulo",
  AR: "Buenos Aires",
  ES: "Madrid",
  FR: "Paris",
  DE: "Berlin",
  PT: "Lisbon",
  CA: "Toronto",
  AU: "Sydney",
  JP: "Tokyo",
  AE: "Dubai",
};

/** Chip label travelers can tap to confirm the hint. */
export function originHintChip(hint: OriginHint | null | undefined): string | null {
  if (!hint?.city) return null;
  return `Flying from ${hint.city}`;
}
