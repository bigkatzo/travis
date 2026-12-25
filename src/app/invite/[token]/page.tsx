import { Suspense } from "react";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import InviteJoinPage from "./invite-client";

export const metadata: Metadata = {
  title: "Invite",
  description: "Join a shared Travis trip invite.",
  robots: NOINDEX_ROBOTS,
};

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

export default function InviteRoutePage() {
  return (
    <Suspense fallback={<Fallback />}>
      <InviteJoinPage />
    </Suspense>
  );
}
