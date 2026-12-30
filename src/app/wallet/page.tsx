import type { Metadata } from "next";
import { TripContextGate, type TripSearchParams } from "@/components/trip-companion/TripContextGate";
import { WalletApp } from "@/components/trip-companion/WalletApp";

export const metadata: Metadata = {
  title: "Trip Wallet",
  description: "Trip wallet for balance, bookings, vault secrets, and activity.",
};

export default function WalletPage({ searchParams }: { searchParams: TripSearchParams }) {
  return <TripContextGate searchParams={searchParams}><WalletApp /></TripContextGate>;
}
