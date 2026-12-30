import { connection, type NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { isUuid, resolveTripBySlugOrId } from "@/lib/trips/access";
import { findActorMembership, resolveTripActor } from "@/lib/trips/membership";
import {
  DateActionError,
  addCustomTripDate,
  applyDateConsensus,
  proposeTripDate,
  setTripDateAnchor,
  unlockTripDates,
} from "@/lib/trips/trip-dates";
import { isIsoDate } from "@/lib/brain/dates";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";

export const maxDuration = 180;

const iso = z.string().refine((v) => isIsoDate(v) && !Number.isNaN(Date.parse(v)) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("custom"), depart: iso }),
  z.object({ action: z.literal("set"), depart: iso, return: iso, custom: z.boolean().optional(), undoToken: z.string().uuid().optional() }),
  z.object({ action: z.literal("propose"), depart: iso, return: iso }),
  z.object({ action: z.literal("vote"), proposalId: z.string(), value: z.enum(["yes", "maybe", "no"]) }),
  z.object({ action: z.literal("unlock") }),
]);

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest, context: { params: Promise<{ slug: string }> }) {
  await connection();
  if (!isDatabaseConfigured()) return json({ ok: false, error: "Database is not configured" }, 503);
  try {
    const { slug } = await context.params;
    const db = requireDb();
    if (codesMatch((slug || "").trim(), MADRID_SHARE_CODE)) {
      return json({ ok: false, error: "The Madrid wedding dates are fixed." }, 409);
    }
    const trip = await resolveTripBySlugOrId(db, (slug || "").trim());
    if (!trip) return json({ ok: false, error: "Trip not found" }, 404);
    const { actor, rawGuest } = await resolveTripActor(request);
    const member = await findActorMembership(db, trip.id, actor, rawGuest);
    if (!member) return json({ ok: false, error: "Join this trip to change dates" }, 403);
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ ok: false, error: "Invalid date request" }, 400);
    const body = parsed.data;
    const who = { id: member.id, displayName: member.displayName || "Traveler", role: member.role };

    switch (body.action) {
      case "custom":
        return json({ ok: true, ...(await addCustomTripDate(db, trip, who, body.depart)) });
      case "set":
        return json({ ok: true, ...(await setTripDateAnchor(db, trip, who, body.depart, body.return, false, { custom: body.custom, undoToken: body.undoToken })) });
      case "propose": {
        const result = await proposeTripDate(db, trip, who, body.depart, body.return);
        const applied = await applyDateConsensus(db, trip.id, result.proposalId);
        return json({ ok: true, ...result, applied });
      }
      case "vote": {
        const meta = (trip.metadata || {}) as Record<string, any>;
        const proposal = (meta.dateProposals || {})[body.proposalId];
        if (!isUuid(body.proposalId) || !proposal || proposal.status !== "open") {
          return json({ ok: false, error: "Date proposal not found" }, 404);
        }
        const [item] = await db.select({ id: schema.exploreItems.id }).from(schema.exploreItems)
          .where(and(eq(schema.exploreItems.tripId, trip.id), eq(schema.exploreItems.id, body.proposalId))).limit(1);
        if (!item) return json({ ok: false, error: "Date proposal not found" }, 404);
        await db.insert(schema.votes)
          .values({ tripId: trip.id, exploreItemId: item.id, memberId: member.id, value: body.value })
          .onConflictDoUpdate({
            target: [schema.votes.exploreItemId, schema.votes.memberId],
            set: { value: body.value, updatedAt: new Date() },
          });
        const applied = await applyDateConsensus(db, trip.id, body.proposalId);
        return json({ ok: true, applied });
      }
      case "unlock":
        return json({ ok: true, ...(await unlockTripDates(db, trip, who)) });
    }
  } catch (error) {
    if (error instanceof DateActionError) return json({ ok: false, error: error.message }, error.status);
    console.error("[travis/trips/dates]", error);
    return json({ ok: false, error: "Could not update dates" }, 500);
  }
}
