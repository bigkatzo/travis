"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { parseTripJoinInput } from "@/lib/share-code";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Navigate to the parsed join href (e.g. `/t/mad-9k4x7p2q`). */
  onJoin: (href: string) => void;
};

export function JoinTripModal({ open, onClose, onJoin }: Props) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [mounted, setMounted] = useState(false);
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setValue("");
    setError("");
    setHint("");
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || !mounted) return null;

  function submit() {
    const parsed = parseTripJoinInput(value);
    if (!parsed) {
      setHint("");
      setError(
        value.trim()
          ? "Paste a code like mad-9k4x7p2q or a travis.run/t/… link"
          : "Paste a code or link",
      );
      inputRef.current?.focus();
      return;
    }
    setError("");
    setHint("");
    onJoin(parsed.href);
  }

  async function pasteFromClipboard() {
    setHint("");
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error("clipboard unavailable");
      }
      const text = (await navigator.clipboard.readText()).trim();
      setValue(text);
      setError("");
      inputRef.current?.focus();
    } catch {
      inputRef.current?.focus();
      setHint("Clipboard unavailable — paste with your keyboard");
      window.setTimeout(() => setHint(""), 2400);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-5"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-none overflow-x-clip overscroll-x-none touch-pan-y rounded-t-[20px] border border-b-0 border-[var(--border)] bg-[var(--card)] px-4 pt-4 pb-[calc(24px+env(safe-area-inset-bottom,0px))] shadow-[var(--shadow-float)] sm:max-w-[360px] sm:rounded-[20px] sm:border-b sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <p
            id={titleId}
            className="pt-0.5 text-sm font-semibold leading-snug text-[var(--muted-foreground)]"
          >
            Paste a code or link
          </p>
          <button
            type="button"
            aria-label="Close"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-[var(--foreground)] transition hover:bg-[var(--surface)] active:scale-95"
            onClick={onClose}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
        <div className="relative mt-3">
          <input
            ref={inputRef}
            className="h-11 w-full rounded-full border border-[var(--border)] bg-[var(--background)] py-0 pl-4 pr-[4.25rem] text-sm font-semibold text-[var(--foreground)] outline-none placeholder:font-medium placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_48%,transparent)] focus:border-[#19C76B] focus:ring-2 focus:ring-[color-mix(in_srgb,#19C76B_35%,transparent)]"
            placeholder="mad-9k4x7p2q"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError("");
              setHint("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
          />
          <button
            type="button"
            className="absolute right-1.5 top-1/2 h-8 -translate-y-1/2 rounded-full px-2.5 text-xs font-semibold text-[var(--muted-foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_45%,transparent)] hover:text-[var(--foreground)] active:scale-[0.97]"
            onClick={() => {
              void pasteFromClipboard();
            }}
          >
            Paste
          </button>
        </div>
        {error ? <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">{error}</p> : null}
        {!error && hint ? (
          <p className="mt-1.5 text-xs font-medium text-[color-mix(in_srgb,var(--muted-foreground)_80%,transparent)]">
            {hint}
          </p>
        ) : null}
        <button
          type="button"
          className="mt-3 flex h-11 w-full items-center justify-center rounded-xl bg-[#19C76B] text-sm font-bold text-[#071A12] transition hover:brightness-105 active:scale-[0.985]"
          onClick={submit}
        >
          Join trip
        </button>
      </div>
    </div>,
    document.body,
  );
}
