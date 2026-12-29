import { describe, expect, it } from "vitest";
import {
  computeBubbleDelays,
  humanizeTravisBubbles,
  humanizeTravisReply,
  splitIntoChatBubbles,
} from "@/lib/ai/humanize-reply";

describe("humanizeTravisReply", () => {
  it("strips robotic openers and long em dashes", () => {
    const out = humanizeTravisReply(
      "Got it, Captain. I'd base you in Ipanema—beach to bar nights.",
    );
    expect(out).not.toMatch(/^Got it/i);
    expect(out).not.toMatch(/Understood/i);
    expect(out).not.toContain("\u2014");
    expect(out.toLowerCase()).toMatch(/ipanema/);
    expect(
      humanizeTravisReply("Got it: a long weekend around the wedding."),
    ).not.toMatch(/^Got it/i);
  });

  it("drops Got that / I hear you loud and clear / Captain! anywhere and recapitalizes", () => {
    expect(humanizeTravisReply("Got that. Who's coming with you?")).toMatch(
      /^Who'?s coming/i,
    );
    const loud = humanizeTravisReply(
      "I hear you loud and clear: a wedding for you and Maya. Want me to build it?",
    );
    expect(loud).not.toMatch(/I hear you loud and clear/i);
    expect(loud).toMatch(/Want me to build/i);
    expect(loud.charAt(0)).toMatch(/[A-Z]/);
    expect(humanizeTravisReply("Captain! I'd lock Malasaña.")).toMatch(
      /^I'?d lock/i,
    );
  });

  it("keeps the follow-up question when trimming a long reply", () => {
    const out = humanizeTravisReply(
      "Love that food energy for this crew and the whole wedding week vibe around Madrid. Old-school taverns where locals stand at the bar, or something like a long lunch with a natural wine person pouring?",
    );
    expect(out).toMatch(/\?$/);
    expect(out.toLowerCase()).toMatch(/taverns|wine|lunch/);
  });

  it("gives AHA replies a little more room for take plus offer", () => {
    const out = humanizeTravisReply(
      "I'd base you in Malasaña, walkable nights, food-led rhythm with a tapas crawl and one long Sunday lunch. Seven around the wedding with you and Maya. Want me to build it?",
    );
    expect(out).toMatch(/Want me to build/i);
    expect(out.toLowerCase()).toMatch(/malasaña|tapas|base/);
    const sentences = out.split(/(?<=[.!?])\s+/).filter(Boolean);
    expect(sentences.length).toBeLessThanOrEqual(3);
  });

  it("caps long robotic walls to about 2 sentences", () => {
    const out = humanizeTravisReply(
      "Understood. Rio is an incredible experience that offers something for everyone. I'd lock Ipanema for beach clubs. Then we can talk flights. Then dinner spots. Then day trips.",
    );
    expect(out).not.toMatch(/Understood|incredible experience|offers something for everyone/i);
    const sentences = out.split(/(?<=[.!?])\s+/).filter(Boolean);
    expect(sentences.length).toBeLessThanOrEqual(2);
  });

  it("splits into short friend-texting bubbles", () => {
    const bubbles = humanizeTravisBubbles(
      "I'd lock Ipanema for beach-to-bar nights. Shared villa or separate rooms?",
    );
    expect(bubbles.length).toBeGreaterThanOrEqual(1);
    expect(bubbles.length).toBeLessThanOrEqual(3);
    expect(bubbles.join(" ")).toMatch(/ipanema/i);
    expect(computeBubbleDelays(bubbles)[0]).toBe(0);
  });

  it("keeps a single short reply as one bubble", () => {
    expect(splitIntoChatBubbles("I'd lock Laureles.")).toEqual([
      "I'd lock Laureles.",
    ]);
  });
});
