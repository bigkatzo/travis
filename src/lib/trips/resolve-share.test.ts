import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/db";
import { createFakeDb } from "@/lib/trips/testing/fake-db";

const state = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("@/db", async () => {
  const actual = await import("@/db/schema");
  return {
    schema: actual,
    getDb: () => state.db,
    requireDb: () => state.db,
    isDatabaseConfigured: () => Boolean(state.db),
  };
});

import { proxy } from "@/proxy";
import { classifyShareCode, resolveShareLink, tripNotFoundCopy } from "@/lib/trips/resolve-share";
import { findTripByShareCode } from "@/lib/trips/share-lookup";

const CODE = "bcn-2k8n4p7q";

describe("/t/<code> resolution", () => {
  let fake: ReturnType<typeof createFakeDb>;

  beforeEach(() => {
    fake = createFakeDb();
    fake.rows(schema.trips).push(
      { id: "t1", slug: CODE, title: "Barcelona" },
      { id: "t2", slug: "lisbon-spring", title: "Lisbon" },
    );
    state.db = fake.asDb;
  });

  const resolve = (code: string) => resolveShareLink(code, (raw) => findTripByShareCode(fake.asDb, raw));
  const visit = (path: string, ua = "Mozilla/5.0") =>
    proxy(new NextRequest(`http://localhost${path}`, { headers: { "user-agent": ua } }));

  it("keeps the Madrid demo codes on the demo path", async () => {
    for (const code of ["mad-9k4x7p2q", "MADR27", "rafa-maia-madrid-2027"]) {
      expect(classifyShareCode(code).kind).toBe("madrid_demo");
      const res = await visit(`/t/${code}`);
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/demo/madrid");
    }
    const section = await visit("/t/mad-9k4x7p2q/tab");
    expect(section.status).toBe(307);
    expect(new URL(section.headers.get("location")!).pathname).toBe("/demo/madrid/tab");
  });

  it("resolves stored share codes and slugs", async () => {
    await expect(resolve(CODE)).resolves.toMatchObject({ kind: "trip", code: CODE });
    await expect(resolve("BCN2K8N4P7Q")).resolves.toMatchObject({ kind: "trip", code: CODE });
    await expect(resolve("lisbon-spring")).resolves.toMatchObject({ kind: "trip", code: "lisbon-spring" });
    const res = await visit(`/t/${CODE}`);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("returns 404 for unknown or malformed codes", async () => {
    await expect(resolve("zzz-22222222")).resolves.toEqual({ kind: "not_found" });
    for (const path of ["/t/zzz-22222222", "/t/zzz-22222222/votes", "/t/not_a_trip", "/t/bad.code"]) {
      const res = await visit(path);
      expect(res.status).toBe(404);
      expect(res.headers.get("x-middleware-rewrite")).toContain("/trip-not-found");
    }
  });

  it("still serves OG images and keeps crawler metadata for Madrid", async () => {
    expect((await visit(`/t/${CODE}/opengraph-image`)).headers.get("x-middleware-next")).toBe("1");
    expect((await visit("/t/mad-9k4x7p2q", "facebookexternalhit")).headers.get("x-middleware-next")).toBe("1");
  });

  it("falls back to the local demo shell without Postgres", async () => {
    state.db = null;
    const res = await visit(`/t/${CODE}`);
    expect(res.headers.get("x-middleware-rewrite")).toContain("/plan/index.html");
  });

  it("uses clean copy and the expected CTAs on the not found page", () => {
    const copy = tripNotFoundCopy();
    expect(copy.title).toBe("Trip not found");
    expect(copy.primaryHref).toBe("/app/create?new=1");
    expect(copy.secondaryHref).toBe("/app");
    expect(JSON.stringify(copy)).not.toContain("\u2014");
  });
});
