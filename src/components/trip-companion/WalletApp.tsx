"use client";

import { useEffect, useMemo, useState } from "react";
import {
  FRIENDS,
  PAYMENT_APPS_SEED,
  maskSecret,
  moneyUsd,
  type AppLink,
  type VaultSecrets,
  type WalletTx,
} from "@/lib/trip-companion/data";
import {
  copyText,
  loadBalance,
  loadPaymentApps,
  loadTx,
  loadVault,
  prependTx,
  saveBalance,
  savePaymentApps,
} from "@/lib/trip-companion/storage";
import Link from "next/link";
import { DEMO_TRIP_CONTEXT, tripSubpagePath } from "@/lib/trip-companion/trip-nav";
import { CompanionChrome, CloseIcon } from "./CompanionChrome";
import { useTripContext } from "./TripSubpageNav";
import "./companion.css";

type Sheet = "fund" | "withdraw" | "send" | null;

function parseAmount(raw: string): number | null {
  const n = Number(String(raw).replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

export function WalletApp() {
  const trip = useTripContext() || DEMO_TRIP_CONTEXT;
  const [balance, setBalance] = useState(0);
  const [tx, setTx] = useState<WalletTx[]>([]);
  const [vault, setVault] = useState<VaultSecrets | null>(null);
  const [payments, setPayments] = useState<AppLink[]>([]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [amount, setAmount] = useState("");
  const [peerId, setPeerId] = useState(FRIENDS[0]?.id || "");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setBalance(loadBalance());
    setTx(loadTx());
    setVault(loadVault());
    setPayments(loadPaymentApps());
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
        title: "Added money",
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

  function toggleApp(id: string) {
    const next = (payments.length ? payments : PAYMENT_APPS_SEED).map((a) =>
      a.id === id ? { ...a, connected: !a.connected } : a,
    );
    setPayments(next);
    savePaymentApps(next);
    flash(next.find((a) => a.id === id)?.connected ? "Connected" : "Disconnected");
  }

  const sheetTitle = useMemo(() => {
    if (sheet === "fund") return "Add money";
    if (sheet === "withdraw") return "Cash out";
    if (sheet === "send") return "Send";
    return "";
  }, [sheet]);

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
    <CompanionChrome title="Wallet" personal>
      <section className="tc-hero">
        <div className="tc-hero-top">
          <div className="tc-kicker">Balance</div>
          <span className="tc-secure">Demo</span>
        </div>
        <div className="tc-balance">{moneyUsd(balance)}</div>
        <div className="tc-actions">
          <button type="button" className="tc-btn primary" onClick={() => openMoney("fund")}>
            Add money
          </button>
          <button type="button" className="tc-btn" onClick={() => openMoney("withdraw")}>
            Cash out
          </button>
          <button type="button" className="tc-btn" onClick={() => openMoney("send")}>
            Send
          </button>
        </div>
      </section>


      <div className="tc-wallet-grid">
      {vault ? (
      <section className="tc-wallet-section tc-wallet-vault" aria-labelledby="wallet-vaults">
        <h2 id="wallet-vaults">Vaults</h2>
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
      </section>
      ) : null}

      <section className="tc-wallet-section tc-wallet-payments" aria-labelledby="wallet-payments">
        <h2 id="wallet-payments">Payment methods</h2>
        <div className="tc-card">
          {vault ? (
            <div className="tc-app-row" style={{ borderTop: 0 }}>
              <div className="tc-payment-method">
                <span className="tc-payment-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="3" /><path d="M2 10h20M6 15h4" /></svg></span>
                <div>
                  <div className="tc-title" style={{ fontSize: 14 }}>{vault.card.brand} •••• {vault.card.last4}</div>
                  <div className="tc-sub">Demo card</div>
                </div>
              </div>
            </div>
          ) : null}
          {(payments.length ? payments : PAYMENT_APPS_SEED)
            .filter((a) => a.connected)
            .map((a) => (
              <div key={a.id} className="tc-app-row">
                <PaymentMethod app={a} />
                <button type="button" className="tc-copy" onClick={() => toggleApp(a.id)}>Unlink</button>
              </div>
            ))}
          {(payments.length ? payments : PAYMENT_APPS_SEED).some((a) => !a.connected) ? (
            <details className="tc-payment-more">
              <summary>Add payment method</summary>
              {(payments.length ? payments : PAYMENT_APPS_SEED)
                .filter((a) => !a.connected)
                .map((a) => (
                  <div key={a.id} className="tc-app-row">
                    <PaymentMethod app={a} />
                    <button type="button" className="tc-copy" onClick={() => toggleApp(a.id)}>Link</button>
                  </div>
                ))}
            </details>
          ) : null}
        </div>
      </section>

      <section className="tc-wallet-section tc-wallet-activity" aria-labelledby="wallet-activity">
        <h2 id="wallet-activity">Activity</h2>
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
                    {t.title === "Funded Trip Wallet" ? "Added money" : t.title}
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
      </section>
      </div>


      <Link href={tripSubpagePath("/keys", trip)} className="tc-wallet-keys">
        <span className="tc-wallet-keys-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="7.5" cy="15.5" r="4.5" />
            <path d="m10.7 12.3 9.8-9.8M17 6l3 3" />
          </svg>
        </span>
        <span>Keys</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
      </Link>

      {sheet ? (
        <div className="tc-sheet-bg" role="presentation" onClick={closeSheet}>
          <div
            className="tc-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={sheetTitle}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="tc-close" aria-label="Close" onClick={closeSheet}>
              <CloseIcon />
            </button>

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

          </div>
        </div>
      ) : null}

      {toast ? <div className="tc-toast">{toast}</div> : null}
    </CompanionChrome>
  );
}

function PaymentMethod({ app }: { app: AppLink }) {
  return (
    <div className="tc-payment-method">
      <span className="tc-payment-icon" aria-hidden="true">
        {app.id === "bank" ? (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 9 9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18" /></svg>
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="18" height="14" rx="3" /><path d="M21 10h-5a3 3 0 0 0 0 6h5" /></svg>
        )}
      </span>
      <div>
        <div className="tc-title" style={{ fontSize: 14 }}>{app.label}</div>
        <div className="tc-sub">{app.connected ? "Connected" : "Not connected"}</div>
      </div>
    </div>
  );
}
