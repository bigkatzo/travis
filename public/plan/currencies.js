/**
 * Travis travel currencies — catalog, smart defaults, locale/timezone → local FX.
 * Used by /plan/app.js. Rates are filled from /api/prices (Frankfurter + fallbacks).
 */

/** Header + settings quick picker never holds more than three currencies. */
export const MAX_CURRENCY_OPTIONS = 3;
export const MAX_PICKER_CURRENCIES = MAX_CURRENCY_OPTIONS;

export const CURRENCY_CATALOG = {
  USD: { symbol: "$", name: "US Dollar", rate: 1 },
  EUR: { symbol: "€", name: "Euro", rate: 0.935 },
  ILS: { symbol: "₪", name: "Israeli Shekel", rate: 3.3 },
  MXN: { symbol: "MX$", name: "Mexican Peso", rate: 19.9 },
  GBP: { symbol: "£", name: "British Pound", rate: 0.783 },
  CAD: { symbol: "C$", name: "Canadian Dollar", rate: 1.436 },
  JPY: { symbol: "¥", name: "Japanese Yen", rate: 162 },
  CHF: { symbol: "CHF", name: "Swiss Franc", rate: 0.865 },
  AUD: { symbol: "A$", name: "Australian Dollar", rate: 1.535 },
  BRL: { symbol: "R$", name: "Brazilian Real", rate: 5.65 },
  COP: { symbol: "COL$", name: "Colombian Peso", rate: 4100 },
  ARS: { symbol: "AR$", name: "Argentine Peso", rate: 1450 },
  AED: { symbol: "AED", name: "UAE Dirham", rate: 3.673 },
  THB: { symbol: "฿", name: "Thai Baht", rate: 33.9 },
  KRW: { symbol: "₩", name: "South Korean Won", rate: 1335 },
  INR: { symbol: "₹", name: "Indian Rupee", rate: 92.9 },
  TRY: { symbol: "₺", name: "Turkish Lira", rate: 51.6 },
  PLN: { symbol: "zł", name: "Polish Złoty", rate: 4.14 },
  SEK: { symbol: "kr", name: "Swedish Krona", rate: 10.5 },
  NOK: { symbol: "kr", name: "Norwegian Krone", rate: 9.97 },
  DKK: { symbol: "kr", name: "Danish Krone", rate: 6.99 },
  SGD: { symbol: "S$", name: "Singapore Dollar", rate: 1.3 },
  HKD: { symbol: "HK$", name: "Hong Kong Dollar", rate: 7.84 },
  NZD: { symbol: "NZ$", name: "New Zealand Dollar", rate: 1.86 },
  ZAR: { symbol: "R", name: "South African Rand", rate: 17.75 },
  CLP: { symbol: "CLP$", name: "Chilean Peso", rate: 950 },
  PEN: { symbol: "S/", name: "Peruvian Sol", rate: 3.75 },
};

/**
 * Popular travel set ranked first in every currency picker.
 * Full catalog (CURRENCY_CATALOG) is always available via chips + search —
 * this list only controls sort order, never a hard cap.
 */
export const POPULAR_CURRENCIES = [
  "USD", "EUR", "ILS", "MXN", "GBP", "CAD", "JPY", "CHF",
  "AUD", "BRL", "COP", "AED", "THB", "KRW", "INR", "TRY",
  "NZD", "ZAR", "CLP", "PEN", "ARS", "PLN", "SEK", "NOK",
  "DKK", "SGD", "HKD",
];

/** Country / region ISO → currency (trip destinations + common homes). */
export const COUNTRY_CURRENCY = {
  US: "USD", USA: "USD",
  ES: "EUR", ES_SPAIN: "EUR", ES_MADRID: "EUR",
  DE: "EUR", FR: "EUR", IT: "EUR", PT: "EUR", NL: "EUR",
  BE: "EUR", AT: "EUR", IE: "EUR", FI: "EUR", GR: "EUR",
  IL: "ILS",
  MX: "MXN",
  GB: "GBP", UK: "GBP",
  CA: "CAD",
  JP: "JPY",
  CH: "CHF",
  AU: "AUD",
  BR: "BRL",
  CO: "COP",
  AR: "ARS",
  AE: "AED",
  TH: "THB",
  KR: "KRW",
  IN: "INR",
  TR: "TRY",
  PL: "PLN",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  SG: "SGD",
  HK: "HKD",
  NZ: "NZD",
  ZA: "ZAR",
  CL: "CLP",
  PE: "PEN",
};

