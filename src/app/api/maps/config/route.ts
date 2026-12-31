import { connection } from "next/server";
import { getPublicMapboxToken } from "@/lib/providers/env";

/** Public browser configuration. Only publishable Mapbox tokens are returned. */
export async function GET() {
  await connection();
  return Response.json(
    { token: getPublicMapboxToken() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
