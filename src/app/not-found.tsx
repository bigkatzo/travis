import type { Metadata } from "next";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";

export const metadata: Metadata = {
  title: "Not found",
  description: "Go back to trips or home.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <BrandErrorScreen
      badge="404"
      title="Seems like you're lost"
      body="Go back to trips or home."
      actions={[
        { label: "My Trips", href: "/app", primary: true },
        { label: "Home", href: "/" },
      ]}
    />
  );
}
