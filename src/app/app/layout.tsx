import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Trips",
  description: "Your shared trips in Travis. Plan, vote, and travel together.",
  robots: { index: true, follow: true },
  alternates: { canonical: "/app" },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return children;
}