/** IANA timezone → currency (user's local). */
export const TIMEZONE_CURRENCY = {
  "America/New_York": "USD",
  "America/Chicago": "USD",
  "America/Denver": "USD",
  "America/Los_Angeles": "USD",
  "America/Phoenix": "USD",
  "America/Anchorage": "USD",
  "Pacific/Honolulu": "USD",
  "America/Mexico_City": "MXN",
  "America/Cancun": "MXN",
  "America/Monterrey": "MXN",
  "America/Tijuana": "MXN",
  "America/Merida": "MXN",
  "America/Mazatlan": "MXN",
  "America/Toronto": "CAD",
  "America/Vancouver": "CAD",
  "America/Edmonton": "CAD",
  "America/Winnipeg": "CAD",
  "America/Halifax": "CAD",
  "America/Sao_Paulo": "BRL",
  "America/Fortaleza": "BRL",
  "America/Manaus": "BRL",
  "America/Buenos_Aires": "ARS",
  "America/Argentina/Buenos_Aires": "ARS",
  "America/Bogota": "COP",
  "America/Lima": "PEN",
  "America/Santiago": "CLP",
  "Asia/Jerusalem": "ILS",
  "Asia/Tel_Aviv": "ILS",
  "Europe/London": "GBP",
  "Europe/Dublin": "EUR",
  "Europe/Madrid": "EUR",
  "Europe/Paris": "EUR",
  "Europe/Berlin": "EUR",
  "Europe/Rome": "EUR",
  "Europe/Amsterdam": "EUR",
  "Europe/Lisbon": "EUR",
  "Europe/Zurich": "CHF",
  "Europe/Stockholm": "SEK",
  "Europe/Oslo": "NOK",
  "Europe/Copenhagen": "DKK",
  "Europe/Warsaw": "PLN",
  "Europe/Istanbul": "TRY",
  "Asia/Tokyo": "JPY",
  "Asia/Seoul": "KRW",
  "Asia/Shanghai": "CNY",
  "Asia/Hong_Kong": "HKD",
  "Asia/Singapore": "SGD",
  "Asia/Bangkok": "THB",
  "Asia/Dubai": "AED",
  "Asia/Kolkata": "INR",
  "Australia/Sydney": "AUD",
  "Australia/Melbourne": "AUD",
  "Pacific/Auckland": "NZD",
  "Africa/Johannesburg": "ZAR",
};

/** Locale tag (or language-region) → currency. */
export const LOCALE_CURRENCY = {
  "en-US": "USD",
  "en-GB": "GBP",
  "en-CA": "CAD",
  "en-AU": "AUD",
  "en-NZ": "NZD",
  "en-IE": "EUR",
  "en-ZA": "ZAR",
  "en-IN": "INR",
  "en-SG": "SGD",
  "en-HK": "HKD",
  "es-MX": "MXN",
  "es-ES": "EUR",
  "es-AR": "ARS",
  "es-CO": "COP",
  "es-CL": "CLP",
  "es-PE": "PEN",
  "pt-BR": "BRL",
  "pt-PT": "EUR",
  "he-IL": "ILS",
  "he": "ILS",
  "ja-JP": "JPY",
  "ja": "JPY",
  "ko-KR": "KRW",
  "ko": "KRW",
  "de-DE": "EUR",
  "de-CH": "CHF",
  "fr-FR": "EUR",
  "fr-CA": "CAD",
  "it-IT": "EUR",
  "nl-NL": "EUR",
  "pl-PL": "PLN",
  "sv-SE": "SEK",
  "nb-NO": "NOK",
  "nn-NO": "NOK",
  "da-DK": "DKK",
  "tr-TR": "TRY",
  "th-TH": "THB",
  "ar-AE": "AED",
};

function regionFromLocale(tag) {
  const m = String(tag || "").match(/[-_]([A-Za-z]{2})$/);
  return m ? m[1].toUpperCase() : "";
}

/** Detect the user's home/local currency from timezone + locale. */
export function detectLocalCurrency() {
  let tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch {}
  if (tz && TIMEZONE_CURRENCY[tz] && CURRENCY_CATALOG[TIMEZONE_CURRENCY[tz]]) {
    return TIMEZONE_CURRENCY[tz];
  }
  // Continent/city fallbacks for unlisted zones
  if (/^America\/(Argentina|Buenos)/.test(tz)) return "ARS";
  if (/^America\/Mexico/.test(tz)) return "MXN";
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Montreal)/.test(tz)) return "CAD";
  if (/^America\/Sao_Paulo|^America\/Fortaleza|^America\/Bahia|^America\/Belem|^America\/Recife/.test(tz)) return "BRL";
  if (/^Asia\/(Jerusalem|Tel_Aviv)/.test(tz)) return "ILS";
  if (/^Europe\/(Madrid|Paris|Berlin|Rome|Amsterdam|Brussels|Vienna|Lisbon|Dublin|Helsinki|Athens)/.test(tz)) return "EUR";
  if (/^Europe\/London/.test(tz)) return "GBP";
  if (/^Asia\/Tokyo/.test(tz)) return "JPY";

  const locales = [];
  try {
    if (typeof navigator !== "undefined") {
      if (Array.isArray(navigator.languages)) locales.push(...navigator.languages);
      if (navigator.language) locales.push(navigator.language);
    }
  } catch {}
  for (const loc of locales) {
    const key = String(loc || "");
    if (LOCALE_CURRENCY[key] && CURRENCY_CATALOG[LOCALE_CURRENCY[key]]) return LOCALE_CURRENCY[key];
    const lower = key.toLowerCase();
    if (LOCALE_CURRENCY[lower] && CURRENCY_CATALOG[LOCALE_CURRENCY[lower]]) return LOCALE_CURRENCY[lower];
    const region = regionFromLocale(key);
    if (region && COUNTRY_CURRENCY[region] && CURRENCY_CATALOG[COUNTRY_CURRENCY[region]]) {
      return COUNTRY_CURRENCY[region];
    }
  }
  return "USD";
}

