import { afterEach, describe, expect, it, vi } from "vitest";
import { browseCurationForTrip } from "@/lib/browse/curation-browse";
import { __resetCacheForTests } from "@/lib/cache/redis";

describe("browseCurationForTrip", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    __resetCacheForTests();
  });

  it("extracts Eater Madrid venues and skips social without a provider", async () => {
    delete process.env.APIFY_API_TOKEN;
    delete process.env.SUPADATA_API_KEY;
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
        if (/guiarepsol|michelin|macarfi|cntraveler|monocle|happycow|theworlds50best|tapas/i.test(url)) {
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

    expect(result.places.map((p) => p.name)).toEqual(
      expect.arrayContaining(["DiverXO", "Sacha", "Casa Dani"]),
    );
    for (const place of result.places) {
      expect(place.citations[0]?.sourceUrl).toMatch(/^https?:\/\//);
    }
    expect(result.notes.some((n) => /TikTok|Instagram|Apify|Supadata/i.test(n))).toBe(
      true,
    );
    const socialAttempt = result.attempts.find(
      (a) => a.sourceId === "localized_social_tastemakers",
    );
    // Social should be filtered out when incapable, or marked not capable.
    if (socialAttempt) {
      expect(socialAttempt.socialCapable).toBe(false);
      expect(socialAttempt.placesFound).toBe(0);
    }
  });
});
