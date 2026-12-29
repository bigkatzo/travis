import { connection } from "next/server";
import { NextResponse } from "next/server";
import { AiGatewayAuthError, type IntelligenceTier } from "@/lib/ai/gateway";
import { planFromChat } from "@/lib/ai/plan-from-chat";
import { runSearchOrchestrator } from "@/lib/ai/search-orchestrator";
import {
  TripDraftIncompleteError,
  TripQueryPlanSchema,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  enforceAnonAiCredit,
  finalizeAnonAiCredit,
} from "@/lib/security/anon-credits";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

const HEADERS = { "Cache-Control": "no-store" };

type Body = {
  message?: string;
  existingPlan?: TripQueryPlan;
  tripId?: string;
  currency?: string;
  hideTestInventory?: boolean;
  /** Optional explicit intelligence tier. Defaults to structured, auto-escalates to deep. */
  tier?: IntelligenceTier;
};

/**
 * POST /api/trips/plan-from-chat
 * Parse or patch a TripQueryPlan, fan out provider search, return ranked results.
 */
export async function POST(req: Request) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.planFromChat);
  if (limited) return limited;

  const creditGuard = await enforceAnonAiCredit(req, "plan-from-chat", HEADERS);
  if (!creditGuard.ok) return creditGuard.response;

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

    // Browse only after login. Pre-login / anon credit paths make zero browse calls.
    let enableCurationBrowse = false;
    if (isAuthConfigured()) {
      try {
        const session = await getAuth().api.getSession({ headers: req.headers });
        enableCurationBrowse = Boolean(session?.user?.id);
      } catch {
        enableCurationBrowse = false;
      }
    }

    const { plan, meta } = await planFromChat({
      message,
      existingPlan: body.existingPlan,
      tripId: body.tripId,
      currency: body.currency,
      tier: body.tier,
    });

    const result = await runSearchOrchestrator(plan, {
      hideTestInventory:
        body.hideTestInventory ?? process.env.NODE_ENV === "production",
      enableCurationBrowse,
    });

    const browseCost = result.browse?.costMicrocents ?? 0;
    const totalCost = (meta.costMicrocents ?? 0) + browseCost;

    return finalizeAnonAiCredit({
      guard: creditGuard,
      endpoint: "plan-from-chat",
      costMicrocents: totalCost,
      body: {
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
      headers: HEADERS,
    });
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
