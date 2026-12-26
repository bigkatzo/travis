import type { Metadata } from "next";

export const metadata: Metadata = {
  // Root template turns default "Trips" into "Trips · Travis".
  // Nested routes (/app/create, /app/auth, /app/trips/…) use this template.
  title: {
    default: "Trips",
    template: "%s · Travis",
  },
  description: "Your shared trips in Travis. Plan, vote, and travel together.",
  robots: { index: true, follow: true },
  alternates: { canonical: "/app" },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return children;
}
