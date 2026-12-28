/**
 * Travis core domain contracts (product types + pure helpers).
 * Live Postgres / Drizzle tables for Step 1 live in src/db/schema.ts and
 * supabase/migrations/0001_travis_core.sql (Better Auth + trip_id-first core).
 * This module stays free of Supabase/Stripe client or env wiring.
 *
 * Architecture: docs/architecture-schema.md
 */

// ---------------------------------------------------------------------------
// Enums / unions
// ---------------------------------------------------------------------------

export type TripStatus =
  | "draft"
  | "planning"
  | "booking"
  | "active"
  | "archived";

export type TripMemberRole = "captain" | "member" | "guest";

export type CoverSource = "default" | "ai_generated" | "upload";

export type CoverStatus = "idle" | "generating" | "ready" | "failed";

export type AvatarSource = "oauth" | "upload" | "ai_generated";

export type VisualGenerationKind = "trip_cover" | "profile_avatar";

export type VisualGenerationStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled";

export type ChannelPlatform = "whatsapp" | "telegram" | "imessage";

export type TripItemType =
  | "flight"
  | "stay"
  | "restaurant"
  | "activity"
  | "place"
  | "other";

export type TripItemStatus =
  | "proposed"
  | "shortlisted"
  | "booked"
  | "rejected"
  | "archived";

export type VoteValue = "yes" | "maybe" | "no";

export type ExpenseSplitMethod =
  | "equal"
  | "exact"
  | "percent"
  | "shares"
  | "party_size";

/**
 * PM split mode (`expenses.split_mode`). Same four values as the product UI.
 * `party_size` on `split_method` maps to `shares` (weights from trip_members.party_size).
 */
export type ExpenseSplitMode = "equal" | "exact" | "shares" | "percent";

export function splitModeFromMethod(
  method: ExpenseSplitMethod | ExpenseSplitMode | string | null | undefined,
): ExpenseSplitMode {
  if (method === "exact" || method === "shares" || method === "percent") {
    return method;
  }
  if (method === "party_size") return "shares";
  return "equal";
}

export function splitMethodFromMode(
  mode: ExpenseSplitMode,
  preferPartySize = false,
): ExpenseSplitMethod {
  if (mode === "shares" && preferPartySize) return "party_size";
  return mode;
}

export type SpendingPoolStatus = "open" | "frozen" | "closed";

export type PaymentFlowMode =
  | "per_person_split"
  | "single_payer"
  | "pool_topup";

export type PaymentRequestStatus =
  | "pending"
  | "open"
  | "paid"
  | "partially_paid"
  | "expired"
  | "canceled"
  | "refunded";

export type SettlementKind = "iou" | "gift";

export type LedgerEntryType =
  | "payment_credit"
  | "payment_debit"
  | "pool_credit"
  | "pool_debit"
  | "settlement"
  | "refund"
  | "adjustment";

export type AgentMemoryScope = "user" | "trip";

export type AgentMemoryKind =
  | "preference"
  | "decision"
  | "constraint"
  | "context";

export type AgentMemorySourceChannel =
  | "app"
  | "whatsapp"
  | "telegram"
  | "web";

/**
 * Cost-first interchangeable model tiers (Vercel AI SDK + AI Gateway).
 * Never hard-lock product code to a single provider model id.
 */
export type ModelTier = "cheap_fast" | "balanced" | "reasoning";

/** Known agent / workflow tasks used by resolveModelTier(). */
export type ModelRouteTask =
  | "chat_triage"
  | "memory_extraction"
  | "guide_parsing"
  | "cover_prompt"
  | "quick_qa"
  | "trip_multi_turn_edit"
  | "split_parsing"
  | "itinerary_optimization"
  | "multi_step_booking";

export interface ModelTierBinding {
  /** AI Gateway model id, e.g. "anthropic/claude-haiku" (fully swappable). */
  gateway_model: string;
  /** Optional human label for dashboards / cost reports. */
  label?: string;
  /** Soft cost hint in USD per 1M input tokens (informational only). */
  approx_input_usd_per_mtok?: number | null;
}

/**
 * Gateway route map: tiers point at interchangeable provider models.
 * Swap providers by editing this config, not call sites.
 */
export interface ModelRouteConfig {
  /** Default when a task is unknown: always prefer inexpensive intelligence. */
  default_tier: ModelTier;
  tiers: Record<ModelTier, ModelTierBinding>;
  /** Optional overrides: task -> tier. */
  task_tiers?: Partial<Record<ModelRouteTask, ModelTier>>;
}

/** Day-1 defaults: ~85-90% of calls should resolve to cheap_fast. */
export const DEFAULT_MODEL_ROUTE_CONFIG: ModelRouteConfig = {
  default_tier: "cheap_fast",
  tiers: {
    cheap_fast: {
      gateway_model: "gateway/cheap-fast",
      label: "Cheap fast (triage / extract / prompts)",
      approx_input_usd_per_mtok: null,
    },
    balanced: {
      gateway_model: "gateway/balanced",
      label: "Balanced (multi-turn edits / splits)",
      approx_input_usd_per_mtok: null,
    },
    reasoning: {
      gateway_model: "gateway/reasoning",
      label: "Reasoning (itinerary / multi-step booking)",
      approx_input_usd_per_mtok: null,
    },
  },
  task_tiers: {
    chat_triage: "cheap_fast",
    memory_extraction: "cheap_fast",
    guide_parsing: "cheap_fast",
    cover_prompt: "cheap_fast",
    quick_qa: "cheap_fast",
    trip_multi_turn_edit: "balanced",
    split_parsing: "balanced",
    itinerary_optimization: "reasoning",
    multi_step_booking: "reasoning",
  },
};

