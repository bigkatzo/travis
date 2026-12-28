import { describe, expect, it } from "vitest";
import {
  TRAVIS_CORE_SOUL,
  TRAVIS_INTAKE_CONVERSATION,
  TRAVIS_NORTH_STAR_ETHOS,
  TRAVIS_TRUTHFULNESS_RULES,
  TRAVIS_VOICE_LAWS,
  assertPromptHygiene,
  buildIntakeChatSystemPrompt,
  buildPlanDraftSystemPrompt,
} from "@/lib/ai/prompts";

describe("Travis prompt modules", () => {
  it("exports the core modules including North Star ethos", () => {
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/isn't there to sell you/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/final decision/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/Zero salesy language/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/commission-driven bias/);
    expect(TRAVIS_NORTH_STAR_ETHOS).not.toContain("\u2014");
    expect(TRAVIS_CORE_SOUL).toMatch(/Travis/);
    expect(TRAVIS_CORE_SOUL).toMatch(/Captain/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/mascot is travis/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/2 to 4/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/Zero sales pressure/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/readyForApproval/);
    expect(TRAVIS_TRUTHFULNESS_RULES).toMatch(/Never invent live prices/);
  });

  it("keeps composed prompts free of em dashes and banned filler", () => {
    const modules = [
      TRAVIS_NORTH_STAR_ETHOS,
      TRAVIS_CORE_SOUL,
      TRAVIS_VOICE_LAWS,
      TRAVIS_INTAKE_CONVERSATION,
      TRAVIS_TRUTHFULNESS_RULES,
    ];
    const composed = [
      buildIntakeChatSystemPrompt(),
      buildPlanDraftSystemPrompt(),
      buildIntakeChatSystemPrompt({
        taste: {
          archetype: "friends_weekend",
          dietary: ["mixed_group"],
          mixedGroup: true,
          discoveryStyle: "balanced",
        },
        destination: "Mexico City",
      }),
      buildPlanDraftSystemPrompt({
        taste: {
          archetype: "food_culture",
          dietary: ["vegan"],
          mixedGroup: false,
          discoveryStyle: "insider",
        },
        destination: "Madrid",
      }),
    ];
    for (const text of [...modules, ...composed]) {
      expect(assertPromptHygiene(text)).toEqual([]);
    }
    for (const text of composed) {
      expect(text).toMatch(/isn't there to sell you/);
      expect(text).toMatch(/Zero salesy language/);
      expect(text).toMatch(/final decision/);
      expect(text).not.toContain("\u2014");
    }
  });

  it("flags banned filler and em dashes", () => {
    expect(assertPromptHygiene("Great question! Ready?")).toContain(
      "contains banned phrase: Great question!",
    );
    expect(assertPromptHygiene(`bad \u2014 dash`)).toContain(
      "contains long em dash",
    );
  });
});
