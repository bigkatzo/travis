import type { Metadata } from "next";
import { KeysApp } from "@/components/trip-companion/KeysApp";

export const metadata: Metadata = {
  title: "Booking codes",
  description: "Check-in PINs, Wi-Fi, flight PNR, transfers, and event passes.",
};

export default function KeysPage() {
  return <KeysApp />;
}
