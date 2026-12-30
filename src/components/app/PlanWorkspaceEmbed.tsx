"use client";

import { useState } from "react";
import { preload } from "react-dom";
import { isMadridWeddingCover, isPlaceholderCover } from "@/lib/trip-covers";
import { BookingCheckoutSheet } from "@/components/booking/BookingCheckoutSheet";
import { EditTripSheet } from "@/components/app/EditTripSheet";

/**
 * Full-viewport plan workspace while the address bar stays on `/t/<code>`.
 * Loads `/plan/index.html` (not `/plan`) so legacy `/plan?trip=` → `/t/<code>`
 * redirects do not loop inside the embed.
 * Hosts BookingCheckoutSheet so Explore iframe Book CTAs can open Stripe Elements.
 */
export function PlanWorkspaceEmbed({
  tripId,
  tab,
  profileId,
  canEdit = false,
  coverImageUrl,
}: {
  tripId: string;
  /** Optional plan tab deep link (`votes`, `explore`, …). */
  tab?: string | null;
  /** Postgres trip_members id for live trips. */
  profileId?: string | null;
  /** Captain-only Edit trip control. */
  canEdit?: boolean;
  coverImageUrl?: string | null;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const params = new URLSearchParams();
  // Start loading the saved cover while the workspace bundle is still loading.
  if (
    coverImageUrl &&
    coverImageUrl.startsWith("https://") &&
    !isPlaceholderCover(coverImageUrl) &&
    !isMadridWeddingCover(coverImageUrl)
  ) {
    preload(coverImageUrl, { as: "image", fetchPriority: "high" });
    params.set("cover", coverImageUrl);
  }
  params.set("trip", tripId);
  if (tab) params.set("tab", tab);
  if (profileId) {
    params.set("profile", profileId);
    params.set("live", "1");
  }
  const src = `/plan/index.html?${params.toString()}`;

  return (
    <>
      <iframe
        src={src}
        title="Trip workspace"
        className="fixed inset-0 z-[100] h-[100dvh] w-full border-0 bg-[#F6F5EF]"
        allow="clipboard-write"
      />
      {canEdit ? (
        <button
          type="button"
          onClick={() => setEditOpen(true)}
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-4 z-[110] rounded-full border border-black/10 bg-white/95 px-4 py-2.5 text-sm font-bold text-[#0F1714] shadow-[0_10px_30px_rgba(0,0,0,0.18)] backdrop-blur transition hover:bg-white"
        >
          Edit trip
        </button>
      ) : null}
      <EditTripSheet
        tripId={tripId}
        open={editOpen}
        onClose={() => setEditOpen(false)}
      />
      <BookingCheckoutSheet />
    </>
  );
}
