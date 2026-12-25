"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { parseShareCodeInput } from "@/lib/share-code";

type Props = {
  className?: string;
  /** Compact trigger for mobile headers. */
  compact?: boolean;
};

export function JoinWithCode({ className = "", compact = false }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const panelId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function submit() {
    const code = parseShareCodeInput(value);
    if (!code) {
      setError("Paste a code like mad-9k4x7p2q or a travis.run/t/… link");
      return;
    }
    setError("");
    setOpen(false);
    setValue("");
    router.push(`/t/${code}`);
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        className={
          compact
            ? "inline-flex h-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-bold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
            : "inline-flex h-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
        }
        onClick={() => setOpen((v) => !v)}
      >
        Join with code
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Join trip with code"
          className="absolute right-0 z-50 mt-2 w-[min(92vw,320px)] rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3 shadow-[var(--shadow-float)]"
        >
          <p className="text-xs font-semibold text-[var(--muted-foreground)]">
            Paste a code or travis.run/t/… link
          </p>
          <input
            ref={inputRef}
            className="mt-2 h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 text-sm font-semibold outline-none focus:border-[var(--travis-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--travis-green)_35%,transparent)]"
            placeholder="mad-9k4x7p2q"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
          />
          {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
          <button
            type="button"
            className="mt-2 flex h-11 w-full items-center justify-center rounded-xl bg-[#19C76B] text-sm font-bold text-[#071A12] transition hover:brightness-105 active:scale-[0.985]"
            onClick={submit}
          >
            Join trip
          </button>
        </div>
      )}
    </div>
  );
}
