import { describe, expect, it } from "vitest";
import {
  isWeakOrTruncatedVoice,
  parseDelimitedVoice,
} from "@/lib/ai/intake-roles";

describe("parseDelimitedVoice", () => {
  it("allows zero chips and ignores none / empty chip values", () => {
    const parsed = parseDelimitedVoice(`REPLY: Seven for a Madrid wedding, love it. Who's coming with you?
CHIP1: none
CHIP2:
CHIP3: -
FLAGS: ready=false; aha=false; guide=true; focus=-`);
    expect(parsed).not.toBeNull();
    expect(parsed!.suggestions).toEqual([]);
    expect(parsed!.aha).toBe(false);
    expect(parsed!.readyToBuild).toBe(false);
    expect(parsed!.reply).not.toContain("\u2014");
  });

  it("reads aha=true and real choice chips", () => {
    const parsed = parseDelimitedVoice(`REPLY: Okay, I know what you need: seven for Madrid, wedding with you and your fiancée, food-led week. Want me to build it?
CHIP1: Let's dive in
CHIP2: Build my Madrid trip
FLAGS: ready=false; aha=true; guide=false; focus=-`);
    expect(parsed!.aha).toBe(true);
    expect(parsed!.suggestions).toEqual(["Let's dive in", "Build my Madrid trip"]);
  });

  it("treats non-AHA replies without a question as weak", () => {
    const raw = `REPLY: Old-school taverns are my kind of Madrid. I can already picture that lunch.
FLAGS: ready=false; aha=false; guide=false; focus=-`;
    const parsed = parseDelimitedVoice(raw);
    expect(isWeakOrTruncatedVoice(parsed, raw)).toBe(true);
    const withQ = `REPLY: Love that. Tavern crawl nights, or one long natural-wine lunch?
FLAGS: ready=false; aha=false; guide=false; focus=-`;
    expect(isWeakOrTruncatedVoice(parseDelimitedVoice(withQ), withQ)).toBe(false);
    const aha = `REPLY: I'd base you in Malasaña for a food-led weekend. Want me to build it?
FLAGS: ready=false; aha=true; guide=false; focus=-`;
    expect(isWeakOrTruncatedVoice(parseDelimitedVoice(aha), aha)).toBe(false);
  });

  it("strips markdown code fences and bold labels safely", () => {
    const fenced = [
      "\x60\x60\x60text",
      "**REPLY:** Madrid in May is unbeatable. Where are you flying from?",
      "**CHIP1:** Mexico City",
      "**FLAGS:** ready=false; aha=false; guide=false; focus=Chamberi; group=false",
      "\x60\x60\x60",
    ].join("\n");
    const parsed = parseDelimitedVoice(fenced);
    expect(parsed).not.toBeNull();
    expect(parsed!.reply).toBe("Madrid in May is unbeatable. Where are you flying from?");
    expect(parsed!.suggestions).toEqual(["Mexico City"]);
    expect(parsed!.areaFocus).toBe("Chamberi");
    expect(isWeakOrTruncatedVoice(parsed, fenced)).toBe(false);
  });

  it("salvages JSON output and clean plain-text replies without FLAGS", () => {
    const jsonRaw = JSON.stringify({
      reply: "Seven friends for a Madrid wedding sounds epic. Where are you all flying from?",
      suggestions: ["Mexico City", "New York"],
      ready: false,
      aha: false,
    });
    const parsedJson = parseDelimitedVoice(jsonRaw);
    expect(parsedJson).not.toBeNull();
    expect(parsedJson!.reply).toContain("Where are you all flying from?");
    expect(parsedJson!.suggestions).toEqual(["Mexico City", "New York"]);
    expect(isWeakOrTruncatedVoice(parsedJson, jsonRaw)).toBe(false);

    const plainRaw = "Seven friends in Madrid for a wedding sounds awesome. Who is coming along?";
    const parsedPlain = parseDelimitedVoice(plainRaw);
    expect(parsedPlain).not.toBeNull();
    expect(parsedPlain!.reply).toBe(plainRaw);
    expect(isWeakOrTruncatedVoice(parsedPlain, plainRaw)).toBe(false);
  });

  it("returns null on empty or truncated garbage", () => {
    expect(parseDelimitedVoice("")).toBeNull();
    expect(parseDelimitedVoice("{broken json")).toBeNull();
    const truncated = "REPLY: Madrid in May is";
    expect(isWeakOrTruncatedVoice(parseDelimitedVoice(truncated), truncated)).toBe(true);
  });
});
