import { NextResponse } from "next/server";

/** Demo FX only — no live flight/stay scraping. Client keeps data.js prices. */
export async function GET() {
  let fx = { USD: 1, EUR: 0.92, ILS: 3.65 };
  try {
    const res = await fetch("https://api.frankfurter.app/latest?from=USD&to=EUR,ILS", {
      next: { revalidate: 3600 },
    });
    if (res.ok) {
      const data = (await res.json()) as { rates?: { EUR?: number; ILS?: number } };
      if (data.rates?.EUR) fx.EUR = data.rates.EUR;
      if (data.rates?.ILS) fx.ILS = data.rates.ILS;
    }
  } catch {
    /* keep defaults */
  }

  return NextResponse.json({
    ok: true,
    fx,
    flights: {},
    stays: {},
    apiFlights: 0,
    apiStays: 0,
    demo: true,
    asOf: new Date().toISOString(),
  });
}
