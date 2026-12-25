"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TravisGetQr } from "@/components/landing/TravisGetQr";

const DISMISS_KEY = "travis_landing_get_qr_dismissed";

/**
 * Desktop-only floating Get The App QR — hidden on mobile (sticky Get banner covers that).
 */
export function GetAppQrWidget() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) !== "1") setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setVisible(false);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  return (
    <aside
      className="pointer-events-none fixed bottom-5 right-5 z-40 hidden md:flex"
      aria-label="Get the Travis app"
    >
      <div className="pointer-events-auto relative flex items-center gap-3 rounded-2xl border border-black/[0.06] bg-white/95 p-3 pr-4 shadow-[0_16px_40px_rgba(15,23,42,0.14)] backdrop-blur-sm">
        <Link
          href="/get"
          className="block shrink-0 overflow-hidden rounded-xl border border-black/[0.05] bg-white p-1.5 transition hover:border-[var(--travis-green)]/40"
          aria-label="Open Get The App"
        >
          <TravisGetQr className="size-[72px]" />
        </Link>
        <div className="min-w-0 pr-5">
          <p className="font-display text-[15px] font-bold tracking-tight text-[#042419]">
            Get The App!
          </p>
          <p className="mt-0.5 text-[11px] font-medium tracking-tight text-[#6B7280]">
            Scan to download
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss Get The App"
          className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full text-[#9CA3AF] transition hover:bg-black/[0.04] hover:text-[#042419]"
        >
          <span aria-hidden className="text-base leading-none">
            ×
          </span>
        </button>
      </div>
    </aside>
  );
}
