import { randomUUID } from "node:crypto";
import { after, connection, type NextRequest, NextResponse } from "next/server";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { intakeReadiness } from "@/lib/ai/engagement";
import { claimPrefetch, loadPrefetchSnapshot, lockedSearchInputs, marketSummaryFor, runIntakePrefetch } from "@/lib/ai/intake-prefetch";
import { markInsightAsked, syncDecisionInsights, withDateSavingInsight } from "@/lib/ai/decision-insights";
import { prefetchHash, validPrefetchId } from "@/lib/cache/intake-prefetch-cache";
import { runIntakeChatTurn } from "@/lib/ai/intake-chat";
import { bestTripDateSaving, buildTripDateCard, travelerSpecifiedTiming, type TripDateCard, type TripDateState } from "@/lib/brain/dates";
import { buildTripState } from "@/lib/brain/state";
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

function asksForOtherDates(messages: Array<{ role: string; content: string }>): boolean {
  const last = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  return /\b(other|another|different|more|alternative|alternate|earlier|later)\s+(travel\s+|trip\s+)?(dates?|date options)\b|\b(otras|m[aá]s|diferentes)\s+fechas\b/i.test(last);
}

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

    let prefetchId: string | null = validPrefetchId(profile.prefetchId) ? profile.prefetchId : null;
    let userId: string | null = null;
    if (prefetchId && isAuthConfigured()) {
      try {
        const session = await getAuth().api.getSession({ headers: req.headers });
        userId = session?.user?.id || null;
      } catch {
        userId = null;
      }
    }
    if (prefetchId && !(await claimPrefetch(prefetchId, userId))) {
      prefetchId = null;
    }
    delete profile.prefetchId;
    let marketSummary: Record<string, unknown> | null = null;
    let savedDates: { state: TripDateState; rows: import("@/lib/ai/trip-planner").DateMatrixRow[]; travelers: number; currency: string } | null = null;
    await withUserTimeZone(body.clientTimeZone, async () => {
      const readiness = intakeReadiness(profile, messages, { forceApproval: Boolean(body.forceApproval) });
      if (!prefetchId) {
        if (profile.decisionInsights?.length) profile.decisionInsights = syncDecisionInsights(profile, null, messages);
        return readiness;
      }
      const snapshot = await loadPrefetchSnapshot(prefetchId);
      const lockedHash = prefetchHash(lockedSearchInputs(profile, readiness));
      marketSummary = snapshot?.lockedHash === lockedHash ? marketSummaryFor(snapshot) : null;
      if (snapshot?.lockedHash === lockedHash) {
        const savedPlan = snapshot.stores.flights?.plan || snapshot.stores.stays?.plan;
        if (savedPlan?.dates.system?.anchor) {
          savedDates = {
            state: savedPlan.dates.system,
            rows: snapshot.dateMatrix || [],
            travelers: savedPlan.party.travelers,
            currency: savedPlan.currency || "USD",
          };
        }
      }
      const insights = syncDecisionInsights(profile, snapshot?.analysis || null, messages, lockedHash);
      if (insights.length || profile.decisionInsights) profile.decisionInsights = insights;
      profile.prefetchId = prefetchId;
    });

    const userWords = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
    const dateViewFor = (p: TripProfile) => {
      const saved = savedDates;
      const d = p.dates || {};
      const matches = saved && (!d.start || d.start === saved.state.anchor?.depart || !travelerSpecifiedTiming(userWords));
      if (saved && matches) return saved;
      const state = buildTripState({ id: "intake", profile: p, userText: userWords }).dates;
      return {
        state,
        rows: [],
        travelers: Number(p.travelerMix?.travelerCount || p.attendees?.travelerCount || 0),
        currency: p.budget?.currency || "USD",
      };
    };
    await withUserTimeZone(body.clientTimeZone, async () => {
      const before = dateViewFor(profile);
      if (!before.state.anchor) return;
      const saving = bestTripDateSaving(before.state, before.rows, before.travelers || 1, before.currency);
      if (saving && before.travelers > 0) {
        profile.decisionInsights = withDateSavingInsight(profile.decisionInsights || [], saving);
        marketSummary = { ...(marketSummary || {}), bestDateSaving: saving };
      }
      if (asksForOtherDates(messages)) {
        marketSummary = {
          ...(marketSummary || {}),
          dateOptions: buildTripDateCard(before.state, before.rows, before.travelers, before.currency).options,
        };
      }
    });
    const headerHint = originHintFromHeaders(req.headers);
    const originHint =
      headerHint?.source === "vercel_geo"
        ? headerHint
        : originHintFromTimezone(body.clientTimeZone) || headerHint;
    const response = await withUserTimeZone(body.clientTimeZone, () => runIntakeChatTurn({
      messages,
      profile,
      ...(marketSummary ? { marketSummary } : {}),
      forceApproval: Boolean(body.forceApproval),
      originHintCity: originHint?.city || null,
      originHintCountryCode: originHint?.countryCode || null,
    }));

    const finalReadiness = await withUserTimeZone(body.clientTimeZone, async () =>
      intakeReadiness(response.profile, messages, { forceApproval: Boolean(body.forceApproval) }),
    );
    if (!prefetchId && (finalReadiness.prefetch.flights || finalReadiness.prefetch.stays)) {
      prefetchId = randomUUID();
      if (isAuthConfigured()) {
        try {
          const session = await getAuth().api.getSession({ headers: req.headers });
          userId = session?.user?.id || null;
        } catch {
          userId = null;
        }
      }
      await claimPrefetch(prefetchId, userId);
    }

    // The voice model saw the state before extraction. Use that state if it actually asked the insight.
    const voiceReadiness = intakeReadiness(profile, messages, { forceApproval: Boolean(body.forceApproval) });
    const askedReadiness = voiceReadiness.nextAction === "ask_insight" ? voiceReadiness : finalReadiness;
    const insights = markInsightAsked(
      profile.decisionInsights || response.profile.decisionInsights || [],
      askedReadiness,
      response.assistantMessage,
      messages,
    );

    delete response.profile.prefetchId;
    delete response.profilePatch.prefetchId;
    const carried: Partial<TripProfile> = {
      ...(prefetchId ? { prefetchId } : {}),
      ...(insights.length || profile.decisionInsights ? { decisionInsights: insights } : {}),
    };
    response.profile = { ...response.profile, ...carried };
    response.profilePatch = { ...response.profilePatch, ...carried };
    if (response.tripBrief) {
      response.tripBrief = {
        ...response.tripBrief,
        profile: { ...response.tripBrief.profile, ...carried },
      };
    }

    if (prefetchId) {
      const id = prefetchId;
      const profileForSearch = response.profile;
      const schedule = async () => {
        await withUserTimeZone(body.clientTimeZone, () =>
          runIntakePrefetch({ id, profile: profileForSearch, readiness: finalReadiness, messages }),
        );
      };
      try {
        after(schedule);
      } catch {
        void schedule().catch(() => undefined);
      }
    }

    const dateCard: TripDateCard | null = await withUserTimeZone(body.clientTimeZone, async () => {
      if (!asksForOtherDates(messages)) return null;
      const view = dateViewFor(response.profile);
      if (!view.state.anchor) return null;
      return buildTripDateCard(view.state, view.rows, view.travelers, view.currency);
    });

    return finalizeAnonAiCredit({
      guard: creditGuard,
      endpoint: "intake-chat",
      costMicrocents: response.meta.costMicrocents ?? 0,
      body: {
        ok: true,
        ...response,
        ...(dateCard ? { dateCard } : {}),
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
