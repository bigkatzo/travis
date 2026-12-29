/**
 * Travis browsing capability: safe fetch, optional Firecrawl, Gateway search,
 * curation browse, and live guide URL scan.
 */

export {
  browseCurationForTrip,
  curatedFoodAndActivityNames,
  curatedStayCitations,
  curatedStayNames,
  sanitizeBrowseResult,
  BROWSE_LIMITS,
  CURATION_BROWSE_TTL_SECONDS,
  type BrowseProfileHints,
  type CuratedStayCitation,
} from "@/lib/browse/curation-browse";
export { fetchBrowsePage, isFirecrawlConfigured } from "@/lib/browse/fetch-page";
export { scanGuideUrl } from "@/lib/browse/guide-scan";
export {
  assertSafeBrowseUrl,
  isPrivateOrLocalIp,
  validateBrowseUrl,
} from "@/lib/browse/safe-url";
export {
  candidateUrlsForSource,
  isDestinationGuidePage,
  pageMentionsDestination,
  searchCurationPages,
  socialBrowseCapability,
} from "@/lib/browse/web-search";
export type {
  BrowseExtractedPlace,
  BrowseFetchStatus,
  BrowsePageResult,
  BrowseSourceAttempt,
  CurationBrowseResult,
  GuideScanResult,
} from "@/lib/browse/types";
