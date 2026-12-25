"use client";

import { useRef } from "react";
import type { TripIntakeContext } from "@/lib/trips/intake-types";
import { deriveDestinationLabel } from "@/lib/trips/intake-types";
import {
  formatFocusSummary,
  formatStaySummary,
} from "@/lib/trips/intake-engine";

type Props = {
  context: TripIntakeContext;
  coverUrl: string;
  coverGenerating?: boolean;
  tripName: string;
  whenLabel: string;
  peopleCount: number;
  pin: string;
  onTripNameChange: (v: string) => void;
  onWhenLabelChange: (v: string) => void;
  onPeopleCountChange: (n: number) => void;
  onPinChange: (v: string) => void;
  onUploadCover: (file: File | null) => void;
  onCreate: () => void;
  createDisabled?: boolean;
};

export function TripBlueprintCard({
  context,
  coverUrl,
  coverGenerating,
  tripName,
  whenLabel,
  peopleCount,
  pin,
  onTripNameChange,
  onWhenLabelChange,
  onPeopleCountChange,
  onPinChange,
  onUploadCover,
  onCreate,
  createDisabled,
}: Props) {
  const coverFileRef = useRef<HTMLInputElement>(null);
  const stay = formatStaySummary(context);
  const focus = formatFocusSummary(context);
  const routeLabel = deriveDestinationLabel(context);
  const routeRowLabel =
    context.destinationMode === "multi" ||
    (context.destinations?.length || 0) > 1
      ? "Route"
      : "Where";

  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-[1.5rem] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-soft)]">
        <div className="relative aspect-[16/10] overflow-hidden bg-[var(--muted)]">
          {coverGenerating || !coverUrl ? (
            <div className="absolute inset-0 animate-pulse bg-[color-mix(in_srgb,var(--muted)_70%,var(--card))]" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverUrl} alt="" className="h-full w-full object-cover" />
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
          <button
            type="button"
            className="absolute bottom-3 right-3 rounded-full bg-black/45 px-3 py-1.5 text-[12px] font-semibold text-white backdrop-blur-sm transition hover:bg-black/55"
            onClick={() => coverFileRef.current?.click()}
          >
            Upload photo
          </button>
          <input
            ref={coverFileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              onUploadCover(e.target.files?.[0] || null);
              e.target.value = "";
            }}
          />
        </div>

        <div className="border-t border-[var(--border)]">
          <label className="ios-row">
            <span className="ios-label shrink-0">Name</span>
            <input
              className="ios-control min-w-0 flex-1 text-right font-semibold"
              value={tripName}
              onChange={(e) => onTripNameChange(e.target.value)}
            />
          </label>
          {routeLabel ? (
            <div className="ios-row">
              <span className="ios-label shrink-0">{routeRowLabel}</span>
              <span className="min-w-0 flex-1 text-right text-[15px] font-semibold leading-snug">
                {routeLabel}
              </span>
            </div>
          ) : null}
          <label className="ios-row">
            <span className="ios-label shrink-0">When</span>
            <input
              className="ios-control min-w-0 flex-1 text-right font-semibold"
              value={whenLabel}
              onChange={(e) => onWhenLabelChange(e.target.value)}
              placeholder="May 2027 · flexible"
            />
          </label>
          <div className="ios-row">
            <span className="ios-label shrink-0">People</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Fewer people"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--muted)] text-[15px] font-bold transition active:scale-95 disabled:opacity-40"
                disabled={peopleCount <= 1}
                onClick={() => onPeopleCountChange(Math.max(1, peopleCount - 1))}
              >
                −
              </button>
              <span className="min-w-[1.5rem] text-center text-[15px] font-bold tabular-nums">
                {peopleCount}
              </span>
              <button
                type="button"
                aria-label="More people"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--muted)] text-[15px] font-bold transition active:scale-95 disabled:opacity-40"
                disabled={peopleCount >= 24}
                onClick={() =>
                  onPeopleCountChange(Math.min(24, peopleCount + 1))
                }
              >
                +
              </button>
            </div>
          </div>
          <div className="ios-row">
            <span className="ios-label shrink-0">Stay</span>
            <span className="min-w-0 flex-1 text-right text-[15px] font-semibold">
              {stay}
            </span>
          </div>
          <div className="ios-row">
            <span className="ios-label shrink-0">Focus</span>
            <span className="min-w-0 flex-1 truncate text-right text-[15px] font-semibold">
              {focus}
            </span>
          </div>
          <label className="ios-row border-b-0">
            <span className="ios-label shrink-0">PIN</span>
            <input
              className="ios-control min-w-0 flex-1 text-right tracking-[0.28em]"
              placeholder="Optional"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => onPinChange(e.target.value.replace(/\D/g, ""))}
            />
          </label>
        </div>
      </div>

      <button
        type="button"
        disabled={createDisabled || !tripName.trim()}
        onClick={onCreate}
        className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#19C76B] text-[15px] font-bold text-[#071A12] shadow-[0_8px_20px_rgba(25,199,107,0.28)] transition hover:brightness-105 active:scale-[0.985] disabled:opacity-45"
      >
        Create trip
      </button>
    </div>
  );
}
