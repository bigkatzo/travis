"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { canonicalizeShareCode } from "@/lib/share-code";

export default function JoinCodeRedirectClient({ code }: { code: string }) {
  const router = useRouter();
  const normalized = canonicalizeShareCode(code) || code;

  useEffect(() => {
    router.replace(`/t/${normalized}`);
  }, [router, normalized]);

  return <TravisBrandSplash className="min-h-dvh w-full" />;
}
