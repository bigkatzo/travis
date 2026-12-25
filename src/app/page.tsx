import type { Viewport } from "next";
import { LandingPage } from "@/components/landing/LandingPage";

/** Marketing homepage stays light regardless of device dark mode. */
export const viewport: Viewport = {
  themeColor: "#CFE4FF",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function HomePage() {
  return <LandingPage />;
}
