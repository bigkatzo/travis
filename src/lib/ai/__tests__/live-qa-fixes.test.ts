import { vi } from "vitest";
import { intakeModel } from "@/lib/ai/__tests__/intake-model-mock";

vi.mock("@/lib/ai/gateway", async (original) => {
  return (await import("@/lib/ai/__tests__/intake-model-mock")).mockGateway(original);
});
vi.mock("@/lib/browse/research", async (original) => {
  return (await import("@/lib/ai/__tests__/intake-model-mock")).mockResearch(original);
});

import { describe, expect, it } from "vitest";
import {
  extractProfilePatchFromText,
  runIntakeChatTurn,
} from "@/lib/ai/intake-chat";
import {
  buildRoomOccupancies,
  draftToPartialPlan,
  heuristicDraftFromMessage,
} from "@/lib/ai/trip-planner";
import {
  buildTripBrief,
  createEmptyTripProfile,
  extractUserRecommendations,
  mergeTripProfile,
  tripBriefToSearchMessage,
} from "@/lib/ai/trip-profile";
import { resolveTierModels, TIER_DEFAULTS } from "@/lib/ai/gateway";
import { resolveImageTierModels } from "@/lib/ai/image-router";
import { flightSearchDestinations } from "@/lib/providers/flight-hubs";

describe("live QA: free-tier gateway model routing", () => {
  it("routes fast/structured through free-tier-first chains that include glm-5.4", () => {
    expect(TIER_DEFAULTS.fast.primary).toBe("zai/glm-5.3-flash");
    expect(resolveTierModels("fast")).toContain("zai/glm-5.4");
    expect(TIER_DEFAULTS.structured.primary).toBe("zai/glm-5.4");
    expect(resolveTierModels("structured")[0]).toBe("zai/glm-5.4");
    expect(resolveTierModels("structured")).toContain("zai/glm-5.3-flash");
    expect(resolveImageTierModels("cover")[0]).toBe("bfl/flux-2-klein-4b");
    expect(resolveImageTierModels("cover")).toContain("bfl/flux-3.1-image");
  });
});

describe("live QA: local-heuristic origin vs destination", () => {
  it('keeps Aspen as destination when message says "from Mexico City"', () => {
    const patch = extractProfilePatchFromText(
      "Aspen mid February from Mexico City with friends",
      createEmptyTripProfile(),
      { today: "2026-12-28" },
    );
    expect(patch.destination).toBe("Aspen");
    expect(patch.origin).toBe("Mexico City");
    expect(patch.audience).toBe("friends");
  });

  it("never overwrites an already-extracted destination with origin", async () => {
    Object.assign(intakeModel, { reply: "Got it. Aspen is great for skiing, do you want powder days or a mix of ski and downtime?" });
    const turn = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Aspen mid February from Mexico City with friends",
        },
      ],
    });
    expect(turn.profile.destination).toBe("Aspen");
    expect(turn.profile.origin).toBe("Mexico City");
    expect(turn.assistantMessage).not.toMatch(
      /^(Understood|Got it|Noted|Sounds great)\b/i,
    );
    expect(turn.assistantMessage).not.toMatch(/^Mexico City with friends/i);
    expect(turn.assistantMessage.toLowerCase()).toMatch(
      /powder|apres|ski|pace|mix/,
    );
  });
});

describe("live QA: traveler mix across turns", () => {
  it("preserves 8 travelers and computes shared leftovers from named rooming", () => {
    const prior = mergeTripProfile(
      createEmptyTripProfile(),
      extractProfilePatchFromText(
        "ski trip with the boys, we are 8",
        createEmptyTripProfile(),
      ),
    );
    expect(prior.attendees.travelerCount).toBe(8);
    expect(prior.needsRoomingProbe).toBe(true);

    const patch = extractProfilePatchFromText(
      "Eitan is solo, Rafa travels with Maia, the rest of us can share",
      prior,
    );
    expect(patch.attendees?.travelerCount).toBe(8);
    expect(patch.travelerMix?.couples).toBe(1);
    expect(patch.travelerMix?.solos).toBe(1);
    expect(patch.travelerMix?.shared).toBe(5);
    expect(patch.travelerMix?.travelerCount).toBe(8);
  });

  it("asks the natural rooming probe once destination/vibe are known", async () => {
    Object.assign(intakeModel, { reply: "Are the boys sharing rooms or getting their own?", chips: ["Sharing rooms", "Own rooms"] });
    const turn = await runIntakeChatTurn({
      messages: [
        {
          role: "user",
          content: "Aspen ski trip with the boys, we are 8",
        },
      ],
    });
    expect(turn.profile.needsRoomingProbe).toBe(true);
    expect(turn.profile.attendees.travelerCount).toBe(8);
    expect(turn.profile.destination).toBe("Aspen");
    expect(turn.assistantMessage).toMatch(/sharing rooms|own/i);
    expect(turn.suggestions.join(" ")).toMatch(/sharing|own|chalet/i);
  });
});

