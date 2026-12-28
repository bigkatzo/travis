import { connection, NextResponse } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { getAuth, isAuthConfigured } from "@/lib/auth";

async function handle(request: Request) {
  await connection();
  if (!isAuthConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: "Auth is not configured. Set DATABASE_URL and BETTER_AUTH_SECRET.",
      },
      { status: 503 },
    );
  }
  return getAuth().handler(request);
}

export const { GET, POST } = toNextJsHandler(handle);