/**
 * Resolve a trip destination's local currency.
 * Accepts TRIP-like objects: { currency }, { countryCode }, { country }, { city }.
 */
export function currencyForTripDestination(trip) {
  if (!trip || typeof trip !== "object") return "EUR";
  const explicitDest = String(trip.destinationCurrency || "").toUpperCase();
  if (explicitDest && CURRENCY_CATALOG[explicitDest]) return explicitDest;

  const code = String(trip.countryCode || trip.country_code || "").toUpperCase();
  if (code && COUNTRY_CURRENCY[code] && CURRENCY_CATALOG[COUNTRY_CURRENCY[code]]) {
    return COUNTRY_CURRENCY[code];
  }

  const country = String(trip.country || "").trim().toLowerCase();
  const countryMap = {
    spain: "EUR", "united states": "USD", usa: "USD", mexico: "MXN",
    israel: "ILS", "united kingdom": "GBP", uk: "GBP", england: "GBP",
    canada: "CAD", japan: "JPY", switzerland: "CHF", australia: "AUD",
    brazil: "BRL", colombia: "COP", argentina: "ARS",
    "united arab emirates": "AED", uae: "AED", thailand: "THB",
    "south korea": "KRW", korea: "KRW", india: "INR", turkey: "TRY",
    poland: "PLN", sweden: "SEK", norway: "NOK", denmark: "DKK",
    singapore: "SGD", "hong kong": "HKD", "new zealand": "NZD",
    "south africa": "ZAR", chile: "CLP", peru: "PEN",
    france: "EUR", germany: "EUR", italy: "EUR", portugal: "EUR",
    netherlands: "EUR", ireland: "EUR",
  };
  if (country && countryMap[country] && CURRENCY_CATALOG[countryMap[country]]) {
    return countryMap[country];
  }

  const placeBlob = [trip.country, trip.city, trip.location, trip.destination]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  for (const [name, curr] of Object.entries(countryMap)) {
    if (placeBlob.includes(name) && CURRENCY_CATALOG[curr]) return curr;
  }

  const city = String(trip.city || trip.location || trip.destination || "").trim().toLowerCase();
  const cityMap = {
    madrid: "EUR", barcelona: "EUR", paris: "EUR", rome: "EUR",
    london: "GBP", "tel aviv": "ILS", jerusalem: "ILS",
    "mexico city": "MXN", "ciudad de mexico": "MXN", cdmx: "MXN",
    toronto: "CAD", tokyo: "JPY", "sao paulo": "BRL", "são paulo": "BRL",
    dubai: "AED", bangkok: "THB", seoul: "KRW", bogota: "COP", "bogotá": "COP",
  };
  if (city && cityMap[city] && CURRENCY_CATALOG[cityMap[city]]) {
    return cityMap[city];
  }

  const direct = String(trip.currency || "").toUpperCase();
  if (direct && CURRENCY_CATALOG[direct]) return direct;
  return "EUR";
}

/** Smart defaults: home/origin currency + trip destination + USD (deduped, max 3). */
export function smartDefaultCurrencies(trip) {
  if (Array.isArray(trip?.currencies) && trip.currencies.length) {
    const out = [];
    const seen = new Set();
    for (const c of [...trip.currencies, "USD"]) {
      const code = String(c || "").toUpperCase();
      if (!code || !CURRENCY_CATALOG[code] || seen.has(code)) continue;
      seen.add(code);
      out.push(code);
      if (out.length >= MAX_CURRENCY_OPTIONS) break;
    }
    if (out.length) return out;
  }
  const originCode = String(trip?.originCountryCode || "").toUpperCase();
  const homeFromOrigin =
    originCode && COUNTRY_CURRENCY[originCode] && CURRENCY_CATALOG[COUNTRY_CURRENCY[originCode]]
      ? COUNTRY_CURRENCY[originCode]
      : "";
  const local = homeFromOrigin || detectLocalCurrency();
  const dest = currencyForTripDestination(trip);
  const ordered = [local, dest, "USD"];
  const out = [];
  const seen = new Set();
  for (const c of ordered) {
    const code = String(c || "").toUpperCase();
    if (!code || !CURRENCY_CATALOG[code] || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
    if (out.length >= MAX_CURRENCY_OPTIONS) break;
  }
  if (!out.length) out.push("USD");
  return out;
}

export function formatCurrencyLabel(code) {
  const meta = CURRENCY_CATALOG[code];
  if (!meta) return code;
  return `${meta.symbol} ${code} · ${meta.name}`;
}

export function currencyButtonHtml(code) {
  const meta = CURRENCY_CATALOG[code] || { symbol: code };
  if (code === "ILS") return `<span class="ils">${meta.symbol}</span>`;
  return meta.symbol;
}
