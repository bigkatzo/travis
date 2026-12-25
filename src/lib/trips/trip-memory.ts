/**
 * Trip Intelligence memory bridge for Create Trip + Travis chat.
 *
 * Uses vendor-agnostic MemoryProvider (InMemoryMemoryProvider day-1).
 * Ready to dual-write HydraDB + Postgres agent_memories when infra is on.
 * Local demo mirrors rows onto DemoStore.agentMemories and trip.extractedJson.memory.
 */

import {
  InMemoryMemoryProvider,
  hydraTripNamespace,
  type AgentMemory,
  type AgentMemoryIngestInput,
  type AgentMemoryKind,
  type MemoryProvider,
} from "@/lib/travis-schema";
import type {
  DateFlexibility,
  GroupMakeup,
  StayStyle,
  BudgetFeel,
  TripIntakeContext,
} from "@/lib/trips/intake-types";
import { mergeIntakeContext } from "@/lib/trips/intake-types";

/** Metadata key used to upsert/supersede by logical intake field. */
export type IntakeMemoryField =
  | "concept"
  | "destination"
  | "destinations"
  | "destinationMode"
  | "destinationVibe"
  | "occasion"
  | "durationDays"
  | "dateRange"
  | "dateFlexibility"
  | "travelerCount"
  | "groupMakeup"
  | "stayStyle"
  | "budgetFeel"
  | "interests"
  | "constraints"
  | "name";

