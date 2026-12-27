/**
 * Trip Wallet base (no Three.js yet): balance, Fund/Withdraw/Send,
 * Bookings, Vault Secrets, Linked & Synced Apps, Activity ledger.
 * Offline-first localStorage for the Madrid demo.
 */

function storageKey(tripId, name) {
  return `travis_trip_${tripId || "rafa-maia-madrid-2027"}_${name}`;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

/** Booking cards ready for a future Three.js tactile object stage. */
export const WALLET_BOOKINGS_SEED = [
  {
    id: "book-flight-ly",
    kind: "flight",
    stage: "ticket",
    title: "TLV → MAD",
    subtitle: "EL AL · LY 395",
    status: "Confirmed",
    accent: "#0B3D91",
    meta: "Tue 25 May · 17:15",
    detail: {
      airline: "EL AL",
      code: "LY 395",
      pnr: "K8M4QX",
      route: "TLV → MAD",
      depart: "Tue 25 May · 17:15",
      arrive: "Tue 25 May · 21:30",
      terminal: "T3 · Gate TBA",
      note: "Show at bag drop / gate",
    },
  },
  {
    id: "book-stay-salamanca",
    kind: "stay",
    stage: "key",
    title: "Madrid Stay",
    subtitle: "Apartamento Salamanca Sur",
    status: "Check-in ready",
    accent: "#19C76B",
    meta: "25 May → 1 Jun",
    detail: {
      property: "Apartamento Salamanca Sur",
      address: "Calle de Serrano 48, 28001 Madrid",
      addressEs: "Calle de Serrano 48\n28001 Madrid\nEspaña",
      hood: "Salamanca",
      checkIn: "Tue 25 May · from 15:00",
      checkOut: "Tue 1 Jun · by 11:00",
      doorPin: "4829",
      wifiSsid: "SerranoGuest_5G",
      wifiPass: "madrid2027!",
    },
  },
  {
    id: "book-transfer-mad",
    kind: "transfer",
    stage: "car",
    title: "Airport Transfer",
    subtitle: "MAD T4S → Salamanca",
    status: "Booked",
    accent: "#C45C26",
    meta: "Tue 25 May · 22:15",
    detail: {
      provider: "Cabify Business",
      code: "CAB-2291",
      pickup: "Madrid-Barajas T4S arrivals",
      dropoff: "Calle de Serrano 48",
      driverHint: "Mostrar código CAB-2291",
      plate: "2847 LMV",
    },
  },
  {
    id: "book-wedding-pass",
    kind: "event",
    stage: "pass",
    title: "Wedding Pass",
    subtitle: "Castillo de Viñuelas",
    status: "RSVP locked",
    accent: "#B8892F",
    meta: "Sun 30 May · 18:30",
    detail: {
      events: [
        {
          name: "Castillo de Viñuelas",
          when: "Sun 30 May · 18:30",
          code: "VIN-1830",
          detail: "Gate / shuttle · coach leaves NH Abascal",
        },
        {
          name: "Toledo day trip",
          when: "Thu 27 May · 10:00",
          code: "TOL-1000",
          detail: "Pickup · Plaza de Olavide",
        },
      ],
    },
  },
];

/** Demo traveler vault values (masked by default in UI). */
export const VAULT_SECRETS_SEED = {
  demo: true,
  passport: {
    number: "348219447",
    country: "Israel",
    expiry: "2031-08-14",
  },
  ktn: "KTN-884201",
  frequentFlyer: [
    { airline: "EL AL", number: "LY-552018" },
    { airline: "United", number: "UA-910334" },
  ],
  card: { brand: "Visa", last4: "4821" },
  dietary: "No shellfish · prefers vegetarian dinners",
  medical: "Mild pollen allergy",
  emergency: { name: "Batya K.", phone: "+972 54 000 2211" },
};

export const PAYMENT_APPS_SEED = [
  { id: "apple_pay", label: "Apple Pay", kind: "payment", connected: true },
  { id: "venmo", label: "Venmo", kind: "payment", connected: false },
  { id: "wise", label: "Wise", kind: "payment", connected: true },
  { id: "mercado_pago", label: "Mercado Pago", kind: "payment", connected: false },
  { id: "bank", label: "Bank / Debit", kind: "payment", connected: true },
  { id: "usdc", label: "USDC / Solana Wallet", kind: "payment", connected: false },
];

export const SYNC_APPS_SEED = [
  { id: "email_sync", label: "Email Trip Sync", hint: "Auto-parse booking confirmations", connected: true, lastSynced: Date.now() - 36e5 },
  { id: "apple_wallet", label: "Apple Wallet", hint: "Push confirmed passes", connected: false, lastSynced: null },
  { id: "gcal", label: "Google Calendar", hint: "Write confirmed events", connected: true, lastSynced: Date.now() - 864e5 },
  { id: "loyalty", label: "Airline Loyalty Sync", hint: "Pull FF numbers into Vault", connected: false, lastSynced: null },
];

export const WALLET_TX_SEED = [
  {
    id: "tx-flight",
    type: "booking",
    title: "Flight LY 395",
    subtitle: "EL AL · group share",
    amountUsd: -186,
    status: "settled",
    at: Date.now() - 5 * 864e5,
    icon: "flight",
  },
  {
    id: "tx-stay",
    type: "booking",
    title: "Madrid Stay",
    subtitle: "Salamanca Sur · deposit",
    amountUsd: -420,
    status: "settled",
    at: Date.now() - 4 * 864e5,
    icon: "stay",
  },
  {
    id: "tx-fund",
    type: "fund",
    title: "Funded Trip Wallet",
    subtitle: "From Wise",
    amountUsd: 900,
    status: "settled",
    at: Date.now() - 3 * 864e5,
    icon: "fund",
    appId: "wise",
  },
  {
    id: "tx-transfer",
    type: "booking",
    title: "Airport Transfer",
    subtitle: "Cabify · MAD → Salamanca",
    amountUsd: -48,
    status: "pending",
    at: Date.now() - 2 * 864e5,
    icon: "car",
  },
];

export const DEFAULT_WALLET_BALANCE_USD = 246;

export function loadWalletBookings(tripId) {
  const key = storageKey(tripId, "wallet_bookings_v1");
  const parsed = readJson(key, null);
  if (Array.isArray(parsed?.bookings) && parsed.bookings.length) return parsed.bookings;
  const seeded = WALLET_BOOKINGS_SEED.map(b => ({ ...b, detail: { ...b.detail } }));
  writeJson(key, { version: 1, bookings: seeded, cachedAt: Date.now() });
  return seeded;
}

export function loadWalletBalance(tripId) {
  const key = storageKey(tripId, "wallet_balance_v1");
  const parsed = readJson(key, null);
  if (parsed && typeof parsed.balanceUsd === "number") return parsed.balanceUsd;
  writeJson(key, { balanceUsd: DEFAULT_WALLET_BALANCE_USD, updatedAt: Date.now() });
  return DEFAULT_WALLET_BALANCE_USD;
}

export function saveWalletBalance(tripId, balanceUsd) {
  writeJson(storageKey(tripId, "wallet_balance_v1"), {
    balanceUsd: Math.round(Number(balanceUsd) * 100) / 100,
    updatedAt: Date.now(),
  });
}

export function loadVaultSecrets(tripId) {
  const key = storageKey(tripId, "wallet_vault_v1");
  const parsed = readJson(key, null);
  if (parsed?.passport) return parsed;
  const seeded = structuredClone
    ? structuredClone(VAULT_SECRETS_SEED)
    : JSON.parse(JSON.stringify(VAULT_SECRETS_SEED));
  writeJson(key, seeded);
  return seeded;
}

export function saveVaultSecrets(tripId, vault) {
  writeJson(storageKey(tripId, "wallet_vault_v1"), vault);
}

export function loadPaymentApps(tripId) {
  const key = storageKey(tripId, "wallet_payment_apps_v1");
  const parsed = readJson(key, null);
  if (Array.isArray(parsed?.apps) && parsed.apps.length) return parsed.apps;
  const seeded = PAYMENT_APPS_SEED.map(a => ({ ...a }));
  writeJson(key, { apps: seeded });
  return seeded;
}

export function savePaymentApps(tripId, apps) {
  writeJson(storageKey(tripId, "wallet_payment_apps_v1"), { apps });
}

export function loadSyncApps(tripId) {
  const key = storageKey(tripId, "wallet_sync_apps_v1");
  const parsed = readJson(key, null);
  if (Array.isArray(parsed?.apps) && parsed.apps.length) return parsed.apps;
  const seeded = SYNC_APPS_SEED.map(a => ({ ...a }));
  writeJson(key, { apps: seeded });
  return seeded;
}

export function saveSyncApps(tripId, apps) {
  writeJson(storageKey(tripId, "wallet_sync_apps_v1"), { apps });
}

export function loadWalletTx(tripId) {
  const key = storageKey(tripId, "wallet_tx_v1");
  const parsed = readJson(key, null);
  if (Array.isArray(parsed?.tx) && parsed.tx.length) return parsed.tx;
  const seeded = WALLET_TX_SEED.map(t => ({ ...t }));
  writeJson(key, { tx: seeded });
  return seeded;
}

export function saveWalletTx(tripId, tx) {
  writeJson(storageKey(tripId, "wallet_tx_v1"), { tx });
}

export function prependWalletTx(tripId, entry) {
  const tx = loadWalletTx(tripId);
  tx.unshift(entry);
  saveWalletTx(tripId, tx);
  return tx;
}

export function connectedPaymentApps(tripId) {
  return loadPaymentApps(tripId).filter(a => a.connected);
}

export function maskSecret(value, visible = 4) {
  const s = String(value || "");
  if (s.length <= visible) return "••••";
  return "•••• " + s.slice(-visible);
}

export function formatSyncAgo(ts) {
  if (!ts) return "Never synced";
  const mins = Math.max(0, Math.round((Date.now() - Number(ts)) / 60000));
  if (mins < 1) return "Synced just now";
  if (mins < 60) return "Synced " + mins + "m ago";
  const hrs = Math.round(mins / 60);
  if (hrs < 36) return "Synced " + hrs + "h ago";
  return "Synced " + Math.round(hrs / 24) + "d ago";
}

export function bookingStageLabel(kind) {
  if (kind === "flight") return "Boarding pass";
  if (kind === "stay") return "Stay key";
  if (kind === "transfer") return "Car key";
  if (kind === "event") return "Event pass";
  return "Pass";
}
