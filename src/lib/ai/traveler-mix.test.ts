import { describe, expect, it } from "vitest";
import {
  buildTravelerMixPromptBlock,
  computeTravelerMix,
  extractGuestRosterFromText,
  inferTravelerMixFromText,
  isPlaceholderGuestName,
  roomOccupanciesFromMix,
  roomingProbeChips,
  roomingProbeMessage,
} from "@/lib/ai/traveler-mix";
import {
  contextChipsForBeat,
  extractProfilePatchFromText,
} from "@/lib/ai/intake-chat";
import {
  closerSuggestionChips,
  extractPreferredAreaFromText,
} from "@/lib/ai/intake-closer";
import {
  buildTripBrief,
  createEmptyTripProfile,
  mergeTripProfile,
} from "@/lib/ai/trip-profile";
import { broadenPlacePhotoQueries } from "@/lib/providers/place-photos";
import { buildIntakeChatSystemPrompt } from "@/lib/ai/prompts";
import { buildRoomOccupancies } from "@/lib/ai/trip-planner";

describe("traveler mix room math", () => {
  it("maps 1 couple + 1 solo + 3 shared to 6 travelers and correct rooms", () => {
    const mix = computeTravelerMix({ couples: 1, solos: 1, shared: 3 });
    // People: 2 + 1 + 3 = 6. Tab units: 1 + 1 + 3 = 5.
    expect(mix.travelerCount).toBe(6);
    expect(mix.expenseUnits).toBe(5);
    expect(mix.privateRooms).toBe(2);
    expect(mix.sharedSpots).toBe(3);
    expect(mix.summary).toMatch(/1 couple/);
    expect(mix.summary).toMatch(/1 solo/);
    expect(mix.summary).toMatch(/3 shared/);

    const rooms = roomOccupanciesFromMix(mix);
    expect(rooms.filter((r) => r.label === "couple")).toHaveLength(1);
    expect(rooms.filter((r) => r.label === "solo")).toHaveLength(1);
    expect(rooms.filter((r) => r.label === "shared")).toHaveLength(2); // 2+1
  });

  it("buildRoomOccupancies respects shared bucket and solosShareRooms legacy", () => {
    const modern = buildRoomOccupancies({
      couples: 1,
      solos: 1,
      shared: 2,
    });
    expect(modern).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ adults: 2, label: "couple" }),
        expect.objectContaining({ adults: 1, label: "solo" }),
        expect.objectContaining({ adults: 2, label: "shared" }),
      ]),
    );

    const legacy = buildRoomOccupancies({
      solos: 4,
      solosShareRooms: true,
    });
    expect(legacy.filter((r) => r.label === "shared")).toHaveLength(2);
  });
});

describe("placeholder roster leak", () => {
  it("filters User2 Partner1 Guest 3 Couple1Partner adult4", () => {
    expect(isPlaceholderGuestName("User2")).toBe(true);
    expect(isPlaceholderGuestName("Partner1")).toBe(true);
    expect(isPlaceholderGuestName("Guest 3")).toBe(true);
    expect(isPlaceholderGuestName("Couple1Partner")).toBe(true);
    expect(isPlaceholderGuestName("adult4")).toBe(true);
    expect(isPlaceholderGuestName("member1")).toBe(true);
    expect(isPlaceholderGuestName("Eitan")).toBe(false);
    expect(isPlaceholderGuestName("Maia")).toBe(false);
  });
});

describe("Aspen 8 people (3 couples + 2 singles)", () => {
  it("keeps travelerCount 8 with 0 shared and empty roster", () => {
    const text = "Aspen ski trip, 8 people (3 couples + 2 singles)";
    const prior = createEmptyTripProfile();
    const patch = extractProfilePatchFromText(text, prior);
    expect(patch.attendees?.travelerCount).toBe(8);
    expect(patch.attendees?.couples).toBe(3);
    expect(patch.attendees?.solos).toBe(2);
    expect(patch.attendees?.shared || 0).toBe(0);
    expect(patch.travelerMix?.travelerCount).toBe(8);
    expect(patch.travelerMix?.couples).toBe(3);
    expect(patch.travelerMix?.solos).toBe(2);
    expect(patch.travelerMix?.shared).toBe(0);
    expect(patch.guestRoster?.length || 0).toBe(0);

    const mix = computeTravelerMix({
      couples: 3,
      solos: 2,
      shared: 3,
      travelerCount: 8,
    });
    expect(mix.shared).toBe(0);
    expect(mix.travelerCount).toBe(8);
  });

  it("puts Ajax Tavern in userRecommendations", () => {
    const prior = createEmptyTripProfile();
    const patch = extractProfilePatchFromText(
      "Aspen with friends, want to hit Ajax Tavern",
      prior,
    );
    expect(patch.userRecommendations || []).toContain("Ajax Tavern");
  });

  it("syncs partner trip to 2 travelers / 1 couple on both attendees and mix", () => {
    const patch = extractProfilePatchFromText(
      "Medellin in October with my partner for 5 days",
      createEmptyTripProfile(),
    );
    expect(patch.attendees?.couples).toBe(1);
    expect(patch.attendees?.solos || 0).toBe(0);
    expect(patch.attendees?.travelerCount).toBe(2);
    expect(patch.travelerMix?.couples).toBe(1);
    expect(patch.travelerMix?.solos).toBe(0);
    expect(patch.travelerMix?.travelerCount).toBe(2);
  });

  it("counts with 4 friends as 5 travelers on both attendees and mix", () => {
    const patch = extractProfilePatchFromText(
      "Brazil in February with 4 friends for Carnival",
      createEmptyTripProfile(),
    );
    expect(patch.attendees?.travelerCount).toBe(5);
    expect(patch.travelerMix?.travelerCount).toBe(5);
    expect(patch.guestRoster?.length || 0).toBe(0);
  });
});

