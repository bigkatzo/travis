"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { TravisBrandSplash } from "@/components/app/AppSplash";

/** Old /app/trips/<id> links redirect to the single trip screen `/plan?trip=<id>`. */
export function TripRedirectClient() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id || "rafa-maia-madrid-2027";

  useEffect(() => {
    router.replace(`/plan?trip=${encodeURIComponent(id)}`);
  }, [id, router]);

  return <TravisBrandSplash className="min-h-dvh w-full" />;
}
