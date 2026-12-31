import * as shared from "../../../public/plan/shared-map.js";

shared.setMapboxLoader(async () => {
  const [module] = await Promise.all([import("mapbox-gl"), import("mapbox-gl/mapbox-gl.css")]);
  return module;
});

export * from "../../../public/plan/shared-map.js";
