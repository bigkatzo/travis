import { describe, expect, it } from "vitest";
import {
  TRAVIS_CORE_SOUL,
  TRAVIS_INTAKE_CONVERSATION,
  TRAVIS_TRUTHFULNESS_RULES,
  TRAVIS_VOICE_LAWS,
  assertPromptHygiene,
  buildIntakeChatSystemPrompt,
  buildPlanDraftSystemPrompt,
} from "@/lib/ai/prompts";

describe("Travis prompt modules", () => {
  it("exports the four core modules", () => {
    expect(TRAVIS_CORE_SOUL).toMatch(/Travis/);
    expect(TRAVIS_CORE_SOUL).toMatch(/Captain/);
    expect(TRAVIS_CORE_SOUL.toLowerCase()).toMatch(/mascot is travis/);
    expect(TRAVIS_VOICE_LAWS).toMatch(/2 to 4/);
    expect(TRAVIS_INTAKE_CONVERSATION).toMatch(/readyForApproval/);
    expect(TRAVIS_TRUTHFULNESS_RULES).toMatch(/Never invent live prices/);
  });

  it("keeps composed prompts free of em dashes and banned filler", () => {
    for (const text of [
      TRAVIS_CORE_SOUL,
      TRAVIS_VOICE_LAWS,
      TRAVIS_INTAKE_CONVERSATION,
      TRAVIS_TRUTHFULNESS_RULES,
      buildIntakeChatSystemPrompt(),
      buildPlanDraftSystemPrompt(),
    ]) {
      expect(assertPromptHygiene(text)).toEqual([]);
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
