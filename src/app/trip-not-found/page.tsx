import type { Metadata } from "next";
import { TripNotFoundScreen } from "@/components/brand/TripNotFoundScreen";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Trip not found",
  robots: NOINDEX_ROBOTS,
};

/** Rewrite target for unknown /t/<code> links; proxy.ts sets the 404 status. */
export default function TripNotFoundPage() {
  return <TripNotFoundScreen />;
}
