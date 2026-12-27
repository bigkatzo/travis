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
      badge="500"
      title="Travis got dizzy"
      body="Something broke on our end. Give it another shot."
      actions={[
        { label: "Try again", onClick: tryAgain, primary: true },
        { label: "My Trips", href: "/app" },
      ]}
    />
  );
}
