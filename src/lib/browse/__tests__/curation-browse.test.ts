import { afterEach, describe, expect, it, vi } from "vitest";
import { browseCurationForTrip } from "@/lib/browse/curation-browse";
import { __resetCacheForTests } from "@/lib/cache/redis";

describe("browseCurationForTrip", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    __resetCacheForTests();
  });

  it("extracts Eater Madrid venues and notes social is unsupported", async () => {
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL;
    delete process.env.VERCEL_OIDC_TOKEN;

    const html = `<!doctype html><html><head><title>Eater Madrid</title>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: {
          pageProps: {
            hydration: {
              responses: [
                {},
                {},
                {
                  data: {
                    node: {
                      mapPoints: [
                        { name: "DiverXO" },
                        { name: "Sacha" },
                        { name: "Casa Dani" },
                      ],
                    },
                  },
                },
              ],
            },
          },
        },
      })}</script></head><body><h1>Madrid</h1></body></html>`;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (/eater\.com/i.test(url)) {
          return new Response(html, {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        if (
          /guiarepsol|michelin|macarfi|cntraveler|monocle|happycow|theworlds50best|tapas|timeout|lonelyplanet|infatuation/i.test(
            url,
          )
        ) {
          return new Response("blocked", { status: 403 });
        }
        return new Response("missing", { status: 404 });
      }),
    );

    const result = await browseCurationForTrip({
      destination: "Madrid, Spain",
      country: "ES",
      archetype: "food_culture",
      bypassCache: true,
    });

    const slots = new Set(result.attempts.map((a) => a.slot).filter(Boolean));
    expect(slots.has("hotel")).toBe(true);
    expect(slots.has("activity")).toBe(true);
    expect(slots.has("food")).toBe(true);
    expect(result.places.map((p) => p.name)).toEqual(
      expect.arrayContaining(["DiverXO", "Sacha", "Casa Dani"]),
    );
    for (const place of result.places) {
      expect(place.citations[0]?.sourceUrl).toMatch(/^https?:\/\//);
    }
    expect(result.notes.some((n) => /not supported/i.test(n))).toBe(true);
    expect(result.attempts.every((a) => a.pages.every((p) => !p.text))).toBe(
      true,
    );
    const socialAttempt = result.attempts.find(
      (a) => a.sourceId === "localized_social_tastemakers",
    );
    expect(socialAttempt).toBeUndefined();
  });

  it("does not cache empty browse results", async () => {
    delete process.env.AI_GATEWAY_API_KEY;
    delete process.env.VERCEL;
    delete process.env.VERCEL_OIDC_TOKEN;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("blocked", { status: 403 })),
    );

    const first = await browseCurationForTrip({
      destination: "Nowhereville, ZZ",
      country: "ZZ",
      archetype: "solo",
      bypassCache: false,
    });
    expect(first.places).toEqual([]);
    expect(first.cached).toBe(false);

    // Second call should still attempt (not served from a failed cache).
    const second = await browseCurationForTrip({
      destination: "Nowhereville, ZZ",
      country: "ZZ",
      archetype: "solo",
      bypassCache: false,
    });
    expect(second.cached).toBe(false);
  });
});