const CHEAP_FAST_TASKS: ReadonlySet<ModelRouteTask> = new Set([
  "chat_triage",
  "memory_extraction",
  "guide_parsing",
  "cover_prompt",
  "quick_qa",
]);

const BALANCED_TASKS: ReadonlySet<ModelRouteTask> = new Set([
  "trip_multi_turn_edit",
  "split_parsing",
]);

const REASONING_TASKS: ReadonlySet<ModelRouteTask> = new Set([
  "itinerary_optimization",
  "multi_step_booking",
]);

/** Map a task to its cost-first ModelTier (config overrides win). */
export function resolveModelTier(
  task: ModelRouteTask,
  config: ModelRouteConfig = DEFAULT_MODEL_ROUTE_CONFIG,
): ModelTier {
  const override = config.task_tiers?.[task];
  if (override) return override;
  if (REASONING_TASKS.has(task)) return "reasoning";
  if (BALANCED_TASKS.has(task)) return "balanced";
  if (CHEAP_FAST_TASKS.has(task)) return "cheap_fast";
  return config.default_tier;
}

/** Resolve the interchangeable AI Gateway model id for a task. */
export function resolveGatewayModel(
  task: ModelRouteTask,
  config: ModelRouteConfig = DEFAULT_MODEL_ROUTE_CONFIG,
): string {
  const tier = resolveModelTier(task, config);
  return config.tiers[tier].gateway_model;
}

// ---------------------------------------------------------------------------
// Row interfaces (snake_case fields match Postgres column names for wiring)
// ---------------------------------------------------------------------------

export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
  avatar_source: AvatarSource;
  avatar_prompt: string | null;
  email: string | null;
  phone: string | null;
  home_currency: string;
  locale: string | null;
  created_at: string;
  updated_at: string;
}

