"use client";

import { useEffect, useRef } from "react";

function SendArrow({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <path
        d="M12 19V5M12 5l-6 6M12 5l6 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder?: string;
  disabled?: boolean;
  /** Minimum characters before send is enabled. */
  minLength?: number;
  autoFocus?: boolean;
  className?: string;
  /** Compact variant for sticky bottom bar in a thread. */
  compact?: boolean;
};

export function TravisChatComposer({
  value,
  onChange,
  onSend,
  placeholder = "Type a reply...",
  disabled = false,
  minLength = 1,
  autoFocus = false,
  className = "",
  compact = false,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = !disabled && value.trim().length >= minLength;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    const min = compact ? 44 : 52;
    const max = compact ? 120 : 160;
    el.style.height = `${Math.min(Math.max(el.scrollHeight, min), max)}px`;
  }, [value, compact]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  return (
    <div
      className={`relative rounded-[1.75rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)] transition focus-within:border-[color-mix(in_srgb,var(--travis-green)_45%,var(--border))] focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--travis-green)_18%,transparent)] ${className}`}
    >
      <textarea
        ref={ref}
        className={`block w-full resize-none bg-transparent text-[16px] leading-relaxed text-[var(--foreground)] outline-none placeholder:text-[color-mix(in_srgb,var(--muted-foreground)_75%,transparent)] ${
          compact ? "px-4 pb-12 pt-3" : "px-5 pb-14 pt-4"
        }`}
        rows={compact ? 1 : 2}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (canSend) onSend();
          }
        }}
        placeholder={placeholder}
        aria-label="Message"
      />
      <button
        type="button"
        aria-label="Send"
        disabled={!canSend}
        onClick={onSend}
        className={`absolute flex items-center justify-center rounded-full transition ${
          compact ? "bottom-2.5 right-2.5 h-9 w-9" : "bottom-3 right-3 h-11 w-11"
        } ${
          canSend
            ? "bg-[#19C76B] text-[#071A12] shadow-[0_6px_16px_rgba(25,199,107,0.35)] hover:brightness-105 active:scale-95"
            : "bg-[var(--muted)] text-[color-mix(in_srgb,var(--muted-foreground)_55%,transparent)]"
        }`}
      >
        <SendArrow />
      </button>
    </div>
  );
}
