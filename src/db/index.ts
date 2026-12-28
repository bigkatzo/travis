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
export type TravisTx = Parameters<Parameters<TravisDb["transaction"]>[0]>[0];

type DbState = { url: string; sql: Sql; db: TravisDb };

// Survive dev hot reloads without leaking a new pool each time.
const globalForDb = globalThis as typeof globalThis & { __travisDb?: DbState };

export function isDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function getState(): DbState | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;

  const existing = globalForDb.__travisDb;
  if (existing?.url === url) return existing;
  if (existing) void existing.sql.end({ timeout: 5 });

  const sql = postgres(url, {
    prepare: false,
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  const state = { url, sql, db: drizzle(sql, { schema }) };
  globalForDb.__travisDb = state;
  return state;
}

export function getSql(): Sql | null {
  return getState()?.sql ?? null;
}

export function getDb(): TravisDb | null {
  return getState()?.db ?? null;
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
  const state = globalForDb.__travisDb;
  globalForDb.__travisDb = undefined;
  if (state) await state.sql.end({ timeout: 5 });
}

export { schema };
