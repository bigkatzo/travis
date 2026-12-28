import { describe, expect, it } from "vitest";
import { buildVoteSnapshot } from "./membership";

describe("buildVoteSnapshot", () => {
  it("aggregates tallies and voter names per explore item", () => {
    const snapshot = buildVoteSnapshot([
      {
        exploreItemId: "item-1",
        memberId: "m1",
        value: "yes",
        note: "love it",
        updatedAt: new Date("2027-01-01T00:00:00.000Z"),
        displayName: "Arik",
      },
      {
        exploreItemId: "item-1",
        memberId: "m2",
        value: "no",
        note: null,
        updatedAt: "2027-01-01T01:00:00.000Z",
        displayName: "Batya",
      },
      {
        exploreItemId: "item-2",
        memberId: "m1",
        value: "maybe",
        note: "",
        updatedAt: null,
        displayName: "Arik",
      },
    ]);

    expect(snapshot.votes.m1?.["item-1"]).toEqual({
      vote: "yes",
      comment: "love it",
      at: "2027-01-01T00:00:00.000Z",
    });
    expect(snapshot.votes.m2?.["item-1"]?.vote).toBe("no");
    expect(snapshot.tallies["item-1"]).toEqual({
      yes: 1,
      maybe: 0,
      no: 1,
      voters: [
        { memberId: "m1", displayName: "Arik", value: "yes" },
        { memberId: "m2", displayName: "Batya", value: "no" },
      ],
    });
    expect(snapshot.tallies["item-2"]?.maybe).toBe(1);
    expect(snapshot.tallies["item-2"]?.voters[0]?.displayName).toBe("Arik");
  });

  it("returns empty maps for an empty ballot", () => {
    expect(buildVoteSnapshot([])).toEqual({ votes: {}, tallies: {} });
  });
});
