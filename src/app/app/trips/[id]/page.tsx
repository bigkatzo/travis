import { Suspense } from "react";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import TripPage from "./trip-client";

export const metadata: Metadata = {
  title: "Trip",
  description: "Shared trip workspace in Travis.",
  robots: NOINDEX_ROBOTS,
};

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

export default function TripRoutePage() {
  return (
    <Suspense fallback={<Fallback />}>
      <TripPage />
    </Suspense>
  );
}
