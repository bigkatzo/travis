import type { Metadata } from "next";
import { WalletApp } from "@/components/trip-companion/WalletApp";

export const metadata: Metadata = {
  title: "Trip Wallet",
  description: "Trip wallet for balance, bookings, vault secrets, and activity.",
};

export default function WalletPage() {
  return <WalletApp />;
}
