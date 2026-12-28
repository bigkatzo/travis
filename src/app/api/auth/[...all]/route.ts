import { NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { getAuth, isAuthConfigured } from "@/lib/auth";

function notConfigured() {
  return NextResponse.json(
    {
      ok: false,
      configured: false,
      error: "Auth is not configured. Set DATABASE_URL and BETTER_AUTH_SECRET.",
    },
    { status: 503 },
  );
}

let handlers: ReturnType<typeof toNextJsHandler> | null = null;

function getHandlers() {
  if (!handlers) {
    handlers = toNextJsHandler(getAuth());
  }
  return handlers;
}

export async function GET(request: Request) {
  if (!isAuthConfigured()) return notConfigured();
  return getHandlers().GET(request);
}

export async function POST(request: Request) {
  if (!isAuthConfigured()) return notConfigured();
  return getHandlers().POST(request);
}
