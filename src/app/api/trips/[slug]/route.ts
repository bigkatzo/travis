import { inferTripCurrencies } from "@/lib/fx-currencies";
import { cleanOrigins, tripOrigins } from "@/lib/trips/edit-trip-origins";
import { applyEditTrip, editTripNeedsSearch } from "@/lib/trips/edit-trip";
import { isUnresolvedOriginRaw } from "@/lib/ai/trip-planner";
import { logGate } from "@/lib/ai/query-gate";
import { TRAVEL_CURRENCIES } from "@/lib/fx-currencies";
import { groupContext, stripGroupProfile, type TripGroupProfile } from "@/lib/ai/trip-group";
import { connection } from "next/server";
import { type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { planFromChat } from "@/lib/ai/plan-from-chat";
import { runSearchOrchestrator } from "@/lib/ai/search-orchestrator";
import {
  TripDraftIncompleteError,
  TripQueryPlanSchema,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import { MADRID_SHARE_CODE, codesMatch } from "@/lib/share-code";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import type { TripPlanSnapshot } from "@/lib/trips/explore-persist";
import {
  findActorMembership,
  resolveTripActor,
} from "@/lib/trips/membership";
import {
  archiveTripAsCaptain,
  buildReplanMessage,
  isCaptainMember,
  sanitizeAnonymousTripPayload,
  updateTripAsCaptain,
} from "@/lib/trips/mutate";
import { loadTripExploreBySlug } from "@/lib/trips/persist";
import { redactCrewPayload } from "@/lib/trips/crew";
import type { GuestRosterEntry } from "@/lib/ai/traveler-mix";
import { tripDateView } from "@/lib/trips/trip-dates";
import { resolveTripBySlugOrId } from "@/lib/trips/access";

const HEADERS = { "Cache-Control": "no-store" };

type PatchBody = {
  title?: string;
  destination?: string | null;
  origin?: string | null;
  origins?: unknown;
  startDate?: string | null;
  endDate?: string | null;
  travelers?: number;
  currency?: string;
  metadata?: Record<string, unknown>;
  vibe?: string | null;
  notes?: string | null;
  guestRoster?: unknown;
  travelerMix?: unknown;
  status?: "draft" | "planning" | "booking" | "active" | "archived";
  /** Re-run plan-from-chat with existingPlan to refresh flights/stays. */
  replan?: boolean;
  /** Client-supplied snapshot after an authenticated plan-from-chat (no replan). */
  plan?: TripPlanSnapshot["plan"];
  recommendations?: TripPlanSnapshot["recommendations"];
  dateMatrix?: TripPlanSnapshot["dateMatrix"];
  advocacyHighlights?: TripPlanSnapshot["advocacyHighlights"];
};

function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json(
    { ok: false, error, ...extra },
    { status, headers: HEADERS },
  );
}

/**
 * GET /api/trips/[slug]
 * Resolve a trip by slug / share code and return metadata, members, and
 * explore_items (plus live Explore UI payloads for ranked buckets).
 *
 * Anonymous viewers get guestOwnerId and member userIds stripped.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();

  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) {
    return NextResponse.json(
      { ok: false, error: "Missing trip slug" },
      { status: 400, headers: HEADERS },
    );
  }

  // Madrid demo stays on static plan data.js; do not 404 or invent a DB row.
  if (codesMatch(slug, MADRID_SHARE_CODE)) {
    return NextResponse.json(
      {
        ok: true,
        demo: true,
        slug: MADRID_SHARE_CODE,
        message: "Canonical Madrid demo uses static Explore data",
      },
      { status: 200, headers: HEADERS },
    );
  }

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: "Database is not configured",
      },
      { status: 503, headers: HEADERS },
    );
  }

  try {
    const db = requireDb();
    const payload = await loadTripExploreBySlug(db, slug);
    if (!payload) {
      return NextResponse.json(
        { ok: false, error: "Trip not found" },
        { status: 404, headers: HEADERS },
      );
    }

    const { actor, rawGuest } = await resolveTripActor(request);
    const membership = await findActorMembership(
      db,
      payload.trip.id,
      actor,
      rawGuest,
    );

    const visible = membership
      ? payload
      : sanitizeAnonymousTripPayload(payload);
    // Chat history is only served to members through /chat.
    const { travisChat: _chat, travisChats: _chats, ...publicMeta } = (visible.trip.metadata || {}) as Record<string, unknown>;
    void _chat;
    void _chats;
    if (publicMeta.intakeProfile && typeof publicMeta.intakeProfile === "object") {
      const { sharedLinks: _links, webResearch: _web, ...intake } = publicMeta.intakeProfile as Record<string, unknown>;
      void _links;
      void _web;
      publicMeta.intakeProfile = intake;
    }
    // Group details and surprises stay on the server and in the Captain's chat.
    const full = (payload.trip.metadata || {}) as Record<string, unknown>;
    const stripped = stripGroupProfile({ ...visible, trip: { ...visible.trip, metadata: publicMeta } });
    const body = full.crewProfiles
      ? redactCrewPayload(
          stripped,
          Array.isArray(full.guestRoster) ? full.guestRoster as GuestRosterEntry[] : [],
          isCaptainMember(membership),
        )
      : stripped;
    const dateView = await tripDateView(db, { ...payload, trip: { ...payload.trip, metadata: full } }, membership?.id);
    if (!membership) dateView.proposals = dateView.proposals.map((p) => ({ ...p, proposedBy: null, myVote: null }));

    return NextResponse.json(
      {
        ok: true,
        configured: true,
        demo: false,
        ...body,
        dateView,
        viewer: membership
          ? {
              memberId: membership.id,
              displayName: membership.displayName,
              role: membership.role,
            }
          : null,
      },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
    console.error("[travis/trips/get]", error);
    return NextResponse.json(
      { ok: false, error: "Failed to load trip" },
      { status: 500, headers: HEADERS },
    );
  }
}

/**
 * PATCH /api/trips/[slug]
 * Captain-only update. Optionally re-runs plan-from-chat with existingPlan.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();

  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return fail(400, "Missing trip slug");

  if (!isDatabaseConfigured()) {
    return fail(503, "Database is not configured", { configured: false });
  }

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return fail(400, "Invalid JSON body");
  }

  try {
    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, slug);
    if (!trip) return fail(404, "Trip not found");

    const { actor, rawGuest } = await resolveTripActor(request);
    const membership = await findActorMembership(db, trip.id, actor, rawGuest);
    if (!isCaptainMember(membership)) {
      return fail(403, "Only the Captain can edit this trip");
    }

    const requestedStart = body.plan?.dates?.anchorDepart ?? body.startDate;
    const requestedEnd = body.plan?.dates?.anchorReturn ?? body.endDate;
    if (
      (requestedStart && requestedStart !== trip.startDate) ||
      (requestedEnd && requestedEnd !== trip.endDate)
    ) {
      const { tripDatesLocked } = await import("@/lib/trips/trip-dates");
      if (await tripDatesLocked(db, trip)) {
        return fail(409, "Flights are booked. Only the captain can unlock these dates.");
      }
    }

    let editedOrigins: string[] | undefined;
    if (body.origins !== undefined) {
      if (
        !Array.isArray(body.origins) ||
        body.origins.length > 8 ||
        body.origins.some((o) => typeof o !== "string" || !o.trim() || o.trim().length > 160)
      ) {
        return fail(400, "Choose valid departure cities.");
      }
      editedOrigins = cleanOrigins(body.origins);
      const previousOrigins = tripOrigins((trip.metadata || {}) as Record<string, unknown>);
      if (!editedOrigins.length) {
        if (previousOrigins.length) return fail(400, "Add at least one departure city.");
      } else {
        body.origin = editedOrigins[0];
      }
      const start = body.startDate ?? trip.startDate;
      const end = body.endDate ?? trip.endDate;
      const validDate = (d: string) =>
        /^\d{4}-\d{2}-\d{2}$/.test(d) &&
        !Number.isNaN(Date.parse(d)) &&
        new Date(d).toISOString().slice(0, 10) === d;
      if ((start || end) && (!start || !end || !validDate(start) || !validDate(end) || end <= start)) {
        return fail(400, "Choose an end date after the start date.");
      }
      if (
        body.travelers !== undefined &&
        (!Number.isInteger(body.travelers) || body.travelers < 1 || body.travelers > 30)
      ) {
        return fail(400, "Choose between 1 and 30 guests.");
      }
      if (
        body.currency !== undefined &&
        body.currency !== trip.currency &&
        !(TRAVEL_CURRENCIES as readonly string[]).includes(body.currency)
      ) {
        return fail(400, "Choose a supported currency.");
      }
    }

    let planSnapshot: TripPlanSnapshot | undefined;
    if (body.plan && body.recommendations) {
      const inferred = inferTripCurrencies({
        originCountryCode: body.plan.origin?.countryCode,
        origin: body.plan.origin?.raw || body.plan.origin?.label,
        destinationCountryCode: body.plan.destination?.countryCode,
        destination: body.plan.destination?.raw || body.plan.destination?.label || body.destination,
      });
      body.metadata = {
        ...(body.metadata && typeof body.metadata === "object" ? body.metadata : {}),
        currencies: inferred,
        ...(body.plan.origin?.countryCode ? { originCountryCode: body.plan.origin.countryCode } : {}),
      };
      planSnapshot = {
        plan: body.plan,
        recommendations: body.recommendations,
        dateMatrix: body.dateMatrix || [],
        advocacyHighlights: body.advocacyHighlights || [],
      };
    } else if (body.replan) {
      // Replan runs provider search: Captain must be a signed-in user.
      if (!actor || actor.kind !== "user") {
        return fail(401, "Sign in to refresh live inventory", {
          code: "auth_required",
          requiresAuth: true,
        });
      }
      const meta = (trip.metadata || {}) as Record<string, unknown>;
      let existingPlan: TripQueryPlan | null = null;
      if (meta.plan && typeof meta.plan === "object") {
        const parsed = TripQueryPlanSchema.safeParse(meta.plan);
        if (parsed.success) existingPlan = parsed.data;
      }

      const editInput = editedOrigins ? { ...body, origins: editedOrigins } : null;
      const needsSearch = editInput && existingPlan
        ? editTripNeedsSearch(trip, meta, existingPlan, editInput)
        : true;
      if (editInput && existingPlan) {
        logGate("edit trip " + trip.id, needsSearch ? "fired" : "unchanged");
      }

      const message = buildReplanMessage({
        existingPlan,
        origin: body.origin,
        destination: body.destination ?? trip.destination,
        startDate: body.startDate ?? trip.startDate,
        endDate: body.endDate ?? trip.endDate,
        travelers: body.travelers,
        currency: body.currency ?? trip.currency,
        notes: body.notes,
      });

      if (needsSearch) {
        const limited = await enforceIpRateLimit(request, RATE_LIMITS.planFromChat);
        if (limited) return limited;

        try {
          const savedGroup = groupContext({
            groupProfile: (meta.intakeProfile as { groupProfile?: TripGroupProfile } | undefined)?.groupProfile,
          });
          let plan: TripQueryPlan;
          if (editInput && existingPlan) {
            plan = applyEditTrip(trip, meta, existingPlan, editInput);
          } else {
            const planned = await planFromChat({
              message,
              existingPlan: existingPlan ?? undefined,
              tripId: trip.id,
              currency: body.currency ?? trip.currency,
              ...(savedGroup ? { groupProfile: savedGroup } : {}),
            });
            plan = planned.plan;
            const priorFlights = (meta.plan || {}) as { flightType?: string; flightLegs?: unknown; cityStops?: unknown };
            if (priorFlights.flightType) {
              Object.assign(plan, { flightType: priorFlights.flightType, flightLegs: priorFlights.flightLegs, cityStops: priorFlights.cityStops });
            }
            if (editedOrigins?.length) {
              plan.origins = [...editedOrigins];
              if (!isUnresolvedOriginRaw(editedOrigins[0]!) && plan.origin.raw !== editedOrigins[0]) {
                plan.origin = { raw: editedOrigins[0]!, label: editedOrigins[0]!, countryCode: null, duffel: null, nuitee: null, confidence: 0, alternatives: [] };
              }
            }
            }
          // Captain replan is post-login; enable curation browse.
          const briefDates = (meta.tripBrief as { profile?: { dates?: { label?: string; flexibility?: string } } } | undefined)?.profile?.dates;
          const result = await runSearchOrchestrator(plan, {
            ...(savedGroup ? { groupProfile: savedGroup } : {}),
            hideTestInventory: process.env.NODE_ENV === "production",
            enableCurationBrowse: true,
            flightDatesStrict: briefDates?.flexibility === "strict",
            flightDateText: briefDates?.label || "",
            ...(editedOrigins ? {
              origins: editedOrigins,
              dateExplicit: editInput && (
                (body.startDate && body.startDate !== trip.startDate) ||
                (body.endDate && body.endDate !== trip.endDate)
              ) ? true : undefined,
            } : {}),
          });
          if (editedOrigins?.length) {
            result.plan = { ...result.plan, origins: [...editedOrigins] };
          }
          planSnapshot = {
            plan: result.plan,
            recommendations: result.recommendations,
            dateMatrix: result.dateMatrix,
            advocacyHighlights: result.advocacyHighlights,
          };
        } catch (error) {
          if (error instanceof TripDraftIncompleteError) {
            return fail(422, error.message, {
              code: error.code,
              missingFields: error.missingFields,
            });
          }
          throw error;
        }
      }
    }

    const updated = await updateTripAsCaptain(db, trip.id, membership!, {
      title: body.title,
      destination: body.destination,
      origin: body.origin,
      ...(editedOrigins?.length ? {
        origins: editedOrigins,
        editedDates:
          body.startDate && body.endDate &&
          (body.startDate !== trip.startDate || body.endDate !== trip.endDate)
            ? { start: body.startDate, end: body.endDate }
            : null,
      } : {}),
      startDate: body.startDate,
      endDate: body.endDate,
      travelers: body.travelers,
      currency: body.currency,
      vibe: body.vibe,
      notes: body.notes,
      guestRoster: body.guestRoster,
      travelerMix: body.travelerMix,
      status: body.status,
      planSnapshot,
    });

    return NextResponse.json(
      {
        ok: true,
        trip: {
          id: updated.id,
          slug: updated.slug,
          title: updated.title,
          destination: updated.destination,
          startDate: updated.startDate,
          endDate: updated.endDate,
          currency: updated.currency,
          status: updated.status,
        },
        replanned: Boolean(planSnapshot),
      },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
    console.error("[travis/trips/patch]", error);
    return fail(
      500,
      error instanceof Error ? error.message : "Failed to update trip",
    );
  }
}

/**
 * DELETE /api/trips/[slug]
 * Captain-only soft delete (status = archived).
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();

  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return fail(400, "Missing trip slug");

  if (!isDatabaseConfigured()) {
    return fail(503, "Database is not configured", { configured: false });
  }

  try {
    const db = requireDb();
    const trip = await resolveTripBySlugOrId(db, slug);
    if (!trip) return fail(404, "Trip not found");

    const { actor, rawGuest } = await resolveTripActor(request);
    const membership = await findActorMembership(db, trip.id, actor, rawGuest);
    if (!isCaptainMember(membership)) {
      return fail(403, "Only the Captain can delete this trip");
    }

    const archived = await archiveTripAsCaptain(db, trip.id);
    return NextResponse.json(
      {
        ok: true,
        deleted: true,
        trip: archived
          ? { id: archived.id, slug: archived.slug, status: archived.status }
          : { id: trip.id, slug: trip.slug, status: "archived" },
      },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
    console.error("[travis/trips/delete]", error);
    return fail(500, "Failed to delete trip");
  }
}
