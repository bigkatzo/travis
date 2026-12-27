/**
 * Interactive Live Trip Map + Trip Wallet (Keys & Passes).
 * Demo-first: localStorage cache, simulated Madrid presence when geolocation is unavailable.
 */

/** Simulated live friend pins around Madrid (demo presence for rafa-maia-madrid-2027). */
export const LIVE_FRIEND_PRESENCE = [
  { id: "Arik", lat: 40.4152, lng: -3.6841, area: "Retiro", agoMin: 2 },
  { id: "Batya", lat: 40.4234, lng: -3.6976, area: "Chueca", agoMin: 0 },
  { id: "Eitan & Gabi", lat: 40.4269, lng: -3.7038, area: "Malasaña", agoMin: 4 },
  { id: "Noy & Sebas", lat: 40.4251, lng: -3.6832, area: "Salamanca", agoMin: 7 },
  { id: "Adina", lat: 40.4169, lng: -3.7035, area: "Sol", agoMin: 1 },
];

/** Demo fallback pins when browser geolocation is denied / unavailable. */
export const DEMO_SELF_PINS = [
  { lat: 40.4251, lng: -3.6832, area: "Salamanca" },
  { lat: 40.4150, lng: -3.6833, area: "Retiro" },
];

/** Plan / wedding POIs shown under the Plan filter. */
export const LIVE_PLAN_POIS = [
  { id: "poi-vinuelas", name: "Castillo de Viñuelas", kind: "Wedding", lat: 40.60769, lng: -3.64669, area: "Viñuelas" },
  { id: "poi-toledo", name: "Toledo day trip", kind: "Plan", lat: 39.8628, lng: -4.0273, area: "Toledo" },
  { id: "poi-previa", name: "La Previa", kind: "Wedding", lat: 40.4207, lng: -3.7067, area: "Gran Vía" },
  { id: "poi-retiro", name: "El Retiro", kind: "Plan", lat: 40.41495, lng: -3.68328, area: "Retiro" },
];

export const LIVE_MAP_FILTERS = [
  { id: "all", label: "All" },
  { id: "friends", label: "Friends" },
  { id: "stays", label: "Stays" },
  { id: "plan", label: "Plan" },
];

export const LIVE_SHARE_DURATIONS = [
  { id: "2h", label: "2h", ms: 2 * 60 * 60 * 1000 },
  { id: "today", label: "Today", ms: null },
  { id: "trip", label: "Trip only", ms: null },
];

/** Seeded Keys & Passes for the Madrid demo trip (offline-first localStorage). */
export const WALLET_PASSES_SEED = [
  {
    id: "pass-stay-checkin",
    kind: "stay",
    title: "Stay Check-in",
    subtitle: "Smart Key Card",
    property: "Apartamento Salamanca Sur",
    address: "Calle de Serrano 48, 28001 Madrid",
    addressEs: "Calle de Serrano 48\n28001 Madrid\nEspaña",
    hood: "Salamanca",
    checkIn: "Tue 25 May · from 15:00",
    checkOut: "Tue 1 Jun · by 11:00",
    doorPin: "4829",
    lockbox: "4829",
    wifiSsid: "SerranoGuest_5G",
    wifiPass: "madrid2027!",
    note: "Digital lock · tap to reveal PIN",
  },
  {
    id: "pass-flight-ly",
    kind: "flight",
    title: "Flight Pass",
    subtitle: "TLV → MAD",
    airline: "EL AL",
    code: "LY 395",
    pnr: "K8M4QX",
    route: "TLV → MAD",
    depart: "Tue 25 May · 17:15",
    arrive: "Tue 25 May · 21:30",
    terminal: "T3 · Gate TBA",
    note: "Show at bag drop / gate",
  },
  {
    id: "pass-wedding-access",
    kind: "event",
    title: "Wedding & Event Access",
    subtitle: "Gate + shuttle",
    events: [
      {
        name: "Castillo de Viñuelas",
        when: "Sun 30 May · 18:30",
        code: "VIN-1830",
        detail: "Gate / shuttle pass · coach leaves NH Abascal",
      },
      {
        name: "Toledo day trip",
        when: "Thu 27 May · 10:00",
        code: "TOL-1000",
        detail: "Pickup code · Plaza de Olavide",
      },
    ],
  },
];

