"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { JoinTripModal } from "@/components/app/JoinTripModal";

type Props = {
  className?: string;
  /** Compact trigger for mobile headers. */
  compact?: boolean;
  /** Override the trigger label (default: "Join with code"). */
  label?: string;
  /** Controlled open (e.g. `/app?join=1`). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Hide the trigger when open is driven externally. */
  hideTrigger?: boolean;
};

export function JoinWithCode({
  className = "",
  compact = false,
  label = "Join with code",
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: Props) {
  const router = useRouter();
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next);
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  return (
    <div className={className || undefined}>
      {!hideTrigger ? (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          className={
            compact
              ? "inline-flex h-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-bold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
              : "inline-flex h-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--card)] px-5 text-sm font-semibold text-[var(--foreground)] transition hover:bg-[color-mix(in_srgb,var(--muted)_35%,var(--card))]"
          }
          onClick={() => setOpen(true)}
        >
          {label}
        </button>
      ) : null}

      <JoinTripModal
        open={open}
        onClose={() => setOpen(false)}
        onJoin={(href) => {
          setOpen(false);
          router.push(href);
        }}
      />
    </div>
  );
}
