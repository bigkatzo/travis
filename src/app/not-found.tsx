import type { Metadata } from "next";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";

export const metadata: Metadata = {
  title: "Not found",
  description: "Even our best navigator couldn't find this gate.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <BrandErrorScreen
      badge="404"
      title="Travis took a wrong turn"
      body="Even our best navigator couldn't find this gate."
      actions={[
        { label: "My Trips", href: "/app", primary: true },
        { label: "Home", href: "/" },
      ]}
    />
  );
}
