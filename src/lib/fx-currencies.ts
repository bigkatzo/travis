/** Travel FX catalog + Frankfurter fetch helpers for /api/prices. */

export const TRAVEL_CURRENCIES = [
  "USD",
  "EUR",
  "ILS",
  "MXN",
  "GBP",
  "CAD",
  "JPY",
  "CHF",
  "AUD",
  "BRL",
  "COP",
  "ARS",
  "AED",
  "THB",
  "KRW",
  "INR",
  "TRY",
  "PLN",
  "SEK",
  "NOK",
  "DKK",
  "SGD",
  "HKD",
  "NZD",
  "ZAR",
  "CLP",
  "PEN",
] as const;

export type TravelCurrency = (typeof TRAVEL_CURRENCIES)[number];

/** Approx USD→currency rates when Frankfurter is offline or lacks a code. */
export const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.935,
  ILS: 3.3,
  MXN: 19.9,
  GBP: 0.783,
  CAD: 1.436,
  JPY: 162,
  CHF: 0.865,
  AUD: 1.535,
  BRL: 5.65,
  COP: 4100,
  ARS: 1450,
  AED: 3.673,
  THB: 33.9,
  KRW: 1335,
  INR: 92.9,
  TRY: 51.6,
  PLN: 4.14,
  SEK: 10.5,
  NOK: 9.97,
  DKK: 6.99,
  SGD: 1.3,
  HKD: 7.84,
  NZD: 1.86,
  ZAR: 17.75,
  CLP: 950,
  PEN: 3.75,
};

/** Codes Frankfurter (ECB) does not publish — always use fallback. */
export const FRANKFURTER_UNSUPPORTED = new Set([
  "COP",
  "ARS",
  "AED",
  "CLP",
  "PEN",
]);

export const CURRENCY_META: Record<
  string,
  { symbol: string; name: string }
> = {
  USD: { symbol: "$", name: "US Dollar" },
  EUR: { symbol: "€", name: "Euro" },
  ILS: { symbol: "₪", name: "Israeli Shekel" },
  MXN: { symbol: "MX$", name: "Mexican Peso" },
  GBP: { symbol: "£", name: "British Pound" },
  CAD: { symbol: "C$", name: "Canadian Dollar" },
  JPY: { symbol: "¥", name: "Japanese Yen" },
  CHF: { symbol: "CHF", name: "Swiss Franc" },
  AUD: { symbol: "A$", name: "Australian Dollar" },
  BRL: { symbol: "R$", name: "Brazilian Real" },
  COP: { symbol: "COL$", name: "Colombian Peso" },
  ARS: { symbol: "AR$", name: "Argentine Peso" },
  AED: { symbol: "AED", name: "UAE Dirham" },
  THB: { symbol: "฿", name: "Thai Baht" },
  KRW: { symbol: "₩", name: "South Korean Won" },
  INR: { symbol: "₹", name: "Indian Rupee" },
  TRY: { symbol: "₺", name: "Turkish Lira" },
  PLN: { symbol: "zł", name: "Polish Złoty" },
  SEK: { symbol: "kr", name: "Swedish Krona" },
  NOK: { symbol: "kr", name: "Norwegian Krone" },
  DKK: { symbol: "kr", name: "Danish Krone" },
  SGD: { symbol: "S$", name: "Singapore Dollar" },
  HKD: { symbol: "HK$", name: "Hong Kong Dollar" },
  NZD: { symbol: "NZ$", name: "New Zealand Dollar" },
  ZAR: { symbol: "R", name: "South African Rand" },
  CLP: { symbol: "CLP$", name: "Chilean Peso" },
  PEN: { symbol: "S/", name: "Peruvian Sol" },
};

