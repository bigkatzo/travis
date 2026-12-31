"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { isMadridWeddingCover, isPlaceholderCover } from "@/lib/trip-covers";
import { TripLoadingSkeleton } from "@/components/app/TripLoadingSkeleton";
import { BookingCheckoutSheet } from "@/components/booking/BookingCheckoutSheet";
import { EditTripSheet } from "@/components/app/EditTripSheet";

/**
 * Full-viewport plan workspace while the address bar stays on `/t/<code>`.
 * Loads `/plan/index.html` (not `/plan`) so legacy `/plan?trip=` → `/t/<code>`
 * redirects do not loop inside the embed.
 * Hosts BookingCheckoutSheet so Explore iframe Book CTAs can open Stripe Elements.
 */
type PlanWorkspaceEmbedProps = {
  tripId: string;
  /** Optional plan tab deep link (`votes`, `explore`, …). */
  tab?: string | null;
  /** Postgres trip_members id for live trips. */
  profileId?: string | null;
  /** Captain-only Edit trip control. */
  canEdit?: boolean;
  coverImageUrl?: string | null;
};

/** A new trip gets a new browsing context, discarding all previous trip state. */
export function PlanWorkspaceEmbed(props: PlanWorkspaceEmbedProps) {
  return <TripWorkspace key={props.tripId} {...props} />;
}

function TripWorkspace({
  tripId,
  tab,
  profileId,
  canEdit = false,
  coverImageUrl,
}: PlanWorkspaceEmbedProps) {
  const [editOpen, setEditOpen] = useState(false);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);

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

  // A server-rendered iframe may finish loading before React attaches onLoad.
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const check = () => {
      try {
        const frame = frameRef.current;
        const win = frame?.contentWindow;
        const doc = frame?.contentDocument;
        if (!win || !doc || doc.URL === "about:blank") return false;
        const current = new URL(doc.URL);
        const expected = new URL(src, window.location.href);
        if (current.pathname !== expected.pathname || current.searchParams.get("trip") !== expected.searchParams.get("trip")) return false;
        if (doc.readyState === "loading" || !doc.getElementById("splash")) return false;
        // The workspace has its own skeleton while its trip data is loading.
        setLoadedSrc(src);
        if (timer) clearInterval(timer);
        return true;
      } catch {
        return false;
      }
    };
    if (!check()) timer = setInterval(check, 100);
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [src]);

  // Never leave the skeleton up forever if the workspace document never arrives.
  useEffect(() => {
    if (loadedSrc === src) return;
    const timer = window.setTimeout(() => setSlow(true), 20000);
    return () => window.clearTimeout(timer);
  }, [loadedSrc, src]);

  // The captain opens the existing editor from the Summary hero inside the frame.
  useLayoutEffect(() => {
    const frame = frameRef.current as (HTMLIFrameElement & { travisOpenEditTrip?: () => void }) | null;
    if (!frame) return;
    const notify = () => {
      try {
        const win = frame.contentWindow as (Window & typeof globalThis) | null;
        if (win) win.dispatchEvent(new win.Event("travis:edit-trip-ready"));
      } catch {
        // Only the same-origin trip workspace can open the editor.
      }
    };
    if (canEdit) frame.travisOpenEditTrip = () => setEditOpen(true);
    else delete frame.travisOpenEditTrip;
    notify();
    frame.addEventListener("load", notify);
    return () => {
      frame.removeEventListener("load", notify);
      delete frame.travisOpenEditTrip;
    };
  }, [canEdit, src]);

  return (
    <>
      <iframe
        ref={frameRef}
        src={src}
        title="Trip workspace"
        className="fixed inset-0 z-[100] h-[100dvh] w-full border-0 bg-[#F6F5EF]"
        allow="clipboard-write"
        onLoad={(event) => {
          try {
            const doc = event.currentTarget.contentDocument;
            if (doc && doc.URL === "about:blank") return;
          } catch {
            // The embedded workspace is same-origin; reveal it if it cannot be inspected.
          }
          setLoadedSrc(src);
        }}
      />
      {loadedSrc !== src ? <TripLoadingSkeleton /> : null}
      {loadedSrc !== src && slow ? (
        <div
          role="alert"
          className="fixed inset-x-0 bottom-[max(1.75rem,env(safe-area-inset-bottom))] z-[110] flex justify-center px-5"
        >
          <div className="flex flex-col items-center gap-2.5 rounded-[18px] bg-[rgba(4,20,12,0.82)] px-[18px] py-3.5 text-center text-[14px] font-semibold text-[#f7faf8]">
            <p>This trip is taking longer than usual.</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="whitespace-nowrap rounded-full bg-[#19C76B] px-4 py-2 text-[14px] font-bold text-[#073B30]"
              >
                Try again
              </button>
              <a
                href="/app"
                className="whitespace-nowrap rounded-full bg-white/15 px-4 py-2 text-[14px] font-bold text-[#f7faf8]"
              >
                My Trips
              </a>
            </div>
          </div>
        </div>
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
