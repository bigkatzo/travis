/**
 * Live Postgres trip loader for the /plan workspace.
 * Runs before app.js and calendar.js evaluate, replacing the static catalogs
 * for any non-Madrid /t/<code>. The Madrid demo never enters this module.
 */
import { CURRENCY_CATALOG } from "/plan/currencies.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const COLORS = ["#FF385C", "#008A05", "#0070F3", "#7928CA", "#D97706", "#0F766E"];
const DEFAULT_COVER = "/images/trips/destination-plaza.jpg";

export function liveCodeFromLocation(loc) {
  const m = String(loc.pathname || "").match(/^\/t\/([A-Za-z0-9_-]+)(?:\/(?:explore|plan|tab|votes))?\/?$/i);
  if (!m) return null;
  const key = m[1].toLowerCase().replace(/[\s_-]+/g, "");
  if (!key || key === "mad9k4x7p2q" || key === "madr27" || key === "rafamaiamadrid2027") return null;
  return m[1].toLowerCase();
}

function isoDate(v) {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
function toDate(iso) { return new Date(iso + "T12:00:00Z"); }
function shift(iso, days) {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function nightsBetween(a, b) { return Math.max(1, Math.round((toDate(b) - toDate(a)) / 86400000)); }
function dayLabel(iso) {
  const d = toDate(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export function shortRange(a, b) {
  const da = toDate(a), db = toDate(b);
  const am = MONTHS[da.getUTCMonth()], bm = MONTHS[db.getUTCMonth()];
  return am === bm ? `${da.getUTCDate()} – ${db.getUTCDate()} ${bm}` : `${da.getUTCDate()} ${am} – ${db.getUTCDate()} ${bm}`;
}
function city(label) { return str(label).split(",")[0].trim(); }
function finite(v) { return v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null; }
const UNSAFE_URL = /[\s"'<>`\\]/;
function safeImage(v) {
  return typeof v === "string" && !UNSAFE_URL.test(v) && (/^https:\/\//i.test(v) || /^\/(images|plan)\//.test(v)) ? v : "";
}
function safeLink(v) { return typeof v === "string" && !UNSAFE_URL.test(v) && /^https:\/\//i.test(v) ? v : ""; }
/** The workspace renders some catalog text as HTML, so live text never carries markup. */
function str(v, fallback = "") {
  if (v == null || v === "" || typeof v === "object") return fallback;
  return String(v).replace(/[<>]/g, "").replace(/"/g, "\u201d").trim().slice(0, 400) || fallback;
}
function idOf(v) { return String(v || "").replace(/[^A-Za-z0-9_-]/g, ""); }
function list(v) { return Array.isArray(v) ? v : []; }
function replace(target, rows) { target.splice(0, target.length, ...rows); }
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function fetchTrip(code) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`/api/trips/${encodeURIComponent(code)}`, { cache: "no-store", signal: ctrl.signal });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } catch {
    return { status: 0, json: null };
  } finally {
    clearTimeout(timer);
  }
}

function isLocalDemoTrip(code) {
  try {
    const demo = JSON.parse(localStorage.getItem("travis_demo_v2") || "null");
    const key = code.replace(/[\s_-]+/g, "");
    return list(demo?.trips).some(t => t?.shareCode && String(t.shareCode).toLowerCase().replace(/[\s_-]+/g, "") === key);
  } catch {
    return false;
  }
}

function showLoadError(status) {
  const splash = document.getElementById("splash");
  const box = document.createElement("div");
  box.className = "live-trip-error";
  box.innerHTML = `
    <img src="/brand/mascot/expressions/idle.svg" width="72" height="72" alt="" />
    <h1>${status === 404 ? "Trip not found" : "Could not load this trip"}</h1>
    <a href="/app">Back to trips</a>`;
  if (splash) splash.replaceWith(box);
  else document.body.prepend(box);
}

async function loadRates(currencies) {
  const rates = {};
  for (const [c, meta] of Object.entries(CURRENCY_CATALOG)) rates[c] = meta.rate;
  const needed = [...currencies].filter(c => c && c !== "USD");
  if (!needed.length) return rates;
  try {
    const res = await fetch(`/api/prices?currencies=${encodeURIComponent(needed.join(","))}`, { cache: "no-store" });
    const json = res.ok ? await res.json() : null;
    for (const [c, r] of Object.entries(json?.fx || {})) if (typeof r === "number" && r > 0) rates[c] = r;
  } catch { /* catalog rates remain */ }
  return rates;
}

export async function hydrateLiveTrip(code, data) {
  try {
    return await loadLiveTrip(code, data);
  } catch (error) {
    console.error("[travis/live-trip]", error);
    showLoadError(0);
    await new Promise(() => {});
  }
}

async function loadLiveTrip(code, data) {
  const { status, json } = await fetchTrip(code);
  if (!json?.ok || json.demo || !json.trip) {
    // Legacy device-only demo trips keep their previous workspace.
    if (isLocalDemoTrip(code)) {
      document.documentElement.classList.remove("live-trip-pending");
      return null;
    }
    showLoadError(status);
    // Stop the workspace from booting with Madrid demo data.
    await new Promise(() => {});
  }

  const trip = json.trip;
  const meta = trip.metadata || {};
  const plan = meta.plan || {};
  const tripCurrency = /^[A-Z]{3}$/.test(trip.currency) ? trip.currency : "USD";
  const rawFlights = list(json.flights);
  const rawStays = list(json.stays);
  const rates = await loadRates(new Set([tripCurrency, ...rawFlights.map(f => f.currency), ...rawStays.map(s => s.currency)]));
  const usd = (amount, currency) => {
    const n = finite(amount);
    if (n == null) return null;
    const rate = rates[currency || tripCurrency] || 1;
    return Math.round((n / rate) * 100) / 100;
  };

  const slug = idOf(trip.shareCode || trip.slug) || idOf(code);
  const place = city(trip.destination || plan.destination?.label || trip.title) || "Trip";
  const name = str(trip.title, place);
  const start = isoDate(trip.startDate) || isoDate(plan.dates?.anchorDepart) || shift(new Date().toISOString().slice(0, 10), 30);
  const end = isoDate(trip.endDate) || isoDate(plan.dates?.anchorReturn) || shift(start, 5);
  const nights = nightsBetween(start, end);
  const members = list(json.members);
  const travelers = Math.max(1, finite(plan.party?.travelers) || members.reduce((s, m) => s + (finite(m.partySize) || 1), 0) || 1);
  const rooms = Math.max(1, list(plan.party?.rooms).length || Math.ceil(travelers / 2));
  const origin = str(plan.origin?.duffel?.iataCode || rawFlights[0]?.origin, "");
  const destination = str(plan.destination?.duffel?.iataCode || rawFlights[0]?.destination, "");

  const flights = rawFlights.map(f => {
    const outDate = isoDate(f.outDate) || start;
    const retDate = isoDate(f.retDate) || end;
    const pp = usd(f.ppUsd, f.currency);
    return {
      id: idOf(f.id),
      currency: str(f.currency, tripCurrency),
      confirmed: true,
      statusLabel: "Live fare",
      airline: str(f.airline, "Flight"),
      code: str(f.code),
      logoUrl: safeImage(f.logoUrl),
      origin: str(f.origin, origin),
      destination: str(f.destination, destination),
      dateKey: "all",
      outDate,
      retDate,
      dates: `${dayLabel(outDate)} – ${dayLabel(retDate)}`,
      nights: nightsBetween(outDate, retDate),
      stops: Math.max(0, finite(f.stops) || 0),
      retStops: Math.max(0, finite(f.retStops ?? f.stops) || 0),
      hub: str(f.hub) || null,
      retHub: str(f.retHub) || null,
      retDateNote: dayLabel(retDate),
      outDep: str(f.outDep, "TBD"),
      outArr: str(f.outArr, "TBD"),
      outDur: str(f.outDur),
      retDep: str(f.retDep, "TBD"),
      retArr: str(f.retArr, "TBD"),
      retDur: str(f.retDur),
      weddingClash: false,
      fareNote: str(f.fareNote),
      ppUsd: pp ?? 0,
      groupUsd: usd(f.groupUsd, f.currency) ?? (pp ?? 0) * travelers,
      freeCancel: Boolean(f.freeCancel),
      buckets: list(f.buckets).map(idOf),
      source: safeLink(f.source),
    };
  }).filter(f => f.ppUsd > 0);

  const cover = safeImage(meta.coverImageUrl) || DEFAULT_COVER;
  const stays = rawStays.map(s => {
    const total = usd(s.priceUsd, s.currency);
    const n = Math.max(1, finite(s.nights) || nights);
    const nightly = total != null ? total / n : usd(s.nightlyTotalUsd, s.currency);
    const photos = list(s.photos).map(safeImage).filter(Boolean);
    const photo = safeImage(s.photo) || photos[0] || cover;
    const rating = typeof s.rating === "number" ? `${s.rating.toFixed(1)}/10` : str(s.rating);
    return {
      id: idOf(s.id),
      hotelId: str(s.hotelId),
      currency: str(s.currency, tripCurrency),
      stars: finite(s.stars),
      freeCancelUntil: str(s.freeCancelUntil) || null,
      name: str(s.name, "Stay"),
      category: "hotel",
      categoryLabel: str(s.categoryLabel, "Hotel"),
      area: str(s.area, place),
      hood: str(s.hood || s.area, place),
      zone: "other",
      address: str(s.address || s.area, place),
      rating,
      reviews: str(s.reviews),
      photo,
      photos: photos.length ? photos : [photo],
      nights: n,
      priceUsd: total,
      nightlyTotalUsd: nightly,
      sevenNightUsd: total,
      ppUsd: total != null ? total / travelers : null,
      lat: finite(s.lat),
      lng: finite(s.lng),
      setup: str(s.setup, `${rooms} room${rooms === 1 ? "" : "s"}`),
      vinuelas: "",
      pros: list(s.pros).map(x => str(x)).filter(Boolean),
      cons: list(s.cons).map(x => str(x)).filter(Boolean),
      confirmed: false,
      statusLabel: "",
      freeCancel: Boolean(s.freeCancel),
      refundableDelta: usd(s.refundableDelta, s.currency),
      refundableDeltaPerPerson: usd(s.refundableDeltaPerPerson, s.currency),
      buckets: list(s.buckets).map(idOf),
      source: safeLink(s.source),
      listingUrl: safeLink(s.listingUrl),
    };
  });

  const P = data.PHOTOS;
  const actPhotos = { culture: P.museum, outdoors: P.park, business: P.shoppingStreet, entertainment: P.walkCity };
  const activities = list(json.activities).map(a => ({
    id: idOf(a.id),
    address: str(a.address, place),
    kind: "activity",
    lat: finite(a.lat),
    lng: finite(a.lng),
    name: str(a.name, "Activity"),
    area: str(a.area, place),
    tag: str(a.tag, "Sight"),
    section: actPhotos[a.section] ? a.section : "entertainment",
    photo: safeImage(a.photo) || actPhotos[a.section] || P.walkCity,
    note: str(a.note),
    couple: false,
  }));
  const food = list(json.food).map((r, i) => ({
    id: idOf(r.id),
    address: str(r.address, place),
    lat: finite(r.lat),
    lng: finite(r.lng),
    name: str(r.name, "Food"),
    kind: ["eat", "drink", "coffee"].includes(r.kind) ? r.kind : "eat",
    area: str(r.area, place),
    tag: str(r.tag, "Food"),
    photo: safeImage(r.photo) || (r.kind === "coffee" ? P.coffee : r.kind === "drink" ? P.cocktail : P.restaurant),
    note: str(r.note),
    num: i + 1,
    couple: false,
  }));

  const coords = stays.find(s => s.lat != null && s.lng != null);
  const center = finite(plan.destination?.nuitee?.latitude) != null && finite(plan.destination?.nuitee?.longitude) != null
    ? [plan.destination.nuitee.latitude, plan.destination.nuitee.longitude]
    : coords ? [coords.lat, coords.lng] : null;

  const dateLabel = `${shortRange(start, end)} ${start.slice(0, 4)}`;
  const eyebrow = `${place} · ${MONTHS[toDate(start).getUTCMonth()]} ${start.slice(0, 4)}`;
  const madrid = { name: data.TRIP.name, location: data.TRIP.location, dateLabel: data.TRIP.dateLabel, cover: data.TRIP.splash.poster };
  Object.assign(data.TRIP, {
    id: slug,
    shareCode: slug,
    name,
    location: place,
    city: place,
    dateLabel,
    country: "",
    countryCode: str(plan.destination?.countryCode),
    currency: tripCurrency,
    inviteEyebrow: eyebrow,
    splash: {
      ariaLabel: `${name}. Tap to continue`,
      badge: eyebrow,
      kicker: "",
      titleHtml: escapeHtml(place),
      tagline: "",
      backdrop: "#171921",
      titleColor: "#ffffff",
      video: "",
      poster: cover,
    },
  });

  const profiles = members.map((m, i) => {
    const label = str(m.displayName, "Traveler");
    const captain = m.role === "captain";
    return {
      id: idOf(m.id),
      label,
      initials: label.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase(),
      people: 1,
      tag: captain ? "Captain" : "Solo room",
      roomType: "solo",
      role: captain ? "Captain" : "Member",
      color: COLORS[i % COLORS.length],
      avatar: safeImage(m.avatarUrl),
    };
  }).sort((a, b) => Number(b.role === "Captain") - Number(a.role === "Captain"));
  if (!profiles.length) {
    profiles.push({ id: "captain", label: "You", initials: "Y", people: 1, tag: "Captain", roomType: "solo", role: "Captain", color: COLORS[0], avatar: "" });
  }

  const days = [];
  for (let d = start, i = 0; d <= end && i < 60; d = shift(d, 1), i++) days.push({ date: d, label: dayLabel(d) });

  replace(data.PROFILES, profiles);
  replace(data.FLIGHTS, flights);
  replace(data.STAYS, stays);
  replace(data.PACKAGES, []);
  replace(data.DEMO_EXPENSES, []);
  replace(data.EXPLORE_ACTIVITIES, activities);
  replace(data.RECOMMENDATIONS, food);
  replace(data.COUPLE_ROUTES, []);
  replace(data.WEDDING_EVENTS, []);
  replace(data.TRIP_DAYS, days);
  replace(data.ACTIVITY_SLOTS, [
    { id: "arrival", label: "Arrival day", when: "After landing", edge: "arrival", options: food.slice(0, 4).map(f => f.id) },
    { id: "departure", label: "Departure day", when: "Before the flight home", edge: "departure", options: food.slice(4, 8).map(f => f.id) },
  ]);
  replace(data.DATE_WINDOWS, [
    { key: "all", label: `${shortRange(start, end)} · ${nights} night${nights === 1 ? "" : "s"}`, nights },
  ]);
  replace(data.ATTRACTIONS, activities.filter(a => finite(a.lat) != null && finite(a.lng) != null).map(a => ({ id: a.id, name: a.name, lat: a.lat, lng: a.lng })));
  Object.assign(data.VENUE, { name: place, lat: center?.[0] ?? 0, lng: center?.[1] ?? 0 });
  for (const k of ["centro", "plazaMayor", "alcala", "lasVentas", "malasana", "granVia", "sol", "palacio", "retiro", "madridStreet"]) P[k] = cover;

  const dateMatrix = list(json.dateMatrix)
    .filter(r => r && isoDate(r.depart) && isoDate(r.return))
    .map(r => ({
      datePairId: idOf(r.datePairId),
      depart: r.depart,
      return: r.return,
      isAnchor: Boolean(r.isAnchor),
      complete: Boolean(r.complete),
      flightTotal: usd(r.flightTotal, tripCurrency),
      stayTotal: usd(r.stayTotal, tripCurrency),
      tripTotal: usd(r.tripTotal, tripCurrency),
      savingsVsAnchor: usd(r.savingsVsAnchor, tripCurrency),
      savingsPerPerson: usd(r.savingsPerPerson, tripCurrency),
    }))
    .sort((a, b) => a.depart.localeCompare(b.depart) || a.return.localeCompare(b.return));

  const live = {
    slug,
    trip,
    place,
    cover,
    start,
    end,
    nights,
    travelers,
    rooms,
    origin,
    destination,
    center,
    madrid,
    viewerMemberId: json.viewerMemberId || null,
    dateMatrix,
    buckets: { flights: json.buckets?.flights || {}, stays: json.buckets?.stays || {} },
  };
  window.__TRAVIS_ACTIVE_TRIP_ID = slug;
  window.__TRAVIS_LIVE_TRIP = live;
  return live;
}
