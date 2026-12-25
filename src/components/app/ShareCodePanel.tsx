"use client";

import { useEffect, useState } from "react";
import { GlassButton } from "@/components/liquid-glass";
import { copyToClipboard } from "@/lib/clipboard";
import { displayShareCode, shareUrlForCode } from "@/lib/share-code";
import { SITE_URL } from "@/lib/seo";

type Props = {
  shareCode: string;
  tripName: string;
  className?: string;
};

export function ShareCodePanel({ shareCode, tripName, className = "" }: Props) {
  const [origin, setOrigin] = useState(SITE_URL);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  const url = shareUrlForCode(shareCode, origin);
  const displayUrl = url.replace(/^https?:\/\//, "");
  const pill = displayShareCode(shareCode);

  async function copy(kind: "code" | "link") {
    const text = kind === "code" ? pill : url;
    const ok = await copyToClipboard(text);
    if (!ok) return;
    setCopied(kind);
    window.setTimeout(() => setCopied(null), 1400);
  }

  async function nativeShare() {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: tripName,
          text: `Join ${tripName} on Travis`,
          url,
        });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
      }
    }
    await copy("link");
  }

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full border border-[color-mix(in_srgb,var(--travis-green)_35%,transparent)] bg-[color-mix(in_srgb,var(--travis-green)_12%,transparent)] px-3 py-1.5 font-mono text-sm font-bold tracking-[0.08em] text-[var(--travis-green)]">
          {pill}
        </span>
        <GlassButton size="sm" surface="frosted" onClick={() => void copy("code")}>
          {copied === "code" ? "Copied!" : "Copy code"}
        </GlassButton>
      </div>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)]/80 px-3 py-2.5">
        <p className="truncate text-xs font-semibold text-[var(--foreground)]">{displayUrl}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="inline-flex h-11 flex-1 items-center justify-center rounded-2xl bg-[#19C76B] px-4 text-sm font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.25)] transition hover:brightness-105 active:scale-[0.985]"
          onClick={() => void copy("link")}
        >
          {copied === "link" ? "Copied!" : "Copy link"}
        </button>
        <GlassButton size="sm" surface="frosted" className="h-11 px-4" onClick={() => void nativeShare()}>
          Share
        </GlassButton>
      </div>
    </div>
  );
}
