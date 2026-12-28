import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";
import { tripNotFoundCopy } from "@/lib/trips/resolve-share";

export function TripNotFoundScreen() {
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