export interface Trip {
  id: string;
  owner_id: string;
  share_code: string;
  name: string;
  destination: string | null;
  occasion: string | null;
  vibe: string | null;
  currency: string;
  status: TripStatus;
  start_date: string | null;
  end_date: string | null;
  cover_image_url: string | null;
  cover_source: CoverSource;
  cover_status: CoverStatus;
  cover_prompt: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface TripMember {
  id: string;
  trip_id: string;
  user_id: string | null;
  slot_label: string | null;
  display_name: string;
  party_size: number;
  role: TripMemberRole;
  is_captain: boolean;
  photo_url: string | null;
  avatar_source: AvatarSource | null;
  avatar_prompt: string | null;
  phone: string | null;
  email: string | null;
  color: string | null;
  joined_at: string;
  created_at: string;
  updated_at: string;
}

export interface VisualGenerationJob {
  id: string;
  kind: VisualGenerationKind;
  trip_id: string | null;
  user_id: string | null;
  member_id: string | null;
  prompt: string;
  status: VisualGenerationStatus;
  result_url: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface AgentMemory {
  id: string;
  scope: AgentMemoryScope;
  user_id: string | null;
  trip_id: string | null;
  kind: AgentMemoryKind;
  content: string;
  source_channel: AgentMemorySourceChannel;
  confidence: number;
  superseded_by: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  /**
   * Optional pgvector embedding (Phase 1.5). Not stored until the
   * `vector` extension + `embedding` column are enabled in Postgres.
   */
  embedding?: number[] | null;
}

export interface GuestSession {
  id: string;
  trip_id: string;
  member_id: string;
  token_hash: string;
  expires_at: string;
  claimed_at: string | null;
  claimed_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelBinding {
  id: string;
  trip_id: string;
  platform: ChannelPlatform;
  external_chat_id: string;
  bound_by_member_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface TripItem {
  id: string;
  trip_id: string;
  item_type: TripItemType;
  title: string;
  subtitle: string | null;
  provider: string | null;
  provider_ref: string | null;
  url: string | null;
  image_url: string | null;
  amount_minor: number | null;
  currency: string | null;
  price_per_person: boolean;
  status: TripItemStatus;
  data_json: Record<string, unknown>;
  added_by_member_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Vote {
  id: string;
  trip_id: string;
  item_id: string;
  member_id: string;
  value: VoteValue;
  comment: string | null;
  /**
   * Optional proposed clock label (`20:00`) or ISO datetime for this ballot.
   * Typically set on a yes vote for an activity. Cleared when value is not yes.
   * Unvoting deletes the row (see unvote deletes; do not persist a null value).
   */
  proposed_time: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Unvoting is a DELETE of the votes row for (item_id, member_id).
 * Do not store value=null. Tallies immediately drop that member's party_size.
 */
export const VOTE_UNVOTE_SQL =
  "delete from votes where item_id = $1 and member_id = $2";

/**
 * Couple / party weighting: each ballot counts as trip_members.party_size
 * (default 1; a couple is typically 2). Ranking score:
 *   yes_people * 2 + maybe_people - no_people
 */
export function votePeopleWeight(partySize: number | null | undefined): number {
  const n = Math.trunc(partySize ?? 1);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

export function voteTallyScore(
  yesPeople: number,
  maybePeople: number,
  noPeople: number,
): number {
  return yesPeople * 2 + maybePeople - noPeople;
}

/** Majority needed to lock a round-2 flight/stay (people-weighted). */
export function majorityNeed(groupPeople: number): number {
  const n = Math.max(0, Math.trunc(groupPeople));
  return Math.floor(n / 2) + 1;
}

export type VoteLeadStatus = "empty" | "no-positive" | "tie" | "lead";

export interface VoteLeadCandidate {
  item_id: string;
  score: number;
  yes_people: number;
  no_people: number;
  price?: number | null;
}

/**
 * Round-1 lead vs tie. Unique leader requires a strictly better
 * (score, yes_people, no_people) tuple. Equal tuples are a tie: do not auto-pick.
 */
export function resolveVoteLead(candidates: VoteLeadCandidate[]): {
  status: VoteLeadStatus;
  leaders: VoteLeadCandidate[];
} {
  const voted = candidates.filter(
    (c) => c.yes_people + c.no_people > 0 || c.score !== 0,
  );
  const positive = candidates.filter((c) => c.score > 0);
  if (!positive.length) {
    return { status: voted.length ? "no-positive" : "empty", leaders: [] };
  }
  const ranked = [...positive].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.yes_people !== a.yes_people) return b.yes_people - a.yes_people;
    if (a.no_people !== b.no_people) return a.no_people - b.no_people;
    const ap = a.price ?? Number.POSITIVE_INFINITY;
    const bp = b.price ?? Number.POSITIVE_INFINITY;
    return ap - bp;
  });
  const top = ranked[0];
  const tied = ranked.filter(
    (c) =>
      c.score === top.score &&
      c.yes_people === top.yes_people &&
      c.no_people === top.no_people,
  );
  if (tied.length > 1) return { status: "tie", leaders: tied };
  return { status: "lead", leaders: [top] };
}

/** Round-2 lock: people-weighted votes for one item meet majorityNeed. */
export function isRound2Locked(
  itemPeople: number,
  groupPeople: number,
): boolean {
  return itemPeople >= majorityNeed(groupPeople);
}

export interface ItineraryItem {
  id: string;
  trip_id: string;
  option_id: string | null;
  day_date: string;
  slot_label: string | null;
  sort_order: number;
  /** Wedding / booked anchors and round-2 locks stay put when true. */
  locked: boolean;
  created_by: string | null;
  created_at: string;
}

export interface ItemNote {
  id: string;
  trip_id: string;
  item_id: string;
  member_id: string;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface Expense {
  id: string;
  trip_id: string;
  description: string;
  category: string;
  amount_minor: number;
  currency: string;
  expense_date: string;
  split_method: ExpenseSplitMethod;
  /** PM alias: equal|exact|shares|percent. party_size maps to shares. */
  split_mode: ExpenseSplitMode;
  paid_by_member_id: string | null;
  created_by_member_id: string;
  receipt_url: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ExpenseSplit {
  id: string;
  trip_id: string;
  expense_id: string;
  member_id: string;
  owed_minor: number;
  weight: number | null;
  /** PM alias for weight (shares / percent / party_size). */
  share_weight: number | null;
  created_at: string;
}

export type AgentJobKind =
  | "cover_generate"
  | "avatar_generate"
  | "guide_import"
  | "memory_ingest"
  | "payment_sync";

export type AgentJobStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled"
  | "dead";

export interface AgentJob {
  id: string;
  trip_id: string | null;
  user_id: string | null;
  kind: AgentJobKind;
  payload: Record<string, unknown>;
  status: AgentJobStatus;
  attempts: number;
  idempotency_key: string;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

/** Stripe webhook dedupe row; event_id is the primary key. */
export interface StripeWebhookEvent {
  event_id: string;
  event_type: string;
  livemode: boolean;
  payload: Record<string, unknown>;
  processed_at: string;
  payment_request_id: string | null;
  trip_id: string | null;
  created_at: string;
}

/**
 * Day-1 HydraDB config for MemoryProvider.
 * Namespaces: trip_<id> (group-chat temporal memory), user_<id> (cross-trip).
 * Postgres agent_memories remains fallback/mirror when postgresMirror is true.
 */
export interface HydraDbMemoryConfig {
  /** e.g. "trip_" → namespace trip_<uuid> */
  trip_namespace_prefix: string;
  /** e.g. "user_" → namespace user_<uuid> */
  user_namespace_prefix: string;
  /** Dual-write + recall fallback against Postgres agent_memories. */
  postgres_mirror: boolean;
  /** Optional HydraDB project / bucket identifier (wired when infra turns on). */
  project_id?: string | null;
  region?: string | null;
}

export function hydraTripNamespace(
  tripId: string,
  config: Pick<HydraDbMemoryConfig, "trip_namespace_prefix"> = {
    trip_namespace_prefix: "trip_",
  },
): string {
  return `${config.trip_namespace_prefix}${tripId}`;
}

export function hydraUserNamespace(
  userId: string,
  config: Pick<HydraDbMemoryConfig, "user_namespace_prefix"> = {
    user_namespace_prefix: "user_",
  },
): string {
  return `${config.user_namespace_prefix}${userId}`;
}

export const DEFAULT_HYDRA_DB_MEMORY_CONFIG: HydraDbMemoryConfig = {
  trip_namespace_prefix: "trip_",
  user_namespace_prefix: "user_",
  postgres_mirror: true,
  project_id: null,
  region: null,
};

export interface SpendingPool {
  id: string;
  trip_id: string;
  name: string;
  currency: string;
  balance_minor: number;
  status: SpendingPoolStatus;
  created_by_member_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentRequest {
  id: string;
  trip_id: string;
  flow_mode: PaymentFlowMode;
  status: PaymentRequestStatus;
  amount_minor: number;
  currency: string;
  description: string | null;
  sponsor_member_id: string | null;
  settlement_kind: SettlementKind | null;
  pool_id: string | null;
  item_id: string | null;
  expense_id: string | null;
  split_plan_json: SplitPlanLine[];
  idempotency_key: string;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  checkout_url: string | null;
  created_by_member_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}

export interface LedgerEntry {
  id: string;
  trip_id: string;
  entry_type: LedgerEntryType;
  amount_minor: number;
  currency: string;
  credit_member_id: string | null;
  debit_member_id: string | null;
  pool_id: string | null;
  payment_request_id: string | null;
  expense_id: string | null;
  external_ref: string | null;
  idempotency_key: string;
  memo: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Split plan (shared by chat agent + web API)
// ---------------------------------------------------------------------------

export interface SplitPlanMemberInput {
  member_id: string;
  party_size: number;
  display_name?: string;
}

export interface SplitPlanLine {
  member_id: string;
  party_size: number;
  amount_minor: number;
  display_name?: string;
}

export interface SplitPlanResult {
  flow_mode: PaymentFlowMode;
  currency: string;
  total_amount_minor: number;
  lines: SplitPlanLine[];
  sponsor_member_id: string | null;
  settlement_kind: SettlementKind | null;
  pool_id: string | null;
}

export interface ComputeSplitPlanInput {
  flow_mode: PaymentFlowMode;
  amount_minor: number;
  currency: string;
  members: SplitPlanMemberInput[];
  /** Required when flow_mode is single_payer. */
  sponsor_member_id?: string | null;
  /** iou = group owes sponsor later; gift = no repayment. Default iou. */
  settlement_kind?: SettlementKind | null;
  /** Required when flow_mode is pool_topup. */
  pool_id?: string | null;
}

/**
 * Pure split planner used by /api/payments/requests and channel agents.
 * Remainder cents go to the first members in input order so totals always match.
 */
export function computeSplitPlan(input: ComputeSplitPlanInput): SplitPlanResult {
  const amount = Math.trunc(input.amount_minor);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("amount_minor must be a non-negative integer");
  }
  if (!/^[A-Z]{3}$/i.test(input.currency)) {
    throw new Error("currency must be an ISO 4217 code");
  }
  const currency = input.currency.toUpperCase();

  if (input.flow_mode === "pool_topup") {
    if (!input.pool_id) {
      throw new Error("pool_id is required for pool_topup");
    }
    return {
      flow_mode: "pool_topup",
      currency,
      total_amount_minor: amount,
      lines: [],
      sponsor_member_id: null,
      settlement_kind: null,
      pool_id: input.pool_id,
    };
  }

  if (input.flow_mode === "single_payer") {
    if (!input.sponsor_member_id) {
      throw new Error("sponsor_member_id is required for single_payer");
    }
    const sponsor = input.members.find(
      (m) => m.member_id === input.sponsor_member_id,
    );
    const partySize = Math.max(1, sponsor?.party_size ?? 1);
    return {
      flow_mode: "single_payer",
      currency,
      total_amount_minor: amount,
      lines: [
        {
          member_id: input.sponsor_member_id,
          party_size: partySize,
          amount_minor: amount,
          display_name: sponsor?.display_name,
        },
      ],
      sponsor_member_id: input.sponsor_member_id,
      settlement_kind: input.settlement_kind ?? "iou",
      pool_id: null,
    };
  }

  // per_person_split: weight by party_size
  if (input.members.length === 0) {
    throw new Error("members are required for per_person_split");
  }

  const weights = input.members.map((m) => {
    const size = Math.trunc(m.party_size);
    if (!Number.isFinite(size) || size < 1) {
      throw new Error(`invalid party_size for member ${m.member_id}`);
    }
    return size;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const baseShares = weights.map((w) => Math.floor((amount * w) / totalWeight));
  let remainder = amount - baseShares.reduce((a, b) => a + b, 0);

  const lines: SplitPlanLine[] = input.members.map((m, i) => {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    return {
      member_id: m.member_id,
      party_size: weights[i],
      amount_minor: baseShares[i] + extra,
      display_name: m.display_name,
    };
  });

  return {
    flow_mode: "per_person_split",
    currency,
    total_amount_minor: amount,
    lines,
    sponsor_member_id: null,
    settlement_kind: null,
    pool_id: null,
  };
}

// ---------------------------------------------------------------------------
// Share code helpers (align with /t/<code> product format)
// ---------------------------------------------------------------------------

/** Crockford-safe alphabet: no 0/O/1/I/L. */
export const SHARE_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

export function normalizeShareCode(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
}

export function shareCodeLookupKey(raw: string): string {
  return normalizeShareCode(raw).replace(/-/g, "");
}

export function formatShareCodeDisplay(shareCode: string): string {
  return normalizeShareCode(shareCode).toUpperCase();
}

export function buildJoinUrl(
  shareCode: string,
  origin = "https://travis.run",
): string {
  return `${origin.replace(/\/$/, "")}/t/${normalizeShareCode(shareCode)}`;
}

/**
 * Mint a share code: optional 2-4 letter prefix + 8-char crypto hash.
 * Example: mad-9k4x7p2q
 */
export function mintShareCode(
  destination?: string | null,
  randomBytes: (size: number) => Uint8Array = defaultRandomBytes,
): string {
  const hash = encodeAlphabet(randomBytes(8), 8);
  const prefix = destinationPrefix(destination);
  return prefix ? `${prefix}-${hash}` : hash;
}

function destinationPrefix(destination?: string | null): string | null {
  if (!destination) return null;
  const letters = destination.toLowerCase().replace(/[^a-z]/g, "");
  if (letters.length < 2) return null;
  return letters.slice(0, Math.min(3, letters.length));
}

function encodeAlphabet(bytes: Uint8Array, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += SHARE_CODE_ALPHABET[bytes[i % bytes.length] % SHARE_CODE_ALPHABET.length];
  }
  return out;
}

// ---------------------------------------------------------------------------
// AI visuals helpers
// ---------------------------------------------------------------------------

export interface CoverPromptInput {
  destination?: string | null;
  occasion?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  crew_count?: number | null;
  vibe?: string | null;
}

/** Assemble a trip cover prompt after destination / occasion / crew are gathered. */
export function buildCoverPrompt(input: CoverPromptInput): string {
  const parts: string[] = ["Cinematic travel cover photo"];
  if (input.destination?.trim()) {
    parts.push(`of ${input.destination.trim()}`);
  }
  if (input.occasion?.trim()) {
    parts.push(`for a ${input.occasion.trim()}`);
  }
  if (input.start_date || input.end_date) {
    const range = [input.start_date, input.end_date].filter(Boolean).join(" to ");
    parts.push(`(${range})`);
  }
  if (input.crew_count && input.crew_count > 0) {
    parts.push(`with a crew of ${input.crew_count}`);
  }
  if (input.vibe?.trim()) {
    parts.push(`mood: ${input.vibe.trim()}`);
  }
  parts.push("no text overlay, natural light, editorial style");
  return parts.join(", ");
}

/** True when enough trip detail exists to enqueue AI cover generation. */
export function canGenerateTripCover(input: CoverPromptInput): boolean {
  return Boolean(input.destination?.trim());
}

function defaultRandomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  // Deterministic fallback only for non-crypto environments (tests / SSR stubs).
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 37 + 11) % 256;
  return bytes;
}

// ---------------------------------------------------------------------------
// Factories (in-memory / dry-run scaffolding; ids are caller-supplied or random)
// ---------------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, "0")}`;
}

export function createProfile(
  input: Partial<Profile> & Pick<Profile, "id" | "display_name">,
): Profile {
  const ts = nowIso();
  return {
    id: input.id,
    display_name: input.display_name,
    avatar_url: input.avatar_url ?? null,
    avatar_source: input.avatar_source ?? "oauth",
    avatar_prompt: input.avatar_prompt ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    home_currency: (input.home_currency ?? "USD").toUpperCase(),
    locale: input.locale ?? "en",
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createTrip(
  input: Partial<Trip> & Pick<Trip, "owner_id" | "name">,
): Trip {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    owner_id: input.owner_id,
    share_code: input.share_code ?? mintShareCode(input.destination),
    name: input.name,
    destination: input.destination ?? null,
    occasion: input.occasion ?? null,
    vibe: input.vibe ?? null,
    currency: (input.currency ?? "USD").toUpperCase(),
    status: input.status ?? "draft",
    start_date: input.start_date ?? null,
    end_date: input.end_date ?? null,
    cover_image_url: input.cover_image_url ?? null,
    cover_source: input.cover_source ?? "default",
    cover_status: input.cover_status ?? "idle",
    cover_prompt: input.cover_prompt ?? null,
    metadata: input.metadata ?? {},
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createTripMember(
  input: Partial<TripMember> &
    Pick<TripMember, "trip_id" | "display_name">,
): TripMember {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    user_id: input.user_id ?? null,
    slot_label: input.slot_label ?? null,
    display_name: input.display_name,
    party_size: input.party_size ?? 1,
    role: input.role ?? (input.user_id ? "member" : "guest"),
    is_captain: input.is_captain ?? input.role === "captain",
    photo_url: input.photo_url ?? null,
    avatar_source: input.avatar_source ?? null,
    avatar_prompt: input.avatar_prompt ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    color: input.color ?? null,
    joined_at: input.joined_at ?? ts,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createVisualGenerationJob(
  input: Partial<VisualGenerationJob> &
    Pick<VisualGenerationJob, "kind" | "prompt">,
): VisualGenerationJob {
  const ts = nowIso();
  if (input.kind === "trip_cover" && !input.trip_id) {
    throw new Error("trip_id is required for trip_cover jobs");
  }
  if (
    input.kind === "profile_avatar" &&
    !input.user_id &&
    !input.member_id
  ) {
    throw new Error("user_id or member_id is required for profile_avatar jobs");
  }
  return {
    id: input.id ?? newId(),
    kind: input.kind,
    trip_id: input.trip_id ?? null,
    user_id: input.user_id ?? null,
    member_id: input.member_id ?? null,
    prompt: input.prompt,
    status: input.status ?? "queued",
    result_url: input.result_url ?? null,
    error_message: input.error_message ?? null,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
    completed_at: input.completed_at ?? null,
  };
}

/** Mark a trip as generating a cover and attach the prompt (in-memory). */
export function beginTripCoverGeneration(
  trip: Trip,
  crewCount?: number | null,
): { trip: Trip; job: VisualGenerationJob } {
  const prompt =
    trip.cover_prompt ??
    buildCoverPrompt({
      destination: trip.destination,
      occasion: trip.occasion,
      start_date: trip.start_date,
      end_date: trip.end_date,
      crew_count: crewCount,
      vibe: trip.vibe,
    });
  const ts = nowIso();
  const nextTrip: Trip = {
    ...trip,
    cover_prompt: prompt,
    cover_status: "generating",
    updated_at: ts,
  };
  const job = createVisualGenerationJob({
    kind: "trip_cover",
    trip_id: trip.id,
    user_id: trip.owner_id,
    prompt,
    status: "queued",
  });
  return { trip: nextTrip, job };
}

export function createGuestSession(
  input: Partial<GuestSession> &
    Pick<GuestSession, "trip_id" | "member_id" | "token_hash" | "expires_at">,
): GuestSession {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    member_id: input.member_id,
    token_hash: input.token_hash,
    expires_at: input.expires_at,
    claimed_at: input.claimed_at ?? null,
    claimed_user_id: input.claimed_user_id ?? null,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createChannelBinding(
  input: Partial<ChannelBinding> &
    Pick<ChannelBinding, "trip_id" | "platform" | "external_chat_id">,
): ChannelBinding {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    platform: input.platform,
    external_chat_id: input.external_chat_id,
    bound_by_member_id: input.bound_by_member_id ?? null,
    metadata: input.metadata ?? {},
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createTripItem(
  input: Partial<TripItem> &
    Pick<TripItem, "trip_id" | "item_type" | "title">,
): TripItem {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    item_type: input.item_type,
    title: input.title,
    subtitle: input.subtitle ?? null,
    provider: input.provider ?? null,
    provider_ref: input.provider_ref ?? null,
    url: input.url ?? null,
    image_url: input.image_url ?? null,
    amount_minor: input.amount_minor ?? null,
    currency: input.currency ? input.currency.toUpperCase() : null,
    price_per_person: input.price_per_person ?? false,
    status: input.status ?? "proposed",
    data_json: input.data_json ?? {},
    added_by_member_id: input.added_by_member_id ?? null,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createVote(
  input: Partial<Vote> &
    Pick<Vote, "trip_id" | "item_id" | "member_id" | "value">,
): Vote {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    item_id: input.item_id,
    member_id: input.member_id,
    value: input.value,
    comment: input.comment ?? null,
    proposed_time: input.proposed_time ?? null,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createItineraryItem(
  input: Partial<ItineraryItem> & Pick<ItineraryItem, "trip_id" | "day_date">,
): ItineraryItem {
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    option_id: input.option_id ?? null,
    day_date: input.day_date,
    slot_label: input.slot_label ?? null,
    sort_order: input.sort_order ?? 0,
    locked: input.locked ?? false,
    created_by: input.created_by ?? null,
    created_at: input.created_at ?? nowIso(),
  };
}

export function createItemNote(
  input: Partial<ItemNote> &
    Pick<ItemNote, "trip_id" | "item_id" | "member_id" | "body">,
): ItemNote {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    item_id: input.item_id,
    member_id: input.member_id,
    body: input.body,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createExpense(
  input: Partial<Expense> &
    Pick<
      Expense,
      "trip_id" | "description" | "amount_minor" | "currency" | "created_by_member_id"
    >,
): Expense {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    description: input.description,
    category: input.category ?? "general",
    amount_minor: Math.trunc(input.amount_minor),
    currency: input.currency.toUpperCase(),
    expense_date: input.expense_date ?? ts.slice(0, 10),
    split_method: input.split_method ?? "equal",
    split_mode: input.split_mode ?? splitModeFromMethod(input.split_method ?? "equal"),
    paid_by_member_id: input.paid_by_member_id ?? null,
    created_by_member_id: input.created_by_member_id,
    receipt_url: input.receipt_url ?? null,
    metadata: input.metadata ?? {},
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
    deleted_at: input.deleted_at ?? null,
  };
}

export function createExpenseSplit(
  input: Partial<ExpenseSplit> &
    Pick<ExpenseSplit, "trip_id" | "expense_id" | "member_id" | "owed_minor">,
): ExpenseSplit {
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    expense_id: input.expense_id,
    member_id: input.member_id,
    owed_minor: Math.trunc(input.owed_minor),
    weight: input.weight ?? input.share_weight ?? null,
    share_weight: input.share_weight ?? input.weight ?? null,
    created_at: input.created_at ?? nowIso(),
  };
}

export function createAgentJob(
  input: Partial<AgentJob> &
    Pick<AgentJob, "kind" | "idempotency_key">,
): AgentJob {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id ?? null,
    user_id: input.user_id ?? null,
    kind: input.kind,
    payload: input.payload ?? {},
    status: input.status ?? "queued",
    attempts: input.attempts ?? 0,
    idempotency_key: input.idempotency_key,
    last_error: input.last_error ?? null,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
    started_at: input.started_at ?? null,
    completed_at: input.completed_at ?? null,
  };
}

export function createStripeWebhookEvent(
  input: Partial<StripeWebhookEvent> &
    Pick<StripeWebhookEvent, "event_id" | "event_type">,
): StripeWebhookEvent {
  const ts = nowIso();
  return {
    event_id: input.event_id,
    event_type: input.event_type,
    livemode: input.livemode ?? false,
    payload: input.payload ?? {},
    processed_at: input.processed_at ?? ts,
    payment_request_id: input.payment_request_id ?? null,
    trip_id: input.trip_id ?? null,
    created_at: input.created_at ?? ts,
  };
}

export function createSpendingPool(
  input: Partial<SpendingPool> & Pick<SpendingPool, "trip_id" | "currency">,
): SpendingPool {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    name: input.name ?? "Trip pool",
    currency: input.currency.toUpperCase(),
    balance_minor: input.balance_minor ?? 0,
    status: input.status ?? "open",
    created_by_member_id: input.created_by_member_id ?? null,
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
  };
}

export function createPaymentRequest(
  input: Partial<PaymentRequest> &
    Pick<
      PaymentRequest,
      "trip_id" | "flow_mode" | "amount_minor" | "currency" | "idempotency_key"
    >,
): PaymentRequest {
  const ts = nowIso();
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    flow_mode: input.flow_mode,
    status: input.status ?? "pending",
    amount_minor: Math.trunc(input.amount_minor),
    currency: input.currency.toUpperCase(),
    description: input.description ?? null,
    sponsor_member_id: input.sponsor_member_id ?? null,
    settlement_kind: input.settlement_kind ?? null,
    pool_id: input.pool_id ?? null,
    item_id: input.item_id ?? null,
    expense_id: input.expense_id ?? null,
    split_plan_json: input.split_plan_json ?? [],
    idempotency_key: input.idempotency_key,
    stripe_checkout_session_id: input.stripe_checkout_session_id ?? null,
    stripe_payment_intent_id: input.stripe_payment_intent_id ?? null,
    checkout_url: input.checkout_url ?? null,
    created_by_member_id: input.created_by_member_id ?? null,
    metadata: input.metadata ?? {},
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
    paid_at: input.paid_at ?? null,
  };
}

export function createLedgerEntry(
  input: Partial<LedgerEntry> &
    Pick<
      LedgerEntry,
      "trip_id" | "entry_type" | "amount_minor" | "currency" | "idempotency_key"
    >,
): LedgerEntry {
  const amount = Math.trunc(input.amount_minor);
  if (amount === 0) {
    throw new Error("ledger amount_minor must be non-zero");
  }
  return {
    id: input.id ?? newId(),
    trip_id: input.trip_id,
    entry_type: input.entry_type,
    amount_minor: amount,
    currency: input.currency.toUpperCase(),
    credit_member_id: input.credit_member_id ?? null,
    debit_member_id: input.debit_member_id ?? null,
    pool_id: input.pool_id ?? null,
    payment_request_id: input.payment_request_id ?? null,
    expense_id: input.expense_id ?? null,
    external_ref: input.external_ref ?? null,
    idempotency_key: input.idempotency_key,
    memo: input.memo ?? null,
    metadata: input.metadata ?? {},
    created_at: input.created_at ?? nowIso(),
  };
}

/** Claim helper: attach auth user to an existing guest member row (in-memory). */
export function claimGuestMember(
  member: TripMember,
  session: GuestSession,
  userId: string,
  claimedAt = nowIso(),
): { member: TripMember; session: GuestSession } {
  if (session.member_id !== member.id) {
    throw new Error("guest session does not match member");
  }
  if (session.claimed_at || session.claimed_user_id) {
    if (session.claimed_user_id === userId) {
      return { member, session };
    }
    throw new Error("guest session already claimed by another user");
  }
  if (member.user_id && member.user_id !== userId) {
    throw new Error("member already linked to another user");
  }
  return {
    member: {
      ...member,
      user_id: userId,
      role: member.role === "captain" ? "captain" : "member",
      updated_at: claimedAt,
    },
    session: {
      ...session,
      claimed_at: claimedAt,
      claimed_user_id: userId,
      updated_at: claimedAt,
    },
  };
}

// ---------------------------------------------------------------------------
// Trip Intelligence: vendor-agnostic MemoryProvider
// Day-1 primary: HydraDB (see HydraDbMemoryConfig).
// Fallback/mirror: Postgres agent_memories. Optional later: Zep/Graphiti, Mem0.
// ---------------------------------------------------------------------------

export interface AgentMemoryIngestInput {
  scope: AgentMemoryScope;
  user_id?: string | null;
  trip_id?: string | null;
  kind: AgentMemoryKind;
  content: string;
  source_channel: AgentMemorySourceChannel;
  confidence?: number;
  metadata?: Record<string, unknown>;
  embedding?: number[] | null;
}

export interface AgentMemoryRecallQuery {
  scope: AgentMemoryScope;
  user_id?: string | null;
  trip_id?: string | null;
  kinds?: AgentMemoryKind[];
  /** Free-text hint for future semantic / FTS ranking. */
  query?: string | null;
  limit?: number;
  include_superseded?: boolean;
}

/**
 * Vendor-agnostic agent memory port.
 * Day-1: HydraDB primary + optional Postgres mirror (postgres_mirror).
 */
export interface MemoryProvider {
  ingest(input: AgentMemoryIngestInput): Promise<AgentMemory>;
  recall(query: AgentMemoryRecallQuery): Promise<AgentMemory[]>;
  supersede(
    memoryId: string,
    replacement: AgentMemoryIngestInput,
  ): Promise<AgentMemory>;
}

export function createAgentMemory(
  input: Partial<AgentMemory> &
    Pick<AgentMemory, "scope" | "kind" | "content" | "source_channel">,
): AgentMemory {
  const ts = nowIso();
  if (input.scope === "user" && !input.user_id) {
    throw new Error("user_id is required for user-scoped memories");
  }
  if (input.scope === "trip" && !input.trip_id) {
    throw new Error("trip_id is required for trip-scoped memories");
  }
  const confidence = input.confidence ?? 1;
  if (confidence < 0 || confidence > 1) {
    throw new Error("confidence must be between 0 and 1");
  }
  return {
    id: input.id ?? newId(),
    scope: input.scope,
    user_id: input.user_id ?? null,
    trip_id: input.trip_id ?? null,
    kind: input.kind,
    content: input.content,
    source_channel: input.source_channel,
    confidence,
    superseded_by: input.superseded_by ?? null,
    metadata: input.metadata ?? {},
    created_at: input.created_at ?? ts,
    updated_at: input.updated_at ?? ts,
    embedding: input.embedding ?? null,
  };
}

/**
 * In-memory MemoryProvider for dry-run / tests.
 * Mirrors HydraDB/Postgres semantics: active = superseded_by IS NULL;
 * supersede inserts replacement then links the prior row.
 *
 * Day-1 wiring:
 * - HydraDB namespaces via hydraTripNamespace / hydraUserNamespace
 * - Optional dual-write to agent_memories when postgres_mirror is true
 * - recall prefers HydraDB, falls back to Postgres on outage
 */
export class InMemoryMemoryProvider implements MemoryProvider {
  private readonly rows = new Map<string, AgentMemory>();

  async ingest(input: AgentMemoryIngestInput): Promise<AgentMemory> {
    const row = createAgentMemory({
      scope: input.scope,
      user_id: input.user_id,
      trip_id: input.trip_id,
      kind: input.kind,
      content: input.content,
      source_channel: input.source_channel,
      confidence: input.confidence,
      metadata: input.metadata,
      embedding: input.embedding,
    });
    this.rows.set(row.id, row);
    return row;
  }

  async recall(query: AgentMemoryRecallQuery): Promise<AgentMemory[]> {
    const limit = Math.max(1, query.limit ?? 20);
    const kinds = query.kinds?.length ? new Set(query.kinds) : null;
    const needle = query.query?.trim().toLowerCase() ?? "";

    const matches = [...this.rows.values()].filter((row) => {
      if (row.scope !== query.scope) return false;
      if (!query.include_superseded && row.superseded_by) return false;
      if (query.scope === "user" && row.user_id !== query.user_id) return false;
      if (query.scope === "trip" && row.trip_id !== query.trip_id) return false;
      if (kinds && !kinds.has(row.kind)) return false;
      if (needle && !row.content.toLowerCase().includes(needle)) return false;
      return true;
    });

    matches.sort((a, b) => {
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return b.created_at.localeCompare(a.created_at);
    });
    return matches.slice(0, limit);
  }

  async supersede(
    memoryId: string,
    replacement: AgentMemoryIngestInput,
  ): Promise<AgentMemory> {
    const prior = this.rows.get(memoryId);
    if (!prior) {
      throw new Error(`memory not found: ${memoryId}`);
    }
    if (prior.superseded_by) {
      throw new Error(`memory already superseded: ${memoryId}`);
    }
    const next = await this.ingest(replacement);
    const ts = nowIso();
    this.rows.set(memoryId, {
      ...prior,
      superseded_by: next.id,
      updated_at: ts,
    });
    return next;
  }
}
