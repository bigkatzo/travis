import { describe, expect, it } from "vitest";
import { curationFocus, shouldCurateNow } from "@/lib/ai/curation-stance";
import { dropUnchosenOptions } from "@/lib/ai/unchosen-options";
import { intakeReadiness } from "@/lib/ai/engagement";
import { createEmptyTripProfile, mergeTripProfile } from "@/lib/ai/trip-profile";

const lisbon = [
  { role: "user", content: "Spending a month working remotely from Lisbon with good Wi-Fi and coworking" },
  { role: "assistant", content: "That sounds like a great plan for Lisbon! Who else is coming on this workation with you?" },
  { role: "user", content: "3 friends" },
  { role: "assistant", content: "Three friends for a remote work month in Lisbon sounds like a blast! Will you all be going in January next year, or did you have another month in mind?" },
  { role: "user", content: "March, i mean me + 3 friends (4 people total)" },
  { role: "assistant", content: "Four friends heading to Lisbon in March for a remote work month. Beyond the coworking and good Wi-Fi, what kind of things are you all hoping to do or experience during your downtime in Lisbon?" },
  { role: "user", content: "Just the classic portugsl experienxe" },
  { role: "assistant", content: "When you say \"classic Portugal,\" are you thinking historic sights and Fado music, or more like exploring neighborhoods, food markets, and enjoying the cafe culture?" },
  { role: "user", content: "You take the lead" },
  { role: "assistant", content: "Are you all more into relaxed evenings, or are you hoping to check out Lisbon's nightlife too?" },
  { role: "user", content: "Bro i just wanna live there for a bit" },
];

const profile = () => mergeTripProfile(createEmptyTripProfile(), {
  destination: "Lisbon",
  destinations: ["Lisbon"],
  origin: "Lisbon",
  origins: ["Lisbon"],
  dates: { label: "March 2027", start: "2027-03-01" },
  attendees: { travelerCount: 4, solos: 0, shared: 4, couples: 0, childrenAges: [] },
  occasion: "workation",
  engagement: { level: "medium", score: 2, signals: [] },
});

describe("curator stance", () => {
  it("treats classic, take the lead and live there as enough to curate", () => {
    expect(shouldCurateNow(lisbon.slice(0, 7))).toBe(true);
    expect(shouldCurateNow(lisbon.slice(0, 9))).toBe(true);
    expect(shouldCurateNow(lisbon)).toBe(true);
  });

  it("asks once about the friends after a classic request, then proposes", () => {
    // Lisbon already asked "Who else is coming", so the classic request goes to the proposal.
    expect(intakeReadiness(profile(), lisbon.slice(0, 7)).nextAction).toBe("confirm_build");
    const noPeopleAsk = lisbon.slice(0, 7).map((m, i) => i === 1 ? { ...m, content: "A month in Lisbon sounds great. When are you thinking?" } : m);
    const r = intakeReadiness(profile(), noPeopleAsk);
    expect(r.nextAction).toBe("ask_curation");
    expect(r.field).toBe("key people");
  });

  it("goes straight to the proposal on hand-offs and deflections", () => {
    for (const end of [9, 11]) {
      expect(intakeReadiness(profile(), lisbon.slice(0, end)).nextAction).toBe("confirm_build");
    }
  });

  it("does not build silently from you take the lead", () => {
    expect(intakeReadiness(profile(), lisbon.slice(0, 9)).nextAction).not.toBe("build");
  });

  it("mixes by default and narrows a specific profile", () => {
    expect(curationFocus(["Just the classic portugal experience"])).toEqual({ mode: "mix" });
    expect(curationFocus([])).toEqual({ mode: "mix" });
    expect(curationFocus(["the relaxed coastal life"])).toEqual({ mode: "focus", profile: "relaxed coastal" });
  });

  it("drops interests that were only options in either/or questions", () => {
    const cleaned = dropUnchosenOptions({
      activities: ["coworking", "classic portuguese experience", "historic sights", "Fado music", "nightlife"],
      groupProfile: { shared: { interests: ["coworking", "nightlife", "cafe culture"] } },
    }, lisbon);
    expect(cleaned.activities).toEqual(["coworking", "classic portuguese experience"]);
    expect((cleaned.groupProfile as { shared: { interests: string[] } }).shared.interests).toEqual(["coworking"]);
  });

  it("keeps an option the traveler picked", () => {
    const msgs = [
      { role: "assistant", content: "Are you thinking historic sights, or nightlife?" },
      { role: "user", content: "nightlife" },
    ];
    const cleaned = dropUnchosenOptions({ activities: ["nightlife", "historic sights"] }, msgs);
    expect(cleaned.activities).toEqual(["nightlife"]);
  });
});
