import { describe, expect, it } from "vitest";
import { alignConsensusRefs, extraChatItems, learnedMemberPrefs, planChatAdds, travelerContext, tripAnchors } from "./trip-chat-context";

describe("trip chat context", () => {
  const anchors = tripAnchors({ itinerarySlots: [{ id: "anchor-dinner", kind: "anchor", locked: true, title: "Welcome dinner", dayDate: "2027-03-11", time: "19:00", location: "Alfama" }] }, []);

  it("reads fixed anchors", () => {
    expect(anchors).toEqual([{ id: "anchor-dinner", title: "Welcome dinner", date: "2027-03-11", start: "19:00", place: "Alfama" }]);
  });

  it("labels date proposals as date refs", () => {
    const items = extraChatItems({
      explore: [{ id: "d1", category: "activity", provider: "date_proposal", externalId: null, title: "Mar 12", location: null, metadata: { dateProposal: { depart: "2027-03-12", return: "2027-03-17" } } }],
      anchors, planEntries: [], clientPlan: [], expenses: [{ id: "e1", note: "Taxi", amountCents: 3000, currency: "EUR" }],
    });
    expect(items.map((i) => i.id)).toEqual(["date:d1", "plan:anchor-dinner", "expense:e1"]);
  });

  it("saves plan adds, dedupes, and refuses anchor clashes", () => {
    let n = 0;
    const first = planChatAdds([], [{ title: "Fado night", date: "2027-03-13", time: "21:00", place: "Alfama", kind: "activity" }], anchors, "m1", () => "chatplan-" + (++n));
    expect(first.saved).toHaveLength(1);
    const again = planChatAdds(first.entries, [{ title: "fado night", date: "2027-03-13", time: null, place: null, kind: "activity" }], anchors, "m1", () => "chatplan-" + (++n));
    expect(again.entries).toHaveLength(1);
    expect(again.saved[0].id).toBe(first.saved[0].id);
    const clash = planChatAdds(first.entries, [{ title: "Drinks", date: "2027-03-11", time: "19:00", place: null, kind: "food" }], anchors, "m1", () => "chatplan-" + (++n));
    expect(clash.skipped).toEqual(["Drinks"]);
    expect(clash.entries).toHaveLength(1);
  });

  it("shares traveler interests without contact details", () => {
    const t = travelerContext({
      members: [{ id: "m1", displayName: "Mina", role: "member", travelerType: null }],
      roster: [{ id: "g1", name: "Mina", travelerType: "solo", memberId: "m1", interests: ["fado"], notes: "loves seafood", phoneNumber: "+1000", socials: "@mina" } as any],
      viewerId: "m1",
      memberPrefs: { m1: { dietary: "vegetarian" } },
    });
    expect(t[0]).toMatchObject({ name: "Mina", you: true, interests: ["fado"], learned: { dietary: "vegetarian" } });
    expect(JSON.stringify(t)).not.toContain("+1000");
    expect(JSON.stringify(t)).not.toContain("@mina");
  });

  it("keeps only changed member preferences", () => {
    expect(learnedMemberPrefs({ activities: ["a"] } as any, { activities: ["a"], dietary: "vegan" } as any)).toEqual({ dietary: "vegan" });
  });

  it("maps vote leader refs to UI ids", () => {
    const c = alignConsensusRefs({ consensusPicks: [{ ref: "stay:row-1", title: "Alfama House" }], divisivePicks: [] }, [{ id: "row-1", category: "stay", externalId: null, metadata: { ui: { id: "stay-test-1" } } }]);
    expect((c!.consensusPicks as any)[0].ref).toBe("stay:stay-test-1");
  });
});
