/**
 * Single intake readiness engine for Travis.
 * Merges engagement.ts (required fields, engagement 0-3, scope, decision insight cooldown)
 * with the conversation signal helpers previously split across intake-closer.ts.
 */
export {
  FULL_PLANNING,
  INTAKE_READINESS_RULES,
  explicitlyFullPlanning,
  intakeReadiness,
  isAdviceOnly,
  nextIntakeScope,
  requestsImmediateBuild,
  updateEngagement,
  type CurationTopic,
  type Engagement,
  type IntakeNextAction,
  type IntakeReadiness,
  type IntakeScope,
  type RequiredField,
} from "@/lib/ai/engagement";

export {
  assistantOffersBuild,
  closerSuggestionChips,
  countUserTurns,
  extractPreferredAreaFromText,
  hasAhaFloor,
  hasCloserEssentials,
  hasDestination,
  hasEnoughCuratedJuice,
  hasGroupDynamics,
  hasRoughDates,
  hasTripLength,
  isBadSuggestionChip,
  isBuildSuggestionChip,
  isPlausiblePreferredArea,
  looksLikeAhaSynthesis,
  looksLikeGroupSynthesis,
  missingCoreJuice,
  prioritizeJuiceAsks,
  signalsBuildOfferConfirm,
  signalsExcitedExpansion,
  signalsNeighborhoodOrStayConfirm,
  signalsTakeTheLead,
  unaskedMissingCoreJuice,
  userDeclinesBuild,
  userSignalsExplicitBuild,
  userStatedTripSpan,
  type CoreJuiceKey,
  type IntakeChatMessageLike,
} from "@/lib/ai/intake-closer";

export { enforceFirstPersonVoice } from "@/lib/ai/humanize-reply";
