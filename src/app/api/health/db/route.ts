import { connection, NextResponse } from "next/server";
import { getSql, isDatabaseConfigured } from "@/db";

type ExtensionStatus = {
  postgis: boolean;
  vector: boolean;
};

const NO_EXTENSIONS: ExtensionStatus = { postgis: false, vector: false };
const HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/health/db
 * Checks Postgres connectivity and required extensions.
 * When DATABASE_URL is unset, returns configured:false with HTTP 200 so
 * preview / CI stay green in demo mode.
 */
export async function GET() {
  // Request-time: env may differ between build and runtime (Vercel).
  await connection();

  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { ok: false, configured: false, extensions: NO_EXTENSIONS },
      { headers: HEADERS },
    );
  }

  try {
    const sql = getSql();
    if (!sql) throw new Error("DATABASE_URL is not configured");

    await sql`select 1 as ok`;

    const extensionRows = await sql<{ name: string }[]>`
      select extname as name
      from pg_extension
      where extname in ('postgis', 'vector')
    `;

    const names = new Set(extensionRows.map((row) => row.name));
    const extensions: ExtensionStatus = {
      postgis: names.has("postgis"),
      vector: names.has("vector"),
    };

    const ok = extensions.postgis && extensions.vector;
    return NextResponse.json(
      { ok, configured: true, extensions },
      { status: ok ? 200 : 503, headers: HEADERS },
    );
  } catch (error) {
    console.error("[travis/health/db]", error);
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        extensions: NO_EXTENSIONS,
        error: "Database unreachable",
      },
      { status: 503, headers: HEADERS },
    );
  }
}
