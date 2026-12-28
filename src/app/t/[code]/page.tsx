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
import { classifyShareCode } from "@/lib/trips/resolve-share";
import { loadResolvedTripView } from "@/lib/trips/resolve-share-page";
import JoinByCodePage from "./join-client";

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const decision = classifyShareCode(code);
  if (decision.kind === "invalid" || !decision.code) {
    return { title: "Not found", robots: NOINDEX_ROBOTS };
  }

  if (decision.kind === "postgres_lookup") {
    const trip = await loadResolvedTripView(decision.code);
    if (!trip) {
      return { title: "Trip not found", robots: NOINDEX_ROBOTS };
    }
    const title = trip.title;
    const description = [trip.destination, "Plan together on Travis"]
      .filter(Boolean)
      .join(". ");
    return {
      title,
      description,
      robots: NOINDEX_ROBOTS,
      openGraph: {
        title: `${title} · Travis`,
        description,
        url: `${SITE_URL}/t/${trip.slug}`,
      },
    };
  }

  const poster = resolveTripInvitePoster(code);
  const normalized = poster.code || "trip";
  const tabTitle = inviteTabTitle(poster);
  const ogTitle = invitePosterTitle(poster);
  const description = invitePosterDescription(poster);
  const ogImageUrl = `${SITE_URL}/t/${normalized}/opengraph-image`;

  return {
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
  const { code: raw } = await params;
  if (!isValidShareCodeFormat(raw)) notFound();

  const decision = classifyShareCode(raw);
  if (decision.kind === "invalid" || !decision.code) notFound();

  if (decision.kind === "madrid_demo") {
    return <JoinByCodePage code={decision.code} />;
  }

  const trip = await loadResolvedTripView(decision.code);
  if (!trip) notFound();

  return (
    <JoinByCodePage
      code={decision.code}
      initialTrip={trip}
      initialViewer={trip.viewer}
    />
  );
}

export default function TripShareCodePage({ params }: Props) {
  return (
    <Suspense fallback={<Fallback />}>
      <JoinByCodeGate params={params} />
    </Suspense>
  );
}