function storageKey(tripId, name) {
  return `travis_trip_${tripId || "rafa-maia-madrid-2027"}_${name}`;
}

export function loadLiveShare(tripId) {
  try {
    const raw = localStorage.getItem(storageKey(tripId, "live_share_v1"));
    if (!raw) return { on: false, duration: "2h", expiresAt: null, demo: false };
    const parsed = JSON.parse(raw);
    if (parsed?.expiresAt && Date.now() > Number(parsed.expiresAt)) {
      return { on: false, duration: parsed.duration || "2h", expiresAt: null, demo: false };
    }
    return {
      on: !!parsed.on,
      duration: parsed.duration || "2h",
      expiresAt: parsed.expiresAt || null,
      demo: !!parsed.demo,
      lat: parsed.lat ?? null,
      lng: parsed.lng ?? null,
      area: parsed.area || null,
    };
  } catch {
    return { on: false, duration: "2h", expiresAt: null, demo: false };
  }
}

export function saveLiveShare(tripId, share) {
  try {
    localStorage.setItem(storageKey(tripId, "live_share_v1"), JSON.stringify(share));
  } catch {}
}

export function expiryForDuration(durationId, tripEndIso) {
  const now = Date.now();
  if (durationId === "2h") return now + 2 * 60 * 60 * 1000;
  if (durationId === "today") {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return end.getTime();
  }
  if (durationId === "trip" && tripEndIso) {
    const end = new Date(tripEndIso + "T23:59:59");
    if (!Number.isNaN(end.getTime())) return end.getTime();
  }
  return now + 7 * 24 * 60 * 60 * 1000;
}

export function loadWalletPasses(tripId) {
  const key = storageKey(tripId, "wallet_passes_v1");
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.passes) && parsed.passes.length) return parsed.passes;
    }
  } catch {}
  const seeded = WALLET_PASSES_SEED.map(p => ({ ...p }));
  try {
    localStorage.setItem(key, JSON.stringify({ version: 1, passes: seeded, cachedAt: Date.now() }));
  } catch {}
  return seeded;
}

export function freshnessLabel(agoMin, area) {
  const when = agoMin <= 0 ? "Just now" : agoMin === 1 ? "1m ago" : agoMin + "m ago";
  return area ? when + " · " + area : when;
}

export function haversineKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistance(km) {
  if (km == null || !Number.isFinite(km)) return "";
  if (km < 1) return Math.round(km * 1000) + " m";
  return km.toFixed(1) + " km";
}

export function mapsDirectionsUrl(lat, lng, label) {
  const q = encodeURIComponent(label || `${lat},${lng}`);
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&destination_place_id=&travelmode=walking&dir_action=navigate&destination_name=${q}`;
}

export function appleMapsUrl(lat, lng, label) {
  const q = encodeURIComponent(label || `${lat},${lng}`);
  return `https://maps.apple.com/?daddr=${lat},${lng}&q=${q}`;
}

export async function copyText(text) {
  const value = String(text || "");
  if (!value) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function barcodeStubSvg(code) {
  const seed = String(code || "TRAVIS");
  let bars = "";
  let x = 4;
  for (let i = 0; i < 28; i++) {
    const bit = seed.charCodeAt(i % seed.length) + i;
    const w = (bit % 3) + 1;
    if (bit % 2 === 0) bars += `<rect x="${x}" y="4" width="${w}" height="36" fill="currentColor"/>`;
    x += w + 1;
  }
  return `<svg class="wallet-barcode" viewBox="0 0 120 44" aria-hidden="true">${bars}</svg>`;
}

export function qrStubSvg(code) {
  const seed = String(code || "TRAVIS");
  let cells = "";
  const n = 7;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const on = ((seed.charCodeAt((x + y) % seed.length) + x * 3 + y * 5) % 3) !== 0;
      if (on) cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="currentColor"/>`;
    }
  }
  return `<svg class="wallet-qr" viewBox="0 0 ${n} ${n}" aria-hidden="true">${cells}</svg>`;
}
