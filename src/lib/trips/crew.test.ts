import { describe, expect, it } from "vitest";
import type { TripProfile } from "@/lib/ai/trip-profile";
import { createEmptyTripProfile } from "@/lib/ai/trip-profile";
import { travelerCuration } from "@/lib/ai/traveler-curation";
import {
  crewMixCounts, crewSize, mapMetadataCrew, mapTripCrew, publicCrewHint,
  recordManualCrewEdit, redactCrewPayload,
} from "./crew";

describe("trip traveler profiles", () => {
  it("creates one named profile per traveler and marks the captain as claimed", () => {
    const profile: Partial<TripProfile> = {
      attendees: { travelerCount: 3, childrenAges: [7], couples: 1 },
      groupProfile: {
        relationship: "family",
        people: [
          { name: "Sara", relation: "wife", interests: ["museums"], notes: "vegetarian" },
          { name: "Leo", relation: "son", interests: ["swimming"], notes: "7 years old" },
        ],
        keyPeople: [],
      },
    };
    const roster = mapTripCrew({ profile, partySize: 3, captainName: "Arik" });
    expect(crewSize(roster)).toBe(3);
    expect(roster.map((g) => g.name)).toEqual(["Arik", "Sara", "Leo"]);
    expect(roster[0]).toMatchObject({ claimStatus: "captain", ageGroup: "adult", rooming: "couple" });
    expect(roster[1]).toMatchObject({ claimStatus: "open", relationship: "wife", ageGroup: "adult", rooming: "couple", interests: ["museums"], dietary: "vegetarian" });
    expect(roster[2]).toMatchObject({ claimStatus: "open", ageGroup: "child", age: 7, relationship: "son" });
    expect(crewMixCounts(roster)).toEqual({ couples: 1, solos: 0, shared: 1 });
  });

  it("fills the remaining seats with placeholders", () => {
    const roster = mapTripCrew({
      profile: { groupProfile: { people: [{ name: "Rafa", relation: "friend", interests: [] }], keyPeople: [] } },
      partySize: 4,
      captainName: "Arik",
    });
    expect(roster.map((g) => g.name)).toEqual(["Arik", "Rafa", "Traveler 1", "Traveler 2"]);
    expect(roster.filter((g) => g.placeholder).map((g) => g.shortLabel)).toEqual(["T1", "T2"]);
    expect(crewSize(roster)).toBe(4);
    expect(mapMetadataCrew({}, { partySize: 0 })).toEqual([]);
  });

  it("creates four typed placeholders and maps later names onto them", () => {
    const profile: Partial<TripProfile> = {
      attendees: { travelerCount: 4, adults: 2, childrenAges: [8, 5], shared: 4 },
    };
    const initial = mapTripCrew({ profile, partySize: 4 }).map((g, i) => ({ ...g, memberId: "member-" + (i + 1) }));
    expect(initial.map((g) => g.name)).toEqual(["Traveler 1", "Traveler 2", "Traveler 3", "Traveler 4"]);
    expect(initial.map((g) => g.ageGroup)).toEqual(["adult", "adult", "child", "child"]);
    expect(initial.slice(2).map((g) => g.age)).toEqual([8, 5]);
    expect(initial.every((g) => g.rooming === "shared")).toBe(true);

    const merged = mapTripCrew({
      profile,
      partySize: 4,
      captainName: "Arik",
      existing: initial,
      messages: ["it's me, Ana, and the kids Leo and Mia"],
    });
    expect(merged.map((g) => [g.name, g.ageGroup])).toEqual([
      ["Arik", "adult"], ["Ana", "adult"], ["Leo", "child"], ["Mia", "child"],
    ]);
    expect(merged.map((g) => g.memberId)).toEqual(["member-1", "member-2", "member-3", "member-4"]);
    expect(merged.slice(2).map((g) => g.age)).toEqual([8, 5]);
    expect(merged.every((g) => !g.placeholder && g.rooming === "shared")).toBe(true);
    expect(crewSize(merged)).toBe(4);
    expect(mapTripCrew({
      profile, partySize: 4, captainName: "Arik", existing: merged,
      messages: ["it's me, Ana, and the kids Leo and Mia"],
    })).toEqual(merged);
  });

  it("merges new chat names without overwriting manual or claimed profiles", () => {
    const initial = mapMetadataCrew({
      travelerCount: 5,
      captainName: "Arik",
      intakeProfile: { groupProfile: { people: [{ name: "Rafa", relation: "friend", interests: [] }], keyPeople: [] } },
    });
    const submitted = initial
      .filter((g) => g.name !== "Rafa")
      .map((g) => g.name === "Traveler 1" ? { ...g, name: "David" } : g);
    const edited = recordManualCrewEdit(initial, submitted);
    expect(edited.removed).toEqual(["Rafa"]);
    const roster = mapMetadataCrew({
      travelerCount: 4,
      captainName: "Arik",
      guestRoster: edited.roster.map((g) => g.name === "Traveler 2" ? {
        ...g, name: "Jaime", placeholder: false, claimStatus: "claimed",
      } : g),
      crewRemoved: edited.removed,
      intakeProfile: { groupProfile: {
        people: [
          { name: "Rafa", relation: "friend", interests: [] },
          { name: "David", relation: "brother", interests: ["surfing"] },
        ],
        keyPeople: [],
      } },
      travisChat: [{ role: "user", content: "My friend Maya is coming too" }],
    });
    expect(roster.map((g) => g.name)).toEqual(["Arik", "David", "Jaime", "Maya"]);
    expect(roster.find((g) => g.name === "David")).toMatchObject({ source: "manual" });
    expect(roster.find((g) => g.name === "David")?.relationship).toBeUndefined();
    expect(crewSize(roster)).toBe(4);
  });

  it("hides surprise travelers and private notes from everyone except the captain", () => {
    const roster = mapTripCrew({
      profile: { groupProfile: {
        people: [
          { name: "Eitan", relation: "groom", interests: ["music"] },
          { name: "Rafa", relation: "friend", interests: ["hiking"] },
        ],
        keyPeople: [{ person: "Eitan", role: "birthday", surprise: true }],
      } },
      partySize: 3,
      captainName: "Arik",
    }).map((g, i) => ({ ...g, memberId: "m" + i }));
    const payload = {
      metadata: { guestRoster: roster },
      members: roster.map((g) => ({ id: g.memberId, displayName: g.name })),
    };
    expect(redactCrewPayload(payload, roster, true)).toEqual(payload);
    const visible = JSON.stringify(redactCrewPayload(payload, roster, false));
    expect(visible).not.toContain("Eitan");
    expect(visible).not.toContain("hiking");
    expect(publicCrewHint(roster.find((g) => g.name === "Eitan"))).toBeNull();
    expect(publicCrewHint(roster.find((g) => g.name === "Rafa"))).toBe("Friend");
  });
});

