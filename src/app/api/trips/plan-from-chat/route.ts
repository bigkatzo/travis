import { connection } from "next/server";
import { NextResponse } from "next/server";
import { AiGatewayAuthError, isAiGatewayConfigured } from "@/lib/ai/gateway";
import { runSearchOrchestrator } from "@/lib/ai/search-orchestrator";
import {
  applyPlanPatch,
  draftToPartialPlan,
  parsePlanPatchFromChat,
  parseTripDraftFromChat,
  TripQueryPlanSchema,
  type TripQueryPlan,
} from "@/lib/ai/trip-planner";
import { resolveLocation } from "@/lib/ai/search-orchestrator";
import { nanoid } from "nanoid";

const HEADERS = { "Cache-Control": "no-store" };

type Body = {
  message?: string;
  existingPlan?: TripQueryPlan;
  tripId?: string;
  currency?: string;
  hideTestInventory?: boolean;
};

/**
 * POST /api/trips/plan-from-chat
 * Parse or patch a TripQueryPlan, fan out provider search, return ranked results.
 */
export async function POST(req: Request) {
  await connection();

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

  try {
    let plan: TripQueryPlan;
    let usedLlm = false;
    let model = "local-heuristic";

    if (body.existingPlan) {
      const existing = TripQueryPlanSchema.parse(body.existingPlan);
      const patched = await parsePlanPatchFromChat({
        message,
        plan: existing,
      });
      usedLlm = patched.usedLlm;
      model = patched.model;
      plan = applyPlanPatch(existing, patched.patch);
    } else {
      const parsed = await parseTripDraftFromChat(message);
      usedLlm = parsed.usedLlm;
      model = parsed.model;
      const tripId = body.tripId?.trim() || `trip_${nanoid(10)}`;
      const partial = draftToPartialPlan(parsed.draft, tripId);
      if (body.currency) partial.currency = body.currency.toUpperCase();

      const [origin, destination] = await Promise.all([
        resolveLocation(
          partial.originRaw,
          "flight_origin",
          partial.originCountryHint,
        ),
        resolveLocation(
          partial.destinationRaw,
          "flight_destination",
          partial.destinationCountryHint,
        ),
      ]);

      plan = TripQueryPlanSchema.parse({
        ...partial,
        origin,
        destination,
      });
    }

    const result = await runSearchOrchestrator(plan, {
      hideTestInventory: body.hideTestInventory ?? process.env.NODE_ENV === "production",
    });

    return NextResponse.json(
      {
        ok: true,
        plan: result.plan,
        recommendations: result.recommendations,
        dateMatrix: result.dateMatrix,
        advocacyHighlights: result.advocacyHighlights,
        providerStatus: result.providerStatus,
        meta: {
          usedLlm,
          model,
          aiGatewayConfigured: isAiGatewayConfigured(),
        },
      },
      { status: 200, headers: HEADERS },
    );
  } catch (error) {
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
