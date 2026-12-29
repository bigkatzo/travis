/**
 * 1-click OTP confirm endpoint.
 *
 * GET returns a scanner-safe interstitial that auto-POSTs (email bots rarely
 * execute JS or submit forms). POST redeems the same hashed OTP via Better Auth,
 * sets the session cookie, claims guest trip seats, and redirects to `next`.
 */
import { connection, type NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured, requireDb } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  OTP_CLICK_PATH,
  otpClickErrorRedirect,
  resolveAuthOrigin,
  verifyOtpClickToken,
} from "@/lib/auth/otp-click";
import { safeNextPath } from "@/lib/auth/safe-next";
import { EMAIL_BRAND } from "@/lib/email";
import {
  GUEST_COOKIE_NAME,
  guestCookieOptions,
} from "@/lib/guest-session";
import { claimGuestTrips } from "@/lib/trips/join-claim";
import {
  RESUME_COOKIE,
  loadDraftForEmail,
  resumeCookieOptions,
  signResumeCookie,
} from "@/lib/create-trip/intake-draft-store";

function requestOrigin(request: NextRequest): string {
  return resolveAuthOrigin(
    request.nextUrl.origin || request.headers.get("origin"),
  );
}

function readToken(request: NextRequest): string | null {
  const fromQuery = request.nextUrl.searchParams.get("t");
  if (fromQuery?.trim()) return fromQuery.trim();
  return null;
}

async function readTokenFromBody(request: NextRequest): Promise<string | null> {
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const form = await request.formData();
    const value = form.get("t");
    return typeof value === "string" && value.trim() ? value.trim() : null;
  }
  if (contentType.includes("application/json")) {
    try {
      const body = (await request.json()) as { t?: unknown };
      return typeof body.t === "string" && body.t.trim() ? body.t.trim() : null;
    } catch {
      return null;
    }
  }
  try {
    const form = await request.formData();
    const value = form.get("t");
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return readToken(request);
  }
}

function interstitialHtml(input: {
  action: string;
  token: string;
  next: string;
}): string {
  const { canvas, ink, muted, accent, ctaText, card, cardBorder } = EMAIL_BRAND;
  const safeAction = escapeAttr(input.action);
  const safeToken = escapeAttr(input.token);
  const safeNext = escapeAttr(input.next);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex,nofollow" />
<title>Confirm sign-in · Travis</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:${canvas};color:${ink};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;}
  .card{width:100%;max-width:380px;background:${card};border:1px solid ${cardBorder};border-radius:20px;padding:28px 24px;text-align:center;box-shadow:0 12px 40px rgba(7,59,48,0.08);}
  h1{margin:0 0 8px;font-size:1.35rem;letter-spacing:-0.02em;}
  p{margin:0 0 20px;font-size:0.95rem;line-height:1.5;color:${muted};}
  button{appearance:none;border:0;border-radius:999px;background:${accent};color:${ctaText};font-size:15px;font-weight:700;padding:14px 28px;cursor:pointer;width:100%;}
  button:hover{filter:brightness(1.05);}
  noscript p{margin-top:16px;}
</style>
</head>
<body>
  <div class="card">
    <h1>Confirm &amp; sign in</h1>
    <p>One more tap finishes signing you into Travis.</p>
    <form id="travis-otp-click" method="POST" action="${safeAction}">
      <input type="hidden" name="t" value="${safeToken}" />
      <input type="hidden" name="next" value="${safeNext}" />
      <button type="submit">Confirm &amp; sign in</button>
    </form>
    <noscript><p>JavaScript is off. Tap the button above to continue.</p></noscript>
  </div>
  <script>
    (function () {
      var form = document.getElementById("travis-otp-click");
      if (form) form.submit();
    })();
  </script>
</body>
</html>`;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function errorRedirect(
  request: NextRequest,
  reason: "missing" | "invalid" | "expired" | "verify_failed",
  next?: string | null,
) {
  return NextResponse.redirect(
    otpClickErrorRedirect({
      origin: requestOrigin(request),
      next,
      reason,
    }),
    303,
  );
}

/**
 * GET: scanner-safe confirm page (auto-POSTs). Does not consume the OTP.
 */
export async function GET(request: NextRequest) {
  await connection();
  const token = readToken(request);
  const verified = verifyOtpClickToken(token);
  if (!verified.ok) {
    return errorRedirect(request, verified.reason);
  }

  const origin = requestOrigin(request);
  const action = new URL(OTP_CLICK_PATH, `${origin}/`).toString();
  const html = interstitialHtml({
    action,
    token: token!,
    next: verified.payload.next,
  });

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/**
 * POST: redeem OTP, set session, claim guest trips, redirect to next.
 */
export async function POST(request: NextRequest) {
  await connection();

  if (!isDatabaseConfigured() || !isAuthConfigured()) {
    return errorRedirect(request, "verify_failed");
  }

  const token = (await readTokenFromBody(request)) || readToken(request);
  const verified = verifyOtpClickToken(token);
  if (!verified.ok) {
    return errorRedirect(request, verified.reason);
  }

  const { email, otp, next, draftId } = verified.payload;
  const origin = requestOrigin(request);
  const destination = safeNextPath(next);

  let userId: string | null = null;
  try {
    // nextCookies plugin writes the Better Auth session cookie for this response.
    const signedIn = await getAuth().api.signInEmailOTP({
      body: { email, otp },
      headers: request.headers,
    });
    userId = signedIn?.user?.id ?? null;
  } catch {
    return errorRedirect(request, "verify_failed", destination);
  }

  const response = NextResponse.redirect(new URL(destination, `${origin}/`), 303);

  if (userId) {
    try {
      const rawGuest = request.cookies.get(GUEST_COOKIE_NAME)?.value ?? null;
      const claim = await claimGuestTrips(requireDb(), {
        userId,
        rawGuestCookie: rawGuest,
      });
      if (claim.ok && claim.clearGuestCookie) {
        response.cookies.set(GUEST_COOKIE_NAME, "", guestCookieOptions(0));
      }
    } catch {
      /* claim is best-effort; session still lands */
    }
  }

  // Resume the intake draft captured with this exact sign-in code, if any.
  try {
    if (draftId && (await loadDraftForEmail(draftId, email))) {
      response.cookies.set(RESUME_COOKIE, signResumeCookie(draftId), resumeCookieOptions);
    } else {
      response.cookies.set(RESUME_COOKIE, "", { path: "/", maxAge: 0 });
    }
  } catch {
    /* resume is best-effort; sign-in still lands */
  }

  response.headers.set("Cache-Control", "no-store");
  return response;
}