describe("learning about travelers in conversation", () => {
  const profile = (): TripProfile => ({
    ...createEmptyTripProfile(),
    attendees: { travelerCount: 4, adults: 2, childrenAges: [8, 5] },
    engagement: { score: 2, level: "medium", signals: [] },
  });

  it("offers one names topic and skips it for low engagement or other members", () => {
    const messages = [{ role: "user", content: "We're 2 adults and 2 kids" }];
    expect(travelerCuration(profile(), messages)).toMatchObject({ topic: "key people" });
    expect(travelerCuration({ ...profile(), engagement: { score: 1, level: "low", signals: [] } }, messages)).toBeNull();
    expect(travelerCuration({ ...profile(), engagement: { score: 0, level: "low", signals: [] } }, messages, { inTrip: true })).toBeNull();
    expect(travelerCuration(profile(), messages, { inTrip: true, captain: false })).toBeNull();
    expect(travelerCuration({ ...profile(), attendees: { travelerCount: 1, childrenAges: [] } }, messages)).toBeNull();
  });

  it("captures a list of names given in reply to Travis without repeating the question", () => {
    const roster = mapMetadataCrew({
      travelerCount: 4,
      captainName: "Arik",
      intakeProfile: profile(),
      travisChat: [
        { role: "assistant", content: "What are the names of everyone coming?" },
        { role: "user", content: "Ana, Leo and Mia" },
      ],
    });
    expect(roster.map((g) => g.name)).toEqual(["Arik", "Ana", "Leo", "Mia"]);
    const next = travelerCuration(profile(), [
      { role: "assistant", content: "What are the names of everyone coming?" },
      { role: "user", content: "They'll share later" },
      { role: "assistant", content: "There's a great market nearby." },
    ]);
    expect(next).toBeNull();
  });
});
