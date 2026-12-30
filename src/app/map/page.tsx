import type { Metadata } from "next";
import { TripContextGate, type TripSearchParams } from "@/components/trip-companion/TripContextGate";
import { LiveMapApp } from "@/components/trip-companion/LiveMapApp";
import { getPublicMapboxToken } from "@/lib/providers/env";

export const metadata: Metadata = {
  title: "Live Map",
  description: "Opt-in live trip map for Madrid friend meetups.",
};

export default function MapPage({ searchParams }: { searchParams: TripSearchParams }) {
  return <TripContextGate searchParams={searchParams}><LiveMapApp mapboxToken={getPublicMapboxToken()} /></TripContextGate>;
}
