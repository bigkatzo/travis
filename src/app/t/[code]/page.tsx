import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { loadLiveTripPoster } from "@/lib/media/trip-poster";
import { NOINDEX_ROBOTS } from "@/lib/seo";
import { isValidShareCodeFormat, MADRID_SHARE_CODE } from "@/lib/share-code";
import {
  invitePosterDescription,
  invitePosterImageUrl,
  invitePosterTitle,
  inviteTabTitle,
  resolveTripInvitePoster,
  type TripInvitePoster,
} from "@/lib/trip-invite-og";
import { isDatabaseConfigured } from "@/db";
import { TripNotFoundScreen } from "@/components/brand/TripNotFoundScreen";
import { isMadridDemoCode } from "@/lib/trips/resolve-share";
import { loadResolvedTripView, loadShareLink } from "@/lib/trips/resolve-share-page";
import JoinByCodePage from "./join-client";
import { LiveTrip } from "./live-trip";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  let poster: TripInvitePoster;
  if (isDatabaseConfigured() && !isMadridDemoCode(code)) {
    const link = await loadShareLink(code);
    if (link.kind !== "trip") return { title: "Trip not found", robots: NOINDEX_ROBOTS };
    poster = await loadLiveTripPoster(link.trip);
  } else {
    if (!isValidShareCodeFormat(code) && !isMadridDemoCode(code)) {
      return { title: "Not found", robots: NOINDEX_ROBOTS };
    }
    poster = resolveTripInvitePoster(isValidShareCodeFormat(code) ? code : MADRID_SHARE_CODE);
  }
  const tabTitle = inviteTabTitle(poster);
  const ogTitle = invitePosterTitle(poster);
  const description = invitePosterDescription(poster);
  const ogImageUrl = invitePosterImageUrl(poster);

  return {
    // Becomes `<Trip> · Travis` via the root title template.
    title: tabTitle,
    description,
    robots: NOINDEX_ROBOTS,
    openGraph: {
      title: ogTitle,
      description,
      url: poster.shareUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: ogTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description,
      images: [ogImageUrl],
    },
  };
}

function Fallback() {
  return <TravisBrandSplash className="min-h-dvh w-full" />;
}

async function JoinByCodeGate({ params }: Props) {
  const { code } = await params;
  if (isMadridDemoCode(code)) {
    return <JoinByCodePage code={isValidShareCodeFormat(code) ? code : MADRID_SHARE_CODE} />;
  }
  if (isDatabaseConfigured()) {
    const link = await loadShareLink(code);
    if (link.kind !== "trip") return <TripNotFoundScreen />;
    return <LiveTrip trip={await loadResolvedTripView(link.trip)} />;
  }
  if (!isValidShareCodeFormat(code)) notFound();
  return <JoinByCodePage code={code} />;
}

export default function TripShareCodePage({ params }: Props) {
  return (
    <Suspense fallback={<Fallback />}>
      <JoinByCodeGate params={params} />
    </Suspense>
  );
}
