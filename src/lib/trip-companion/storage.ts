"use client";

import {
  DEFAULT_BALANCE_USD,
  PAYMENT_APPS_SEED,
  SYNC_APPS_SEED,
  TRIP_ID,
  VAULT_SECRETS_SEED,
  WALLET_TX_SEED,
  type AppLink,
  type VaultSecrets,
  type WalletTx,
} from "./data";

function key(name: string) {
  return `travis_trip_${TRIP_ID}_${name}`;
}

function readJson<T>(name: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key(name));
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key(name), JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export type LiveShareState = {
  on: boolean;
  duration: "2h" | "today" | "trip";
  expiresAt: number | null;
  demo: boolean;
  lat?: number | null;
  lng?: number | null;
  area?: string | null;
};

export function loadLiveShare(): LiveShareState {
  const parsed = readJson<LiveShareState | null>("live_share_v1", null);
  if (!parsed) return { on: false, duration: "2h", expiresAt: null, demo: false };
  if (parsed.expiresAt && Date.now() > Number(parsed.expiresAt)) {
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
}

export function saveLiveShare(share: LiveShareState) {
  writeJson("live_share_v1", share);
}

export function expiryForDuration(durationId: string) {
  const now = Date.now();
  if (durationId === "2h") return now + 2 * 60 * 60 * 1000;
  if (durationId === "today") {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return end.getTime();
  }
  return now + 7 * 24 * 60 * 60 * 1000;
}

export function loadBalance() {
  const parsed = readJson<{ balanceUsd?: number } | null>("wallet_balance_v1", null);
  if (parsed && typeof parsed.balanceUsd === "number") return parsed.balanceUsd;
  writeJson("wallet_balance_v1", { balanceUsd: DEFAULT_BALANCE_USD, updatedAt: Date.now() });
  return DEFAULT_BALANCE_USD;
}

export function saveBalance(balanceUsd: number) {
  writeJson("wallet_balance_v1", {
    balanceUsd: Math.round(Number(balanceUsd) * 100) / 100,
    updatedAt: Date.now(),
  });
}

export function loadVault(): VaultSecrets {
  const parsed = readJson<VaultSecrets | null>("wallet_vault_v1", null);
  if (parsed?.passport) return parsed;
  const seeded = structuredClone(VAULT_SECRETS_SEED);
  writeJson("wallet_vault_v1", seeded);
  return seeded;
}

export function saveVault(vault: VaultSecrets) {
  writeJson("wallet_vault_v1", vault);
}

export function loadPaymentApps(): AppLink[] {
  const parsed = readJson<{ apps?: AppLink[] } | null>("wallet_payment_apps_v1", null);
  if (Array.isArray(parsed?.apps) && parsed.apps.length) return parsed.apps;
  const seeded = PAYMENT_APPS_SEED.map((a) => ({ ...a }));
  writeJson("wallet_payment_apps_v1", { apps: seeded });
  return seeded;
}

export function savePaymentApps(apps: AppLink[]) {
  writeJson("wallet_payment_apps_v1", { apps });
}

export function loadSyncApps(): AppLink[] {
  const parsed = readJson<{ apps?: AppLink[] } | null>("wallet_sync_apps_v1", null);
  if (Array.isArray(parsed?.apps) && parsed.apps.length) return parsed.apps;
  const seeded = SYNC_APPS_SEED.map((a) => ({ ...a }));
  writeJson("wallet_sync_apps_v1", { apps: seeded });
  return seeded;
}

export function saveSyncApps(apps: AppLink[]) {
  writeJson("wallet_sync_apps_v1", { apps });
}

export function loadTx(): WalletTx[] {
  const parsed = readJson<{ tx?: WalletTx[] } | null>("wallet_tx_v1", null);
  if (Array.isArray(parsed?.tx) && parsed.tx.length) return parsed.tx;
  const seeded = WALLET_TX_SEED.map((t) => ({ ...t }));
  writeJson("wallet_tx_v1", { tx: seeded });
  return seeded;
}

export function prependTx(entry: WalletTx) {
  const tx = loadTx();
  tx.unshift(entry);
  writeJson("wallet_tx_v1", { tx });
  return tx;
}

export async function copyText(value: string) {
  const text = String(value || "");
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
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
