import { NextRequest, NextResponse } from "next/server";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

type VoteVal = "yes" | "maybe" | "no";

type StoreState = {
  votes: Record<string, Record<string, { vote: VoteVal | null; comment?: string; proposedTime?: string; at?: string }>>;
  activity: Array<Record<string, unknown>>;
  proposals: Array<Record<string, unknown>>;
  round2: {
    flight: { votes: Record<string, { itemId: string; at: string }>; proposers: Record<string, string> };
    stay: { votes: Record<string, { itemId: string; at: string }>; proposers: Record<string, string> };
  };
  notes: Record<string, Array<{ id: string; by: string; text: string; at: string }>>;
  presence: Record<string, { joinedAt?: string; trip?: string | null; at?: string }>;
  contactSaved: Record<string, boolean>;
  storage: string;
  ok: boolean;
};

/** Demo-only ballot file under /tmp — never a shared production store. */
const CACHE = join("/tmp", "travis-demo-votes-v2.json");
const SEED = join(process.cwd(), "src/lib/demo-votes-seed.json");
const MAX_ACTIVITY = 150;
const MAX_PROPOSALS = 100;

function emptyState(): StoreState {
  return {
    votes: {},
    activity: [],
    proposals: [],
    round2: {
      flight: { votes: {}, proposers: {} },
      stay: { votes: {}, proposers: {} },
    },
    notes: {},
    presence: {},
    contactSaved: {},
    storage: "tmp",
    ok: true,
  };
}

function seedFromSnapshot(): StoreState {
  const base = emptyState();
  try {
    if (!existsSync(SEED)) return base;
    const snap = JSON.parse(readFileSync(SEED, "utf8")) as Partial<StoreState> & {
      presence?: StoreState["presence"];
    };
    return {
      ...base,
      votes: snap.votes && typeof snap.votes === "object" ? snap.votes : {},
      notes: snap.notes && typeof snap.notes === "object" ? snap.notes : {},
      activity: Array.isArray(snap.activity) ? snap.activity.slice(0, MAX_ACTIVITY) : [],
      proposals: Array.isArray(snap.proposals) ? snap.proposals.slice(0, MAX_PROPOSALS) : [],
      round2: snap.round2 || base.round2,
      presence: snap.presence && typeof snap.presence === "object" ? snap.presence : {},
      contactSaved: snap.contactSaved && typeof snap.contactSaved === "object" ? snap.contactSaved : {},
      storage: "tmp-seeded",
    };
  } catch {
    return base;
  }
}

/** Live trips pass ?trip=<code> so their ballots never mix with the Madrid demo. */
function cacheFor(req: NextRequest): string {
  const trip = req.nextUrl.searchParams.get("trip");
  if (trip && /^[a-z0-9]{3}-[a-z0-9]{8}$/.test(trip) && trip !== "mad-9k4x7p2q") {
    return join("/tmp", `travis-trip-votes-${trip}.json`);
  }
  return CACHE;
}

function load(file: string): StoreState {
  try {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as StoreState;
      return { ...emptyState(), ...parsed, ok: true, storage: "tmp" };
    }
  } catch {
    /* ignore */
  }
  if (file !== CACHE) return emptyState();
  const seeded = seedFromSnapshot();
  write(file, seeded);
  return seeded;
}

