"use client";

import { useEffect } from "react";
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
      window.location.replace(tripWorkspacePath(trip));
      return;
    }
    if (id === MADRID_CANONICAL_TRIP_ID) {
      window.location.replace("/demo/madrid");
      return;
    }
    // Unknown id: legacy plan query still resolves/redirects when possible.
    window.location.replace(`/plan?trip=${encodeURIComponent(id)}`);
  }, [ready, id, raw, getTrip]);

  return <><TravisBrandSplash className="min-h-dvh w-full" /><LoadingEscape /></>;
}
