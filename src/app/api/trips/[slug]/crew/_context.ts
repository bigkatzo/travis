import { type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import { findActorMembership, resolveTripActor } from "@/lib/trips/membership";

export async function loadCrewPhotoContext(request: NextRequest, slug: string) {
  if (!isDatabaseConfigured()) return { error: "unconfigured" as const };
  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, (slug || "").trim());
  if (!trip) return { error: "not_found" as const };
  const { actor, rawGuest } = await resolveTripActor(request);
  const member = await findActorMembership(db, trip.id, actor, rawGuest);
  return { db, trip, member };
}