function write(file: string, state: StoreState) {
  try {
    mkdirSync("/tmp", { recursive: true });
    writeFileSync(file, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

function publicResponse(state: StoreState, profile?: string | null) {
  return {
    ok: true,
    storage: state.storage,
    votes: state.votes,
    activity: state.activity.slice(0, MAX_ACTIVITY),
    proposals: state.proposals.slice(0, MAX_PROPOSALS),
    round2: state.round2,
    notes: state.notes,
    presence: state.presence,
    contactSaved: state.contactSaved,
    myContact: null,
    storeMeta: { demo: true },
    clientDirect: false,
    profile: profile || null,
  };
}

function cors(res: NextResponse) {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type");
  return res;
}

export async function OPTIONS() {
  return cors(new NextResponse(null, { status: 204 }));
}

export async function GET(req: NextRequest) {
  const profile = req.nextUrl.searchParams.get("profile");
  const state = load(cacheFor(req));
  return cors(NextResponse.json(publicResponse(state, profile)));
}

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return cors(NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 }));
  }

  const file = cacheFor(req);
  const save = (next: StoreState) => write(file, next);
  const state = load(file);
  const action = typeof body.action === "string" ? body.action : "vote";
  const voter = String(body.voter || "").slice(0, 64);
  if (!voter && action !== "vote") {
    return cors(NextResponse.json({ ok: false, error: "Missing voter" }, { status: 400 }));
  }

  if (action === "contact") {
    state.contactSaved[voter] = true;
    save(state);
    return cors(NextResponse.json(publicResponse(state, voter)));
  }

  if (action === "presence") {
    const prev = state.presence[voter] || {};
    // Preserve trip when join-only (no status field). Declined travelers use "canceled".
    // Legacy "booked" is ignored; booking readiness is derived from locked picks.
    let trip = prev.trip ?? null;
    if (Object.prototype.hasOwnProperty.call(body, "status")) {
      const raw = body.status;
      if (raw === "canceled" || raw === "declined") trip = "canceled";
      else if (raw === null || raw === "") trip = null;
      else trip = null;
    }
    state.presence[voter] = {
      ...prev,
      joinedAt: body.joined ? new Date().toISOString() : prev.joinedAt,
      trip,
      at: new Date().toISOString(),
    };
    save(state);
    return cors(NextResponse.json(publicResponse(state, voter)));
  }

  if (action === "propose") {
    const slotId = String(body.slotId || "").slice(0, 32);
    const name = String(body.name || "").slice(0, 80);
    if (!slotId || !name) {
      return cors(NextResponse.json({ ok: false, error: "Missing proposal fields" }, { status: 400 }));
    }
    const id = String(body.id || `prop_${Date.now().toString(36)}`);
    const proposal = {
      id,
      slotId,
      name,
      area: String(body.area || "").slice(0, 80),
      note: String(body.note || "").slice(0, 200),
      proposedBy: voter,
      proposedTime: String(body.proposedTime || "").slice(0, 40),
      at: new Date().toISOString(),
    };
    state.proposals = [proposal, ...state.proposals.filter((p) => (p as { id?: string }).id !== id)].slice(
      0,
      MAX_PROPOSALS,
    );
    // Canonical vote id = proposal id (slot is metadata only; never act-<slot>-*)
    const itemId = id;
    if (!state.votes[voter]) state.votes[voter] = {};
    state.votes[voter][itemId] = {
      vote: "yes",
      comment: "",
      proposedTime: proposal.proposedTime,
      at: proposal.at,
    };
    state.activity.unshift({
      voter,
      itemId,
      action: "propose",
      name,
      slotId,
      at: proposal.at,
    });
    state.activity = state.activity.slice(0, MAX_ACTIVITY);
    save(state);
    return cors(NextResponse.json(publicResponse(state, voter)));
  }

  if (action === "round2") {
    const kind = body.kind === "stay" ? "stay" : "flight";
    const itemId = String(body.itemId || "");
    const cat = state.round2[kind];
    if (!itemId) {
      delete cat.votes[voter];
    } else {
      cat.votes[voter] = { itemId, at: new Date().toISOString() };
      if (!cat.proposers[itemId]) cat.proposers[itemId] = voter;
    }
    state.activity.unshift({
      voter,
      itemId,
      action: itemId ? "r2-propose" : "r2-clear",
      kind,
      at: new Date().toISOString(),
    });
    state.activity = state.activity.slice(0, MAX_ACTIVITY);
    save(state);
    return cors(NextResponse.json(publicResponse(state, voter)));
  }

  if (action === "note") {
    const itemId = String(body.itemId || body.packageId || "");
    const text = String(body.text || "").slice(0, 500);
    if (!itemId || !text) {
      return cors(NextResponse.json({ ok: false, error: "Missing note" }, { status: 400 }));
    }
    const note = {
      id: String(body.noteId || `note_${Date.now().toString(36)}`),
      by: voter,
      text,
      at: new Date().toISOString(),
    };
    state.notes[itemId] = [...(state.notes[itemId] || []), note].slice(-50);
    state.activity.unshift({
      voter,
      itemId,
      action: "note",
      comment: text.slice(0, 80),
      at: note.at,
    });
    state.activity = state.activity.slice(0, MAX_ACTIVITY);
    save(state);
    return cors(NextResponse.json(publicResponse(state, voter)));
  }

  // default: vote
  const itemId = String(body.itemId || body.packageId || "");
  if (!voter || !itemId) {
    return cors(NextResponse.json({ ok: false, error: "Missing voter or itemId" }, { status: 400 }));
  }
  const vote =
    body.vote === "yes" || body.vote === "maybe" || body.vote === "no" ? (body.vote as VoteVal) : null;
  if (!state.votes[voter]) state.votes[voter] = {};
  const prev = state.votes[voter][itemId];
  if (vote == null && !body.comment && !body.proposedTime) {
    delete state.votes[voter][itemId];
  } else {
    state.votes[voter][itemId] = {
      vote,
      comment: typeof body.comment === "string" ? body.comment.slice(0, 280) : prev?.comment || "",
      proposedTime:
        typeof body.proposedTime === "string"
          ? body.proposedTime.slice(0, 40)
          : prev?.proposedTime || "",
      at: new Date().toISOString(),
    };
  }
  state.activity.unshift({
    voter,
    itemId,
    vote,
    prevVote: prev?.vote ?? null,
    at: new Date().toISOString(),
  });
  state.activity = state.activity.slice(0, MAX_ACTIVITY);
  save(state);
  return cors(NextResponse.json(publicResponse(state, voter)));
}
