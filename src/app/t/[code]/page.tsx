import { Suspense } from "react";
import type { Metadata } from "next";
import { TravisBrandSplash } from "@/components/app/AppSplash";
import { NOINDEX_ROBOTS, SITE_URL } from "@/lib/seo";
import {
  invitePosterDescription,
  invitePosterTitle,
  resolveTripInvitePoster,
} from "@/lib/trip-invite-og";
import JoinByCodePage from "./join-client";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const poster = resolveTripInvitePoster(code);
  const normalized = poster.code || "trip";
  const title = invitePosterTitle(poster);
  const description = invitePosterDescription(poster);
  const ogImageUrl = `${SITE_URL}/t/${normalized}/opengraph-image`;

  return {
    title,
    description,
    robots: NOINDEX_ROBOTS,
    openGraph: {
      title,
      description,
      url: poster.shareUrl,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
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
  return <JoinByCodePage code={code} />;
}

export default function TripShareCodePage({ params }: Props) {
  return (
    <Suspense fallback={<Fallback />}>
      <JoinByCodeGate params={params} />
    </Suspense>
  );
}
