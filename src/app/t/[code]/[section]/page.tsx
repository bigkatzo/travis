import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { isValidShareCodeFormat } from "@/lib/share-code";
import {
  invitePosterDescription,
  invitePosterTitle,
  inviteTabTitle,
  resolveTripInvitePoster,
} from "@/lib/trip-invite-og";
import JoinByCodePage from "../join-client";

const TRIP_SECTIONS = new Set(["explore", "plan", "tab", "votes"]);

type Props = {
  params: Promise<{ code: string; section: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code, section } = await params;
  if (!TRIP_SECTIONS.has(section) || !isValidShareCodeFormat(code)) {
    return { title: "Not found", robots: NOINDEX_ROBOTS };
  }
  const poster = resolveTripInvitePoster(code);
  return {
    title: inviteTabTitle(poster),
    description: invitePosterDescription(poster),
    robots: NOINDEX_ROBOTS,
    openGraph: {
      title: invitePosterTitle(poster),
      description: invitePosterDescription(poster),
      url: poster.shareUrl,
    },
  };
}

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

async function SectionGate({ params }: Props) {
  const { code, section } = await params;
  if (!TRIP_SECTIONS.has(section) || !isValidShareCodeFormat(code)) {
    notFound();
  }
  return <JoinByCodePage code={code} initialTab={section} />;
}

/**
 * Soft-nav / bot fallback for `/t/<code>/<section>`.
 * Humans hard-navigating valid sections are rewritten to the plan shell in proxy.ts.
 */
export default function TripSectionPage({ params }: Props) {
  return (
    <Suspense fallback={<Fallback />}>
      <SectionGate params={params} />
    </Suspense>
  );
}
