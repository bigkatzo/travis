import type { Metadata } from "next";
import { Suspense } from "react";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { TripRedirectClient } from "./redirect-client";

/** Blocking redirect is fine: this route only exists so old /app/trips links never 404. */
export const instant = false;

export const metadata: Metadata = {
  title: "Trip",
  description: "Shared trip workspace in Travis.",
  robots: NOINDEX_ROBOTS,
};

export default function TripRoutePage() {
  return (
    <Suspense fallback={<TravisBrandSplash className="min-h-dvh w-full" />}>
      <TripRedirectClient />
    </Suspense>
  );
}
