import { vi } from "vitest";
import { intakeModel } from "@/lib/ai/__tests__/intake-model-mock";

vi.mock("@/lib/ai/gateway", async (original) => {
  return (await import("@/lib/ai/__tests__/intake-model-mock")).mockGateway(original);
});
vi.mock("@/lib/browse/research", async (original) => {
  return (await import("@/lib/ai/__tests__/intake-model-mock")).mockResearch(original);
});

import { describe, expect, it } from "vitest";
import { intakeReadiness } from "@/lib/ai/engagement";
import { runIntakeChatTurn } from "@/lib/ai/intake-chat";
import { runExtractRole, runVoiceRole } from "@/lib/ai/intake-roles";
import { createEmptyTripProfile, type TripProfile } from "@/lib/ai/trip-profile";

type Msg = { role: "user" | "assistant"; content: string };

describe("Iceland intake party regression", () => {
  it("keeps the party unknown until confirmed and never asks again after it is answered", async () => {
    let profile: TripProfile = createEmptyTripProfile();
    const messages: Msg[] = [];
    const turns: Array<[string, string]> = [
      ["Chasing the northern lights and visiting hot springs in Iceland", "Are you flying out of Mexico City?"],
      ["from Madrid", "One solo traveler chasing the Northern Lights and hot springs in Iceland, flying out of Madrid. Who's joining you on this adventure?"],
      ["yes", "Then it's one solo traveler out of Madrid for now. Are you looking to travel with a group, or is this a personal adventure for just yourself?"],
      ["i literally just said solo", "How long are you thinking of staying in Iceland?"],
    ];

    for (const [index, [user, reply]] of turns.entries()) {
      messages.push({ role: "user", content: user });
      // The extractor wrongly defaults to one traveler on the early turns.
      intakeModel.extract = {
        destination: "Iceland",
        travelersCount: 1,
        groupProfile: { relationship: "solo", people: [], keyPeople: [] },
      };
      intakeModel.reply = reply;
      const result = await runIntakeChatTurn({ messages, profile });
      profile = result.profile;
      const voice = intakeModel.voice.at(-1)!;
      const input = JSON.parse(voice.prompt);

      if (index < 2) {
        expect(input.known.travelers).toBeNull();
        expect(input.known.groupProfile?.relationship).not.toBe("solo");
        expect(input.readiness.answered.party).toBe(false);
        expect(result.readiness?.required.party).toBe(false);
        expect(profile.attendees.travelerCount).toBeUndefined();
        expect(profile.attendees.adults).toBeUndefined();
        expect(profile.travelerMix?.travelerCount || 0).toBe(0);
        expect(profile.groupProfile?.relationship).not.toBe("solo");
        expect(result.profilePatch.attendees?.travelerCount).toBeUndefined();
      } else {
        expect(input.known.travelers).toBe(1);
        expect(input.readiness.answered.party).toBe(true);
        expect(["dates", "duration"]).toContain(input.readiness.field);
        expect(input.groupDiscovery).toBe("wait");
        expect(intakeReadiness(profile, messages).partySize).toBe(1);
        expect(profile.attendees.travelerCount).toBe(1);
      }
      if (index === 1) expect(input.readiness.field).toBe("party");
      expect(result.readyToBuild).toBe(false);
      expect(voice.system).toContain("No apologies or help-desk filler");
      expect(voice.system).toContain("Do not restate the whole brief");
      messages.push({ role: "assistant", content: reply });
    }
  });

  it("resolves an explicit correction to solo when the earlier yes was unresolved", () => {
    const messages: Msg[] = [
      { role: "user", content: "Chasing the northern lights and visiting hot springs in Iceland" },
      { role: "assistant", content: "Are you flying out of Mexico City?" },
      { role: "user", content: "from Madrid" },
      { role: "assistant", content: "Who's joining you on this adventure?" },
      { role: "user", content: "yes" },
      { role: "assistant", content: "Are you looking to travel with a group, or is this a personal adventure for just yourself?" },
      { role: "user", content: "i literally just said solo" },
    ];
    const readiness = intakeReadiness(createEmptyTripProfile(), messages);
    expect(readiness.partySize).toBe(1);
    expect(readiness.required.party).toBe(true);
    expect(["dates", "duration"]).toContain(readiness.field);
  });

  it("allows one closed clarification for an ambiguous answer, then moves on", () => {
    const profile = createEmptyTripProfile();
    const messages: Msg[] = [
      { role: "user", content: "Visiting Iceland, flying from Madrid" },
      { role: "assistant", content: "Who's joining you on this adventure?" },
      { role: "user", content: "yes" },
    ];
    expect(intakeReadiness(profile, messages)).toMatchObject({ field: "party", partyClarification: true });
    expect(intakeReadiness(profile, messages).partySize).toBeUndefined();

    const clarified = [...messages, { role: "assistant", content: "Just you, or is someone coming along?" }];
    expect(intakeReadiness(profile, [...clarified, { role: "user", content: "just me" }]).partySize).toBe(1);

    const unresolved = intakeReadiness(profile, [...clarified, { role: "user", content: "yes" }]);
    expect(unresolved.partySize).toBeUndefined();
    expect(unresolved.partyClarification).toBeUndefined();
    expect(["dates", "duration"]).toContain(unresolved.field);
    expect(unresolved.missing).toContain("party");
  });

  it("interprets yes and no from closed party questions", () => {
    const profile = createEmptyTripProfile();
    const answer = (question: string, reply: string) =>
      intakeReadiness(profile, [
        { role: "user", content: "Visiting Iceland, flying from Madrid" },
        { role: "assistant", content: question },
        { role: "user", content: reply },
      ]);
    expect(answer("Are you going solo?", "yes").partySize).toBe(1);
    expect(answer("Are you going solo?", "no").partySize).toBeUndefined();
    expect(answer("Is anyone else coming?", "no").partySize).toBe(1);
    expect(answer("Is anyone else coming?", "yes")).toMatchObject({ field: "party", reason: expect.stringContaining("how many") });
    expect(answer("Are you going with your partner?", "yes").partySize).toBe(2);
  });

  it("clears an assumed party from an older draft before either model sees it", async () => {
    const profile = createEmptyTripProfile();
    profile.attendees = { childrenAges: [], travelerCount: 1, adults: 1 };
    profile.audience = "solo";
    profile.groupProfile = { relationship: "solo", people: [], keyPeople: [] };
    const messages: Msg[] = [
      { role: "user", content: "Visiting Iceland" },
      { role: "assistant", content: "Are you flying out of Mexico City?" },
      { role: "user", content: "from Madrid" },
    ];
    intakeModel.reply = "My apologies! Who is coming along?";
    await runExtractRole({ messages, prior: profile });
    await runVoiceRole({ messages, prior: profile });
    const extracted = JSON.parse(intakeModel.structured.at(-1)!.prompt);
    expect(extracted.priorProfileSummary.travelers).toBeUndefined();
    expect(extracted.priorProfileSummary.groupProfile?.relationship).not.toBe("solo");
    const voiced = JSON.parse(intakeModel.voice.at(-1)!.prompt);
    expect(voiced.known.travelers).toBeNull();

    const result = await runIntakeChatTurn({ messages, profile });
    expect(result.profile.attendees.adults).toBeUndefined();
    expect(result.profile.attendees.travelerCount).toBeUndefined();
    expect(result.profile.audience).toBeUndefined();
    expect(result.profile.groupProfile?.relationship).not.toBe("solo");
    expect(result.assistantMessage).toBe("Who is coming along?");
  });
});
