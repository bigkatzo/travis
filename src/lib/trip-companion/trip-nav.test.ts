import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  DEMO_TRIP_CONTEXT,
  tripContextFromSearch,
  tripNavPath,
  tripSubpagePath,
  type TripNavEntry,
} from "./trip-nav";

const app = readFileSync(new URL("../../../public/plan/app.js", import.meta.url), "utf8");

describe("trip subpage navigation", () => {
  it("keeps standalone pages without trip context unchanged", () => {
    for (const search of ["", "?embed=1", "?trip=", "?trip=https%3A%2F%2Fexample.com", "?trip=..%2Fapp"]) {
      expect(tripContextFromSearch(search)).toBeNull();
    }
    expect(tripSubpagePath("/keys", null)).toBe("/demo/madrid/keys");
    expect(tripSubpagePath("/wallet", null)).toBe("/demo/madrid/wallet");
  });

  it("returns each subpage entry to the same trip", () => {
    const trip = tripContextFromSearch("?trip=lis-9t9rp6hq&embed=1")!;
    const expected: Partial<Record<TripNavEntry, string>> = {
      home: "/t/lis-9t9rp6hq",
      explore: "/t/lis-9t9rp6hq/explore",
      plan: "/t/lis-9t9rp6hq/plan",
      tab: "/t/lis-9t9rp6hq/tab",
      votes: "/t/lis-9t9rp6hq/votes",
      map: "/t/lis-9t9rp6hq/map",
      keys: "/t/lis-9t9rp6hq/keys",
      trips: "/app",
      invite: "/t/lis-9t9rp6hq?tripMenu=invite",
      settings: "/t/lis-9t9rp6hq?tripMenu=settings",
      help: "/t/lis-9t9rp6hq?tripMenu=help",
      terms: "/terms?trip=lis-9t9rp6hq",
      privacy: "/privacy?trip=lis-9t9rp6hq",
    };
    for (const [entry, href] of Object.entries(expected)) {
      expect(tripNavPath(trip, entry as TripNavEntry)).toBe(href);
    }
  });

  it("carries context between companion pages and keeps trips separate", () => {
    let trip = tripContextFromSearch("?trip=lis-9t9rp6hq");
    for (const path of ["/map", "/wallet", "/keys", "/terms", "/privacy"] as const) {
      const url = new URL(tripSubpagePath(path, trip), "https://travis.test");
      // Nested companion paths carry the trip in the path; the rewrite adds ?trip= for the page.
      const nested = url.pathname.match(/^\/t\/([A-Za-z0-9_-]+)\/(?:map|keys|wallet)$/);
      trip = nested ? nested[1] : tripContextFromSearch(url.search);
    }
    expect(trip).toBe("lis-9t9rp6hq");
    expect(tripNavPath("tul-abc123", "plan")).toBe("/t/tul-abc123/plan");
  });

  it("maps Madrid demo aliases back to the demo trip", () => {
    for (const code of [DEMO_TRIP_CONTEXT, "madr27", "mad-9k4x7p2q"]) {
      const trip = tripContextFromSearch("?trip=" + code)!;
      expect(trip).toBe(DEMO_TRIP_CONTEXT);
      expect(tripNavPath(trip, "home")).toBe("/demo/madrid");
      expect(tripNavPath(trip, "votes")).toBe("/demo/madrid/votes");
    }
  });

  it("adds the current trip to links leaving the planner", () => {
    const start = app.indexOf("const tripSubpageLinks =");
    const end = app.indexOf("/* Mobile: the header Travis icon opens a side panel");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    function setup(path: string, embedded = "", active = "") {
      const make = (initial: string) => {
        let href = initial;
        return {
          getAttribute: () => href,
          setAttribute: (_: string, value: string) => { href = value; },
        };
      };
      const links = [make("/keys"), make("/terms"), make("/privacy"), make("/app"), make("https://example.com/keys")];
      const win = { location: { origin: "https://travis.test" } } as Record<string, unknown>;
      win.top = win;
      const context = {
        URL,
        window: win,
        location: { origin: "https://travis.test" },
        workspacePathname: () => path,
        embeddedLiveSlug: () => embedded,
        live: { slug: active },
        document: {
          querySelectorAll: () => links.slice(0, 3),
          addEventListener: () => {},
        },
      };
      runInNewContext(app.slice(start, end) + "\ntripSubpageLinks.context;", context);
      return links.map((l) => l.getAttribute());
    }

    expect(setup("/t/lis-9t9rp6hq/plan")).toEqual([
      "/t/lis-9t9rp6hq/keys",
      "/terms?trip=lis-9t9rp6hq",
      "/privacy?trip=lis-9t9rp6hq",
      "/app",
      "https://example.com/keys",
    ]);
    expect(setup("/plan/index.html", "tul-abc123")[0]).toBe("/t/tul-abc123/keys");
    expect(setup("/demo/madrid")[0]).toBe("/demo/madrid/keys");
  });
  it("remembers browsing the Madrid demo without a profile only for that session", () => {
    const start = app.indexOf("const DEMO_BROWSE_KEY");
    const end = app.indexOf("function showPicker()");
    const skipStart = app.indexOf('document.getElementById("pickerSkip").addEventListener');
    const skipEnd = app.indexOf('document.getElementById("pickerShareBtn")');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(skipStart).toBeGreaterThan(-1);
    expect(skipEnd).toBeGreaterThan(skipStart);

    function load(storage: Map<string, string>, demo = true) {
      let click = () => {};
      const remembered = runInNewContext(
        app.slice(start, end) + "\n" + app.slice(skipStart, skipEnd) + "\ndemoBrowsingRemembered",
        {
          window: { __TRAVIS_LOCAL_DEMO: demo },
          sessionStorage: {
            getItem: (key: string) => storage.get(key) ?? null,
            setItem: (key: string, value: string) => { storage.set(key, value); },
          },
          document: {
            getElementById: () => ({
              addEventListener: (_: string, handler: () => void) => { click = handler; },
            }),
          },
          state: { profileId: null },
          selectProfile: () => {},
          hidePicker: () => {},
        },
      ) as () => boolean;
      return { remembered, click: () => click() };
    }

    const session = new Map<string, string>();
    const first = load(session);
    expect(first.remembered()).toBe(false);
    first.click();
    expect(load(session).remembered()).toBe(true);
    expect(load(new Map()).remembered()).toBe(false);
    const other = new Map<string, string>();
    load(other, false).click();
    expect(other.size).toBe(0);
    expect(load(session, false).remembered()).toBe(false);
  });
});
