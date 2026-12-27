"use client";

import { useEffect } from "react";
import { BrandErrorScreen } from "@/components/brand/BrandErrorScreen";

export default function Error({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const tryAgain = () => {
    (retry ?? reset)?.();
  };

  return (
    <BrandErrorScreen
      badge="Error"
      title="Hit some turbulence"
      body="Something went wrong. Try reloading or head back to your trips."
      expression="concerned"
      actions={[
        { label: "Try again", onClick: tryAgain, primary: true },
        { label: "My Trips", href: "/app" },
      ]}
    />
  );
}
