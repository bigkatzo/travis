/**
 * Live Madrid browse + stay match proof.
 * Requires AI_GATEWAY_API_KEY, GOOGLE_MAPS_API_KEY, NUITEE_SANDBOX_API_KEY (or NUITEE_API_KEY).
 *
 * Usage: npx tsx scripts/verify-browse-madrid.ts
 */

import { browseCurationForTrip, curatedStayCitations } from "../src/lib/browse";
import {
  matchCuratedStayHotelIds,
  resolveBrowsedPlaces,
} from "../src/lib/ai/search-orchestrator";
import { isAiGatewayConfigured } from "../src/lib/ai/gateway";
import { isGoogleMapsConfigured } from "../src/lib/providers/maps";
import { isNuiteeConfigured } from "../src/lib/providers/nuitee";

function dollars(microcents: number): string {
  return `$${(microcents / 1_000_000 / 100).toFixed(6)}`;
}

async function main() {
  const started = Date.now();
  console.log(
    JSON.stringify(
      {
        gateway: isAiGatewayConfigured(),
        places: isGoogleMapsConfigured(),
        nuitee: isNuiteeConfigured(),
      },
      null,
      2,
    ),
  );

  const browse = await browseCurationForTrip({
    destination: "Madrid, Spain",
    country: "ES",
    archetype: "friends_weekend",
    profile: {
      spendingStyle: "smart_saver",
      occasion: "friends weekend",
      rooming: "shared rooms",
      vibe: ["food", "nightlife"],
      interests: ["tapas", "museums"],
    },
    bypassCache: true,
  });

  const stays = curatedStayCitations(browse.places);
  const matches = await matchCuratedStayHotelIds({
    stayNames: stays.map((s) => s.name),
    stayCitations: stays,
    cityName: "Madrid",
    countryCode: "ES",
  });

  const resolved = await resolveBrowsedPlaces({
    places: browse.places,
    destination: "Madrid, Spain",
    country: "ES",
    profile: {
      spendingStyle: "smart_saver",
      interests: ["tapas", "museums"],
    },
  });

  const report = {
    totalLatencyMs: Date.now() - started,
    browseLatencyMs: browse.latencyMs,
    costMicrocents: browse.costMicrocents,
    costUsd: dollars(browse.costMicrocents),
    notes: browse.notes,
    urlsRead: browse.attempts.flatMap((a) =>
      a.pages.filter((p) => p.status === "ok").map((p) => p.finalUrl || p.url),
    ),
    urlsBlocked: browse.attempts.flatMap((a) =>
      a.pages
        .filter((p) => p.status !== "ok")
        .map((p) => ({ url: p.url, status: p.status, error: p.error })),
    ),
    gatewaySearchNotes: browse.attempts
      .filter((a) => a.note)
      .map((a) => ({ source: a.sourceName, note: a.note })),
    placesExtracted: browse.places.slice(0, 40).map((p) => ({
      name: p.name,
      kind: p.kind,
      consensus: p.consensusScore,
      source: p.citations[0]?.sourceName,
      sourceUrl: p.citations[0]?.sourceUrl,
    })),
    stayNames: stays,
    nuiteeMatches: matches,
    exploreFoodActivities: resolved.slice(0, 20).map((p) => ({
      name: p.name,
      cue: p.editorialCue,
      sourceUrl: p.sourceUrl,
      lat: p.lat,
      lng: p.lng,
      types: p.types,
    })),
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
