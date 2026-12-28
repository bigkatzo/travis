import type { Metadata } from "next";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";
import { tripNotFoundCopy } from "@/lib/trips/resolve-share";

export const metadata: Metadata = {
  title: "Trip not found",
  description: "That invite link is missing or expired.",
  robots: { index: false, follow: false },
};

export default function TripNotFound() {
  const copy = tripNotFoundCopy();
  return (
    <BrandErrorScreen
      badge={copy.badge}
      title={copy.title}
      body={copy.body}
      actions={[
        { label: copy.primaryLabel, href: copy.primaryHref, primary: true },
        { label: copy.secondaryLabel, href: copy.secondaryHref },
      ]}
    />
  );
}
