import { describe, expect, it } from "vitest";
import {
  candidateUrlsForSource,
  socialBrowseCapability,
} from "@/lib/browse/web-search";
import type { RankedCurationSource } from "@/lib/ai/curation-sources";

function source(partial: Partial<RankedCurationSource>): RankedCurationSource {
  return {
    id: "eater",
    name: "Eater",
    url: "https://www.eater.com",
    scope: "global",
    countries: [],
    cities: [],
    categories: ["fine_dining"],
    archetypes: [],
    trustSignal: "test",
    score: 1,
    matchReasons: [],
    ...partial,
  };
}

describe("candidateUrlsForSource", () => {
  it("builds Madrid Eater map candidates", () => {
    const urls = candidateUrlsForSource(source({ id: "eater" }), "Madrid, Spain");
    expect(urls.some((u) => /eater\.com.*madrid/i.test(u))).toBe(true);
  });

  it("does not invent Instagram scrape URLs for social placeholder", () => {
    const urls = candidateUrlsForSource(
      source({
        id: "localized_social_tastemakers",
        name: "Localized social",
        url: "https://www.instagram.com",
        categories: ["social_tastemakers"],
      }),
      "Madrid",
    );
    expect(urls).toEqual([]);
  });
});

describe("socialBrowseCapability", () => {
  it("reports social unavailable without Apify/Supadata", () => {
    const prevApify = process.env.APIFY_API_TOKEN;
    const prevSupa = process.env.SUPADATA_API_KEY;
    delete process.env.APIFY_API_TOKEN;
    delete process.env.SUPADATA_API_KEY;
    const cap = socialBrowseCapability();
    expect(cap.capable).toBe(false);
    expect(cap.note).toMatch(/Apify|Supadata/i);
    if (prevApify) process.env.APIFY_API_TOKEN = prevApify;
    if (prevSupa) process.env.SUPADATA_API_KEY = prevSupa;
  });
});
