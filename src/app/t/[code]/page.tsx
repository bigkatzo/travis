import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS, SITE_URL } from "@/lib/seo";
import { isValidShareCodeFormat } from "@/lib/share-code";
import {
  invitePosterDescription,
  invitePosterTitle,
  inviteTabTitle,
  resolveTripInvitePoster,
} from "@/lib/trip-invite-og";
import JoinByCodePage from "./join-client";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  if (!isValidShareCodeFormat(code)) {
    return { title: "Not found", robots: NOINDEX_ROBOTS };
  }
  const poster = resolveTripInvitePoster(code);
  const normalized = poster.code || "trip";
  const tabTitle = inviteTabTitle(poster);
  const ogTitle = invitePosterTitle(poster);
  const description = invitePosterDescription(poster);
  const ogImageUrl = `${SITE_URL}/t/${normalized}/opengraph-image`;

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
