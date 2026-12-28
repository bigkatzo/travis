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
import { classifyShareCode } from "@/lib/trips/resolve-share";
import { loadResolvedTripView } from "@/lib/trips/resolve-share-page";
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
  const decision = classifyShareCode(code);
  if (decision.kind === "postgres_lookup" && decision.code) {
    const trip = await loadResolvedTripView(decision.code);
    if (!trip) return { title: "Trip not found", robots: NOINDEX_ROBOTS };
    return {
      title: trip.title,
      description: trip.destination || "Plan together on Travis",
      robots: NOINDEX_ROBOTS,
    };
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
  const { code: raw, section } = await params;
  if (!TRIP_SECTIONS.has(section) || !isValidShareCodeFormat(raw)) {
    notFound();
  }

  const decision = classifyShareCode(raw);
  if (decision.kind === "invalid" || !decision.code) notFound();

  if (decision.kind === "madrid_demo") {
    return <JoinByCodePage code={decision.code} initialTab={section} />;
  }

  const trip = await loadResolvedTripView(decision.code);
  if (!trip) notFound();

  return (
    <JoinByCodePage
      code={decision.code}
      initialTab={section}
      initialTrip={trip}
      initialViewer={trip.viewer}
    />
  );
}

/**
 * Soft-nav / bot fallback for `/t/<code>/<section>`.
 * Madrid hard-nav still rewrites to the plan shell in proxy.ts.
 * Other codes resolve against Postgres (or 404).
 */
export default function TripSectionPage({ params }: Props) {
  return (
    <Suspense fallback={<Fallback />}>
      <SectionGate params={params} />
    </Suspense>
  );
}
