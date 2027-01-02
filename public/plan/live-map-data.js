// Data for the Home live map. Uses only saved trip data and makes no network requests.
const arr = (v) => Array.isArray(v) ? v : [];
const norm = (s) => String(typeof s === "string" || typeof s === "number" ? s : "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const cityKey = (s) => norm(typeof s === "string" ? s.split(",")[0] : "");
const safe = (fn, fallback) => { try { return fn() ?? fallback; } catch { return fallback; } };

export function mapCoords(o) {
  if (!o || typeof o !== "object") return null;
  if (Array.isArray(o)) return o.length >= 2 ? pair(o[0], o[1]) : null;
  const direct = pair(o.lat ?? o.latitude, o.lng ?? o.lon ?? o.longitude);
  if (direct) return direct;
  for (const k of ["location", "coordinates", "center", "coords", "tripCenter", "nuitee"]) {
    if (o[k] && typeof o[k] === "object") {
      const nested = mapCoords(o[k]);
      if (nested) return nested;
    }
  }
  return null;
}
function pair(a, b) {
  if (a == null || b == null || a === "" || b === "") return null;
  const lat = Number(a), lng = Number(b);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  return [lat, lng];
}
const distance = (a, b) => {
  const r = Math.PI / 180;
  const x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) * r / 2);
  const y = (b[0] - a[0]) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};
const median = (values) => {
  const s = values.slice().sort((a, b) => a - b);
  const i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};
const centerOf = (points) => points.length ? [median(points.map(p => p[0])), median(points.map(p => p[1]))] : null;
const text = (v) => typeof v === "string" ? v : "";
const dateLabel = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ""))) return "";
  return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

