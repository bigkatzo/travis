import { connection, type NextRequest, NextResponse } from "next/server";
import { runIntakeChatTurn } from "@/lib/ai/intake-chat";
import { withUserTimeZone } from "@/lib/ai/current-date";
import {
  createEmptyTripProfile,
  mergeTripProfile,
  type TripProfile,
} from "@/lib/ai/trip-profile";
import { originHintFromHeaders, originHintFromTimezone } from "@/lib/geo/request-origin-hint";
import {
  enforceAnonAiCredit,
  finalizeAnonAiCredit,
} from "@/lib/security/anon-credits";
import {
  enforceIpRateLimit,
  RATE_LIMITS,
} from "@/lib/security/rate-limit";

/** Headroom for multi-model structured + text fallback attempts (15s + 12s). */
export const maxDuration = 90;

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
 * Per-IP rate limited so AI-gateway quota cannot be drained.
 * Anonymous callers also hit a rolling AI credit allowance.
 */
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

  const creditGuard = await enforceAnonAiCredit(
    req,
    "intake-chat",
    corsHeaders(),
  );
  if (!creditGuard.ok) {
    return creditGuard.response;
  }

  try {
    const body = (await req.json()) as {
      messages?: unknown;
      profile?: Partial<TripProfile>;
      forceApproval?: boolean;
      clientTimeZone?: string;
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

    const headerHint = originHintFromHeaders(req.headers);
    const originHint =
      headerHint?.source === "vercel_geo"
        ? headerHint
        : originHintFromTimezone(body.clientTimeZone) || headerHint;
    const response = await withUserTimeZone(body.clientTimeZone, () => runIntakeChatTurn({
      messages,
      profile,
      forceApproval: Boolean(body.forceApproval),
      originHintCity: originHint?.city || null,
      originHintCountryCode: originHint?.countryCode || null,
    }));

    return finalizeAnonAiCredit({
      guard: creditGuard,
      endpoint: "intake-chat",
      costMicrocents: response.meta.costMicrocents ?? 0,
      body: {
        ok: true,
        ...response,
        originHintCity: response.originHintCity ?? originHint?.city ?? null,
        originHintCountryCode: originHint?.countryCode ?? null,
      },
      headers: corsHeaders(),
    });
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
