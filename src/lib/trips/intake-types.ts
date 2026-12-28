/** Shared types for the dynamic Create Trip intake engine. */

export type DateFlexibility =
  | "strict"
  | "flexible_1_2"
  | "flexible_window"
  | "open";

export type StayStyle =
  | "boutique_hotel"
  | "airbnb_villa"
  | "resort"
  | "hostel"
  | "mix";

export type BudgetFeel = "smart" | "balanced" | "splurge";

export type GroupMakeup =
  | "friends"
  | "couples"
  | "family"
  | "solo"
  | "celebration";

/** How destination is resolved for the trip. */
export type DestinationMode = "single" | "multi" | "open";

export interface TripDateRange {
  start?: string;
  end?: string;
  label?: string;
}

export interface TripIntakeContext {
  /**
   * Derived display string for backwards compatibility.
   * e.g. "Paris · Rome · Barcelona" or "Open (Ski)".
   */
  destination?: string;
  /** Explicit stop list. Empty when vibe-first / still open. */
  destinations: string[];
  /** single city, multi-stop route, or open for picks / group vote. */
  destinationMode?: DestinationMode;
  /** Vibe / region hint when destination is open (ski, beach, europe…). */
  destinationVibe?: string;
  occasion?: string;
  durationDays?: number;
  dateRange?: TripDateRange;
  dateFlexibility?: DateFlexibility;
  travelerCount?: number;
  groupMakeup?: GroupMakeup;
  stayStyle?: StayStyle;
  budgetFeel?: BudgetFeel;
  interests: string[];
  notes: string[];
  /** Working trip title once we can draft one. */
  name?: string;
}

export type IntakeWidgetKind =
  | "date_flexibility"
  | "group_size"
  | "stay_style"
  | "multi_select_chips"
  | "single_select_chips";

export interface IntakeChipOption {
  id: string;
  label: string;
}

export interface IntakeWidgetPayload {
  kind: IntakeWidgetKind;
  /** Prompt shown above the widget (kept short). */
  prompt?: string;
  /** For chip widgets: options adapt to destination / occasion / vibe. */
  options?: IntakeChipOption[];
  /** Field this widget primarily fills. */
  field?: keyof TripIntakeContext | "interests" | "destinations";
  /** Allow multi-select (chips). */
  multi?: boolean;
  /** Confirm button label. */
  confirmLabel?: string;
}

export interface IntakeChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface IntakeMemorySnapshot {
  id: string;
  scope: "trip" | "user";
  trip_id: string | null;
  user_id: string | null;
  kind: string;
  content: string;
  source_channel: string;
  confidence: number;
  superseded_by: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface IntakeTurnRequest {
  messages: IntakeChatMessage[];
  context: TripIntakeContext;
  /** Stable trip / draft id for MemoryProvider namespaces. */
  tripId?: string;
  /** Active memories recalled before this turn (client or store mirror). */
  memories?: IntakeMemorySnapshot[];
  /** When true, skip remaining questions and mark ready. */
  skipToPlan?: boolean;
}

export interface IntakeTurnResponse {
  /** Real AI spend for this turn in microcents (0 when local planner). */
  costMicrocents?: number;
  assistantMessage: string;
  extractedPatch: Partial<TripIntakeContext>;
  widget: IntakeWidgetPayload | null;
  missingFields: string[];
  readyForCard: boolean;
  /** Fields that contradicted prior memory and were superseded. */
  conflicts?: string[];
  /** Memories written this turn (mirror back to client / store). */
  memoryWrites?: IntakeMemorySnapshot[];
  /** Merged context after memory recall + this turn's patch. */
  context?: TripIntakeContext;
}

export const EMPTY_INTAKE_CONTEXT: TripIntakeContext = {
  destinations: [],
  interests: [],
  notes: [],
};

export const KEEP_OPEN_DESTINATION = "Keep open for group vote";

/** Build the backwards-compatible destination display string. */
export function deriveDestinationLabel(ctx: {
  destinations?: string[];
  destinationMode?: DestinationMode;
  destinationVibe?: string;
  destination?: string;
}): string | undefined {
  const stops = (ctx.destinations || []).filter(Boolean);
  const openKept = stops.some((s) =>
    /keep open|group vote/i.test(s),
  );

  if (ctx.destinationMode === "open" || openKept) {
    const vibe = ctx.destinationVibe
      ? ctx.destinationVibe.charAt(0).toUpperCase() +
        ctx.destinationVibe.slice(1)
      : "";
    if (stops.length && !openKept) {
      return stops.join(" · ");
    }
    return vibe ? `Open (${vibe})` : "Open";
  }

  if (stops.length > 1 || ctx.destinationMode === "multi") {
    return stops.join(" · ") || ctx.destination;
  }

  if (stops.length === 1) return stops[0];
  return ctx.destination;
}

export function mergeIntakeContext(
  base: TripIntakeContext,
  patch: Partial<TripIntakeContext>,
): TripIntakeContext {
  const destinations = patch.destinations
    ? uniqueStrings(patch.destinations)
    : base.destinations || [];

  const next: TripIntakeContext = {
    ...base,
    ...patch,
    destinations,
    interests: patch.interests
      ? uniqueStrings([...(base.interests || []), ...patch.interests])
      : base.interests || [],
    notes: patch.notes
      ? uniqueStrings([...(base.notes || []), ...patch.notes])
      : base.notes || [],
  };

  // Keep destinationMode coherent with stops / open vibe.
  if (patch.destinations !== undefined || patch.destinationMode) {
    const keptOpen =
      patch.destinationMode === "open" && destinations.length === 0;
    if (keptOpen) {
      next.destinationMode = "open";
      next.destinations = [];
      // Only lock the Open (Vibe) label when keep-open was confirmed
      // (empty destinations array explicitly patched).
      if (Object.prototype.hasOwnProperty.call(patch, "destinations")) {
        next.destination = deriveDestinationLabel(next);
      }
    } else if (destinations.length > 1) {
      next.destinationMode = "multi";
      next.destination = deriveDestinationLabel(next);
    } else if (destinations.length === 1) {
      next.destinationMode = "single";
      next.destination = deriveDestinationLabel(next);
    }
  } else if (destinations.length > 0) {
    next.destination = deriveDestinationLabel(next);
  }

  return next;
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}
