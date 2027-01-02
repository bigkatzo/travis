import type { Metadata } from "next";
import { TripContextGate, type TripSearchParams } from "@/components/trip-companion/TripContextGate";
import { WalletApp } from "@/components/trip-companion/WalletApp";

export const metadata: Metadata = {
  title: "Wallet",
  description: "Your personal wallet for balance, vaults, payment methods, and activity.",
};

export default function WalletPage({ searchParams }: { searchParams: TripSearchParams }) {
  return <TripContextGate searchParams={searchParams}><WalletApp /></TripContextGate>;
}
