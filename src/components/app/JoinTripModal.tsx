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
      setError(
        value.trim()
          ? "Paste a code like mad-9k4x7p2q or a travis.run/t/… link"
          : "Paste a code or travis.run/t/… link",
      );
      inputRef.current?.focus();
      return;
    }
    setError("");
    onJoin(parsed.href);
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
        className="w-full max-w-[360px] rounded-t-[1.25rem] border border-[var(--border)] bg-[var(--card)] p-4 shadow-[var(--shadow-float)] sm:rounded-[1.25rem] sm:p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <p
            id={titleId}
            className="pt-0.5 text-sm font-semibold leading-snug text-[var(--muted-foreground)]"
          >
            Paste a code or travis.run/t/… link
          </p>
          <button
            type="button"
            aria-label="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--muted-foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_40%,transparent)] hover:text-[var(--foreground)]"
            onClick={onClose}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <input
          ref={inputRef}
          className="mt-3 h-11 w-full rounded-full border border-[var(--border)] bg-[var(--background)] px-4 text-sm font-semibold text-[var(--foreground)] outline-none placeholder:text-[var(--muted-foreground)] focus:border-[#19C76B] focus:ring-2 focus:ring-[color-mix(in_srgb,#19C76B_35%,transparent)]"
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
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
        />
        {error ? <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">{error}</p> : null}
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
