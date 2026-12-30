
import type { DecisionInsight, TripProfile } from "@/lib/ai/trip-profile";
import type { IntakeReadiness } from "@/lib/ai/engagement";
import type { AnalysisResult } from "@/lib/ai/option-analysis";

/** Merge newly analyzed insights with the conversation state already stored in the profile. */
export function syncDecisionInsights(
  profile: TripProfile,
  analysis: AnalysisResult | null,
  messages: Array<{ role: string; content: string }>,
  currentLockedHash?: string,
): DecisionInsight[] {
  const previous = profile.decisionInsights || [];
  const latestUser = [...messages].reverse().find((m) => m.role === "user")?.content.trim() || "";
  const turn = messages.filter((m) => m.role === "user").length;
  const next: DecisionInsight[] = [];

  for (const insight of previous) {
    if (insight.status === "asked") {
      // Only the turn immediately following the question is treated as its answer.
      const isAnswer = typeof insight.askedTurn === "number" && turn === insight.askedTurn + 1;
      next.push({
        ...insight,
        status: "answered",
        ...(isAnswer && latestUser ? { answer: latestUser.slice(0, 1000) } : {}),
      });
    } else if (insight.status === "answered") {
      next.push(insight);
    }
  }

  if (analysis && (!currentLockedHash || analysis.lockedHash === currentLockedHash)) {
    for (const insight of analysis.insights) {
      if (!next.some((n) => n.topic === insight.topic)) {
        next.push({ ...insight, status: "unasked" });
      }
    }
  }
  return next;
}

export function markInsightAsked(
  insights: DecisionInsight[],
  readiness: Pick<IntakeReadiness, "nextAction" | "insight">,
  assistantMessage: string,
  messages: Array<{ role: string; content: string }>,
): DecisionInsight[] {
  if (readiness.nextAction !== "ask_insight" || !readiness.insight || !assistantMessage.includes("?")) return insights;
  const turn = messages.filter((m) => m.role === "user").length;
  return insights.map((i) => i.id === readiness.insight!.id ? { ...i, status: "asked", askedTurn: turn } : i);
}

/** Add the best observed saving to the dates decision, keeping the traveler's earlier answer. */
export function withDateSavingInsight(
  insights: DecisionInsight[],
  saving: Record<string, string | number>,
): DecisionInsight[] {
  const facts = {
    depart: saving.depart ?? null,
    return: saving.return ?? null,
    savesPerPerson: saving.savesPerPerson ?? null,
    savesPerPersonFormatted: saving.savesPerPersonFormatted ?? null,
    totalPerPerson: saving.totalPerPerson ?? null,
    currency: saving.currency ?? null,
    basis: saving.basis ?? null,
  };
  const existing = insights.find((i) => i.topic === "dates");
  if (existing) {
    // Replace the facts together so every figure describes the same date pair.
    return insights.map((i) => i === existing ? { ...i, facts, optionIds: [] } : i);
  }
  return [...insights, {
    id: "dates-best-saving",
    topic: "dates" as const,
    facts,
    optionIds: [],
    priority: 2,
    status: "unasked" as const,
  }];
}