export function normalizeCurrencyCodes(raw: string[] | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of raw || []) {
    const code = String(c || "")
      .trim()
      .toUpperCase();
    if (!code || seen.has(code)) continue;
    if (!(code in FALLBACK_RATES) && !(code in CURRENCY_META)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

export function buildFxPayload(codes: string[]): Record<string, number> {
  const fx: Record<string, number> = { USD: 1 };
  for (const code of codes) {
    if (code === "USD") continue;
    fx[code] = FALLBACK_RATES[code] ?? 1;
  }
  return fx;
}

/** Fetch live USD→currency rates; merge fallbacks for gaps / unsupported. */
export async function fetchFrankfurterRates(
  codes: string[],
): Promise<{ rates: Record<string, number>; date: string; source: string }> {
  const wanted = normalizeCurrencyCodes(
    codes.length ? codes : [...TRAVEL_CURRENCIES],
  );
  const rates = buildFxPayload(wanted);
  const liveTargets = wanted.filter(
    (c) => c !== "USD" && !FRANKFURTER_UNSUPPORTED.has(c),
  );

  let date = new Date().toISOString().slice(0, 10);
  let source = "fallback";

  if (liveTargets.length === 0) {
    return { rates, date, source };
  }

  const urls = [
    `https://api.frankfurter.app/latest?from=USD&to=${liveTargets.join(",")}`,
    `https://api.frankfurter.dev/v1/latest?base=USD&symbols=${liveTargets.join(",")}`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, { next: { revalidate: 3600 } });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        rates?: Record<string, number>;
        date?: string;
      };
      if (!data.rates || typeof data.rates !== "object") continue;
      for (const [code, rate] of Object.entries(data.rates)) {
        if (typeof rate === "number" && rate > 0) rates[code] = rate;
      }
      if (data.date) date = data.date;
      source = "frankfurter";
      break;
    } catch {
      /* try next mirror */
    }
  }

  return { rates, date, source };
}

const COUNTRY_TO_CURRENCY: Record<string, string> = {
  US: "USD", MX: "MXN", JP: "JPY", ES: "EUR", FR: "EUR", DE: "EUR", IT: "EUR",
  PT: "EUR", NL: "EUR", BE: "EUR", AT: "EUR", IE: "EUR", FI: "EUR", GR: "EUR",
  GB: "GBP", UK: "GBP", CA: "CAD", IL: "ILS", CH: "CHF", AU: "AUD", BR: "BRL",
  CO: "COP", AR: "ARS", AE: "AED", TH: "THB", KR: "KRW", IN: "INR", TR: "TRY",
  PL: "PLN", SE: "SEK", NO: "NOK", DK: "DKK", SG: "SGD", HK: "HKD", NZ: "NZD",
  ZA: "ZAR", CL: "CLP", PE: "PEN",
};

const PLACE_TO_CURRENCY: Array<[RegExp, string]> = [
  [/(?:japan|tokyo|kyoto|osaka|shibuya|shinjuku|hokkaido|okinawa)/i, "JPY"],
  [/(?:mexico|cdmx|cancun|tulum|oaxaca|monterrey|guadalajara)/i, "MXN"],
  [/(?:spain|madrid|barcelona|france|paris|italy|rome|milan|portugal|lisbon|germany|berlin|greece|athens|amsterdam)/i, "EUR"],
  [/(?:israel|tel aviv|jerusalem)/i, "ILS"],
  [/(?:uk|united kingdom|england|london|scotland|edinburgh)/i, "GBP"],
  [/(?:canada|toronto|vancouver|montreal)/i, "CAD"],
  [/(?:brazil|brasil|rio|sao paulo|são paulo)/i, "BRL"],
  [/(?:colombia|bogota|medellin|cartagena)/i, "COP"],
  [/(?:argentina|buenos aires|patagonia)/i, "ARS"],
  [/(?:thailand|bangkok|phuket|chiang mai)/i, "THB"],
  [/(?:korea|seoul|busan)/i, "KRW"],
  [/(?:dubai|abu dhabi|uae)/i, "AED"],
  [/(?:switzerland|zurich|geneva)/i, "CHF"],
  [/(?:australia|sydney|melbourne)/i, "AUD"],
  [/(?:usa|united states|new york|miami|los angeles|aspen|hawaii|vegas)/i, "USD"],
];

function currencyForPlace(countryCode?: string | null, place?: string | null): string | null {
  const cc = String(countryCode || "").trim().toUpperCase();
  if (cc && COUNTRY_TO_CURRENCY[cc]) return COUNTRY_TO_CURRENCY[cc];
  const text = String(place || "").trim();
  if (!text) return null;
  for (const [re, code] of PLACE_TO_CURRENCY) {
    if (re.test(text)) return code;
  }
  return null;
}

/**
 * Standard 3-currency mix for a trip: [home currency, destination currency, USD] (deduped, max 3).
 * Example: Mexico -> Japan => ["MXN", "JPY", "USD"].
 */
export function inferTripCurrencies(input: {
  originCountryCode?: string | null;
  origin?: string | null;
  destinationCountryCode?: string | null;
  destination?: string | null;
}): string[] {
  const home = currencyForPlace(input.originCountryCode, input.origin);
  const dest = currencyForPlace(input.destinationCountryCode, input.destination);
  const out: string[] = [];
  for (const c of [home, dest, "USD"]) {
    if (c && !out.includes(c)) out.push(c);
    if (out.length >= 3) break;
  }
  return out;
}
