import { Suspense } from "react";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { canonicalizeShareCode } from "@/lib/share-code";
import JoinCodeRedirectClient from "./redirect-client";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const normalized = canonicalizeShareCode(code) || "trip";
  return {
    title: `Join ${normalized}`,
    description: "Join a shared Travis trip with a short invite code.",
    robots: NOINDEX_ROBOTS,
  };
}

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

async function JoinRedirectGate({ params }: Props) {
  const { code } = await params;
  return <JoinCodeRedirectClient code={code} />;
}

/** `/join/<code>` redirects to the canonical short URL `/t/<code>`. */
export default function JoinCodeRedirectPage({ params }: Props) {
  return (
    <Suspense fallback={<Fallback />}>
      <JoinRedirectGate params={params} />
    </Suspense>
  );
}
