import { describe, expect, it } from "vitest";
import { clusterMapPlaces, tripViewPoints, mapDistance } from "../../../public/plan/shared-map.js";

type Point = [number, number];

describe("live map clusters", () => {
  const points = Array.from({ length: 80 }, (_, i) => ({
    index: i,
    x: 20 + ((i * 47) % 350),
    y: 20 + ((i * 83) % 700),
    w: i % 3 === 0 ? 80 : 34,
    h: 36,
  }));

  it("keeps every place exactly once and separates rendered bubbles", () => {
    const groups = clusterMapPlaces(points, { zoom: 13, mobile: true, width: 390, height: 754 });
    expect(groups.flatMap((g) => g.indices).sort((a, b) => a - b)).toEqual(points.map((p) => p.index));
    expect(groups.length).toBeLessThanOrEqual(10);
    const dimensions = (g: typeof groups[number]) => {
      if (g.indices.length > 1) return { w: g.indices.length > 99 ? 70 : 58, h: 36 };
      return points[g.indices[0]];
    };
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j];
        const as = dimensions(a), bs = dimensions(b);
        const overlaps = Math.abs(a.x - b.x) < (as.w + bs.w) / 2 &&
          Math.abs(a.y - b.y) < (as.h + bs.h) / 2;
        expect(overlaps).toBe(false);
      }
    }
  });

  it("separates nearby places at street level", () => {
    const nearby = [
      { index: 0, x: 100, y: 100, w: 34, h: 34 },
      { index: 1, x: 150, y: 100, w: 34, h: 34 },
      { index: 2, x: 400, y: 400, w: 34, h: 34 },
    ];
    expect(clusterMapPlaces(nearby, { zoom: 13 }).map((g) => g.indices)).toEqual([[0, 1], [2]]);
    expect(clusterMapPlaces(nearby, { zoom: 17 }).map((g) => g.indices)).toEqual([[0], [1], [2]]);
  });
});

describe("opening trip view", () => {
  const center: Point = [40.4245, -3.7005];
  it("focuses on the main group and excludes isolated places", () => {
    const local: Point[] = Array.from({ length: 20 }, (_, i) => [
      center[0] + (i % 5) * 0.002,
      center[1] + Math.floor(i / 5) * 0.002,
    ]);
    const outskirts: Point = [40.48, -3.63];
    const toledo: Point = [39.8628, -4.0273];
    const result = tripViewPoints({
      places: [...local, outskirts, toledo].map(([lat, lng]) => ({ lat, lng })),
      cities: [], center, city: null,
    });
    expect(result).toHaveLength(local.length);
    expect(result.every((p: Point) => mapDistance(p, center) <= 2.5)).toBe(true);
  });

  it("retains small trips and separate cities", () => {
    const places = [
      { lat: 40.42, lng: -3.70, cityIndex: 0 },
      { lat: 40.45, lng: -3.70, cityIndex: 0 },
      { lat: 41.38, lng: 2.17, cityIndex: 1 },
    ];
    expect(tripViewPoints({
      places, center, city: null,
      cities: [
        { index: 0, lat: 40.42, lng: -3.70 },
        { index: 1, lat: 41.38, lng: 2.17 },
      ],
    })).toHaveLength(3);
  });
});