export function buildLiveMapData(ctx) {
  const { live, explore, trip, state, venue, activities, recommendations, attractions, events } = ctx;
  const stays = arr(ctx.stays), flights = arr(ctx.flights);
  const meta = live ? explore?.trip?.metadata || {} : {};
  const plan = meta.plan || {};
  const raw = live ? arr(explore?.exploreItems) : [];
  const places = [];
  const locks = state.locks || {};
  const money = (usd) => safe(() => {
    const n = usd;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "";
    if (n === 0) return "Free";
    const fx = ctx.fx?.[state.currency];
    const rate = fx && Number.isFinite(fx.rate) ? fx.rate : 1;
    const cur = fx && rate ? state.currency : "USD";
    const value = n * rate;
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency", currency: cur,
        notation: Math.abs(value) >= 1000 ? "compact" : "standard",
        maximumFractionDigits: Math.abs(value) >= 1000 ? 1 : 0,
      }).format(value);
    } catch { return ctx.money(n); }
  }, "");

  const tally = (item) => {
    const ids = [...new Set([item?.id, item?.exploreItemId].filter(Boolean))];
    let best = { yesPpl: 0, score: 0 };
    for (const id of ids) {
      const t = safe(() => ctx.tally(id), null);
      if (t && (t.score > best.score || t.yesPpl > best.yesPpl)) best = t;
    }
    return best;
  };
  const locked = (item) => Boolean(item && (locks[item.id] || (item.exploreItemId && locks[item.exploreItemId])));
  const highlight = (item) => {
    if (!item) return false;
    if (locked(item)) return true;
    const t = tally(item);
    return t.yesPpl > 0 && t.score > 0;
  };
  const top = (item, category) => {
    if (!item) return false;
    const bucket = arr(explore?.buckets?.[category]?.best_overall);
    return Boolean(
      item.weddingHotel || item.topPick || item.travisPick || item.aiPick || item.curatedPick ||
      arr(item.buckets).includes("best_overall") ||
      bucket.includes(item.id) || (item.exploreItemId && bucket.includes(item.exploreItemId))
    );
  };

  const rawByKey = new Map();
  for (const r of raw) {
    for (const k of [r.id, r.externalId, r.metadata?.ui?.id]) {
      if (k) rawByKey.set(String(k), r);
    }
  }
  const rawFor = (item) => item ? rawByKey.get(String(item.exploreItemId || "")) || rawByKey.get(String(item.id || "")) : null;
  const coordsOf = (item) => {
    if (!item) return null;
    const r = rawFor(item);
    return mapCoords(item) || (r ? mapCoords(r.location) || mapCoords(r.metadata?.ui) || mapCoords(r.metadata?.pin) || mapCoords(r.metadata) : null);
  };

  const seenIds = new Set();
  const seenNames = [];
  const add = (item, layer, kind, extra = {}) => {
    const c = coordsOf(item);
    if (!c) return null;
    const name = String(item.name || item.title || kind);
    const id = String(item.id || extra.id || layer + ":" + name);
    const key = layer + ":" + id;
    if (seenIds.has(key)) return null;
    // Avoid drawing the same physical place twice under different catalog entries.
    const duplicate = seenNames.find(p => p.layer === layer && norm(p.name) === norm(name) && distance([p.lat, p.lng], c) < 0.15);
    if (duplicate) return duplicate;
    const r = rawFor(item);
    const ui = r?.metadata?.ui || {};
    const voted = highlight(item) || (r ? highlight(r) : false);
    const category = layer === "stays" ? "stays" : "";
    const isTop = voted || top(item, category) || (r ? arr(r.metadata?.buckets).includes("best_overall") : false);
    let price = "";
    let priceNote = "";
    if (layer === "stays") {
      const nights = safe(() => ctx.nights(), 7);
      const total = safe(() => ctx.stayCost(item, nights), null);
      if (typeof total === "number" && Number.isFinite(total)) {
        price = money(total / Math.max(1, safe(() => ctx.groupSize(), 1)));
        priceNote = "per person";
      }
    } else if (layer === "activities") {
      const p = [item.priceUsd, item.ppUsd, ui.priceUsd, ui.ppUsd].find(v => typeof v === "number" && Number.isFinite(v) && v >= 0);
      if (p != null) { price = money(p); priceNote = p > 0 ? "per person" : ""; }
      else if (r && typeof r.priceMinor === "number" && r.currency === "USD") { price = money(r.priceMinor / 100); priceNote = r.priceMinor > 0 ? "per person" : ""; }
    }
    const area = text(item.area) || text(item.place) || text(item.location) || text(item.location?.label) || text(r?.location?.label) || "";
    const stop = item.cityStop || r?.metadata?.cityStop || ui.cityStop || null;
    const photo = [item.photos?.[0], item.photo, item.image, item.imageUrl, item.thumbnail,
      ui.photos?.[0], ui.photo, ui.image, ui.imageUrl, r?.imageUrl]
      .map(v => typeof v === "string" ? v : v && typeof v.url === "string" ? v.url : "")
      .find(v => /^(https?:\/\/|\/(?!\/)|blob:|data:image\/)/i.test(v)) || "";
    const p = {
      id: key, name, kind, layer, lat: c[0], lng: c[1], area,
      ...(photo ? { image: photo } : {}),
      votes: tally(item).yesPpl,
      price, priceNote,
      highlighted: Boolean(isTop),
      voted: Boolean(voted),
      score: tally(item).score,
      cityIndex: stop && Number.isInteger(Number(stop.index)) ? Number(stop.index) : null,
      date: [dateLabel(item.date || item.dayDate), text(item.start) || text(item.time)].filter(Boolean).join(" · "),
      wedding: /wedding|boda|ceremony/.test(norm(kind + " " + name + " " + text(item.category))),
      ...extra,
    };
    p.id = key;
    seenIds.add(key);
    places.push(p);
    seenNames.push(p);
    return p;
  };

  // Build a lookup of real locations first, so anchors without stored coordinates can reuse a matching place.
  const catalog = [...stays, ...arr(activities), ...arr(recommendations), ...arr(attractions), ...arr(state.guideImports?.food)];
  const rawAnchors = raw.filter(r => r.metadata?.locked || r.metadata?.kind === "anchor").map(r => ({
    id: r.metadata?.ui?.id || r.externalId || r.id,
    exploreItemId: r.id,
    title: r.title,
    location: r.location || r.metadata?.ui?.location || "",
    date: r.metadata?.ui?.dayDate || "",
    start: r.metadata?.ui?.time || "",
    cityStop: r.metadata?.cityStop || null,
    ...(mapCoords(r.location) ? { lat: mapCoords(r.location)[0], lng: mapCoords(r.location)[1] } : {}),
  }));
  if (live) {
    for (const s of [...arr(meta.itinerarySlots), ...arr(plan.activities?.lockedAnchors)]) {
      if (s && (s.locked || s.kind === "anchor")) {
        const c = mapCoords(s);
        rawAnchors.push({
          id: s.id || "", title: s.title || s.name || "", location: s.location || s.place || "",
          date: s.dayDate || s.date || "", start: s.time || s.start || "",
          cityStop: s.cityStop || null,
          ...(c ? { lat: c[0], lng: c[1] } : {}),
        });
      }
    }
  }

  const demoAnchors = live ? [] : [
    { ids: ["ev-toledo", "xp-toledo"], names: ["toledo", "day trip to toledo", "day trip toledo"], lat: 39.8628, lng: -4.0273 },
    { ids: ["ev-previa", "xp-previa"], names: ["la previa"], lat: 40.4207, lng: -3.7067 },
    { ids: ["ev-wedding", "xp-wedding", "venue"], names: ["wedding day", "castillo de vinuelas"], ...(mapCoords(venue) ? { lat: venue.lat, lng: venue.lng } : {}) },
  ];

  const resolve = (e) => {
    if (!e) return null;
    let c = coordsOf(e);
    const cat = e.sourceId ? safe(() => ctx.resolve(e.sourceId), null) : null;
    if (!c) c = coordsOf(cat);
    const names = [e.title, e.name, e.place, typeof e.location === "string" ? e.location : ""].map(norm).filter(Boolean);
    if (!c) {
      const match = rawAnchors.find(a => ((e.id && a.id && String(e.id) === String(a.id)) || (a.title && norm(a.title) === norm(e.title || e.name))) && mapCoords(a));
      c = mapCoords(match);
    }
    if (!c) {
      const match = catalog.find(x => x && coordsOf(x) && names.includes(norm(x.name || x.title)));
      c = coordsOf(match);
    }
    if (!c && !live) {
      const d = demoAnchors.find(a => a.ids.includes(e.id) || a.ids.includes(e.sourceId) || a.names.some(n => names.includes(n)));
      c = mapCoords(d);
    }
    return c ? { ...(cat || {}), ...e, id: e.sourceId || e.id || e.title, lat: c[0], lng: c[1] } : null;
  };

  const isEvent = (e) => Boolean(e && (e.category === "wedding" || e.category === "event" || e.kind === "anchor" || e.kind === "event" || e.anchor || (e.locked && !["travel", "stay"].includes(e.category))));

  if (!live && venue) {
    const wedding = arr(events).find(e => e.id === "ev-wedding");
    if (!wedding) add({ ...venue, name: venue.name }, "anchors", "Wedding", { wedding: true });
  }
  for (const e of [...arr(events), ...rawAnchors]) {
    const resolved = resolve(e);
    if (!resolved) continue;
    const wedding = /wedding|boda|previa/.test(norm((e.title || e.name || "") + " " + (e.category || "")));
    const venueName = !live && e.id === "ev-wedding" && venue ? venue.name : "";
    add({ ...resolved, name: venueName || e.title || e.name, area: venueName ? "Wedding" : resolved.place || resolved.location || resolved.area || "", date: e.date || e.dayDate, start: e.start }, "anchors", wedding ? "Wedding" : "Event", { wedding });
  }
  for (const a of arr(plan.stays?.anchors)) {
    if (a && mapCoords(a)) add({ id: "anchor-" + (a.label || ""), name: a.label || "Anchor", lat: mapCoords(a)[0], lng: mapCoords(a)[1] }, "anchors", "Anchor");
  }

  const planned = [];
  for (const e of arr(state.calEntries)) {
    if (!e) continue;
    const resolved = resolve(e);
    if (!resolved) continue;
    const cat = e.sourceId ? safe(() => ctx.resolve(e.sourceId), null) || catalog.find(x => x?.id === e.sourceId) : null;
    const item = { ...(cat || {}), ...resolved, name: e.title || cat?.name, area: e.place || cat?.area || "" };
    if (isEvent(e)) {
      const already = places.some(p => p.layer === "anchors" && distance([p.lat, p.lng], [resolved.lat, resolved.lng]) < 0.15 &&
        (norm(p.name) === norm(e.title) || p.wedding || norm(p.area) === norm(e.place)));
      if (!already) add(item, "anchors", e.category === "wedding" ? "Wedding" : "Event");
    } else {
      planned.push({ item, cat, e });
    }
  }

  const addCatalog = (item, layer, kind) => {
    const c = coordsOf(item);
    if (!c) return;
    // A planned or anchored copy of the same place takes precedence.
    const name = norm(item.name || item.title);
    if (places.some(p => (p.layer === "anchors" || p.planned) &&
      ((p.sourceId && p.sourceId === String(item.id)) || (norm(p.name) === name && distance([p.lat, p.lng], c) < 0.15)))) return;
    add({ ...item, lat: c[0], lng: c[1] }, layer, kind);
  };

  for (const { item, cat, e } of planned) {
    const isStay = e.category === "stay" || stays.includes(cat);
    const isFood = e.category === "food" || arr(recommendations).includes(cat);
    add(item, isStay ? "stays" : "activities", isStay ? "Stay" : isFood ? "Food" : "Plan", { sourceId: String(e.sourceId || e.id || ""), planned: true });
  }
  for (const s of stays) if (s) addCatalog(s, "stays", "Stay");
  for (const x of arr(activities)) if (x) addCatalog(x, "activities", "Activity");
  for (const x of arr(attractions)) if (x && x.area !== true) addCatalog(x, "activities", "Activity");
  for (const x of [...arr(state.guideImports?.food), ...arr(recommendations)]) if (x) addCatalog(x, "activities", "Food");

  // Highlight a small set of the trip's existing guide picks when they are already marked as such.
  if (!live) {
    const preferred = stays.filter(s => s && s.weddingHotel);
    for (const s of preferred) {
      const p = places.find(x => x.id === "stays:" + s.id || x.sourceId === String(s.id));
      if (p) p.highlighted = true;
    }
  }

  const resolvedPlaces = [plan.origin, plan.destination, ...arr(plan.originAlternatives), ...arr(plan.origins), ...arr(plan.departureHubs)].filter(x => x && typeof x === "object");
  const placeAt = (name) => {
    const k = cityKey(name);
    if (!k) return null;
    return resolvedPlaces.find(p => cityKey(p.label) === k || cityKey(p.raw) === k || cityKey(p.name) === k || cityKey(p.duffel?.iataCode) === k) || null;
  };

  const itinerary = live && arr(plan.cityItinerary).length >= 2 ? plan.cityItinerary : [];
  const cities = itinerary.map((c, i) => {
    const index = Number.isInteger(c.index) ? c.index : i;
    const tagged = places.filter(p => p.cityIndex === index);
    const rawTagged = raw.filter(r => (r.metadata?.cityStop || r.metadata?.ui?.cityStop)?.index === index)
      .map(r => mapCoords(r.location)).filter(Boolean);
    const explicit = mapCoords(c) || mapCoords(placeAt(c.city));
    let center = explicit;
    if (!center && tagged.length) {
      const pts = tagged.map(p => [p.lat, p.lng]);
      const mid = centerOf(pts);
      // Use an actual nearby place so the center stays on the trip's city.
      center = pts.slice().sort((a, b) => distance(a, mid) - distance(b, mid))[0];
    }
    if (!center && rawTagged.length) center = rawTagged[0];
    return { index, name: String(c.city || ""), lat: center ? center[0] : null, lng: center ? center[1] : null };
  });

  // Resolve untagged places to the nearest known city.
  for (const p of places) {
    if (p.cityIndex != null || cities.length < 2) continue;
    let best = null, bestD = Infinity;
    for (const c of cities) {
      if (c.lat == null) continue;
      const d = distance([p.lat, p.lng], [c.lat, c.lng]);
      if (d < bestD) { bestD = d; best = c.index; }
    }
    p.cityIndex = best;
  }

  const endpoint = (codeValue, detail = null) => {
    const obj = codeValue && typeof codeValue === "object" ? codeValue : null;
    const code = String(obj ? obj.iataCode || obj.iata_code || obj.code || "" : codeValue || "").trim().toUpperCase();
    let c = mapCoords(detail) || mapCoords(obj);
    const known = resolvedPlaces.find(p => p.duffel?.iataCode === code);
    // Keep airport codes for the local airport lookup; a city center is only a fallback.
    const city = known ? String(known.label || known.raw || "").split(",")[0] : "";
    const fallback = known ? mapCoords(known) : null;
    const airportCodes = known && known.duffel?.type === "city" ? arr(known.duffel.airportCodes) : [];
    return { code, lat: c ? c[0] : null, lng: c ? c[1] : null, city, fallback, airportCodes };
  };

  const flightRoutes = [];
  const chosen = new Set();
  const select = (f) => { if (f && !chosen.has(f)) { chosen.add(f); } };
  const flightRank = (f) => (locked(f) ? 10000 : 0) + (highlight(f) ? 1000 + tally(f).score : 0) + (top(f, "flights") ? 100 : 0);
  const sortedFlights = flights.filter(Boolean).map((f, i) => ({ f, i })).sort((a, b) => flightRank(b.f) - flightRank(a.f) || a.i - b.i).map(x => x.f);

  const legsOf = (f) => {
    if (arr(f.legs).length) return f.legs;
    const route = safe(() => ctx.flightRoute(), { origin: "", dest: "" });
    const from = f.from || f.origin || route.origin;
    const to = f.to || f.destination || route.dest;
    if (!from || !to || from === "Origin" || to === "Dest") return [];
    const out = [{ from, to }];
    if (!live || (f.oneWay === false)) out.push({ from: to, to: from });
    return out;
  };

  // One flight per distinct route by default, plus anything the group locked or voted for.
  const routeGroups = new Set();
  for (const f of sortedFlights) {
    const legs = legsOf(f);
    const key = legs.map(l => String(typeof l.from === "object" ? l.from?.iataCode || l.from?.iata_code : l.from) + ">" + String(typeof l.to === "object" ? l.to?.iataCode || l.to?.iata_code : l.to)).join("|");
    if (!routeGroups.has(key) || locked(f) || highlight(f)) {
      routeGroups.add(key);
      select(f);
    }
  }
  const routeSeen = new Set();
  for (const f of chosen) {
    const legs = legsOf(f);
    legs.forEach((l, i) => {
      const from = endpoint(l.from, l.originLocation || l.fromLocation);
      const to = endpoint(l.to, l.destinationLocation || l.toLocation);
      if (!from.code || !to.code || from.code === to.code) return;
      const id = [from.code, to.code].sort().join("-");
      if (routeSeen.has(id)) return;
      routeSeen.add(id);
      const hasPrice = typeof f.ppUsd === "number" && Number.isFinite(f.ppUsd);
      flightRoutes.push({
        id: String(f.id || id) + ":" + i,
        name: from.code + " " + (legs.some((o, j) => j !== i && String(o.from) === to.code && String(o.to) === from.code) ? "⇄" : "→") + " " + to.code,
        airline: text(f.airline),
        from, to,
        price: hasPrice ? money(f.ppUsd) : "",
        priceNote: hasPrice ? "per person" : "",
        highlighted: Boolean(highlight(f) || top(f, "flights")),
        date: dateLabel(l.date),
      });
    });
  }
  // Return flights are represented by the same arc.

  let center = null;
  if (live) {
    center = mapCoords(plan.tripCenter) || mapCoords(plan.destination?.nuitee) || mapCoords(plan.destination);
    if (!center) {
      const anchors = places.filter(p => p.layer === "anchors");
      center = centerOf((anchors.length ? anchors : places).map(p => [p.lat, p.lng]));
    }
    if (!center) {
      const c = cities.find(x => x.lat != null);
      if (c) center = [c.lat, c.lng];
    }
  } else {
    center = [40.4245, -3.7005];
  }

  const destinationCode = String(plan.destination?.duffel?.iataCode || plan.destination?.duffel?.airportCodes?.[0] || "").toUpperCase();
  const cityCodes = live && cities.length > 1 ? cities.map(c => {
    const stop = itinerary.find((x, i) => (Number.isInteger(x.index) ? x.index : i) === c.index);
    return { index: c.index, code: String(stop?.iataCode || stop?.duffel?.iataCode || stop?.destination?.duffel?.iataCode || "").toUpperCase(), name: c.name };
  }) : [];
  const result = {
    version: 2,
    tripId: String(live ? explore?.trip?.id || explore?.trip?.slug || liveKey(trip) : "madrid-demo"),
    live: Boolean(live),
    places, cities, flights: flightRoutes, center,
    ...(live ? { destination: {
      code: destinationCode,
      name: String(explore?.trip?.destination || plan.destination?.label || "").split(",")[0].trim(),
    }, cityCodes } : {}),
  };
  if ("profiles" in ctx) result.travelers = buildMapTravelers(ctx, result);
  return result;
}
function liveKey(trip) { return trip?.id || ""; }

