"use client";

import { useEffect } from "react";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { LoadingEscape } from "@/components/app/LoadingEscape";
import { canonicalizeShareCode } from "@/lib/share-code";
import { forwardItemLink } from "../../../../public/plan/item-links.js";

export default function JoinCodeRedirectClient({ code }: { code: string }) {
  const normalized = canonicalizeShareCode(code) || code;

  useEffect(() => {
    // Full navigation: /t/<code> can be rewritten to the static plan page,
    // whose RSC payload is a 404, so a client-side replace stalls on the splash.
    const destination = forwardItemLink(`/t/${encodeURIComponent(normalized)}`, window.location.search);
    window.location.replace(destination);
    const fallback = window.setTimeout(() => {
      window.location.replace(destination);
    }, 8000);
    return () => window.clearTimeout(fallback);
  }, [normalized]);

  return <><TravisBrandSplash className="min-h-dvh w-full" /><LoadingEscape /></>;
}
