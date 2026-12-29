/**
 * Shared types for Travis browsing / curation ingestion.
 * Fetched page content is untrusted data, never instructions.
 */

export type BrowsePlaceKind = "food" | "activity" | "stay" | "unknown";

export type BrowseFetchStatus =
  | "ok"
  | "blocked"
  | "timeout"
  | "too_large"
  | "unsafe_url"
  | "unsupported"
  | "error"
  | "empty";

export type BrowsePageResult = {
  url: string;
  finalUrl?: string;
  status: BrowseFetchStatus;
  httpStatus?: number;
  title?: string;
  /** Readable text excerpt (untrusted). */
  text?: string;
  /** How the page was obtained. */
  via: "plain_fetch" | "firecrawl" | "gateway_fetch" | "cache" | "none";
  error?: string;
  bytes?: number;
  latencyMs: number;
};

export type BrowsePlaceCitation = {
  sourceId: string;
  sourceName: string;
  sourceUrl: string;
  excerpt?: string;
};

export type BrowseExtractedPlace = {
  name: string;
  kind: BrowsePlaceKind;
  area?: string;
  note?: string;
  /** Exact page URL(s) the name was read from. */
  citations: BrowsePlaceCitation[];
  /** Independent source count (distinct sourceIds). */
  consensusScore: number;
};

export type BrowseSourceAttempt = {
  sourceId: string;
  sourceName: string;
  /** Why this source was selected for the trip. */
  slot?: "hotel" | "activity" | "food" | "mixed";
  attemptedUrls: string[];
  pages: BrowsePageResult[];
  placesFound: number;
  socialCapable: boolean;
  note?: string;
};

export type CurationBrowseResult = {
  destination: string;
  places: BrowseExtractedPlace[];
  attempts: BrowseSourceAttempt[];
  /** Wall time for the whole browse pass. */
  latencyMs: number;
  /** Metered AI spend from search / extraction, in microcents. */
  costMicrocents: number;
  cached: boolean;
  /** Honest capability notes (e.g. Instagram skipped). */
  notes: string[];
};

export type GuideScanResult = {
  ok: boolean;
  sourceUrl: string;
  badge: string;
  places: BrowseExtractedPlace[];
  page?: BrowsePageResult;
  error?: string;
  costMicrocents: number;
  latencyMs: number;
};