export type TripMemorySnapshot = {
  id: string;
  scope: "trip" | "user";
  trip_id: string | null;
  user_id: string | null;
  kind: AgentMemoryKind;
  content: string;
  source_channel: "app" | "whatsapp" | "telegram" | "web";
  confidence: number;
  superseded_by: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

const FIELD_KIND: Record<IntakeMemoryField, AgentMemoryKind> = {
  concept: "context",
  destination: "context",
  destinations: "decision",
  destinationMode: "decision",
  destinationVibe: "context",
  occasion: "context",
  durationDays: "decision",
  dateRange: "decision",
  dateFlexibility: "decision",
  travelerCount: "decision",
  groupMakeup: "decision",
  stayStyle: "preference",
  budgetFeel: "preference",
  interests: "preference",
  constraints: "constraint",
  name: "context",
};

/** Process-local provider (server API + client share shape; demo also mirrors to store). */
let sharedProvider: MemoryProvider | null = null;

export function getTripMemoryProvider(): MemoryProvider {
  if (!sharedProvider) {
    sharedProvider = new InMemoryMemoryProvider();
  }
  return sharedProvider;
}

/** Test / reset helper. */
export function resetTripMemoryProvider(provider?: MemoryProvider): void {
  sharedProvider = provider ?? new InMemoryMemoryProvider();
}

export function toMemorySnapshot(row: AgentMemory): TripMemorySnapshot {
  return {
    id: row.id,
    scope: row.scope,
    trip_id: row.trip_id,
    user_id: row.user_id,
    kind: row.kind,
    content: row.content,
    source_channel: row.source_channel,
    confidence: row.confidence,
    superseded_by: row.superseded_by,
    metadata: row.metadata || {},
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function snapshotToAgentMemory(s: TripMemorySnapshot): AgentMemory {
  return {
    id: s.id,
    scope: s.scope,
    trip_id: s.trip_id,
    user_id: s.user_id,
    kind: s.kind,
    content: s.content,
    source_channel: s.source_channel,
    confidence: s.confidence,
    superseded_by: s.superseded_by,
    metadata: s.metadata || {},
    created_at: s.created_at,
    updated_at: s.updated_at,
    embedding: null,
  };
}

/** Seed the in-memory provider from persisted snapshots (e.g. demo store). */
export async function hydrateTripMemoryProvider(
  snapshots: TripMemorySnapshot[],
  provider: MemoryProvider = getTripMemoryProvider(),
): Promise<void> {
  // InMemoryMemoryProvider has no bulk import; re-ingest active rows only.
  for (const snap of snapshots) {
    if (snap.superseded_by) continue;
    await provider.ingest({
      scope: snap.scope,
      trip_id: snap.trip_id,
      user_id: snap.user_id,
      kind: snap.kind,
      content: snap.content,
      source_channel: snap.source_channel,
      confidence: snap.confidence,
      metadata: {
        ...snap.metadata,
        hydrated_from: snap.id,
      },
    });
  }
}

export async function recallTripMemories(
  tripId: string,
  provider: MemoryProvider = getTripMemoryProvider(),
): Promise<TripMemorySnapshot[]> {
  const rows = await provider.recall({
    scope: "trip",
    trip_id: tripId,
    limit: 80,
  });
  return rows.map(toMemorySnapshot);
}

function fieldFromMemory(row: TripMemorySnapshot): IntakeMemoryField | null {
  const f = row.metadata?.intake_field;
  if (typeof f === "string" && f in FIELD_KIND) return f as IntakeMemoryField;
  return null;
}

/** Rebuild intake context from active trip memories (does not invent values). */
export function intakeContextFromMemories(
  memories: TripMemorySnapshot[],
): Partial<TripIntakeContext> {
  const active = memories.filter((m) => !m.superseded_by);
  const patch: Partial<TripIntakeContext> = {};
  const notes: string[] = [];

  for (const row of active) {
    const field = fieldFromMemory(row);
    const value = row.metadata?.value;
    if (!field) {
      if (row.kind === "constraint") notes.push(row.content);
      continue;
    }
    switch (field) {
      case "destination":
        if (typeof value === "string") patch.destination = value;
        break;
      case "destinations":
        if (Array.isArray(value)) {
          patch.destinations = value.filter(
            (x) => typeof x === "string",
          ) as string[];
        }
        break;
      case "destinationMode":
        if (value === "single" || value === "multi" || value === "open") {
          patch.destinationMode = value;
        }
        break;
      case "destinationVibe":
        if (typeof value === "string") patch.destinationVibe = value;
        break;
      case "occasion":
        if (typeof value === "string") patch.occasion = value;
        break;
      case "durationDays":
        if (typeof value === "number") patch.durationDays = value;
        break;
      case "dateRange":
        if (value && typeof value === "object") {
          patch.dateRange = value as TripIntakeContext["dateRange"];
        } else if (typeof value === "string") {
          patch.dateRange = { label: value };
        }
        break;
      case "dateFlexibility":
        if (typeof value === "string") {
          patch.dateFlexibility = value as DateFlexibility;
        }
        break;
      case "travelerCount":
        if (typeof value === "number") patch.travelerCount = value;
        break;
      case "groupMakeup":
        if (typeof value === "string") {
          patch.groupMakeup = value as GroupMakeup;
        }
        break;
      case "stayStyle":
        if (typeof value === "string") patch.stayStyle = value as StayStyle;
        break;
      case "budgetFeel":
        if (typeof value === "string") patch.budgetFeel = value as BudgetFeel;
        break;
      case "interests":
        if (Array.isArray(value)) {
          patch.interests = value.filter((x) => typeof x === "string") as string[];
        }
        break;
      case "name":
        if (typeof value === "string") patch.name = value;
        break;
      case "concept":
        notes.push(row.content);
        break;
      case "constraints":
        notes.push(typeof value === "string" ? value : row.content);
        break;
      default:
        break;
    }
  }

  if (notes.length) patch.notes = notes;
  return patch;
}

/** Merge recalled memories under live context (live wins on conflict). */
export function mergeContextWithMemories(
  live: TripIntakeContext,
  memories: TripMemorySnapshot[],
): TripIntakeContext {
  const fromMem = intakeContextFromMemories(memories);
  // Memory fills gaps; live context always wins when set.
  const base: TripIntakeContext = {
    destinations: fromMem.destinations || [],
    interests: fromMem.interests || [],
    notes: fromMem.notes || [],
    destination: fromMem.destination,
    destinationMode: fromMem.destinationMode,
    destinationVibe: fromMem.destinationVibe,
    occasion: fromMem.occasion,
    durationDays: fromMem.durationDays,
    dateRange: fromMem.dateRange,
    dateFlexibility: fromMem.dateFlexibility,
    travelerCount: fromMem.travelerCount,
    groupMakeup: fromMem.groupMakeup,
    stayStyle: fromMem.stayStyle,
    budgetFeel: fromMem.budgetFeel,
    name: fromMem.name,
  };
  return mergeIntakeContext(base, {
    destination: live.destination || fromMem.destination,
    destinations: live.destinations?.length
      ? live.destinations
      : fromMem.destinations || [],
    destinationMode: live.destinationMode || fromMem.destinationMode,
    destinationVibe: live.destinationVibe || fromMem.destinationVibe,
    occasion: live.occasion || fromMem.occasion,
    durationDays: live.durationDays ?? fromMem.durationDays,
    dateRange: live.dateRange || fromMem.dateRange,
    dateFlexibility: live.dateFlexibility || fromMem.dateFlexibility,
    travelerCount: live.travelerCount ?? fromMem.travelerCount,
    groupMakeup: live.groupMakeup || fromMem.groupMakeup,
    stayStyle: live.stayStyle || fromMem.stayStyle,
    budgetFeel: live.budgetFeel || fromMem.budgetFeel,
    name: live.name || fromMem.name,
    interests: live.interests?.length ? live.interests : fromMem.interests || [],
    notes: [...(fromMem.notes || []), ...(live.notes || [])],
  });
}

/**
 * Detect contradictions between a new patch and prior (memory-backed) context.
 * Returns short human flags; caller may supersede memory with the new choice.
 */
export function detectIntakeConflicts(
  prior: TripIntakeContext,
  patch: Partial<TripIntakeContext>,
): string[] {
  const conflicts: string[] = [];

  if (
    prior.dateFlexibility &&
    patch.dateFlexibility &&
    prior.dateFlexibility !== patch.dateFlexibility
  ) {
    conflicts.push("date_flexibility");
  }
  if (
    prior.stayStyle &&
    patch.stayStyle &&
    prior.stayStyle !== patch.stayStyle
  ) {
    conflicts.push("stay_style");
  }
  if (
    prior.groupMakeup &&
    patch.groupMakeup &&
    prior.groupMakeup !== patch.groupMakeup
  ) {
    conflicts.push("group_makeup");
  }
  if (
    prior.budgetFeel &&
    patch.budgetFeel &&
    prior.budgetFeel !== patch.budgetFeel
  ) {
    conflicts.push("budget_feel");
  }
  if (
    prior.destination &&
    patch.destination &&
    prior.destination.toLowerCase() !== patch.destination.toLowerCase()
  ) {
    conflicts.push("destination");
  }
  if (
    prior.travelerCount &&
    patch.travelerCount &&
    prior.travelerCount !== patch.travelerCount
  ) {
    conflicts.push("traveler_count");
  }
  if (
    prior.durationDays &&
    patch.durationDays &&
    prior.durationDays !== patch.durationDays
  ) {
    conflicts.push("duration");
  }

  return conflicts;
}

function contentForField(
  field: IntakeMemoryField,
  value: unknown,
  ctx: TripIntakeContext,
): string {
  switch (field) {
    case "concept":
      return String(value);
    case "destination":
      return `Destination: ${value}`;
    case "destinations":
      return `Stops: ${Array.isArray(value) ? value.join(" · ") : value}`;
    case "destinationMode":
      return `Destination mode: ${value}`;
    case "destinationVibe":
      return `Destination vibe: ${value}`;
    case "occasion":
      return `Occasion: ${value}`;
    case "durationDays":
      return `Trip length: ${value} days`;
    case "dateRange": {
      const label =
        value && typeof value === "object" && "label" in (value as object)
          ? String((value as { label?: string }).label || "")
          : String(value);
      return `Dates: ${label || "set"}`;
    }
    case "dateFlexibility":
      return `Date flexibility: ${value}`;
    case "travelerCount":
      return `Travelers: ${value}`;
    case "groupMakeup":
      return `Group: ${value}`;
    case "stayStyle":
      return `Stay: ${value}`;
    case "budgetFeel":
      return `Budget feel: ${value}`;
    case "interests":
      return `Focus: ${Array.isArray(value) ? value.join(", ") : value}`;
    case "constraints":
      return `Constraint: ${value}`;
    case "name":
      return `Trip name: ${value}`;
    default:
      return `${field}: ${JSON.stringify(value)} (${ctx.destination || "trip"})`;
  }
}

async function upsertFieldMemory(
  provider: MemoryProvider,
  tripId: string,
  field: IntakeMemoryField,
  value: unknown,
  ctx: TripIntakeContext,
  existing: TripMemorySnapshot[],
): Promise<TripMemorySnapshot> {
  const input: AgentMemoryIngestInput = {
    scope: "trip",
    trip_id: tripId,
    kind: FIELD_KIND[field],
    content: contentForField(field, value, ctx),
    source_channel: "app",
    confidence: 0.92,
    metadata: {
      intake_field: field,
      value,
      hydra_namespace: hydraTripNamespace(tripId),
    },
  };

  const prior = existing.find(
    (m) => !m.superseded_by && fieldFromMemory(m) === field,
  );

  if (prior) {
    const same =
      JSON.stringify(prior.metadata?.value) === JSON.stringify(value);
    if (same) return prior;
    const next = await provider.supersede(prior.id, input);
    return toMemorySnapshot(next);
  }

  const row = await provider.ingest(input);
  return toMemorySnapshot(row);
}

/** Persist every set field from a patch into MemoryProvider (superseding conflicts). */
export async function persistIntakePatchToMemory(
  tripId: string,
  patch: Partial<TripIntakeContext>,
  fullContext: TripIntakeContext,
  provider: MemoryProvider = getTripMemoryProvider(),
): Promise<TripMemorySnapshot[]> {
  const existing = await recallTripMemories(tripId, provider);
  const written: TripMemorySnapshot[] = [];

  const entries: Array<[IntakeMemoryField, unknown]> = [];
  if (patch.destination) entries.push(["destination", patch.destination]);
  if (patch.destinations) entries.push(["destinations", patch.destinations]);
  if (patch.destinationMode) {
    entries.push(["destinationMode", patch.destinationMode]);
  }
  if (patch.destinationVibe) {
    entries.push(["destinationVibe", patch.destinationVibe]);
  }
  if (patch.occasion) entries.push(["occasion", patch.occasion]);
  if (patch.durationDays != null) entries.push(["durationDays", patch.durationDays]);
  if (patch.dateRange) entries.push(["dateRange", patch.dateRange]);
  if (patch.dateFlexibility) {
    entries.push(["dateFlexibility", patch.dateFlexibility]);
  }
  if (patch.travelerCount != null) {
    entries.push(["travelerCount", patch.travelerCount]);
  }
  if (patch.groupMakeup) entries.push(["groupMakeup", patch.groupMakeup]);
  if (patch.stayStyle) entries.push(["stayStyle", patch.stayStyle]);
  if (patch.budgetFeel) entries.push(["budgetFeel", patch.budgetFeel]);
  if (patch.interests?.length) entries.push(["interests", patch.interests]);
  if (patch.name) entries.push(["name", patch.name]);
  if (patch.notes?.length) {
    for (const note of patch.notes) entries.push(["constraints", note]);
  }

  let working = existing;
  for (const [field, value] of entries) {
    const row = await upsertFieldMemory(
      provider,
      tripId,
      field,
      value,
      fullContext,
      working,
    );
    written.push(row);
    working = [
      ...working.map((m) =>
        fieldFromMemory(m) === field && !m.superseded_by
          ? { ...m, superseded_by: row.id }
          : m,
      ),
      row,
    ];
  }

  return written;
}

/** Save the opening trip concept as a durable context memory. */
export async function persistTripConcept(
  tripId: string,
  concept: string,
  provider: MemoryProvider = getTripMemoryProvider(),
): Promise<TripMemorySnapshot> {
  const existing = await recallTripMemories(tripId, provider);
  return upsertFieldMemory(
    provider,
    tripId,
    "concept",
    concept.trim(),
    { destinations: [], interests: [], notes: [] },
    existing,
  );
}

/** Compact memory bag stored on trip.extractedJson.memory for offline recall. */
export function buildTripMemoryBag(
  context: TripIntakeContext,
  memories: TripMemorySnapshot[],
): Record<string, unknown> {
  return {
    version: 1,
    intakeContext: context,
    memories: memories.filter((m) => !m.superseded_by),
    hydra_namespace: memories[0]?.trip_id
      ? hydraTripNamespace(memories[0].trip_id)
      : null,
    updatedAt: new Date().toISOString(),
  };
}

/** Load Travis chat memory for an existing trip (create page + dock chat). */
export async function loadTravisChatMemory(opts: {
  tripId: string;
  storeMemories?: TripMemorySnapshot[];
  provider?: MemoryProvider;
}): Promise<{
  memories: TripMemorySnapshot[];
  context: TripIntakeContext;
}> {
  const provider = opts.provider ?? getTripMemoryProvider();
  if (opts.storeMemories?.length) {
    await hydrateTripMemoryProvider(opts.storeMemories, provider);
  }
  const memories = await recallTripMemories(opts.tripId, provider);
  const fromMem = intakeContextFromMemories(memories);
  return {
    memories,
    context: {
      destinations: fromMem.destinations || [],
      interests: fromMem.interests || [],
      notes: fromMem.notes || [],
      ...fromMem,
    },
  };
}
