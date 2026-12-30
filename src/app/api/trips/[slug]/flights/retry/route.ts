import { connection, type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isDatabaseConfigured, requireDb } from "@/db";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import { findActorMembership, resolveTripActor } from "@/lib/trips/membership";
import { isCaptainMember } from "@/lib/trips/mutate";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import { originHintFromHeaders, originHintFromTimezone } from "@/lib/geo/request-origin-hint";
import { FlightRecoveryError, recoverTripFlights } from "@/lib/trips/flight-recovery";

export const maxDuration = 180;

const Body = z.object({
  automatic: z.boolean().optional(),
  origin: z.string().trim().min(1).max(160).optional(),
  clientTimeZone: z.string().max(100).optional(),
});

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  if (!isDatabaseConfigured()) return json({ ok: false, error: "Database is not configured" }, 503);
  try {
    const slug = ((await context.params).slug || "").trim();
    if (codesMatch(slug, MADRID_SHARE_CODE)) return json({ ok: false, error: "Flights can't be refreshed for this demo." }, 409);
    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, slug);
    if (!trip) return json({ ok: false, error: "Trip not found" }, 404);
    const { actor, rawGuest } = await resolveTripActor(request);
    const member = await findActorMembership(db, trip.id, actor, rawGuest);
    if (!member || !isCaptainMember(member)) return json({ ok: false, error: "Only the Captain can refresh flights." }, 403);
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Invalid flight search request." }, 400);
    const limited = await enforceIpRateLimit(request, RATE_LIMITS.planFromChat);
    if (limited) return limited;
    const result = await recoverTripFlights(db, trip.id, member.id, {
      automatic: parsed.data.automatic,
      origin: parsed.data.origin,
      hint: originHintFromHeaders(request.headers) || originHintFromTimezone(parsed.data.clientTimeZone),
    });
    return json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof FlightRecoveryError) return json({ ok: false, error: error.message }, error.status);
    console.error("[travis/trips/flights/retry]", error instanceof Error ? error.message : "unknown");
    return json({ ok: false, error: "Couldn't load flights. Try again." }, 500);
  }
}
