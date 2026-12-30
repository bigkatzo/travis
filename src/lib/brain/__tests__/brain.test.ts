import { describe, expect, it, vi } from "vitest";
import {
  currentDate,
  withUserTimeZone,
  proposedDateFloor,
  guardDraftDates,
  ensureYearOnMonthLabel,
  intakeReadiness,
  computeConsensus,
  buildFeedbackState,
  diversifyCuratedPicks,
  flightInventoryTtlSeconds,
  liveFlightOffers,
  dateOptionsContextId,
  buildTripState,
  projectTripStateForMember,
} from "@/lib/brain";
import type { SelectedOption } from "@/lib/ai/option-analysis";
import { EMPTY_TRIP_PROFILE, type TripProfile } from "@/lib/ai/trip-profile";

describe("brain/dates", () => {
  it("computes timezone-correct currentDate across UTC midnight", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-30T03:00:00Z")); // Dec 29 21:00 in Mexico City, Dec 30 12:00 in Tokyo
      const mx = withUserTimeZone("America/Mexico_City", () => currentDate());
      const jp = withUserTimeZone("Asia/Tokyo", () => currentDate());
      expect(mx).toBe("2026-12-29");
      expect(jp).toBe("2026-12-30");
    } finally {
      vi.useRealTimers();
    }
  });

  it("guards draft dates and month labels against past years", () => {
    expect(proposedDateFloor("2026-12-29", "2026-12-29")).toBe("2026-12-29");
    expect(proposedDateFloor("2027-05-10", "2026-12-29") > "2026-12-29").toBe(true);

    const label = ensureYearOnMonthLabel("May", { today: "2026-12-29" });
    expect(label).toBe("May 2027");

    const guarded = guardDraftDates(
      {
        anchorDepart: "2024-05-10",
        anchorReturn: "2024-05-15",
      },
      "2026-12-29",
    );
    expect(guarded.anchorDepart >= "2027-01-01").toBe(true);
    expect(guarded.anchorReturn > guarded.anchorDepart).toBe(true);
  });
});

describe("brain/readiness", () => {
  it("returns consistent nextAction across readiness stages", () => {
    const bareProfile: TripProfile = {
      ...EMPTY_TRIP_PROFILE,
      destination: "Madrid",
      destinations: ["Madrid"],
    };
    const bare = intakeReadiness(bareProfile, [{ role: "user", content: "Madrid" }]);
    expect(bare.nextAction).toBe("ask_required");

    const readyProfile: TripProfile = {
      ...EMPTY_TRIP_PROFILE,
      destination: "Madrid",
      destinations: ["Madrid"],
      origin: "Mexico City",
      origins: ["Mexico City"],
      dates: { start: "2027-05-10", end: "2027-05-16", label: "May 10-16, 2027" },
      attendees: { travelerCount: 7, couples: 0, solos: 7, shared: 0, childrenAges: [] },
      audience: "friends",
      occasion: "wedding",
      activities: ["tapas", "wine bars"],
      buildOffered: true,
    };
    const ready = intakeReadiness(readyProfile, [
      { role: "user", content: "Madrid May 10-16 2027 from Mexico City, 7 friends for a wedding, love tapas and wine bars" },
      { role: "assistant", content: "Want me to build your Madrid trip?" },
      { role: "user", content: "yes build it" },
    ]);
    expect(ready.nextAction).toBe("build");
  });
});

describe("brain/feedback", () => {
  it("distinguishes 1/7 neutral, 5/7 consensus, 2v2 divisive, and vetoed", () => {
    const votes = [
      // 1/7 upvote -> NOT consensus
      { exploreItemId: "a", externalId: "ext-a", category: "stay", title: "Hotel A", memberId: "m1", value: "yes" as const },
      // 5/7 upvotes, 0 downvotes -> consensus (>= ceil(0.6 * 7) = 5)
      ...["m1", "m2", "m3", "m4", "m5"].map((m) => ({
        exploreItemId: "b",
        externalId: "ext-b",
        category: "stay",
        title: "Hotel B",
        memberId: m,
        value: "yes" as const,
        metadata: { ui: { area: "Chamberi" } },
      })),
      // 2 yes, 2 no -> divisive
      ...["m1", "m2"].map((m) => ({
        exploreItemId: "c",
        externalId: "ext-c",
        category: "stay",
        title: "Hotel C",
        memberId: m,
        value: "yes" as const,
      })),
      ...["m3", "m4"].map((m) => ({
        exploreItemId: "c",
        externalId: "ext-c",
        category: "stay",
        title: "Hotel C",
        memberId: m,
        value: "no" as const,
      })),
      // 0 yes, 2 no -> vetoed
      ...["m1", "m2"].map((m) => ({
        exploreItemId: "d",
        externalId: "ext-d",
        category: "flight",
        title: "Red-eye D",
        memberId: m,
        value: "no" as const,
      })),
    ];

    const summary = computeConsensus(votes, 7);
    const byId = Object.fromEntries(summary.map((s) => [s.exploreItemId, s]));
    expect(byId.a.status).not.toBe("consensus");
    expect(byId.b.status).toBe("consensus");
    expect(byId.c.status).toBe("divisive");
    expect(byId.d.status).toBe("vetoed");

    const fb = buildFeedbackState({
      votes,
      totalMembers: 7,
      removedItems: [
        { category: "flight", title: "Red-eye 1", metadata: { ui: { outDep: "23:15", airline: "Iberia" } } },
        { category: "flight", title: "Red-eye 2", metadata: { ui: { outDep: "00:30", airline: "Iberia" } } },
      ],
    });
    expect(fb.learned.avoidRedEyes).toBe(true);
    expect(fb.learned.preferredAreas).toContain("Chamberi");
    expect(fb.consensusPicks.map((c) => c.externalId)).toContain("ext-b");
    expect(fb.byExternalId["ext-d"]?.status).toBe("vetoed");
  });
});

