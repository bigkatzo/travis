import type { Metadata } from "next";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";

export const metadata: Metadata = {
  title: "Not found",
  description: "Get back on track.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <BrandErrorScreen
      badge="404"
      title="Seems like you're lost"
      body="Get back on track."
      actions={[
        { label: "My Trips", href: "/app", primary: true },
        { label: "Home", href: "/" },
      ]}
    />
  );
}
