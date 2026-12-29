/**
 * Server-side intake draft bound to one sign-in (one OTP).
 *
 * - The draft is captured by POST /api/trips/intake-draft, which also sends the
 *   sign-in code. While that send runs, sendVerificationOTP binds the draft to
 *   the exact OTP it issued (stored under a hash of email + otp) and puts the
 *   draft id in the signed confirm-link token.
 * - Confirm link: otp-click sets a short-lived httpOnly resume cookie.
 * - Typed code: after sign-in, the client posts the code it just used to
 *   /api/trips/intake-draft/claim, which sets the same cookie.
 * - GET /api/trips/intake-draft returns the draft only to the signed-in owner
 *   of that email and only when the resume cookie names it.
 * Drafts expire with the code (5 minutes). Storage: public.verification.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, gt } from "drizzle-orm";
import { requireDb } from "@/db";
import { verification } from "@/db/schema";

export const DRAFT_TTL_MS = 5 * 60 * 1000;
export const RESUME_COOKIE = "travis_intake_resume";
export const MAX_DRAFT_BYTES = 48 * 1024;
const MAX_MESSAGES = 40;
const DRAFT_PREFIX = "intake-draft:";
const BIND_PREFIX = "intake-otp:";

const globalDraftContext = globalThis as typeof globalThis & {
  __travisPendingDraftSend?: AsyncLocalStorage<{ draftId: string }>;
};
export const pendingDraftSend =
  globalDraftContext.__travisPendingDraftSend ??
  (globalDraftContext.__travisPendingDraftSend = new AsyncLocalStorage<{ draftId: string }>());

export function normalizeEmail(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s || s.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    return "";
  }
  return s;
}

export function sanitizeDraft(raw: unknown): Record<string, unknown> | null {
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

function bindIdentifier(email: string, otp: string): string {
  const h = createHash("sha256")
    .update(`${normalizeEmail(email)}:${otp.trim()}`)
    .digest("hex");
  return BIND_PREFIX + h;
}

async function putRow(identifier: string, value: string): Promise<void> {
  const db = requireDb();
  await db.delete(verification).where(eq(verification.identifier, identifier));
  await db.insert(verification).values({
    id: "draft_" + randomUUID(),
    identifier,
    value,
    expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
  });
}

async function getRow(identifier: string): Promise<string | null> {
  const db = requireDb();
  const rows = await db
    .select()
    .from(verification)
    .where(and(eq(verification.identifier, identifier), gt(verification.expiresAt, new Date())))
    .limit(1);
  return rows[0]?.value ?? null;
}

export async function saveDraft(email: string, draft: Record<string, unknown>): Promise<string> {
  const draftId = randomUUID();
  await putRow(DRAFT_PREFIX + draftId, JSON.stringify({ email: normalizeEmail(email), draft }));
  return draftId;
}

export async function deleteDraft(draftId: string): Promise<void> {
  if (!isDraftId(draftId)) return;
  await requireDb().delete(verification).where(eq(verification.identifier, DRAFT_PREFIX + draftId));
}

export function isDraftId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

/** Called from sendVerificationOTP for sign-in codes. */
export async function bindPendingDraftToOtp(email: string, otp: string): Promise<string | null> {
  const pending = pendingDraftSend.getStore();
  const identifier = bindIdentifier(email, otp);
  const db = requireDb();
  if (!pending?.draftId) {
    // A fresh code sent without a draft must not inherit an older binding.
    await db.delete(verification).where(eq(verification.identifier, identifier));
    return null;
  }
  await putRow(identifier, pending.draftId);
  return pending.draftId;
}

export async function draftIdForOtp(email: string, otp: string): Promise<string | null> {
  if (!/^\d{6}$/.test(otp.trim())) return null;
  const value = await getRow(bindIdentifier(email, otp));
  return isDraftId(value) ? value : null;
}

export async function loadDraftForEmail(
  draftId: string,
  email: string,
): Promise<Record<string, unknown> | null> {
  if (!isDraftId(draftId)) return null;
  const raw = await getRow(DRAFT_PREFIX + draftId);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { email?: unknown; draft?: unknown };
    if (normalizeEmail(parsed.email) !== normalizeEmail(email)) return null;
    return sanitizeDraft(parsed.draft);
  } catch {
    return null;
  }
}

function cookieKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET?.trim() ||
    (process.env.NODE_ENV !== "production" ? "travis-dev-intake-resume" : "");
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required");
  return createHmac("sha256", secret).update("travis:intake-resume:v1").digest();
}

export function signResumeCookie(draftId: string): string {
  const sig = createHmac("sha256", cookieKey()).update(draftId).digest("base64url");
  return `${draftId}.${sig}`;
}

export function readResumeCookie(value: string | undefined | null): string | null {
  if (!value) return null;
  const [draftId, sig] = value.split(".");
  if (!isDraftId(draftId) || !sig) return null;
  const expected = createHmac("sha256", cookieKey()).update(draftId).digest();
  const actual = Buffer.from(sig, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return draftId;
}

export const resumeCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: 10 * 60,
  secure: process.env.NODE_ENV === "production",
};
