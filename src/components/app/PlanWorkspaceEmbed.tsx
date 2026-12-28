"use client";

import { BookingCheckoutSheet } from "@/components/booking/BookingCheckoutSheet";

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
}: {
  tripId: string;
  /** Optional plan tab deep link (`votes`, `explore`, …). */
  tab?: string | null;
  /** Postgres trip_members id for live trips. */
  profileId?: string | null;
}) {
  const params = new URLSearchParams();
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
      <BookingCheckoutSheet />
    </>
  );
}
