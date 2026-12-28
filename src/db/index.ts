/**
 * Lazy Postgres client via postgres.js + Drizzle.
 * Safe when DATABASE_URL is unset (preview / CI / local demo): getters return null
 * and never open a connection at import time.
 *
 * Uses prepare: false for Supavisor transaction pooling compatibility.
 */
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

export type TravisDb = PostgresJsDatabase<typeof schema>;

let sqlClient: Sql | null | undefined;
let dbInstance: TravisDb | null | undefined;

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getSql(): Sql | null {
  if (sqlClient !== undefined) return sqlClient;

  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    sqlClient = null;
    return null;
  }

  sqlClient = postgres(url, {
    prepare: false,
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  return sqlClient;
}

export function getDb(): TravisDb | null {
  if (dbInstance !== undefined) return dbInstance;

  const client = getSql();
  if (!client) {
    dbInstance = null;
    return null;
  }

  dbInstance = drizzle(client, { schema });
  return dbInstance;
}

/** Throws when DATABASE_URL is unset. Use only inside routes that already gated on config. */
export function requireDb(): TravisDb {
  const db = getDb();
  if (!db) {
    throw new Error("DATABASE_URL is not configured");
  }
  return db;
}

export async function closeDb(): Promise<void> {
  if (sqlClient) {
    await sqlClient.end({ timeout: 5 });
  }
  sqlClient = undefined;
  dbInstance = undefined;
}

export { schema };
