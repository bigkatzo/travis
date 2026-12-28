import { NextRequest, NextResponse } from "next/server";
import { runIntakeChatTurn } from "@/lib/ai/intake-chat";
import {
  createEmptyTripProfile,
  mergeTripProfile,
  type TripProfile,
} from "@/lib/ai/trip-profile";

function corsHeaders(): HeadersInit {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

/**
 * POST /api/trips/intake-chat
 * Multi-turn brain-picking chat that builds a TripProfile and gates
 * readyForApproval + tripBrief for the Approval Card.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      messages?: unknown;
      profile?: Partial<TripProfile>;
      forceApproval?: boolean;
    };

    const messages = Array.isArray(body.messages)
      ? body.messages.filter(
          (m): m is { role: "user" | "assistant"; content: string } =>
            !!m &&
            typeof m === "object" &&
            (m.role === "user" || m.role === "assistant") &&
            typeof m.content === "string",
        )
      : [];

    if (!messages.some((m) => m.role === "user" && m.content.trim())) {
      return NextResponse.json(
        { ok: false, error: "At least one user message is required" },
        { status: 400, headers: corsHeaders() },
      );
    }

    const profile = mergeTripProfile(
      createEmptyTripProfile(),
      (body.profile || {}) as Partial<TripProfile>,
    );

    const response = await runIntakeChatTurn({
      messages,
      profile,
      forceApproval: Boolean(body.forceApproval),
    });

    return NextResponse.json(
      { ok: true, ...response },
      { headers: corsHeaders() },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Intake chat failed",
      },
      { status: 500, headers: corsHeaders() },
    );
  }
}
