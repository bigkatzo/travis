import type { NextRequest } from "next/server";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import { GUEST_COOKIE_NAME, verifyGuestIdentity } from "@/lib/guest-session";

/** Resolve the Better Auth user and the signed travis_guest identity on a request. */
export async function resolveTripActor(request: NextRequest) {
  let userId: string | null = null;
  let userName: string | null = null;
  if (isAuthConfigured()) {
    try {
      const session = await getAuth().api.getSession({ headers: request.headers });
      if (session?.user?.id) {
        userId = session.user.id;
        userName = session.user.name?.trim() || session.user.email?.split("@")[0] || "Captain";
      }
    } catch {
      /* auth is optional for guests */
    }
  }
  const rawGuest = request.cookies.get(GUEST_COOKIE_NAME)?.value;
  return { userId, userName, rawGuest, guest: verifyGuestIdentity(rawGuest) };
}
