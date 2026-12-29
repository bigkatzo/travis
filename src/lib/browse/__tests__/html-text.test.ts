import { describe, expect, it } from "vitest";
import {
  extractNamesFromNextData,
  heuristicPlaceNames,
  htmlToReadableText,
} from "@/lib/browse/html-text";

describe("htmlToReadableText", () => {
  it("strips scripts and keeps visible text", () => {
    const text = htmlToReadableText(
      `<html><head><script>evil()</script><title>Hi</title></head><body><h1>DiverXO</h1><p>Madrid tasting</p></body></html>`,
    );
    expect(text).toMatch(/DiverXO/);
    expect(text).not.toMatch(/evil/);
  });
});

describe("extractNamesFromNextData", () => {
  it("pulls venue names from mapPoints-style NEXT_DATA", () => {
    const payload = {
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
                      { name: "DiverXO", venue: { name: "DiverXO" } },
                      { name: "Sacha", venue: { name: "Sacha" } },
                    ],
                  },
                },
              },
            ],
          },
        },
      },
    };
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script>`;
    const names = extractNamesFromNextData(html);
    expect(names).toEqual(expect.arrayContaining(["DiverXO", "Sacha"]));
  });
});

describe("heuristicPlaceNames", () => {
  it("keeps Title Case venue lines", () => {
    const names = heuristicPlaceNames({
      text: "DiverXO\nSacha\nclick here\nCasa Pei",
      nextDataNames: ["Tripea"],
    });
    expect(names).toEqual(expect.arrayContaining(["Tripea", "DiverXO", "Sacha", "Casa Pei"]));
  });
});
