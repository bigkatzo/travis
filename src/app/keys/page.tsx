import type { Metadata } from "next";
import { TripContextGate, type TripSearchParams } from "@/components/trip-companion/TripContextGate";
import { KeysApp } from "@/components/trip-companion/KeysApp";

export const metadata: Metadata = {
  title: "Booking codes",
  description: "Check-in PINs, Wi-Fi, flight PNR, transfers, and event passes.",
};

export default function KeysPage({ searchParams }: { searchParams: TripSearchParams }) {
  return <TripContextGate searchParams={searchParams}><KeysApp /></TripContextGate>;
}
