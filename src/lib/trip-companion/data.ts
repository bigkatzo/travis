/** Madrid demo seeds for standalone /map, /wallet, and /keys routes. */

export const TRIP_ID = "rafa-maia-madrid-2027";
export const TRIP_LABEL = "Rafa & Maia · Madrid";

export type FriendProfile = {
  id: string;
  label: string;
  initials: string;
  color: string;
  avatar: string;
};

export const FRIENDS: FriendProfile[] = [
  { id: "Arik", label: "Arik", initials: "AK", color: "#FF385C", avatar: "/plan/avatars/arik.jpg" },
  { id: "Batya", label: "Batya", initials: "BT", color: "#008A05", avatar: "/plan/avatars/batya.jpg" },
  { id: "Adina", label: "Adina", initials: "AD", color: "#0070F3", avatar: "/plan/avatars/adina.jpg" },
  { id: "Eitan & Gabi", label: "Eitan & Gabi", initials: "E&G", color: "#7928CA", avatar: "/plan/avatars/eitan-gabi.jpg" },
  { id: "Noy & Sebas", label: "Noy & Sebas", initials: "N&S", color: "#D97706", avatar: "/plan/avatars/noy-sebas.jpg" },
];

export const LIVE_FRIEND_PRESENCE = [
  { id: "Arik", lat: 40.4152, lng: -3.6841, area: "Retiro", agoMin: 2 },
  { id: "Batya", lat: 40.4234, lng: -3.6976, area: "Chueca", agoMin: 0 },
  { id: "Eitan & Gabi", lat: 40.4269, lng: -3.7038, area: "Malasaña", agoMin: 4 },
  { id: "Noy & Sebas", lat: 40.4251, lng: -3.6832, area: "Salamanca", agoMin: 7 },
  { id: "Adina", lat: 40.4169, lng: -3.7035, area: "Sol", agoMin: 1 },
] as const;

export const DEMO_SELF_PIN = { lat: 40.4251, lng: -3.6832, area: "Salamanca" };

export const LIVE_PLAN_POIS = [
  { id: "poi-vinuelas", name: "Castillo de Viñuelas", kind: "Wedding", lat: 40.60769, lng: -3.64669 },
  { id: "poi-toledo", name: "Toledo day trip", kind: "Plan", lat: 39.8628, lng: -4.0273 },
  { id: "poi-previa", name: "La Previa", kind: "Wedding", lat: 40.4207, lng: -3.7067 },
  { id: "poi-retiro", name: "El Retiro", kind: "Plan", lat: 40.41495, lng: -3.68328 },
] as const;

export const LIVE_MAP_FILTERS = [
  { id: "all", label: "All" },
  { id: "friends", label: "Friends" },
  { id: "stays", label: "Stays" },
  { id: "plan", label: "Plan" },
] as const;

export const LIVE_SHARE_DURATIONS = [
  { id: "2h", label: "2h" },
  { id: "today", label: "Today" },
  { id: "trip", label: "Trip" },
] as const;

export type BookingKind = "flight" | "stay" | "transfer" | "event";

export type WalletBooking = {
  id: string;
  kind: BookingKind;
  stage: "ticket" | "key" | "car" | "pass";
  title: string;
  subtitle: string;
  status: string;
  accent: string;
  meta: string;
  detail: Record<string, unknown>;
};

