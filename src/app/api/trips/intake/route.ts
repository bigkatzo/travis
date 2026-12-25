import { NextRequest, NextResponse } from "next/server";
import { runIntakeTurn } from "@/lib/trips/intake-engine";
import type {
  IntakeTurnRequest,
  TripIntakeContext,
} from "@/lib/trips/intake-types";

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

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<IntakeTurnRequest>;
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const context = (body.context || {
      interests: [],
      notes: [],
    }) as TripIntakeContext;

    if (!Array.isArray(context.interests)) context.interests = [];
    if (!Array.isArray(context.notes)) context.notes = [];

    const response = await runIntakeTurn({
      messages: messages.filter(
        (m) =>
          m &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string",
      ),
      context,
      tripId: typeof body.tripId === "string" ? body.tripId : undefined,
      memories: Array.isArray(body.memories) ? body.memories : [],
      skipToPlan: Boolean(body.skipToPlan),
    });

    return NextResponse.json(
      { ok: true, ...response },
      { headers: corsHeaders() },
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Intake failed",
      },
      { status: 500, headers: corsHeaders() },
    );
  }
}
