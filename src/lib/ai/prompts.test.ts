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
  it("exports the core modules including North Star ethos and mochilero soul", () => {
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/isn't there to sell you/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/final decision/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/Zero salesy language/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/commission-driven bias/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/Close through enthusiasm/);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/mastermind curator/i);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/NOT a chat layer/i);
    expect(TRAVIS_NORTH_STAR_ETHOS).toMatch(/Cross-check independent signals/i);
    expect(TRAVIS_NORTH_STAR_ETHOS).not.toContain("\u2014");
    expect(TRAVIS_CORE_SOUL).toMatch(/Travis/);
    expect(TRAVIS_CORE_SOUL).toMatch(/Captain/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/mascot is travis/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/mochilero/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/avid world traveler/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/makes the trip actually happen/);
    expect(TRAVIS_CORE_SOUL).toMatch(/NOT a corporate concierge/);
    expect(TRAVIS_CORE_SOUL).toMatch(/small colorful cultural delights/);
    expect(TRAVIS_CORE_SOUL).toMatch(/epic unforgettable group experiences/);
    expect(TRAVIS_CORE_SOUL).toMatch(/mastermind curator/i);
    expect(TRAVIS_CORE_SOUL).not.toContain("\u2014");
    expect(TRAVIS_VOICE_LAWS).toMatch(/1 to 2/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/Zero sales pressure/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/First person only/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/Every question serves curation/);
    expect(TRAVIS_VOICE_LAWS.toLowerCase()).toMatch(/mochilero/);
    expect(TRAVIS_VOICE_LAWS.toLowerCase()).toMatch(/conversationalist/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/readyToBuild/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/You take the lead/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/areaGuide/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/whatsappPollOptions/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/Savvy juice/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/stay dynamic/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/good read/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/wishList|wish list|anchorEvents|locked anchors/i);
    expect(TRAVIS_INTAKE_CONVERSATION).not.toMatch(/Say less, I've got the blueprint/);
    expect(TRAVIS_TRUTHFULNESS_RULES).toMatch(/Never invent live prices/);
  });

  it("bans Understood/Got it echoing and requires proactive inference", () => {
    expect(TRAVIS_INTAKE_CONVERSATION).not.toMatch(
      /ALWAYS acknowledge what they just said/,
    );
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/HARD BAN/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/Never echo|never echo/i);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/Carnival|Sambadrome|blocos/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/micro-logistics/);
    expect(TRAVIS_INTAKE_CONVERSATION.toLowerCase()).toMatch(/mochilero/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/1 to 2 short sentences/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/REFINED/);
    expect(TRAVIS_INTAKE_CONVERSATION).not.toContain("\u2014");
    expect(TRAVIS_VOICE_LAWS).toMatch(/Understood/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/Got it/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/immediately brings X to mind/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/is an incredible experience/);

    const composed = buildIntakeChatSystemPrompt();
    expect(composed).toMatch(/HARD BAN/);
    expect(composed.toLowerCase()).toMatch(/mochilero/);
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
        destination: "Madrid",
      }),
    ];
    for (const text of [...modules, ...composed]) {
      assertPromptHygiene(text);
      expect(text).not.toContain("\u2014");
    }
  });
});