export const WALLET_BOOKINGS: WalletBooking[] = [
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

export type VaultSecrets = {
  demo: true;
  passport: { number: string; country: string; expiry: string };
  ktn: string;
  frequentFlyer: { airline: string; number: string }[];
  card: { brand: string; last4: string };
  dietary: string;
  medical: string;
  emergency: { name: string; phone: string };
};

export const VAULT_SECRETS_SEED: VaultSecrets = {
  demo: true,
  passport: { number: "348219447", country: "Israel", expiry: "2031-08-14" },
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

export type AppLink = {
  id: string;
  label: string;
  connected: boolean;
  hint?: string;
  lastSynced?: number | null;
};

export const PAYMENT_APPS_SEED: AppLink[] = [
  { id: "apple_pay", label: "Apple Pay", connected: true },
  { id: "venmo", label: "Venmo", connected: false },
  { id: "wise", label: "Wise", connected: true },
  { id: "mercado_pago", label: "Mercado Pago", connected: false },
  { id: "bank", label: "Bank / Debit", connected: true },
  { id: "usdc", label: "USDC / Solana Wallet", connected: false },
];

export const SYNC_APPS_SEED: AppLink[] = [
  {
    id: "email_sync",
    label: "Email Trip Sync",
    hint: "Auto-parse booking confirmations",
    connected: true,
    lastSynced: Date.now() - 36e5,
  },
  {
    id: "apple_wallet",
    label: "Apple Wallet",
    hint: "Push confirmed passes",
    connected: false,
    lastSynced: null,
  },
  {
    id: "gcal",
    label: "Google Calendar",
    hint: "Write confirmed events",
    connected: true,
    lastSynced: Date.now() - 864e5,
  },
  {
    id: "loyalty",
    label: "Airline Loyalty Sync",
    hint: "Pull FF numbers into Vault",
    connected: false,
    lastSynced: null,
  },
];

export type WalletTx = {
  id: string;
  type: "booking" | "fund" | "withdraw" | "p2p";
  title: string;
  subtitle: string;
  amountUsd: number;
  status: "settled" | "pending";
  at: number;
  toId?: string;
  appId?: string;
};

export const WALLET_TX_SEED: WalletTx[] = [
  {
    id: "tx-flight",
    type: "booking",
    title: "Flight LY 395",
    subtitle: "EL AL · group share",
    amountUsd: -186,
    status: "settled",
    at: Date.now() - 5 * 864e5,
  },
  {
    id: "tx-stay",
    type: "booking",
    title: "Madrid Stay",
    subtitle: "Salamanca Sur · deposit",
    amountUsd: -420,
    status: "settled",
    at: Date.now() - 4 * 864e5,
  },
  {
    id: "tx-fund",
    type: "fund",
    title: "Funded Trip Wallet",
    subtitle: "From Wise",
    amountUsd: 900,
    status: "settled",
    at: Date.now() - 3 * 864e5,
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
  },
];

export const DEFAULT_BALANCE_USD = 246;

export function friendById(id: string) {
  return FRIENDS.find((f) => f.id === id) || null;
}

export function bookingStageLabel(kind: BookingKind) {
  if (kind === "flight") return "Boarding pass";
  if (kind === "stay") return "Stay key";
  if (kind === "transfer") return "Car key";
  return "Event pass";
}

export function freshnessLabel(agoMin: number, area: string) {
  const when = agoMin <= 0 ? "Just now" : agoMin === 1 ? "1m ago" : `${agoMin}m ago`;
  return area ? `${when} · ${area}` : when;
}

export function maskSecret(value: string, visible = 4) {
  const s = String(value || "");
  if (s.length <= visible) return "••••";
  return `•••• ${s.slice(-visible)}`;
}

export function formatSyncAgo(ts?: number | null) {
  if (!ts) return "Never synced";
  const mins = Math.max(0, Math.round((Date.now() - Number(ts)) / 60000));
  if (mins < 1) return "Synced just now";
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 36) return `Synced ${hrs}h ago`;
  return `Synced ${Math.round(hrs / 24)}d ago`;
}

export function moneyUsd(n: number) {
  const abs = Math.abs(Math.round(n));
  return `$${abs.toLocaleString("en-US")}`;
}

export type KeyCard = {
  id: string;
  kind: "pin" | "wifi" | "flight" | "driver" | "event";
  title: string;
  detail: string;
  code: string;
};

/** Standalone /keys route cards derived from Madrid booking seeds. */
export const KEY_CARDS: KeyCard[] = [
  {
    id: "key-door",
    kind: "pin",
    title: "Stay check-in PIN",
    detail: "Apartamento Salamanca Sur · door lock",
    code: "4829",
  },
  {
    id: "key-wifi",
    kind: "wifi",
    title: "Wi-Fi password",
    detail: "SSID SerranoGuest_5G",
    code: "madrid2027!",
  },
  {
    id: "key-flight",
    kind: "flight",
    title: "Flight PNR",
    detail: "EL AL LY 395 · TLV → MAD",
    code: "K8M4QX",
  },
  {
    id: "key-driver",
    kind: "driver",
    title: "Airport transfer",
    detail: "Cabify · MAD T4S → Salamanca · show to driver",
    code: "CAB-2291",
  },
  {
    id: "key-wedding",
    kind: "event",
    title: "Wedding pass",
    detail: "Castillo de Viñuelas · Sun 30 May",
    code: "VIN-1830",
  },
  {
    id: "key-toledo",
    kind: "event",
    title: "Toledo day trip",
    detail: "Pickup Plaza de Olavide · Thu 27 May",
    code: "TOL-1000",
  },
];
