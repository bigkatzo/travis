import { NextRequest, NextResponse } from "next/server";
import {
  CURRENCY_META,
  TRAVEL_CURRENCIES,
  fetchFrankfurterRates,
  normalizeCurrencyCodes,
} from "@/lib/fx-currencies";

/** Demo FX — live Frankfurter rates for travel currencies; client keeps data.js prices. */
export async function GET(req: NextRequest) {
  const extra = (req.nextUrl.searchParams.get("currencies") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const codes = normalizeCurrencyCodes([
    ...TRAVEL_CURRENCIES,
    ...extra,
  ]);

  const { rates, date, source } = await fetchFrankfurterRates(codes);

  const meta: Record<string, { symbol: string; name: string }> = {};
  for (const code of Object.keys(rates)) {
    if (CURRENCY_META[code]) meta[code] = CURRENCY_META[code];
  }

  return NextResponse.json({
    ok: true,
    fx: rates,
    fxMeta: meta,
    fxDate: date,
    fxSource: source,
    // legacy shape used by older clients
    date,
    flights: {},
    stays: {},
    apiFlights: 0,
    apiStays: 0,
    demo: true,
    asOf: new Date().toISOString(),
  });
}
