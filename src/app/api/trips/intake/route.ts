import { connection, type NextRequest, NextResponse } from "next/server";
import {
  enforceAnonAiCredit,
  finalizeAnonAiCredit,
} from "@/lib/security/anon-credits";
import {
  enforceIpRateLimit,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";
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
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.intakeChat);
  if (limited) {
    const headers = new Headers(limited.headers);
    for (const [key, value] of Object.entries(corsHeaders())) {
      headers.set(key, value);
    }
    return new NextResponse(limited.body, {
      status: limited.status,
      headers,
    });
  }

  const creditGuard = await enforceAnonAiCredit(req, "intake", corsHeaders());
  if (!creditGuard.ok) {
    return creditGuard.response;
  }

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

    return finalizeAnonAiCredit({
      guard: creditGuard,
      endpoint: "intake",
      costMicrocents: response.costMicrocents ?? 0,
      body: { ok: true, ...response },
      headers: corsHeaders(),
    });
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
