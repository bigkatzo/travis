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
  it("prefers VENUES block over loose chrome lines", () => {
    const names = heuristicPlaceNames({
      text: "VENUES:\n- DiverXO\n- Sacha\n- Casa Pei\n\nAviso Legal\nMadrid\nAsturias",
    });
    expect(names).toEqual(expect.arrayContaining(["DiverXO", "Sacha", "Casa Pei"]));
    expect(names).not.toEqual(expect.arrayContaining(["Aviso Legal", "Madrid", "Asturias"]));
  });

  it("uses nextDataNames and ignores loose chrome text", () => {
    const names = heuristicPlaceNames({
      text: "Aviso Legal\nMadrid\nAsturias",
      nextDataNames: ["Tripea", "DiverXO"],
    });
    expect(names).toEqual(["Tripea", "DiverXO"]);
  });

  it("returns empty when there is no structured venue list", () => {
    expect(
      heuristicPlaceNames({ text: "Aviso Legal\nMadrid\nBest Restaurants" }),
    ).toEqual([]);
  });
});
