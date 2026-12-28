import { describe, expect, it } from "vitest";
import {
  normalizeGooglePlace,
  normalizeStayPin,
  toGeoJson,
} from "./maps";
import type { NormalizedStayOption } from "./nuitee";

describe("normalizeGooglePlace", () => {
  it("maps Places API (New) fields into pin shape", () => {
    const pin = normalizeGooglePlace({
      id: "places/ChIJabc",
      displayName: { text: "Museo del Prado" },
      formattedAddress: "Calle de Ruiz de Alarcon, Madrid",
      location: { latitude: 40.4138, longitude: -3.6921 },
      rating: 4.7,
      types: ["museum", "tourist_attraction"],
    });

    expect(pin).toEqual({
      placeId: "places/ChIJabc",
      name: "Museo del Prado",
      address: "Calle de Ruiz de Alarcon, Madrid",
      lat: 40.4138,
      lng: -3.6921,
      rating: 4.7,
      types: ["museum", "tourist_attraction"],
      source: "google_places",
    });
  });
});

describe("normalizeStayPin + toGeoJson", () => {
  const stay: NormalizedStayOption = {
    hotelId: "h1",
    name: "Casa Sol",
    address: "Sol 2",
    city: "Madrid",
    country: "ES",
    starRating: 4,
    rating: 9.1,
    latitude: 40.4168,
    longitude: -3.7038,
    mainPhoto: null,
    rates: [],
    refundableDelta: null,
    currency: "USD",
  };

  it("builds a stay pin from hotel coordinates", () => {
    expect(normalizeStayPin(stay)).toEqual({
      placeId: "stay:h1",
      name: "Casa Sol",
      address: "Sol 2",
      lat: 40.4168,
      lng: -3.7038,
      rating: 9.1,
      types: ["lodging", "stay"],
      source: "stay",
    });
  });

  it("skips stays without coordinates", () => {
    expect(normalizeStayPin({ ...stay, latitude: null })).toBeNull();
  });

  it("emits GeoJSON FeatureCollection with [lng, lat]", () => {
    const pin = normalizeStayPin(stay)!;
    const geo = toGeoJson([pin]);
    expect(geo.type).toBe("FeatureCollection");
    expect(geo.features).toHaveLength(1);
    expect(geo.features[0]?.geometry.coordinates).toEqual([-3.7038, 40.4168]);
    expect(geo.features[0]?.properties.kind).toBe("stay");
  });
});
