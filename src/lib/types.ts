export type VoteValue = "yes" | "maybe" | "no";

export type OptionType = "flight" | "stay" | "restaurant" | "activity" | "place";

export type SplitMethod = "equal" | "exact" | "percent" | "shares";

export type PreferenceKind = "must" | "preference" | "dealbreaker";
export type PreferenceStrength = "hard" | "soft";
export type PreferenceVisibility = "group" | "anonymous_group" | "private";

export type VoyagerExpression =
  | "idle"
  | "thinking"
  | "searching"
  | "found"
  | "concerned"
  | "waiting"
  | "celebrating"
  | "sleeping";

export type VoyagerPose = "cruise" | "bank" | "lift-off" | "hover";

export interface Profile {
  id: string;
  displayName: string;
  avatarUrl?: string;
  email?: string;
  phone?: string;
  homeCurrency: string;
  createdAt: string;
}

export interface TripMember {
  id: string;
  tripId: string;
  userId?: string | null;
  slotLabel: string;
  displayName: string;
  loreDescription?: string;
  role?: string;
  photoUrl?: string;
  igHandle?: string;
  phone?: string;
  email?: string;
  isLeader: boolean;
  joinedAt?: string | null;
  color: string;
  /** Seat weight for equal-per-person splits (couples = 2). */
  partySize?: number;
}

export interface Invite {
  id: string;
  tripId: string;
  token: string;
  createdBy: string;
  expiresAt?: string | null;
  maxUses?: number | null;
  uses: number;
  active: boolean;
}

export interface Trip {
  /** Stable primary key for the universal Trip/Project entity. */
  id: string;
  /**
   * Mass-ready crypto-hash invite code (case-insensitive).
   * Format: `<3-letter-prefix>-<8-char-hash>` (e.g. `mad-9k4x7p2q`).
   * Canonical share URL: `/t/<shareCode>`. Same code joins chat, /app, and /plan.
   */
  shareCode: string;
  ownerId: string;
  name: string;
  destination: string;
  occasion?: string;
  honoree?: string;
  startDate?: string;
  endDate?: string;
  dateFlexibility?: string;
  groupSize: number;
  budgetLevel?: string;
  vibe?: string;
  currency: string;
  status: "draft" | "planning" | "locked" | "archived";
  coverImageUrl?: string;
  intakeRawText?: string;
  extractedJson?: Record<string, unknown>;
  invitePinHash?: string | null;
  invitePinEnabled: boolean;
  createdAt: string;
}

export interface TripOption {
  id: string;
  tripId: string;
  type: OptionType;
  provider?: string;
  title: string;
  subtitle?: string;
  priceAmount?: number;
  priceCurrency?: string;
  pricePerPerson?: boolean;
  url?: string;
  imageUrl?: string;
  dataJson?: Record<string, unknown>;
  fetchedAt?: string;
  addedBy?: string;
}

export interface Vote {
  id: string;
  tripId: string;
  targetType: "option" | "proposal";
  targetId: string;
  memberId: string;
  value: VoteValue;
  comment?: string;
  updatedAt: string;
}

export interface Note {
  id: string;
  tripId: string;
  targetType: string;
  targetId: string;
  memberId: string;
  body: string;
  createdAt: string;
}

export interface Preference {
  id: string;
  tripId: string;
  memberId: string;
  kind: PreferenceKind;
  category: string;
  value: string;
  strength: PreferenceStrength;
  visibility: PreferenceVisibility;
  source: "quiz" | "assistant" | "manual";
}

export interface AssistantPreview {
  optionId: string;
  kind: OptionType;
  title: string;
  subtitle?: string;
  tag?: string;
  priceAmount?: number;
  priceCurrency?: string;
  imageUrl?: string;
}

export interface AssistantMessage {
  id: string;
  tripId: string;
  memberId: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
  previews?: AssistantPreview[];
}

export interface ExpensePayer {
  memberId: string;
  paidMinor: number;
}

export interface ExpenseSplit {
  memberId: string;
  owedMinor: number;
  weight?: number;
}

export interface Expense {
  id: string;
  tripId: string;
  description: string;
  category: string;
  amountMinor: number;
  currency: string;
  fxRateToTripCurrency: number;
  tripAmountMinor: number;
  expenseDate: string;
  splitMethod: SplitMethod;
  payers: ExpensePayer[];
  splits: ExpenseSplit[];
  createdBy: string;
  createdAt: string;
}

export interface Settlement {
  id: string;
  tripId: string;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: string;
  settledAt: string;
  recordedBy: string;
}

export interface Mission {
  id: string;
  tripId: string;
  memberId: string;
  type: string;
  label: string;
  status: "open" | "done";
  points: number;
}

export interface ActivityEvent {
  id: string;
  tripId: string;
  actorMemberId?: string;
  type: string;
  payload: Record<string, unknown>;
  source: "user" | "assistant" | "system";
  createdAt: string;
}

export interface IntakeQuestion {
  id: string;
  question: string;
  options: string[];
  allowFreeText: boolean;
  answer?: string;
}

/** Local mirror of MemoryProvider / agent_memories (HydraDB-ready). */
export interface TripAgentMemory {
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

export interface DemoStore {
  version: number;
  mode: "demo";
  currentUserId: string | null;
  profiles: Profile[];
  trips: Trip[];
  members: TripMember[];
  invites: Invite[];
  options: TripOption[];
  votes: Vote[];
  notes: Note[];
  preferences: Preference[];
  assistantMessages: AssistantMessage[];
  expenses: Expense[];
  settlements: Settlement[];
  missions: Mission[];
  activity: ActivityEvent[];
  /** Trip Intelligence memory mirror (agent_memories). */
  agentMemories: TripAgentMemory[];
  splashSeenAt?: string;
}
