import { inArray } from "drizzle-orm";
import type { TravisDb } from "@/db";
import { schema } from "@/db";
import { canonicalizeShareCode } from "@/lib/share-code";

/** Look up a Postgres trip by its public slug / share code. */
export async function findTripByShareCode(
  db: TravisDb,
  raw: string,
): Promise<typeof schema.trips.$inferSelect | null> {
  const slug = raw.trim().toLowerCase();
  if (!slug) return null;
  const candidates = [...new Set([slug, canonicalizeShareCode(slug)].filter(Boolean))];
  const rows = await db
    .select()
    .from(schema.trips)
    .where(inArray(schema.trips.slug, candidates));
  return rows.find((row) => row.slug === slug) ?? rows[0] ?? null;
}
