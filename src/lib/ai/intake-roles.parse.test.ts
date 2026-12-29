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
});
