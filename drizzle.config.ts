import { defineConfig } from "drizzle-kit";

/**
 * Drizzle Kit config for Travis Postgres.
 * Schema source: src/db/schema.ts
 * SQL migrations: supabase/migrations/
 * Prefer DIRECT_URL for migrations; DATABASE_URL is the pooled runtime URL.
 */
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./supabase/migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || "",
  },
  entities: {
    roles: { provider: "supabase" },
  },
  extensionsFilters: ["postgis"],
  strict: true,
  verbose: true,
});
