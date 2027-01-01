"use client";

import { useEffect } from "react";
import { forwardItemLink } from "../../../../../public/plan/item-links.js";
import { useParams } from "next/navigation";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { LoadingEscape } from "@/components/app/LoadingEscape";
import { useDemoStore } from "@/lib/demo-store";
import {
  canonicalizeMadridTripId,
  MADRID_CANONICAL_TRIP_ID,
  tripWorkspacePath,
} from "@/lib/trip-project";

/** Old `/app/trips/<id>` links redirect to the canonical workspace `/t/<code>`. */
export function TripRedirectClient() {
  const params = useParams<{ id: string }>();
  const { ready, getTrip } = useDemoStore();
  const raw = params?.id || MADRID_CANONICAL_TRIP_ID;
  const id = canonicalizeMadridTripId(raw);

  useEffect(() => {
    if (!ready) return;
    const trip = getTrip(id) || getTrip(raw);
    if (trip?.shareCode) {
      window.location.replace(forwardItemLink(tripWorkspacePath(trip), window.location.search));
      return;
    }
    if (id === MADRID_CANONICAL_TRIP_ID) {
      window.location.replace(forwardItemLink("/demo/madrid", window.location.search));
      return;
    }
    // Unknown id: legacy plan query still resolves/redirects when possible.
    window.location.replace(forwardItemLink(`/plan?trip=${encodeURIComponent(id)}`, window.location.search));
  }, [ready, id, raw, getTrip]);

  return <><TravisBrandSplash className="min-h-dvh w-full" /><LoadingEscape /></>;
}
