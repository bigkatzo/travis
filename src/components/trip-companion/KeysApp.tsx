"use client";

import { useState } from "react";
import { KEY_CARDS, type KeyCard } from "@/lib/trip-companion/data";
import { copyText } from "@/lib/trip-companion/storage";
import { CompanionChrome } from "./CompanionChrome";
import "./companion.css";

function KeyVisual({ card }: { card: KeyCard }) {
  if (card.kind === "wifi") {
    return (
      <div className="tc-key-visual wifi" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="56" height="56" fill="none" stroke="currentColor" strokeWidth="2.4">
          <path d="M8 28c13-12 35-12 48 0" />
          <path d="M16 36c9-8 23-8 32 0" />
          <path d="M24 44c5-4 11-4 16 0" />
          <circle cx="32" cy="50" r="2.5" fill="currentColor" stroke="none" />
        </svg>
      </div>
    );
  }
  if (card.kind === "flight") {
    return (
      <div className="tc-key-visual flight" aria-hidden="true">
        <div className="tc-qr">
          <svg viewBox="0 0 52 52" width="44" height="44">
            <rect x="4" y="4" width="16" height="16" fill="currentColor" />
            <rect x="32" y="4" width="16" height="16" fill="currentColor" />
            <rect x="4" y="32" width="16" height="16" fill="currentColor" />
            <rect x="24" y="24" width="6" height="6" fill="currentColor" />
            <rect x="34" y="34" width="10" height="10" fill="currentColor" />
          </svg>
        </div>
      </div>
    );
  }
  if (card.kind === "driver") {
    return (
      <div className="tc-key-visual driver" aria-hidden="true">
        <strong>SHOW TO DRIVER</strong>
        <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 11 2-5h10l2 5"/><path d="M4 11h16a1 1 0 0 1 1 1v5H3v-5a1 1 0 0 1 1-1Z"/><path d="M5 17v2m14-2v2M7 14h.01M17 14h.01"/></svg>
      </div>
    );
  }
  if (card.kind === "event") {
    return (
      <div className="tc-key-visual event" aria-hidden="true">
        <span className="tc-pass">PASS</span>
        <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4Z"/><path d="M15 9v1m0 4v1"/></svg>
      </div>
    );
  }
  return (
    <div className="tc-key-visual pin" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-4 4 3 3m-6 0 2 2"/></svg>
    </div>
  );
}

export function KeysApp() {
  const [toast, setToast] = useState<string | null>(null);

  async function onCopy(text: string, label: string) {
    const ok = await copyText(text);
    setToast(ok ? `${label} copied` : "Copy failed");
    window.setTimeout(() => setToast(null), 1600);
  }

  return (
    <CompanionChrome title="Booking codes">
      <p className="tc-lede">
        Check-in PINs, Wi-Fi, flight PNR, transfers, and event passes for the Madrid trip.
      </p>
      <div className="tc-keys-grid">
        {KEY_CARDS.map((card) => (
          <article key={card.id} className="tc-key-card">
            <KeyVisual card={card} />
            <div className="tc-key-body">
              <h2>{card.title}</h2>
              <p>{card.detail}</p>
              <div className="tc-key-code" aria-label={`${card.title} code`}>
                {card.code}
              </div>
              <button type="button" className="tc-btn primary" onClick={() => void onCopy(card.code, card.title)}>
                Copy
              </button>
            </div>
          </article>
        ))}
      </div>
      {toast ? <div className="tc-toast">{toast}</div> : null}
    </CompanionChrome>
  );
}
