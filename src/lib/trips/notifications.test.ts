import { describe, expect, it } from "vitest";
import {
  getNotificationsReadAt,
  markNotificationsRead,
} from "./notifications";
import { __resetCacheForTests } from "@/lib/cache/redis";

describe("notification read state", () => {
  it("persists last-read timestamps via cache", async () => {
    __resetCacheForTests();
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;

    const tripId = "trip-1";
    const actor = "user:abc";
    expect(await getNotificationsReadAt(tripId, actor)).toBeNull();

    const at = new Date("2026-12-28T12:00:00.000Z");
    const iso = await markNotificationsRead(tripId, actor, at);
    expect(iso).toBe(at.toISOString());

    const stored = await getNotificationsReadAt(tripId, actor);
    expect(stored?.toISOString()).toBe(at.toISOString());
  });
});
