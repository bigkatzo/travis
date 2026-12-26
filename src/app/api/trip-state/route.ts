import { NextRequest, NextResponse } from "next/server";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Shared per-trip state for Calendar items, Tab expenses, Roster, and locks.
 * Demo store under /tmp — localStorage remains the offline cache on the client.
 */

type TripBlob = {
  calendar?: unknown[];
  expenses?: unknown[];
  roster?: unknown[];
  locks?: Record<string, boolean>;
  party_size?: Record<string, number>;
  updatedAt?: string;
};

type Store = Record<string, TripBlob>;

const CACHE = join("/tmp", "travis-demo-trip-state-v1.json");

function load(): Store {
  try {
    if (existsSync(CACHE)) {
      return JSON.parse(readFileSync(CACHE, "utf8")) as Store;
    }
  } catch {
    /* ignore */
  }
  return {};
}

function save(store: Store) {
  try {
    mkdirSync("/tmp", { recursive: true });
    writeFileSync(CACHE, JSON.stringify(store));
  } catch {
    /* ignore */
  }
}

function cors(res: NextResponse) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type");
  return res;
}

const MADRID_CANONICAL = "rafa-maia-madrid-2027";
const MADRID_ALIASES = new Set([
  "rafa-maia-madrid-2027",
  "trip_demo_madrid",
  "madrid-2027",
  "mad-9k4x7p2q",
  "madr27",
]);

function canonicalizeTripId(raw: string): string {
  const id = raw.slice(0, 80);
  if (MADRID_ALIASES.has(id) || MADRID_ALIASES.has(id.toLowerCase())) {
    return MADRID_CANONICAL;
  }
  return id;
}

function tripIdOf(req: NextRequest, body?: Record<string, unknown>) {
  const q =
    req.nextUrl.searchParams.get("trip") ||
    req.nextUrl.searchParams.get("tripId");
  if (q) return canonicalizeTripId(q);
  if (body && typeof body.tripId === "string") return canonicalizeTripId(body.tripId);
  if (body && typeof body.trip === "string") return canonicalizeTripId(body.trip);
  return MADRID_CANONICAL;
}

export async function OPTIONS() {
  return cors(new NextResponse(null, { status: 204 }));
}

export async function GET(req: NextRequest) {
  const tripId = tripIdOf(req);
  const store = load();
  const blob = store[tripId] || {};
  return cors(
    NextResponse.json({
      ok: true,
      tripId,
      calendar: blob.calendar || [],
      expenses: blob.expenses || [],
      roster: blob.roster || [],
      locks: blob.locks || {},
      party_size: blob.party_size || {},
      updatedAt: blob.updatedAt || null,
      storage: "tmp",
    }),
  );
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return cors(NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 }));
  }

  const tripId = tripIdOf(req, body);
  const store = load();
  const prev = store[tripId] || {};
  const action = typeof body.action === "string" ? body.action : "merge";

  const next: TripBlob = { ...prev, updatedAt: new Date().toISOString() };

  if (action === "calendar" || action === "merge") {
    if (Array.isArray(body.calendar)) next.calendar = body.calendar.slice(0, 500);
  }
  if (action === "expenses" || action === "merge") {
    if (Array.isArray(body.expenses)) next.expenses = body.expenses.slice(0, 500);
  }
  if (action === "roster" || action === "merge") {
    if (Array.isArray(body.roster)) next.roster = body.roster.slice(0, 100);
  }
  if (action === "locks" || action === "merge") {
    if (body.locks && typeof body.locks === "object") {
      next.locks = body.locks as Record<string, boolean>;
    }
  }
  if (action === "party_size" || action === "merge") {
    if (body.party_size && typeof body.party_size === "object") {
      next.party_size = body.party_size as Record<string, number>;
    }
  }

  store[tripId] = next;
  save(store);

  return cors(
    NextResponse.json({
      ok: true,
      tripId,
      calendar: next.calendar || [],
      expenses: next.expenses || [],
      roster: next.roster || [],
      locks: next.locks || {},
      party_size: next.party_size || {},
      updatedAt: next.updatedAt,
      storage: "tmp",
    }),
  );
}
