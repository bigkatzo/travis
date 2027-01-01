import { describe, expect, it } from "vitest";
import {
  forwardItemLink, isItemParam, itemForBooking, itemForExploreRow, itemLinkPath, parseItemLink, parseItemValue,
} from "../../../public/plan/item-links.js";

describe("trip item links", () => {
  it("builds and reads links for live trips and the demo", () => {
    for (const base of ["/t/lis-nav239aa", "/demo/madrid"]) {
      const path = itemLinkPath(base, "stay", "stay-2");
      const url = new URL(path, "https://travis.run");
      expect(url.pathname).toBe(base + "/explore");
      expect(url.searchParams.get("sub")).toBe("stays");
      expect(parseItemLink(url.search)).toEqual({ kind: "stay", id: "stay-2" });
    }
  });

  it("reads legacy item parameters and preserves ids containing colons", () => {
    expect(parseItemLink("?flight=abc")).toEqual({ kind: "flight", id: "abc" });
    expect(parseItemLink("?vote=abc")).toEqual({ kind: null, id: "abc" });
    expect(parseItemValue("date:date-proposal:2027-03-12:2027-03-17")).toEqual({
      kind: "date", id: "date-proposal:2027-03-12:2027-03-17",
    });
    expect(parseItemLink("?sub=stays")).toBeNull();
    expect(isItemParam("sub")).toBe(false);
  });

  it("forwards only the item through legacy redirects", () => {
    expect(forwardItemLink("/t/lis-nav239aa", "?expense=e1&other=x")).toBe(
      "/t/lis-nav239aa?item=expense%3Ae1",
    );
    expect(forwardItemLink("/t/lis-nav239aa", "")).toBe("/t/lis-nav239aa");
  });

  it("maps votes and bookings to their items", () => {
    expect(itemForExploreRow({ id: "d1", category: "activity", provider: "date_proposal" })).toBe("date:d1");
    expect(itemForBooking({ bookingType: "stay", metadataJson: { exploreItemId: "s1", secret: "hidden" } })).toBe("stay:s1");
    expect(itemForBooking({ bookingType: "flight", metadataJson: {} })).toBeNull();
  });
});
