import type { Metadata } from "next";
import { LiveMapApp } from "@/components/trip-companion/LiveMapApp";
import { getPublicMapboxToken } from "@/lib/providers/env";

export const metadata: Metadata = {
  title: "Live Map",
  description: "Opt-in live trip map for Madrid friend meetups.",
};

export default function MapPage() {
  return <LiveMapApp mapboxToken={getPublicMapboxToken()} />;
}
