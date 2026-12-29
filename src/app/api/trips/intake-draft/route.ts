/**
 * Server-side pending intake draft store for cross-device login resume.
 *
 * Keyed by normalized email in public.verification (no migration needed).
 * - POST: unauthenticated caller saves their intake draft right alongside
 *   sending an OTP sign-in email (rate-limited, 48 KB max, 30-min TTL).
 * - GET / DELETE: requires an authenticated Better Auth session and ONLY
 *   returns/deletes the draft belonging to session.user.email.
 */
import { randomUUID } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { verification } from "@/db/schema";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

const HEADERS = { "Cache-Control": "no-store" };
const DRAFT_PREFIX = "intake-draft:";
const DRAFT_TTL_MS = 30 * 60 * 1000;
const MAX_DRAFT_BYTES = 48 * 1024;
const MAX_MESSAGES = 40;

function normalizeEmail(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s || s.length > 254 || !/^[^s@]+@[^s@]+.[^s@]+$/.test(s)) {
    return "";
  }
  return s;
}

function identifierFor(email: string): string {
  return DRAFT_PREFIX + email;
}

function sanitizeDraft(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  if (d.version !== 1) return null;
  if (!Array.isArray(d.messages)) return null;
  if (!d.profile || typeof d.profile !== "object") return null;
  if (d.resumeAction !== "create_trip" && d.resumeAction !== "continue_chat") {
    return null;
  }

  const messages = d.messages
    .slice(-MAX_MESSAGES)
    .filter(
      (m): m is { role: "user" | "assistant"; content: string; id?: string } =>
        Boolean(
          m &&
            typeof m === "object" &&
            ((m as { role?: unknown }).role === "user" ||
              (m as { role?: unknown }).role === "assistant") &&
            typeof (m as { content?: unknown }).content === "string",
        ),
    )
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 4000),
      ...(typeof m.id === "string" ? { id: m.id.slice(0, 80) } : {}),
    }));

  return {
    version: 1,
    savedAt: typeof d.savedAt === "number" ? d.savedAt : Date.now(),
    messages,
    profile: d.profile,
    brief: d.brief && typeof d.brief === "object" ? d.brief : null,
    chipSuggestions: Array.isArray(d.chipSuggestions)
      ? d.chipSuggestions.filter((c): c is string => typeof c === "string").slice(0, 6)
      : [],
    ...(typeof d.captainName === "string" && d.captainName.trim()
      ? { captainName: d.captainName.trim().slice(0, 80) }
      : {}),
    resumeAction: d.resumeAction,
    reachedBrief: Boolean(d.reachedBrief),
  };
}

export async function POST(request: NextRequest) {
  await connection();
  const limited = await enforceIpRateLimit(request, RATE_LIMITS.intakeChat);
  if (limited) return limited;

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured" },
      { status: 503, headers: HEADERS },
    );
  }

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
    draft?: unknown;
  } | null;

  const email = normalizeEmail(body?.email);
  if (!email) {
    return NextResponse.json(
      { ok: false, error: "Valid email is required" },
      { status: 400, headers: HEADERS },
    );
  }

  const draft = sanitizeDraft(body?.draft);
  if (!draft) {
    return NextResponse.json(
      { ok: false, error: "Invalid intake draft" },
      { status: 400, headers: HEADERS },
    );
  }

  const serialized = JSON.stringify(draft);
  if (Buffer.byteLength(serialized, "utf8") > MAX_DRAFT_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Intake draft exceeds size limit" },
      { status: 413, headers: HEADERS },
    );
  }

  const db = requireDb();
  const identifier = identifierFor(email);
  const expiresAt = new Date(Date.now() + DRAFT_TTL_MS);

  await db.delete(verification).where(eq(verification.identifier, identifier));
  await db.insert(verification).values({
    id: "draft_" + randomUUID(),
    identifier,
    value: serialized,
    expiresAt,
  });

  return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
}

export async function GET(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json(
      { ok: true, draft: null },
      { status: 200, headers: HEADERS },
    );
  }

  const session = await getAuth().api.getSession({ headers: request.headers });
  const email = normalizeEmail(session?.user?.email);
  if (!session?.user?.id || !email) {
    return NextResponse.json(
      { ok: false, error: "Authentication required" },
      { status: 401, headers: HEADERS },
    );
  }

  const db = requireDb();
  const identifier = identifierFor(email);
  const now = new Date();
  const rows = await db
    .select()
    .from(verification)
    .where(and(eq(verification.identifier, identifier), gt(verification.expiresAt, now)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return NextResponse.json(
      { ok: true, draft: null },
      { status: 200, headers: HEADERS },
    );
  }

  const consume = request.nextUrl.searchParams.get("consume") === "1";
  if (consume) {
    await db.delete(verification).where(eq(verification.id, row.id));
  }

  try {
    const parsed = sanitizeDraft(JSON.parse(row.value));
    return NextResponse.json(
      { ok: true, draft: parsed },
      { status: 200, headers: HEADERS },
    );
  } catch {
    return NextResponse.json(
      { ok: true, draft: null },
      { status: 200, headers: HEADERS },
    );
  }
}

export async function DELETE(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  const email = normalizeEmail(session?.user?.email);
  if (!session?.user?.id || !email) {
    return NextResponse.json(
      { ok: false, error: "Authentication required" },
      { status: 401, headers: HEADERS },
    );
  }
  const db = requireDb();
  await db
    .delete(verification)
    .where(eq(verification.identifier, identifierFor(email)));
  return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
}
