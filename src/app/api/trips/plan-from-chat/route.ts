import { originHintFromHeaders, originHintFromTimezone } from "@/lib/geo/request-origin-hint";
import { connection } from "next/server";
import { NextResponse } from "next/server";
import { AiGatewayAuthError, type IntelligenceTier } from "@/lib/ai/gateway";
import { planFromChat } from "@/lib/ai/plan-from-chat";
import { runSearchOrchestrator } from "@/lib/ai/search-orchestrator";
import { alternativeDatePairs, datesAreStrict, flightItemsForPair, planOf } from "@/lib/ai/trip-chat-search";
import type { TripProfile } from "@/lib/ai/trip-profile";
import {
  TripDraftIncompleteError,
  TripQueryPlanSchema,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";
import type { NextRequest } from "next/server";
import { GUEST_CREATE_ENABLED } from "@/lib/create-trip/guest-create";
import { verifyGuestIdentity } from "@/lib/guest-session";
import { readGuestCookie } from "@/lib/trips/membership";

const HEADERS = { "Cache-Control": "no-store" };

type Body = {
  message?: string;
  flightType?: string;
  flightLegs?: Array<{ origin?: string; destination?: string; date?: string }>;
  cityStops?: Array<{ city?: string; nights?: number; area?: string }>;
  existingPlan?: TripQueryPlan;
  tripId?: string;
  currency?: string;
  clientTimeZone?: string;
  hideTestInventory?: boolean;
  /** Optional explicit intelligence tier. Defaults to structured, auto-escalates to deep. */
  tier?: IntelligenceTier;
};

/**
 * POST /api/trips/plan-from-chat
 * Parse or patch a TripQueryPlan, fan out provider search, return ranked results.
 * Signed-in only: blocks anonymous provider spend for uncommitted users.
 * Curation browse runs here (post-login); pre-login intake never calls this.
 */
export async function POST(req: Request) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.planFromChat);
  if (limited) return limited;

  if (!isAuthConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Auth is not configured", code: "auth_required", requiresAuth: true },
      { status: 503, headers: HEADERS },
    );
  }
  const session = await getAuth().api.getSession({ headers: req.headers });
  const guest = !session?.user?.id && GUEST_CREATE_ENABLED
    ? verifyGuestIdentity(readGuestCookie(req as NextRequest))
    : null;
  if (guest) {
    const guestLimited = await enforceIpRateLimit(req, {
      name: "api:guest-plan-from-chat",
      limit: 10,
      windowMs: 60 * 60_000,
    });
    if (guestLimited) return guestLimited;
  }
  if (!session?.user?.id && !guest) {
    return NextResponse.json(
      {
        ok: false,
        error: "Sign in to search and create your trip",
        code: "auth_required",
        requiresAuth: true,
      },
      { status: 401, headers: HEADERS },
    );
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400, headers: HEADERS },
    );
  }

  const message = body.message?.trim();
  if (!message) {
    return NextResponse.json(
      { ok: false, error: "message is required" },
      { status: 400, headers: HEADERS },
    );
  }

  if (body.tier && !["fast", "structured", "deep"].includes(body.tier)) {
    return NextResponse.json(
      { ok: false, error: 'tier must be "fast" | "structured" | "deep"' },
      { status: 400, headers: HEADERS },
    );
  }

  try {
    if (body.existingPlan) {
      TripQueryPlanSchema.parse(body.existingPlan);
    }

    const { plan, meta } = await planFromChat({
      message,
      existingPlan: body.existingPlan,
      tripId: body.tripId,
      currency: body.currency,
      tier: body.tier,
    });

    // If origin is missing or "Flexible", fall back to request geo / browser timezone so live flights still fetch.
    const rawOrigin = String(plan.origin?.raw || "").trim();
    if (!rawOrigin || /^flexible/i.test(rawOrigin)) {
      const hint =
        originHintFromHeaders(req.headers) ||
        originHintFromTimezone(body.clientTimeZone);
      if (hint?.city) {
        plan.origin = {
          ...plan.origin,
          raw: hint.city,
          label: hint.city,
          ...(hint.countryCode ? { countryCode: hint.countryCode } : {}),
        };
      }
    }

    // Respect explicit strict duration cap (e.g. "up to 9 days" / "Strict maximum 9 days").
    const strictMaxDaysMatch = message.match(
      /\b(?:strict(?:\s+max(?:imum)?)?|up to|max(?:imum)?|at most|no more than)\s*(\d{1,2})\s*days?\b/i,
    );
    if (strictMaxDaysMatch && plan.dates?.anchorDepart && plan.dates?.anchorReturn) {
      const maxDays = Number(strictMaxDaysMatch[1]);
      const maxNights = Math.max(1, maxDays - 1);
      const depMs = Date.parse(plan.dates.anchorDepart + "T00:00:00Z");
      const retMs = Date.parse(plan.dates.anchorReturn + "T00:00:00Z");
      const curNights = Math.round((retMs - depMs) / 86_400_000);
      if (Number.isFinite(curNights) && curNights > maxNights) {
        plan.dates.anchorReturn = new Date(depMs + maxNights * 86_400_000)
          .toISOString()
          .slice(0, 10);
      }
      plan.dates.allowShorterOrLongerStay = false;
      if (Array.isArray(plan.dates.matrix)) {
        plan.dates.matrix = plan.dates.matrix.map((pair) => {
          if (pair.nights <= maxNights) return pair;
          const pDep = Date.parse(pair.depart + "T00:00:00Z");
          return {
            ...pair,
            return: new Date(pDep + maxNights * 86_400_000).toISOString().slice(0, 10),
            nights: maxNights,
          };
        });
      }
    }

    // Flight shape from intake (one-way, multi-city, open-jaw).
    if (body.flightType && ["one_way", "multi_city", "open_jaw"].includes(body.flightType)) {
      const flightPlan = plan as typeof plan & {
        flightType?: string;
        flightLegs?: Array<{ origin?: string; destination?: string; date?: string }>;
      };
      flightPlan.flightType = body.flightType;
      if (Array.isArray(body.cityStops)) {
        Object.assign(plan, {
          cityStops: body.cityStops
            .filter((c) => c && typeof c.city === "string")
            .slice(0, 5)
            .map((c) => ({ city: String(c.city).slice(0, 80), ...(typeof c.nights === "number" && c.nights >= 1 ? { nights: Math.round(c.nights) } : {}), ...(typeof c.area === "string" && c.area.trim() ? { area: c.area.trim().slice(0, 80) } : {}) })),
        });
      }
      if (Array.isArray(body.flightLegs)) {
        flightPlan.flightLegs = body.flightLegs
          .filter((l) => l && typeof l.origin === "string" && typeof l.destination === "string")
          .slice(0, 6)
          .map((l) => ({
            origin: String(l.origin).slice(0, 80),
            destination: String(l.destination).slice(0, 80),
            ...(typeof l.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? { date: l.date } : {}),
          }));
      }
    }

    // Auth already required above; browse is safe to enable.
    const result = await runSearchOrchestrator(plan, {
      hideTestInventory:
        body.hideTestInventory ?? process.env.NODE_ENV === "production",
      enableCurationBrowse: true,
    });

    // Flexible dates: add flights for a couple of other date pairs of the same length.
    try {
      const parsedPlan = planOf({ plan: result.plan });
      const strict = datesAreStrict({ dates: { flexibility: /\b(exact|strict|fixed|locked) dates\b/i.test(message) ? "strict" : undefined } } as TripProfile, message);
      if (parsedPlan && !strict && parsedPlan.dates.anchorDepart && parsedPlan.dates.anchorReturn) {
        const anchor = { depart: parsedPlan.dates.anchorDepart, ret: parsedPlan.dates.anchorReturn };
        const pinned = (parsedPlan.activities?.lockedAnchors || []).map((a) => String(a.date || "")).filter(Boolean);
        const pairs = alternativeDatePairs(anchor, [`${anchor.depart}/${anchor.ret}`], 2, false, pinned);
        const profileLike = { origin: parsedPlan.origin.raw, destination: parsedPlan.destination.raw } as TripProfile;
        const found = await Promise.all(pairs.map((pair) => flightItemsForPair(parsedPlan, profileLike, pair, `alt-${pair.depart}`)));
        result.recommendations.dateOptionFlights = found.map((f, i) => ({ depart: pairs[i]!.depart, ret: pairs[i]!.ret, items: f.items }));
      }
    } catch (err) {
      console.error("[travis/plan-from-chat/date-options]", err);
    }

    const browseCost = result.browse?.costMicrocents ?? 0;
    const totalCost = (meta.costMicrocents ?? 0) + browseCost;

    return NextResponse.json(
      {
        ok: true,
        plan: result.plan,
        recommendations: result.recommendations,
        dateMatrix: result.dateMatrix,
        advocacyHighlights: result.advocacyHighlights,
        providerStatus: result.providerStatus,
        flightHubNote: result.recommendations.flightHubNote,
        browse: result.browse,
        meta: {
          usedLlm: meta.usedLlm,
          tier: meta.tier,
          model: meta.model,
          latencyMs: meta.latencyMs,
          usage: meta.usage,
          attempts: meta.attempts,
          aiGatewayConfigured: meta.aiGatewayConfigured,
          fallbackReason: meta.fallbackReason,
          costMicrocents: totalCost,
          browseCostMicrocents: browseCost,
        },
      },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
    if (error instanceof TripDraftIncompleteError) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          code: error.code,
          missingFields: error.missingFields,
        },
        { status: 422, headers: HEADERS },
      );
    }
    if (error instanceof AiGatewayAuthError) {
      return NextResponse.json(
        { ok: false, error: error.message, code: "ai_gateway_unconfigured" },
        { status: 503, headers: HEADERS },
      );
    }
    const messageText =
      error instanceof Error ? error.message : "plan-from-chat failed";
    console.error("[travis/plan-from-chat]", error);
    return NextResponse.json(
      { ok: false, error: messageText },
      { status: 500, headers: HEADERS },
    );
  }
}
