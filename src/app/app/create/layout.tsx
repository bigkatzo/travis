import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "New trip",
  description: "Start a new shared trip with Travis.",
  robots: { index: true, follow: true },
  alternates: { canonical: "/app/create" },
};

export default function CreateTripLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
