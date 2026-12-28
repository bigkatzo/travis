"use client";

import { useEffect, useMemo, useState } from "react";
import {
  FRIENDS,
  PAYMENT_APPS_SEED,
  TRIP_LABEL,
  WALLET_BOOKINGS,
  bookingStageLabel,
  formatSyncAgo,
  maskSecret,
  moneyUsd,
  type AppLink,
  type VaultSecrets,
  type WalletBooking,
  type WalletTx,
} from "@/lib/trip-companion/data";
import {
  copyText,
  loadBalance,
  loadPaymentApps,
  loadSyncApps,
  loadTx,
  loadVault,
  prependTx,
  saveBalance,
  savePaymentApps,
  saveSyncApps,
} from "@/lib/trip-companion/storage";
import { CompanionChrome, CloseIcon } from "./CompanionChrome";
import "./companion.css";

type Tab = "bookings" | "vault" | "apps" | "activity";
type Sheet = "fund" | "withdraw" | "send" | "booking" | "driver" | null;

const TABS: { id: Tab; label: string }[] = [
  { id: "bookings", label: "Bookings" },
  { id: "vault", label: "Vault" },
  { id: "apps", label: "Apps" },
  { id: "activity", label: "Activity" },
];

function parseAmount(raw: string): number | null {
  const n = Number(String(raw).replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

export function WalletApp() {
  const [balance, setBalance] = useState(0);
  const [tx, setTx] = useState<WalletTx[]>([]);
  const [vault, setVault] = useState<VaultSecrets | null>(null);
  const [payments, setPayments] = useState<AppLink[]>([]);
  const [syncApps, setSyncApps] = useState<AppLink[]>([]);
  const [tab, setTab] = useState<Tab>("bookings");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [booking, setBooking] = useState<WalletBooking | null>(null);
  const [amount, setAmount] = useState("");
  const [peerId, setPeerId] = useState(FRIENDS[0]?.id || "");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setBalance(loadBalance());
    setTx(loadTx());
    setVault(loadVault());
    setPayments(loadPaymentApps());
    setSyncApps(loadSyncApps());
  }, []);

  function flash(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 1600);
  }

  async function onCopy(value: string, label: string) {
    const ok = await copyText(value);
    flash(ok ? `${label} copied` : "Copy failed");
  }

  function openMoney(kind: "fund" | "withdraw" | "send") {
    setAmount("");
    setSheet(kind);
  }

  function closeSheet() {
    setSheet(null);
    setBooking(null);
    setAmount("");
  }

  function submitMoney() {
    const value = parseAmount(amount);
    if (value == null) {
      flash("Enter a valid amount");
      return;
    }
    if ((sheet === "withdraw" || sheet === "send") && value > balance) {
      flash("Insufficient balance");
      return;
    }
    const peer = FRIENDS.find((f) => f.id === peerId);
    let next = balance;
    let entry: WalletTx;
    if (sheet === "fund") {
      next = balance + value;
      entry = {
        id: `tx-${Date.now()}`,
        type: "fund",
        title: "Funded Trip Wallet",
        subtitle: "From linked app",
        amountUsd: value,
        status: "settled",
        at: Date.now(),
      };
    } else if (sheet === "withdraw") {
      next = balance - value;
      entry = {
        id: `tx-${Date.now()}`,
        type: "withdraw",
        title: "Withdrawal",
        subtitle: "To linked app",
        amountUsd: -value,
        status: "settled",
        at: Date.now(),
      };
    } else {
      next = balance - value;
      entry = {
        id: `tx-${Date.now()}`,
        type: "p2p",
        title: `Sent to ${peer?.label || "friend"}`,
        subtitle: "P2P",
        amountUsd: -value,
        status: "settled",
        at: Date.now(),
        toId: peerId,
      };
    }
    setBalance(next);
    saveBalance(next);
    setTx(prependTx(entry));
    flash(sheet === "fund" ? "Funds added" : sheet === "withdraw" ? "Withdrawn" : "Sent");
    closeSheet();
  }

  function toggleApp(list: "pay" | "sync", id: string) {
    if (list === "pay") {
      const next = payments.map((a) => (a.id === id ? { ...a, connected: !a.connected } : a));
      setPayments(next);
      savePaymentApps(next);
      flash(next.find((a) => a.id === id)?.connected ? "Connected" : "Disconnected");
      return;
    }
    const next = syncApps.map((a) =>
      a.id === id
        ? {
            ...a,
            connected: !a.connected,
            lastSynced: !a.connected ? Date.now() : a.lastSynced,
          }
        : a,
    );
    setSyncApps(next);
    saveSyncApps(next);
    flash(next.find((a) => a.id === id)?.connected ? "Sync on" : "Sync off");
  }

  const sheetTitle = useMemo(() => {
    if (sheet === "fund") return "Fund wallet";
    if (sheet === "withdraw") return "Withdraw";
    if (sheet === "send") return "Send P2P";
    if (sheet === "booking") return booking?.title || "Booking";
    if (sheet === "driver") return "Show to driver";
    return "";
  }, [sheet, booking]);

  function openBooking(b: WalletBooking) {
    setBooking(b);
    setSheet("booking");
  }

  function vaultRows(v: VaultSecrets) {
    return [
      { id: "passport", label: "Passport", value: `${v.passport.number} · ${v.passport.country}` },
      { id: "ktn", label: "KTN", value: v.ktn },
      {
        id: "ff",
        label: "Frequent flyer",
        value: v.frequentFlyer.map((f) => `${f.airline} ${f.number}`).join(" · "),
      },
      { id: "card", label: "Card", value: `${v.card.brand} ···· ${v.card.last4}` },
      { id: "dietary", label: "Dietary", value: v.dietary },
      { id: "medical", label: "Medical", value: v.medical },
      { id: "emergency", label: "Emergency", value: `${v.emergency.name} · ${v.emergency.phone}` },
    ];
  }

  return (
    <CompanionChrome title="Trip Wallet">
      <section className="tc-hero">
        <div className="tc-hero-top">
          <div className="tc-kicker">{TRIP_LABEL}</div>
          <span className="tc-secure">Secure</span>
        </div>
        <div className="tc-balance">{moneyUsd(balance)}</div>
        <div className="tc-actions">
          <button type="button" className="tc-btn primary" onClick={() => openMoney("fund")}>
            Fund
          </button>
          <button type="button" className="tc-btn" onClick={() => openMoney("withdraw")}>
            Withdraw
          </button>
          <button type="button" className="tc-btn" onClick={() => openMoney("send")}>
            Send P2P
          </button>
        </div>
      </section>

      <div className="tc-tabs" role="tablist" aria-label="Wallet sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`tc-tab${tab === t.id ? " active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "bookings" ? (
        <div>
          {WALLET_BOOKINGS.map((b) => (
            <button
              key={b.id}
              type="button"
              className="tc-booking"
              style={{ ["--book-accent" as string]: b.accent }}
              onClick={() => openBooking(b)}
            >
              <div className="tc-booking-stage" aria-hidden="true" />
              <div>
                <div className="tc-kicker">{bookingStageLabel(b.kind)}</div>
                <div className="tc-title">{b.title}</div>
                <div className="tc-sub">
                  {b.subtitle} · {b.meta}
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {tab === "vault" && vault ? (
        <section className="tc-card">
          {vaultRows(vault).map((row, i) => {
            const open = !!revealed[row.id];
            return (
              <div key={row.id} className="tc-secret-row" style={i === 0 ? { borderTop: 0 } : undefined}>
                <div>
                  <div className="tc-secret-label">
                    {row.label}
                    <em className="tc-demo">Demo</em>
                  </div>
                  <button
                    type="button"
                    className="tc-secret-value"
                    onClick={() => setRevealed((r) => ({ ...r, [row.id]: !r[row.id] }))}
                  >
                    {open ? row.value : maskSecret(row.value)}
                  </button>
                </div>
                <button type="button" className="tc-copy" onClick={() => void onCopy(row.value, row.label)}>
                  Copy
                </button>
              </div>
            );
          })}
        </section>
      ) : null}

      {tab === "apps" ? (
        <div>
          <section className="tc-card" style={{ marginBottom: 12 }}>
            <div className="tc-kicker">Payment</div>
            <div className="tc-title" style={{ marginBottom: 4 }}>
              Linked payment apps
            </div>
            {(payments.length ? payments : PAYMENT_APPS_SEED).map((a, i) => (
              <div key={a.id} className="tc-app-row" style={i === 0 ? { borderTop: 0 } : undefined}>
                <div>
                  <div className="tc-title" style={{ fontSize: 14 }}>
                    {a.label}
                  </div>
                  <div className="tc-sub">{a.connected ? "Connected" : "Not connected"}</div>
                </div>
                <button type="button" className="tc-copy" onClick={() => toggleApp("pay", a.id)}>
                  {a.connected ? "Unlink" : "Link"}
                </button>
              </div>
            ))}
          </section>
          <section className="tc-card">
            <div className="tc-kicker">Sync</div>
            <div className="tc-title" style={{ marginBottom: 4 }}>
              Syncing apps
            </div>
            {syncApps.map((a, i) => (
              <div key={a.id} className="tc-app-row" style={i === 0 ? { borderTop: 0 } : undefined}>
                <div>
                  <div className="tc-title" style={{ fontSize: 14 }}>
                    {a.label}
                  </div>
                  <div className="tc-sub">
                    {a.hint ? `${a.hint} · ` : ""}
                    {formatSyncAgo(a.lastSynced)}
                  </div>
                </div>
                <button type="button" className="tc-copy" onClick={() => toggleApp("sync", a.id)}>
                  {a.connected ? "On" : "Off"}
                </button>
              </div>
            ))}
          </section>
        </div>
      ) : null}

      {tab === "activity" ? (
        <section className="tc-card">
          {tx.map((t, i) => {
            const peer = t.toId ? FRIENDS.find((f) => f.id === t.toId) : null;
            return (
              <div key={t.id} className="tc-tx-row" style={i === 0 ? { borderTop: 0 } : undefined}>
                <div className="tc-tx-av" style={{ background: peer?.color || "#19C76B" }}>
                  {peer ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={peer.avatar} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
                  ) : (
                    <span>{t.type.slice(0, 2).toUpperCase()}</span>
                  )}
                </div>
                <div>
                  <div className="tc-title" style={{ fontSize: 14 }}>
                    {t.title}
                  </div>
                  <div className="tc-sub">{t.subtitle}</div>
                  <div className="tc-tx-status">{t.status}</div>
                </div>
                <div className={`tc-tx-amt${t.amountUsd < 0 ? " neg" : " pos"}`}>
                  {t.amountUsd < 0 ? "-" : "+"}
                  {moneyUsd(t.amountUsd)}
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      {sheet ? (
        <div className="tc-sheet-bg" role="presentation" onClick={closeSheet}>
          <div
            className={`tc-sheet${sheet === "driver" ? " driver" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={sheetTitle}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="tc-close" aria-label="Close" onClick={closeSheet}>
              <CloseIcon />
            </button>

            {sheet === "driver" && booking?.kind === "transfer" ? (
              <div className="tc-driver">
                <div className="tc-kicker" style={{ color: "#9ca3af" }}>
                  Show to driver
                </div>
                <div className="tc-driver-address">
                  {String(booking.detail.dropoff || "")}
                </div>
                <div className="tc-sub" style={{ color: "#9ca3af" }}>
                  Code {String(booking.detail.code)} · Plate {String(booking.detail.plate)}
                </div>
              </div>
            ) : null}

            {(sheet === "fund" || sheet === "withdraw" || sheet === "send") && (
              <>
                <h3 className="tc-title" style={{ marginBottom: 12 }}>
                  {sheetTitle}
                </h3>
                {sheet === "send" ? (
                  <div className="tc-peer-row">
                    {FRIENDS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`tc-peer${peerId === f.id ? " active" : ""}`}
                        onClick={() => setPeerId(f.id)}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={f.avatar} alt="" onError={(e) => ((e.target as HTMLImageElement).outerHTML = `<span style="background:${f.color}">${f.initials}</span>`)} />
                        <em>{f.label.split(" ")[0]}</em>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="tc-presets">
                  {[25, 50, 100].map((n) => (
                    <button key={n} type="button" className="tc-pill" onClick={() => setAmount(String(n))}>
                      ${n}
                    </button>
                  ))}
                </div>
                <label className="tc-field">
                  Amount (USD)
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="50"
                    autoFocus
                  />
                </label>
                <div className="tc-actions" style={{ gridTemplateColumns: "1fr 1fr" }}>
                  <button type="button" className="tc-btn primary" onClick={submitMoney}>
                    Confirm
                  </button>
                  <button type="button" className="tc-btn" onClick={closeSheet}>
                    Cancel
                  </button>
                </div>
              </>
            )}

            {sheet === "booking" && booking ? (
              <BookingDetail
                booking={booking}
                onCopy={onCopy}
                onDriver={() => setSheet("driver")}
              />
            ) : null}
          </div>
        </div>
      ) : null}

      {toast ? <div className="tc-toast">{toast}</div> : null}
    </CompanionChrome>
  );
}

function BookingDetail({
  booking,
  onCopy,
  onDriver,
}: {
  booking: WalletBooking;
  onCopy: (v: string, label: string) => void;
  onDriver: () => void;
}) {
  const d = booking.detail as Record<string, unknown>;
  if (booking.kind === "flight") {
    return (
      <>
        <div className="tc-kicker">{bookingStageLabel(booking.kind)}</div>
        <h3 className="tc-title">{booking.title}</h3>
        <div className="tc-sub" style={{ marginBottom: 12 }}>
          {String(d.airline)} · {String(d.code)} · {String(d.route)}
        </div>
        <div className="tc-pass-visual">
          <div>
            <div className="tc-secret-label">PNR</div>
            <div className="tc-secret-value">{String(d.pnr)}</div>
          </div>
          <div className="tc-qr" aria-hidden="true">
            <svg viewBox="0 0 52 52" width="44" height="44">
              <rect x="4" y="4" width="16" height="16" fill="currentColor" />
              <rect x="32" y="4" width="16" height="16" fill="currentColor" />
              <rect x="4" y="32" width="16" height="16" fill="currentColor" />
              <rect x="24" y="24" width="6" height="6" fill="currentColor" />
              <rect x="34" y="34" width="10" height="10" fill="currentColor" />
            </svg>
          </div>
        </div>
        <button type="button" className="tc-btn primary" style={{ width: "100%", marginTop: 12 }} onClick={() => onCopy(String(d.pnr), "PNR")}>
          Copy PNR
        </button>
      </>
    );
  }
  if (booking.kind === "stay") {
    return (
      <>
        <div className="tc-kicker">{bookingStageLabel(booking.kind)}</div>
        <h3 className="tc-title">{booking.title}</h3>
        <div className="tc-sub" style={{ marginBottom: 12 }}>
          {String(d.property)} · {String(d.hood)}
        </div>
        <div className="tc-secret-row" style={{ borderTop: 0 }}>
          <div>
            <div className="tc-secret-label">Door PIN</div>
            <div className="tc-secret-value">{String(d.doorPin)}</div>
          </div>
          <button type="button" className="tc-copy" onClick={() => onCopy(String(d.doorPin), "Door PIN")}>
            Copy
          </button>
        </div>
        <div className="tc-secret-row">
          <div>
            <div className="tc-secret-label">Wi-Fi · {String(d.wifiSsid)}</div>
            <div className="tc-secret-value">{String(d.wifiPass)}</div>
          </div>
          <button type="button" className="tc-copy" onClick={() => onCopy(String(d.wifiPass), "Wi-Fi")}>
            Copy
          </button>
        </div>
      </>
    );
  }
  if (booking.kind === "transfer") {
    return (
      <>
        <div className="tc-kicker">{bookingStageLabel(booking.kind)}</div>
        <h3 className="tc-title">{booking.title}</h3>
        <div className="tc-sub" style={{ marginBottom: 12 }}>
          {String(d.provider)} · {String(d.pickup)} → {String(d.dropoff)}
        </div>
        <button type="button" className="tc-btn green" style={{ width: "100%" }} onClick={onDriver}>
          Show to driver
        </button>
        <button
          type="button"
          className="tc-btn"
          style={{ width: "100%", marginTop: 8 }}
          onClick={() => onCopy(String(d.code), "Transfer code")}
        >
          Copy code {String(d.code)}
        </button>
      </>
    );
  }
  const events = (d.events as Array<{ name: string; when: string; code: string; detail: string }>) || [];
  return (
    <>
      <div className="tc-kicker">{bookingStageLabel(booking.kind)}</div>
      <h3 className="tc-title">{booking.title}</h3>
      <div className="tc-sub" style={{ marginBottom: 12 }}>
        {booking.subtitle}
      </div>
      {events.map((ev) => (
        <div key={ev.code} className="tc-secret-row">
          <div>
            <div className="tc-secret-label">
              {ev.name} · {ev.when}
            </div>
            <div className="tc-secret-value">{ev.code}</div>
            <div className="tc-sub">{ev.detail}</div>
          </div>
          <button type="button" className="tc-copy" onClick={() => onCopy(ev.code, ev.name)}>
            Copy
          </button>
        </div>
      ))}
    </>
  );
}