describe("preferredArea persistence and closing chips", () => {
  it("saves Laureles / Downtown Aspen / Ipanema and uses them for Build my X chips", () => {
    expect(extractPreferredAreaFromText("Base us in Laureles")).toBe("Laureles");
    expect(extractPreferredAreaFromText("Base us in Downtown Aspen")).toBe(
      "Downtown Aspen",
    );
    expect(
      extractPreferredAreaFromText("Ipanema sounds right, keep it boutique"),
    ).toBe("Ipanema");

    const laureles = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Medellín",
      destinations: ["Medellín"],
      preferredArea: "Laureles",
      dates: { label: "October 2027", nights: 4 },
      attendees: { travelerCount: 2, couples: 1, childrenAges: [] },
    });
    const chips = closerSuggestionChips(true, laureles);
    expect(chips[0]).toBe("Build my Laureles trip");
    expect(chips.join(" ")).not.toMatch(/El Poblado trip/i);
    expect(buildTripBrief(laureles).preferredArea).toBe("Laureles");
    expect(buildTripBrief(laureles).summary).toMatch(/Laureles/);

    const aspen = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Aspen",
      destinations: ["Aspen"],
      preferredArea: "Downtown Aspen",
      dates: { label: "February 2027" },
      attendees: { travelerCount: 8, childrenAges: [] },
    });
    expect(closerSuggestionChips(true, aspen)[0]).toBe(
      "Build my Downtown Aspen trip",
    );
    expect(closerSuggestionChips(true, aspen).join(" ")).not.toMatch(
      /Build my Ajax trip/i,
    );
  });

  it("broadens place photo queries for neighborhood misses", () => {
    expect(
      broadenPlacePhotoQueries({
        name: "Santa Teresa",
        photoQuery: "Santa Teresa Rio de Janeiro hillside villas",
        city: "Rio de Janeiro",
      }),
    ).toEqual(
      expect.arrayContaining([
        "Santa Teresa neighborhood Rio de Janeiro",
        "Rio de Janeiro Santa Teresa",
      ]),
    );
  });
});

describe("named guest extraction", () => {
  it("parses Eitan solo + Rafa/Maia couple + rest share", () => {
    const text =
      "We are 8. Eitan is solo, Rafa travels with Maia, the rest of us can share";
    const roster = extractGuestRosterFromText(text);
    expect(roster.find((g) => g.name === "Eitan")?.travelerType).toBe("solo");
    const rafa = roster.find((g) => g.name === "Rafa");
    expect(rafa?.travelerType).toBe("couple");
    expect(rafa?.partnerName).toBe("Maia");

    const slice = inferTravelerMixFromText(text, {
      roster,
      travelerCountHint: 8,
    });
    expect(slice.travelerMix?.couples).toBe(1);
    expect(slice.travelerMix?.solos).toBe(1);
    expect(slice.travelerMix?.shared).toBe(5); // 8 - 2 - 1
    expect(slice.travelerMix?.travelerCount).toBe(8);
  });
});

describe("friend-style rooming probe", () => {
  it("probes rooming for ski boys of 8 without inventing couples", () => {
    const prior = createEmptyTripProfile();
    const patch = extractProfilePatchFromText(
      "ski trip with the boys, we are 8",
      prior,
    );
    expect(patch.attendees?.travelerCount).toBe(8);
    expect(patch.attendees?.couples || 0).toBe(0);
    expect(patch.needsRoomingProbe).toBe(true);

    const msg = roomingProbeMessage({
      travelerCount: 8,
      vibe: "ski",
      purpose: "boys_trip",
    });
    expect(msg).toMatch(/sharing rooms/i);
    expect(msg).toMatch(/chalet|hostel/i);
    expect(msg).not.toContain("\u2014");

    const chips = roomingProbeChips({ ski: true });
    expect(chips).toHaveLength(3);
    expect(chips.join(" ")).toMatch(/sharing/i);

    const profile = { ...prior, ...patch, audience: "friends" as const };
    const beatChips = contextChipsForBeat("rooming", profile as never);
    expect(beatChips).toHaveLength(3);
  });

  it("injects traveler mix into intake system prompt", () => {
    const prompt = buildIntakeChatSystemPrompt({
      travelerMix: computeTravelerMix({ couples: 1, solos: 1, shared: 4 }),
      guestRoster: [
        {
          id: "guest:eitan",
          name: "Eitan",
          travelerType: "solo",
        },
        {
          id: "guest:rafa",
          name: "Rafa",
          travelerType: "couple",
          partnerName: "Maia",
        },
      ],
    });
    expect(prompt).toMatch(/Traveler types/);
    expect(prompt).toMatch(/Eitan is solo/);
    expect(prompt).toMatch(/Rafa travels with Maia/);
    expect(prompt).not.toContain("\u2014");
    expect(buildTravelerMixPromptBlock({})).toMatch(/solo:/);
  });
});
