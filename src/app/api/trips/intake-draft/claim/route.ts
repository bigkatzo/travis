/**
 * After a typed 6-digit code signs the user in, tie this browser to the draft
 * that was captured with that exact code (if any). Works on any device.
 */
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  RESUME_COOKIE,
  draftIdForOtp,
  loadDraftForEmail,
  normalizeEmail,
  resumeCookieOptions,
  signResumeCookie,
} from "@/lib/create-trip/intake-draft-store";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

const HEADERS = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  await connection();
  const limited = await enforceIpRateLimit(request, RATE_LIMITS.intakeChat);
  if (limited) return limited;
  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return NextResponse.json({ ok: true, bound: false }, { status: 200, headers: HEADERS });
  }
  const session = await getAuth().api.getSession({ headers: request.headers });
  const email = normalizeEmail(session?.user?.email);
  if (!session?.user?.id || !email) {
    return NextResponse.json(
      { ok: false, error: "Authentication required" },
      { status: 401, headers: HEADERS },
    );
  }
  const body = (await request.json().catch(() => null)) as { otp?: unknown } | null;
  const otp = typeof body?.otp === "string" ? body.otp.trim() : "";
  const draftId = otp ? await draftIdForOtp(email, otp) : null;
  const bound = Boolean(draftId && (await loadDraftForEmail(draftId, email)));
  const response = NextResponse.json({ ok: true, bound }, { status: 200, headers: HEADERS });
  if (bound && draftId) {
    response.cookies.set(RESUME_COOKIE, signResumeCookie(draftId), resumeCookieOptions);
  } else {
    response.cookies.set(RESUME_COOKIE, "", { path: "/", maxAge: 0 });
  }
  return response;
}
