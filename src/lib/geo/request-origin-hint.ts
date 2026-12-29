/**
 * Best-effort departure-city hint from the request (Vercel geo / locale).
 * Used as a one-tap confirm chip — never invents a hard origin.
 */

export type OriginHint = {
  city: string;
  countryCode?: string;
  source: "vercel_geo" | "accept_language" | "timezone";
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

/** Coarse IANA timezone -> departure city + country fallback (e.g. localhost without Vercel geo headers). */
const TIMEZONE_ORIGIN_HINT: Record<string, { city: string; countryCode: string }> = {
  "America/Mexico_City": { city: "Mexico City", countryCode: "MX" },
  "America/Monterrey": { city: "Monterrey", countryCode: "MX" },
  "America/Cancun": { city: "Cancun", countryCode: "MX" },
  "America/Tijuana": { city: "Tijuana", countryCode: "MX" },
  "America/Merida": { city: "Merida", countryCode: "MX" },
  "America/New_York": { city: "New York", countryCode: "US" },
  "America/Los_Angeles": { city: "Los Angeles", countryCode: "US" },
  "America/Chicago": { city: "Chicago", countryCode: "US" },
  "America/Denver": { city: "Denver", countryCode: "US" },
  "America/Toronto": { city: "Toronto", countryCode: "CA" },
  "America/Vancouver": { city: "Vancouver", countryCode: "CA" },
  "America/Sao_Paulo": { city: "São Paulo", countryCode: "BR" },
  "America/Argentina/Buenos_Aires": { city: "Buenos Aires", countryCode: "AR" },
  "America/Bogota": { city: "Bogotá", countryCode: "CO" },
  "Europe/London": { city: "London", countryCode: "GB" },
  "Europe/Madrid": { city: "Madrid", countryCode: "ES" },
  "Europe/Paris": { city: "Paris", countryCode: "FR" },
  "Europe/Berlin": { city: "Berlin", countryCode: "DE" },
  "Europe/Lisbon": { city: "Lisbon", countryCode: "PT" },
  "Europe/Rome": { city: "Rome", countryCode: "IT" },
  "Europe/Amsterdam": { city: "Amsterdam", countryCode: "NL" },
  "Asia/Jerusalem": { city: "Tel Aviv", countryCode: "IL" },
  "Asia/Tel_Aviv": { city: "Tel Aviv", countryCode: "IL" },
  "Asia/Tokyo": { city: "Tokyo", countryCode: "JP" },
  "Asia/Dubai": { city: "Dubai", countryCode: "AE" },
  "Australia/Sydney": { city: "Sydney", countryCode: "AU" },
};

export function originHintFromTimezone(timeZone?: string | null): OriginHint | null {
  const tz = String(timeZone || "").trim();
  if (!tz) return null;
  const hit = TIMEZONE_ORIGIN_HINT[tz];
  if (hit) {
    return { city: hit.city, countryCode: hit.countryCode, source: "timezone" };
  }
  if (tz.startsWith("America/Mexico")) {
    return { city: "Mexico City", countryCode: "MX", source: "timezone" };
  }
  return null;
}