describe("brain/curator", () => {
  it("diversifies 10 near-identical flights into distinct top-5 slots and respects consensus/veto", () => {
    const candidates: SelectedOption[] = [
      // 6 near-identical Iberia nonstop flights at similar price & departure hour
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `ib-${i}`,
        category: "flights" as const,
        fit: 90 - i,
        reason: "Direct Iberia",
        details: { air: "Iberia", p: 920 + i * 5, st: 0, dur: 640, dep: "2027-05-10T18:10", ref: false, r: "MEX-MAD" },
      })),
      // Cheaper Aeromexico option
      {
        id: "am-value",
        category: "flights",
        fit: 86,
        reason: "Best value direct",
        details: { air: "Aeromexico", p: 780, st: 0, dur: 655, dep: "2027-05-10T19:30", ref: false, r: "MEX-MAD" },
      },
      // Fastest Air Europa option
      {
        id: "ux-fast",
        category: "flights",
        fit: 85,
        reason: "Fastest nonstop",
        details: { air: "Air Europa", p: 990, st: 0, dur: 600, dep: "2027-05-10T12:00", ref: false, r: "MEX-MAD" },
      },
      // Refundable KLM option
      {
        id: "kl-flex",
        category: "flights",
        fit: 82,
        reason: "Flexible refundable fare",
        details: { air: "KLM", p: 1050, st: 1, dur: 760, dep: "2027-05-10T21:00", ref: true, r: "MEX-MAD" },
      },
      // Vetoed flight
      {
        id: "vetoed-1",
        category: "flights",
        fit: 95,
        reason: "Cheap",
        details: { air: "Vetoed", p: 600, st: 2, dur: 1100, dep: "2027-05-10T01:00", ref: false, r: "MEX-MAD" },
      },
    ];

    const picks = diversifyCuratedPicks({
      candidates,
      llmPicks: [
        { id: "ib-0", category: "flights", reason: "Great fit" },
        { id: "ib-1", category: "flights", reason: "Also good" },
        { id: "ib-2", category: "flights", reason: "Also good" },
        { id: "vetoed-1", category: "flights", reason: "Cheap" },
      ],
      maxPerCategory: 5,
      consensusByExternalId: {
        "vetoed-1": {
          exploreItemId: "v1",
          externalId: "vetoed-1",
          category: "flight",
          title: "Vetoed Air",
          upvotes: 0,
          maybes: 0,
          downvotes: 3,
          votesCast: 3,
          totalMembers: 5,
          netScore: -0.9,
          confidence: 0.6,
          status: "vetoed",
        },
      },
    });

    const ids = picks.map((p) => p.id);
    expect(ids).not.toContain("vetoed-1");
    expect(ids).toContain("am-value");
    expect(ids).toContain("ux-fast");
    expect(ids).toContain("kl-flex");
    const ibCount = ids.filter((id) => id.startsWith("ib-")).length;
    expect(ibCount).toBeLessThanOrEqual(2);
  });
});

describe("brain/query-planner & state", () => {
  it("scopes dateOptionsContextId per tripId and clamps Duffel TTL to expiresAt", () => {
    expect(dateOptionsContextId("trip-1", "MEX-MAD")).not.toBe(dateOptionsContextId("trip-2", "MEX-MAD"));
    const now = Date.parse("2026-12-30T05:00:00Z");
    const ttl = flightInventoryTtlSeconds(
      [{ expiresAt: "2026-12-30T05:10:00Z" }, { expiresAt: "2026-12-30T05:25:00Z" }],
      now,
    );
    expect(ttl).toBeLessThanOrEqual(600);
    expect(ttl).toBeGreaterThanOrEqual(500);

    const live = liveFlightOffers(
      [
        { id: "expired", expiresAt: "2026-12-30T04:59:00Z" },
        { id: "valid", expiresAt: "2026-12-30T05:20:00Z" },
      ],
      now,
    );
    expect(live.map((o) => o.id)).toEqual(["valid"]);
  });

  it("hides surprise groupProfile for non-captains", () => {
    const state = buildTripState({
      id: "trip-surprise",
      profile: {
        ...EMPTY_TRIP_PROFILE,
        destination: "Madrid",
        destinations: ["Madrid"],
        groupProfile: {
          relationship: "friends",
          people: [{ name: "Alex", interests: [] }],
          keyPeople: [{ person: "Alex", role: "birthday", surprise: true }],
        },
      },
    });
    const forGuest = projectTripStateForMember(state, { isCaptain: false });
    const forCaptain = projectTripStateForMember(state, { isCaptain: true });
    expect(forGuest.groupProfile).toBeNull();
    expect(forGuest.profile.groupProfile).toBeUndefined();
    expect(forCaptain.groupProfile?.keyPeople?.[0]?.surprise).toBe(true);
  });
});