describe("live QA: friend recommendation extraction", () => {
  it("extracts buddy / friend recommended places", () => {
    expect(
      extractUserRecommendations("my buddy told me to check out Ajax Tavern"),
    ).toEqual(["Ajax Tavern"]);
    expect(
      extractUserRecommendations("a friend recommended Compal Chava"),
    ).toEqual(["Compal Chava"]);
    expect(
      extractUserRecommendations("my friend told me to go to Compa Chava"),
    ).toEqual(["Compa Chava"]);
  });

  it("extracts named venues / excursions without friend framing", () => {
    expect(
      extractUserRecommendations("want to hit Ajax Tavern and do Guatape"),
    ).toEqual(expect.arrayContaining(["Ajax Tavern", "Guatape"]));
    expect(extractUserRecommendations("beach and nightlife")).toEqual([]);
  });
});

describe("live QA: plan-from-chat stay room math from travelerMix", () => {
  it("builds couple + solo + shared rooms instead of N solo rooms", () => {
    const rooms = buildRoomOccupancies({
      couples: 1,
      solos: 1,
      shared: 5,
    });
    expect(rooms.filter((r) => r.label === "couple")).toHaveLength(1);
    expect(rooms.filter((r) => r.label === "solo")).toHaveLength(1);
    expect(rooms.filter((r) => r.label === "shared")).toHaveLength(3); // 2+2+1
    expect(rooms.reduce((sum, r) => sum + r.adults, 0)).toBe(8);
  });

  it("parses mix summary from search message into draft.shared", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      origin: "Mexico City",
      destination: "Aspen",
      dates: {
        start: "2027-02-10",
        end: "2027-02-17",
        nights: 7,
        flexibility: "open",
      },
      attendees: {
        travelerCount: 8,
        couples: 1,
        solos: 1,
        shared: 5,
        childrenAges: [],
      },
      travelerMix: {
        couples: 1,
        solos: 1,
        shared: 5,
        travelerCount: 8,
        expenseUnits: 7,
        privateRooms: 2,
        sharedSpots: 5,
        summary: "1 couple, 1 solo, 5 shared · 8 travelers · 2 private rooms + 5 shared spots",
        roomsLabel: "2 private rooms + 5 shared spots",
      },
      audience: "friends",
      vibe: "nature_adventure",
    });
    const brief = buildTripBrief(profile);
    const message = tripBriefToSearchMessage(brief);
    expect(message).toMatch(/1 couple/);
    expect(message).toMatch(/1 solo/);
    expect(message).toMatch(/5 shared/);

    const draft = heuristicDraftFromMessage(message);
    expect(draft.couples).toBe(1);
    expect(draft.solos).toBe(1);
    expect(draft.shared).toBe(5);
    expect(draft.travelers).toBe(8);

    const partial = draftToPartialPlan(draft, "trip_aspen_qa");
    expect(partial.party.shared).toBe(5);
    expect(partial.party.rooms.filter((r) => r.label === "solo")).toHaveLength(1);
    expect(partial.party.rooms.length).toBe(5); // 1 couple + 1 solo + 3 shared
    expect(partial.party.adults).toBe(8);
  });
});

describe("live QA: regional ski hub flight fallbacks", () => {
  it("searches ASE then DEN/EGE for Aspen-style queries", () => {
    expect(flightSearchDestinations("ASE")).toEqual(["ASE", "DEN", "EGE"]);
  });
});