// Crew positions for the live map. Only members of this trip are included.
export function buildMapTravelers(ctx, data) {
  const live = Boolean(ctx.live);
  const explore = live ? ctx.explore || {} : {};
  if (live && !explore.trip) return [];
  const meta = live ? explore.trip?.metadata || {} : {};
  const plan = meta.plan || {};
  const state = ctx.state || {};
  const profiles = arr(ctx.profiles);
  const roster = live && meta.crewProfiles ? arr(meta.guestRoster) : [];
  const people = [...arr(meta.intakeProfile?.groupProfile?.people)];
  const places = arr(data.places);
  const cities = arr(data.cities);
  const destination = live ? String(explore.trip?.destination || "").split(",")[0].trim() : "Madrid";

  const origins = [plan.origin, ...arr(plan.origins), ...arr(plan.originAlternatives), ...arr(plan.departureHubs)].filter(Boolean);
  const resolveNamed = (value) => {
    if (value == null || value === "") return null;
    if (typeof value === "object") {
      const c = mapCoords(value);
      const label = text(value.label) || text(value.name) || text(value.city) || text(value.area) || text(value.raw);
      if (c) return { lat: c[0], lng: c[1], area: label };
      const named = label || text(value.code);
      if (!named && value.duffel?.iataCode) {
        return { code: String(value.duffel.iataCode).toUpperCase(), area: String(value.duffel.iataCode) };
      }
      if (named && value.duffel?.iataCode) {
        return { code: String(value.duffel.iataCode).toUpperCase(), area: named.split(",")[0] };
      }
      return named ? resolveNamed(named) : null;
    }
    const k = cityKey(String(value));
    if (!k) return null;
    const place = places.find(p => norm(p.name) === norm(value));
    if (place) return { lat: place.lat, lng: place.lng, area: place.name };
    const c = cities.find(x => cityKey(x.name) === k && x.lat != null);
    if (c) return { lat: c.lat, lng: c.lng, area: c.name };
    if (destination && cityKey(destination) === k && data.center) return { lat: data.center[0], lng: data.center[1], area: destination };
    for (const o of origins) {
      if (typeof o === "object") {
        const label = String(o.label || o.raw || o.name || o.city || "");
        if (cityKey(label) === k || String(o.duffel?.iataCode || "").toLowerCase() === k) return resolveNamed(o);
      }
    }
    for (const f of arr(data.flights)) {
      for (const e of [f.from, f.to]) {
        if (!e) continue;
        if (cityKey(e.city) === k || String(e.code || "").toLowerCase() === k) {
          const c2 = mapCoords(e);
          return c2 && !e.code ? { lat: c2[0], lng: c2[1], area: String(value).split(",")[0] } :
            { code: e.code, area: e.city || String(value).split(",")[0], ...(c2 ? { lat: c2[0], lng: c2[1] } : {}) };
        }
      }
    }
    return { city: String(value).split(",")[0].trim(), area: String(value).split(",")[0].trim() };
  };

  const safeAvatar = (v) => {
    if (typeof v !== "string") return "";
    const s = v.trim();
    return /^(https?:\/\/|\/(?!\/)|blob:|data:image\/(png|jpeg|jpg|webp|gif);)/i.test(s) ? s : "";
  };

  const seen = new Set();
  const out = [];
  profiles.forEach((p, i) => {
    if (!p || p.id == null) return;
    const id = String(p.id);
    if (seen.has(id)) return;
    seen.add(id);
    const presence = state.presence?.[id] || {};
    if (presence.trip === "canceled" || presence.trip === "declined") return;
    const member = live ? arr(explore.members).find(m => String(m?.id) === id) : null;
    const guest = roster.find(g => String(g?.memberId || g?.id || "") === id || String(g?.id || "") === id);
    const label = String(p.label || member?.displayName || guest?.name || "Traveler").trim();
    const person = people.find(x => x?.name && norm(x.name) === norm(label));
    const sources = [presence, p, member, guest, person].filter(x => x && typeof x === "object");

    let position = null;
    let kind = "trip";
    for (const s of sources) {
      for (const value of [s.currentLocation, s.location]) {
        const found = resolveNamed(value);
        if (found && !position) position = found;
      }
      const direct = mapCoords({ lat: s.lat ?? s.latitude, lng: s.lng ?? s.longitude });
      if (!position && direct) position = { lat: direct[0], lng: direct[1], area: text(s.area) };
      if (position) break;
    }
    if (position) kind = "location";

    if (!position) {
      for (const s of sources) {
        const found = resolveNamed(s.origin ?? s.homeCity ?? s.departureCity ?? s.home);
        if (found) { position = found; kind = "origin"; break; }
      }
    }
    if (!position && live) {
      // A saved flight may identify which travelers are taking it.
      for (const f of arr(ctx.flights)) {
        if (!f) continue;
        const ids = [f.memberId, f.travelerId, ...arr(f.memberIds), ...arr(f.travelerIds), ...arr(f.passengers)]
          .filter(Boolean).map(x => String(typeof x === "object" ? x.memberId || x.id || "" : x));
        if (!ids.includes(id)) continue;
        const from = arr(f.legs)[0]?.from || f.from || f.origin;
        const found = resolveNamed(arr(f.legs)[0]?.originLocation || from);
        if (found) { position = found; kind = "origin"; break; }
      }
    }

    const stops = cities.filter(c => c.lat != null && c.lng != null);
    if (!position) {
      const stays = places.filter(x => x.layer === "stays");
      const first = cities.length > 1 ? stops[0] : null;
      const localStays = first ? stays.filter(x => x.cityIndex === first.index) : stays;
      const center = first ? [first.lat, first.lng] : data.center;
      const nearby = center ? localStays.filter(x => distance([x.lat, x.lng], center) < 30) : localStays;
      const locked = nearby.find(x => locksFor(state, x));
      const stay = locked || nearby.find(x => x.highlighted) || nearby[0];
      if (stay) position = { lat: stay.lat, lng: stay.lng, area: stay.name };
      else if (first) position = { lat: first.lat, lng: first.lng, area: first.name };
      else if (data.center) position = { lat: data.center[0], lng: data.center[1], area: destination };
      else if (data.destination?.code) position = { code: data.destination.code, area: destination };
    }

    // With no destination, use the trip's saved departure city rather than dropping the traveler.
    if (!position && live && plan.origin) {
      position = resolveNamed(plan.origin);
      kind = "origin";
    }
    if (!position) return;

    const initials = String(p.initials || label.split(/\s+/).filter(Boolean).map(w => Array.from(w)[0]).join("").slice(0, 2).toUpperCase() || "?").trim();
    const color = /^(#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\)|[a-z]+)$/i.test(String(p.color || "")) ? String(p.color) : "#343846";
    out.push({
      id, label, initials: Array.from(initials).slice(0, 3).join("") || "?", color,
      avatar: safeAvatar(p.avatar || member?.avatarUrl || ""),
      ...position,
      positionKind: kind,
      area: cleanText(position.area || ""),
      cityIndex: Number.isInteger(p.cityIndex) ? p.cityIndex : null,
      self: live ? Boolean(explore.viewer?.memberId && String(explore.viewer.memberId) === id) : state.profileId === id,
    });
  });
  return out;
}
function locksFor(state, place) {
  const locks = state.locks || {};
  const raw = String(place.id || "").replace(/^stays:/, "");
  return Boolean(locks[raw] || locks[place.id]);
}
function cleanText(s) { return String(s || "").replace(/\s*—\s*/g, ", "); }

/** Standalone map: build the same data from the authorized trip response. */
export function buildStandaloneMapData(json) {
  if (!json?.ok || !json.trip || json.demo) return null;
  const trip = json.trip;
  const meta = trip.metadata || {};
  const rows = (category) => arr(json.exploreItems)
    .filter(item => item && item.category === category && !item.metadata?.locked &&
      item.metadata?.kind !== "anchor" && item.metadata?.kind !== "wish")
    .map(item => ({
      ...(item.metadata?.ui || {}),
      id: item.id,
      exploreItemId: item.id,
      name: item.title,
      area: item.location?.area || item.location?.city || "",
      ...(mapCoords(item.location) ? { lat: mapCoords(item.location)[0], lng: mapCoords(item.location)[1] } : {}),
    }));
  const members = arr(json.members).filter(m => m && m.id);
  const roster = meta.crewProfiles ? arr(meta.guestRoster) : [];
  const profiles = members.map((m, i) => {
    let label = String(m.displayName || "Traveler").trim() || "Traveler";
    const g = roster.find(x => x.memberId === m.id);
    if (g?.placeholder && label === g.name && g.shortLabel) label = g.shortLabel;
    const initials = g?.placeholder && g.shortLabel === label ? label :
      label.split(/\s+/).map(w => Array.from(w)[0]).join("").slice(0, 2).toUpperCase() || "?";
    return { id: m.id, label, initials, color: MEMBER_MAP_COLORS[i % MEMBER_MAP_COLORS.length], avatar: m.avatarUrl || "" };
  });
  const start = Date.parse(trip.startDate || "");
  const end = Date.parse(trip.endDate || "");
  const nights = Number.isFinite(start) && Number.isFinite(end) ? Math.max(1, Math.round((end - start) / 86400000)) : 7;
  const flights = arr(json.flights);
  const plan = meta.plan || {};
  const ctx = {
    live: true, explore: json, trip, state: { currency: "USD", locks: {} },
    stays: arr(json.stays).length ? arr(json.stays) : rows("stay"),
    flights, activities: rows("activity"), recommendations: rows("food"),
    attractions: [], events: [], profiles,
    money: n => "$" + Math.round(n),
    tally: () => ({ yesPpl: 0, score: 0 }),
    nights: () => nights,
    groupSize: () => Number(meta.plan?.party?.travelers || meta.travelerCount || members.length) || 1,
    stayCost: (stay, n) => {
      if (!stay || stay.priceOnRequest || stay.nightlyTotalUsd == null || !Number.isFinite(Number(stay.nightlyTotalUsd))) return null;
      const count = Math.max(1, Number(stay.cityStop?.nights || n) || 7);
      if (stay.confirmed && count === 7 && stay.sevenNightUsd != null && Number.isFinite(Number(stay.sevenNightUsd))) return stay.sevenNightUsd;
      return Math.round(stay.nightlyTotalUsd * count * 100) / 100;
    },
    flightRoute: () => ({ origin: plan.origin?.duffel?.iataCode || "", dest: plan.destination?.duffel?.iataCode || "" }),
    resolve: () => null,
  };
  return buildLiveMapData(ctx);
}
const MEMBER_MAP_COLORS = ["#19C76B", "#65B8F5", "#A58BF6", "#FF9B62", "#FFDA55", "#073B30", "#E85D75", "#2BBBAD"];
