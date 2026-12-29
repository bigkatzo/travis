/**
 * Intake draft bound to one sign-in code.
 *
 * - POST { email, draft }: stores the draft under a random id and sends the
 *   sign-in OTP in the same request. sendVerificationOTP binds that draft to
 *   the issued code and puts the draft id in the signed confirm link.
 *   Nothing is keyed by email alone, so a draft cannot be planted for a later,
 *   unrelated sign-in.
 * - GET: signed-in owner only, and only the draft named by the resume cookie
 *   set when that exact code was redeemed (confirm link or typed code).
 * - DELETE: drops the cookie's draft.
 * Drafts expire after 5 minutes, same as the code.
 */
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  MAX_DRAFT_BYTES,
  RESUME_COOKIE,
  deleteDraft,
  loadDraftForEmail,
  normalizeEmail,
  pendingDraftSend,
  readResumeCookie,
  sanitizeDraft,
  saveDraft,
} from "@/lib/create-trip/intake-draft-store";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

const HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  await connection();
  const limited = await enforceIpRateLimit(request, RATE_LIMITS.intakeChat);
  if (limited) return limited;

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Sign-in is not configured" },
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

  // A missing, invalid, or oversized draft must never block sign-in.
  let draft = body?.draft == null ? null : sanitizeDraft(body.draft);
  if (draft && Buffer.byteLength(JSON.stringify(draft), "utf8") > MAX_DRAFT_BYTES) {
    draft = null;
  }

  const draftId = draft ? await saveDraft(email, draft).catch(() => "") : "";
  try {
    // Use Better Auth's HTTP handler to retain its sign-in rate limits and CSRF checks.
    const headers = new Headers(request.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    headers.set("content-type", "application/json");
    const authRequest = new Request(
      new URL("/api/auth/email-otp/send-verification-otp", request.url),
      {
        method: "POST",
        headers,
        body: JSON.stringify({ email, type: "sign-in" }),
      },
    );
    const send = () => getAuth().handler(authRequest);
    const result = draftId ? await pendingDraftSend.run({ draftId }, send) : await send();
    if (!result.ok) {
      if (draftId) await deleteDraft(draftId).catch(() => {});
      const json = (await result.json().catch(() => null)) as { message?: unknown } | null;
      return NextResponse.json(
        {
          ok: false,
          error:
            typeof json?.message === "string" && json.message
              ? json.message
              : "Could not send code. Try again.",
        },
        { status: result.status, headers: HEADERS },
      );
    }
  } catch {
    if (draftId) await deleteDraft(draftId).catch(() => {});
    return NextResponse.json(
      { ok: false, error: "Could not send code. Try again." },
      { status: 400, headers: HEADERS },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
}

async function sessionEmail(request: NextRequest): Promise<string | null> {
  if (!isDatabaseConfigured() || !isAuthConfigured()) return null;
  const session = await getAuth().api.getSession({ headers: request.headers });
  const email = normalizeEmail(session?.user?.email);
  return session?.user?.id && email ? email : null;
}

export async function GET(request: NextRequest) {
  await connection();
  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json({ ok: true, draft: null }, { status: 200, headers: HEADERS });
  }
  const email = await sessionEmail(request);
  if (!email) {
    return NextResponse.json(
      { ok: false, error: "Authentication required" },
      { status: 401, headers: HEADERS },
    );
  }
  const draftId = readResumeCookie(request.cookies.get(RESUME_COOKIE)?.value);
  const draft = draftId ? await loadDraftForEmail(draftId, email) : null;
  const response = NextResponse.json({ ok: true, draft }, { status: 200, headers: HEADERS });
  if (draftId && request.nextUrl.searchParams.get("consume") === "1") {
    await deleteDraft(draftId);
    response.cookies.set(RESUME_COOKIE, "", { path: "/", maxAge: 0 });
  }
  return response;
}

export async function DELETE(request: NextRequest) {
  await connection();
  const response = NextResponse.json({ ok: true }, { status: 200, headers: HEADERS });
  if (!isDatabaseConfigured() || !isAuthConfigured()) return response;
  const email = await sessionEmail(request);
  if (!email) {
    return NextResponse.json(
      { ok: false, error: "Authentication required" },
      { status: 401, headers: HEADERS },
    );
  }
  const draftId = readResumeCookie(request.cookies.get(RESUME_COOKIE)?.value);
  if (draftId && (await loadDraftForEmail(draftId, email))) await deleteDraft(draftId);
  response.cookies.set(RESUME_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
