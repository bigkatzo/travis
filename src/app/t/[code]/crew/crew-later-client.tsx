"use client";

import { TripCrewMenu } from "@/components/trip-companion/TripSubpageNav";
import { CrewInviteStep } from "@/components/app/CrewInviteStep";

export function CrewLaterClient({ slug, title }: { slug: string; title: string }) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-lg px-4 pb-8 pt-5">
      <TripCrewMenu slug={slug} />
      <CrewInviteStep
        slug={slug}
        tripTitle={title}
        buildState="ready"
        continueLabel="Back to trip"
        onContinue={() => window.location.assign("/t/" + encodeURIComponent(slug))}
      />
    </main>
  );
}
