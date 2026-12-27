import type { Metadata } from "next";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";

export const metadata: Metadata = {
  title: "Not found",
  description: "We could not find that Travis page or trip.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <BrandErrorScreen
      badge="404"
      title="Wrong gate"
      body="We couldn't find that page or trip."
      expression="searching"
      actions={[
        { label: "My Trips", href: "/app", primary: true },
        { label: "Home", href: "/" },
      ]}
    />
  );
}
