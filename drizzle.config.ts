import { defineConfig } from "drizzle-kit";

/**
 * Drizzle Kit config for Travis Postgres.
 * Schema source: src/db/schema.ts
 * SQL migrations: supabase/migrations/
 */
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./supabase/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || "",
  },
  strict: true,
  verbose: true,
});
