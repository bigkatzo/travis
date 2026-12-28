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
    expect(TRAVIS_VOICE_LAWS).toMatch(/2 to 3/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/Zero sales pressure/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/readyForApproval/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/HARD CAP/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/You take the lead/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/areaGuide/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/whatsappPollOptions/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/origin city/);
    expect(TRAVIS_INTAKE_CONVERSATION).not.toMatch(/Say less, I've got the blueprint/);
    expect(TRAVIS_TRUTHFULNESS_RULES).toMatch(/Never invent live prices/);
  });

  it("bans Understood/Got it echoing and requires proactive inference", () => {
    expect(TRAVIS_INTAKE_CONVERSATION).not.toMatch(
      /ALWAYS acknowledge what they just said/,
    );
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/HARD BAN/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/Never echo|never echo/i);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/Carnival/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/micro-logistics/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/friend who makes trips happen/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/2 to 3 crisp sentences/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/REFINED areaGuide/);
    expect(TRAVIS_INTAKE_CONVERSATION).not.toContain("\u2014");
    expect(TRAVIS_VOICE_LAWS).toMatch(/Understood/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/Got it/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/immediately brings X to mind/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/is an incredible experience/);

    const composed = buildIntakeChatSystemPrompt();
    expect(composed).toMatch(/HARD BAN/);
    expect(composed).toMatch(/Carnival/);
    expect(composed).toMatch(/HARD CAP/);
    expect(composed).toMatch(/whatsappPollOptions/);
    expect(composed).not.toMatch(/ALWAYS acknowledge what (they|the user) just said/);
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
