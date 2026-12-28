import { describe, expect, it } from "vitest";
import {
  conflictsWithLockedAnchor,
  extractAnchorsAndWishesFromText,
  itinerarySeedFromProfile,
  scheduleAroundAnchors,
} from "@/lib/ai/itinerary-anchors";
import { extractProfilePatchFromText } from "@/lib/ai/intake-chat";
import {
  buildTripBrief,
  createEmptyTripProfile,
  mergeTripProfile,
  tripBriefToSearchMessage,
} from "@/lib/ai/trip-profile";
import {
  draftToPartialPlan,
  heuristicDraftFromMessage,
} from "@/lib/ai/trip-planner";

describe("wedding trip: locked anchors + wish list", () => {
  it("extracts rehearsal, ceremony, and soft wishes from wedding intake text", () => {
    const prior = createEmptyTripProfile();
    const patch = extractProfilePatchFromText(
      "Going abroad for my friend's wedding in Madrid. Rehearsal dinner Friday, ceremony 2027-06-15 at Palacio de Cibeles. We want to do a tapas crawl and I'd love to see a flamenco show.",
      prior,
    );

    expect(patch.occasion).toBe("wedding");
    expect(patch.anchorEvents?.length).toBeGreaterThanOrEqual(2);
    const titles = (patch.anchorEvents || []).map((a) => a.title.toLowerCase());
    expect(titles.some((t) => t.includes("rehearsal"))).toBe(true);
    expect(titles.some((t) => t.includes("ceremony"))).toBe(true);
    expect(patch.anchorEvents?.every((a) => a.locked === true)).toBe(true);
    const ceremony = patch.anchorEvents?.find((a) =>
      /ceremony/i.test(a.title),
    );
    expect(ceremony?.date).toBe("2027-06-15");
    expect(ceremony?.location).toMatch(/Palacio/i);

    expect(patch.wishList?.length).toBeGreaterThanOrEqual(1);
    const wishTitles = (patch.wishList || []).map((w) => w.title.toLowerCase());
    expect(
      wishTitles.some((t) => /tapas|flamenco/i.test(t)),
    ).toBe(true);
    expect(patch.plannedSchedule?.hasPlans).toBe(true);
  });

  it("merges wish-list updates instead of dropping prior ideas", () => {
    const prior = mergeTripProfile(createEmptyTripProfile(), {
      wishList: [
        {
          id: "wish:tapas-crawl",
          title: "tapas crawl",
          status: "open",
        },
      ],
    });
    const local = extractAnchorsAndWishesFromText(
      "scratch the tapas crawl, instead we'd love to do a market lunch",
      prior,
    );
    const merged = mergeTripProfile(prior, local);
    const tapas = merged.wishList.find((w) => /tapas/i.test(w.title));
    expect(tapas?.status === "dropped" || tapas?.status === "changed").toBe(
      true,
    );
    expect(
      merged.wishList.some(
        (w) => /market lunch/i.test(w.title) && w.status !== "dropped",
      ),
    ).toBe(true);
  });

  it("seeds locked agenda items and schedules free wishes around them", () => {
    const profile = mergeTripProfile(createEmptyTripProfile(), {
      destination: "Madrid",
      destinations: ["Madrid"],
      dates: { start: "2027-06-13", end: "2027-06-17", nights: 4 },
      anchorEvents: [
        {
          id: "anchor:wedding-rehearsal-dinner",
          title: "Wedding rehearsal dinner",
          date: "2027-06-14",
          time: "20:00",
          locked: true,
        },
        {
          id: "anchor:wedding-ceremony",
          title: "Wedding ceremony",
          date: "2027-06-15",
          time: "16:00",
          location: "Palacio de Cibeles",
          locked: true,
        },
      ],
      wishList: [
        { id: "wish:tapas-crawl", title: "tapas crawl", status: "open" },
        { id: "wish:flamenco", title: "flamenco show", status: "kept" },
      ],
    });

    const slots = scheduleAroundAnchors({
      startDate: profile.dates.start,
      endDate: profile.dates.end,
      anchors: profile.anchorEvents,
      wishList: profile.wishList,
    });
    const locked = slots.filter((s) => s.locked && s.kind === "anchor");
    expect(locked).toHaveLength(2);
    expect(locked.every((s) => s.locked)).toBe(true);

    // Free suggestion on ceremony day/time must conflict.
    expect(
      conflictsWithLockedAnchor(
        { dayDate: "2027-06-15", time: "16:00", title: "City tour" },
        profile.anchorEvents,
      ),
    ).toBe(true);
    // Different day is fine.
    expect(
      conflictsWithLockedAnchor(
        { dayDate: "2027-06-16", time: "16:00", title: "City tour" },
        profile.anchorEvents,
      ),
    ).toBe(false);

    const seed = itinerarySeedFromProfile(profile);
    expect(seed.exploreItems.length).toBeGreaterThanOrEqual(3);
    expect(
      seed.exploreItems.filter((i) => i.metadata.locked === true),
    ).toHaveLength(2);
    expect(
      seed.exploreItems.some((i) => /tapas|flamenco/i.test(i.title)),
    ).toBe(true);

    const brief = buildTripBrief(profile);
    const message = tripBriefToSearchMessage(brief);
    expect(message).toMatch(/locked anchors/i);
    expect(message).toMatch(/Wedding ceremony/i);
    expect(message).toMatch(/wish list/i);

    const draft = heuristicDraftFromMessage(
      `${message}, 2027-06-13 to 2027-06-17, flights flexible`,
    );
    expect(draft.lockedAnchors.length).toBeGreaterThanOrEqual(1);
    expect(draft.lockedAnchors.every((a) => a.locked)).toBe(true);

    const plan = draftToPartialPlan(draft, "trip-wedding-test");
    expect(plan.activities.lockedAnchors.length).toBeGreaterThanOrEqual(1);
    expect(
      plan.activities.lockedAnchors.every((a) => a.locked === true),
    ).toBe(true);
  });
});
