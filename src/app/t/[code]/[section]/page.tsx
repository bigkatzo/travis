import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { isValidShareCodeFormat, MADRID_SHARE_CODE } from "@/lib/share-code";
import {
  invitePosterDescription,
  invitePosterTitle,
  inviteTabTitle,
  withoutEmDashes,
  resolveTripInvitePoster,
} from "@/lib/trip-invite-og";
import { isDatabaseConfigured } from "@/db";
import { TripNotFoundScreen } from "@/components/brand/TripNotFoundScreen";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";
import { loadResolvedTripView, loadShareLink } from "@/lib/trips/resolve-share-page";
import JoinByCodePage from "../join-client";
import { LiveTrip } from "../live-trip";

const TRIP_SECTIONS = new Set(["explore", "plan", "tab", "votes"]);

type Props = {
  params: Promise<{ code: string; section: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code, section } = await params;
  if (TRIP_SECTIONS.has(section) && isDatabaseConfigured() && !isMadridDemoCode(code)) {
    const link = await loadShareLink(code);
    if (link.kind !== "trip") return { title: "Trip not found", robots: NOINDEX_ROBOTS };
    return { title: withoutEmDashes(link.trip.title), robots: NOINDEX_ROBOTS };
  }
  if (!TRIP_SECTIONS.has(section) || (!isValidShareCodeFormat(code) && !isMadridDemoCode(code))) {
    return { title: "Not found", robots: NOINDEX_ROBOTS };
  }
  const poster = resolveTripInvitePoster(isValidShareCodeFormat(code) ? code : MADRID_SHARE_CODE);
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
  if (!TRIP_SECTIONS.has(section)) notFound();
  if (isMadridDemoCode(code)) {
    return (
      <JoinByCodePage
        code={isValidShareCodeFormat(code) ? code : MADRID_SHARE_CODE}
        initialTab={section}
      />
    );
  }
  if (isDatabaseConfigured()) {
    const link = await loadShareLink(code);
    if (link.kind !== "trip") return <TripNotFoundScreen />;
    return <LiveTrip trip={await loadResolvedTripView(link.trip)} tab={section} />;
  }
  if (!isValidShareCodeFormat(code)) {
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
