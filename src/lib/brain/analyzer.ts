/**
 * Shared Trip Brain analyzer, selector and curator entry point.
 * Used by both intake prefetch/build and the in-trip chat refinement loop.
 */
export {
  ANALYSIS_BATCH_SIZE,
  ANALYSIS_MAX_CHUNKS_PER_CATEGORY,
  ANALYSIS_PRESCREEN_LIMIT,
  analyzeOptions,
  decisionCandidates,
  flightKey,
  prepareOptions,
  prescreenRows,
  profilePreferences,
  readAnalysisSpend,
  type AnalysisResult,
  type AnalysisSpend,
  type AnalysisUsage,
  type SearchData,
  type SelectedOption,
} from "@/lib/ai/option-analysis";

export { diversifyCuratedPicks, type CuratedPick } from "@/lib/brain/curator";
