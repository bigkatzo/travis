import { describe, expect, it } from "vitest";
import {
  candidateUrlsForSource,
  isDestinationGuidePage,
  isSourceEditorialHost,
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

  it("skips global World's 50 Best list and bare homepages", () => {
    const urls = candidateUrlsForSource(
      source({
        id: "worlds_50_best",
        name: "World's 50 Best",
        url: "https://www.theworlds50best.com/discovery",
      }),
      "Madrid",
    );
    expect(urls.every((u) => !/\/list\/1-50/i.test(u))).toBe(true);
    expect(urls.every((u) => /madrid/i.test(u))).toBe(true);

    const macarfi = candidateUrlsForSource(
      source({
        id: "macarfi",
        name: "Macarfi",
        url: "https://macarfi.com",
      }),
      "Madrid",
    );
    expect(macarfi).toEqual([]);
  });

  it("builds Time Out activity candidates", () => {
    const urls = candidateUrlsForSource(
      source({
        id: "timeout",
        name: "Time Out",
        url: "https://www.timeout.com",
        categories: ["insider_gems"],
      }),
      "Madrid, Spain",
    );
    expect(urls.some((u) => /timeout\.com\/madrid/i.test(u))).toBe(true);
  });
});

describe("isDestinationGuidePage", () => {
  it("rejects global lists and accepts city pages", () => {
    expect(
      isDestinationGuidePage(
        "https://www.theworlds50best.com/list/1-50",
        "Madrid",
      ),
    ).toBe(false);
    expect(
      isDestinationGuidePage(
        "https://www.eater.com/maps/best-madrid-restaurants",
        "Madrid",
      ),
    ).toBe(true);
    expect(isDestinationGuidePage("https://macarfi.com/", "Madrid")).toBe(false);
    expect(
      isDestinationGuidePage(
        "https://www.timeout.com/things-to-do/best-cities-in-the-world",
        "Madrid",
      ),
    ).toBe(false);
    expect(
      isDestinationGuidePage(
        "https://guide.michelin.com/es/es/articulo/michelin-guide-ceremony/nuevos-bib-gourmand-espana-2027",
        "Madrid",
      ),
    ).toBe(false);
    expect(
      isDestinationGuidePage(
        "https://www.timeout.com/madrid/things-to-do",
        "Madrid",
      ),
    ).toBe(true);
    expect(
      isDestinationGuidePage(
        "https://www.lonelyplanet.com/articles/barcelona-versus-madrid",
        "Madrid",
      ),
    ).toBe(false);
    expect(
      isDestinationGuidePage(
        "https://activities.timeout.com/madrid-l46/city-pass",
        "Madrid",
      ),
    ).toBe(false);
  });

  it("accepts only the editorial apex host", () => {
    expect(isSourceEditorialHost("timeout.com", "timeout.com")).toBe(true);
    expect(isSourceEditorialHost("www.timeout.com", "timeout.com")).toBe(true);
    expect(isSourceEditorialHost("activities.timeout.com", "timeout.com")).toBe(
      false,
    );
  });
});

describe("socialBrowseCapability", () => {
  it("states social is not supported", () => {
    const cap = socialBrowseCapability();
    expect(cap.capable).toBe(false);
    expect(cap.note).toMatch(/not supported/i);
    expect(cap.note).not.toMatch(/Apify|Supadata/i);
  });
});
