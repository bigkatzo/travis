import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>(
    "next/server",
  );
  return {
    ...actual,
    connection: async () => undefined,
  };
});

vi.mock("@/lib/whatsapp/handler", () => ({
  handleWhatsAppInbound: vi.fn(async () => ({
    handled: true,
    intent: "help",
    reply: "I'm Travis.",
    dryRun: true,
    costMicrocents: 0,
  })),
}));

import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/whatsapp/route";
import { handleWhatsAppInbound } from "@/lib/whatsapp/handler";

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

describe("/api/whatsapp", () => {
  const prev = { ...process.env };

  beforeEach(() => {
    process.env.WHATSAPP_VERIFY_TOKEN = "travis_verify";
    process.env.WHATSAPP_APP_SECRET = "app_secret_test";
    process.env.WHATSAPP_ACCESS_TOKEN = "token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "phone_id";
    delete process.env.WHATSAPP_SEND_ENABLED;
    vi.mocked(handleWhatsAppInbound).mockClear();
  });

  afterEach(() => {
    process.env = { ...prev };
  });

  it("GET returns hub.challenge when verify token matches", async () => {
    const req = new NextRequest(
      "https://travis.run/api/whatsapp?hub.mode=subscribe&hub.verify_token=travis_verify&hub.challenge=12345",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("12345");
  });

  it("GET rejects bad verify token", async () => {
    const req = new NextRequest(
      "https://travis.run/api/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=12345",
    );
    const res = await GET(req);
    expect(res.status).toBe(403);
  });

  it("POST rejects bad signature", async () => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    const req = new NextRequest("https://travis.run/api/whatsapp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": "sha256=deadbeef",
      },
      body,
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("POST accepts valid signature and routes messages", async () => {
    const payload = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "phone_id" },
                contacts: [{ profile: { name: "Ana" }, wa_id: "14155550100" }],
                messages: [
                  {
                    from: "14155550100",
                    id: "wamid.ROUTE_TEST",
                    timestamp: "1749416383",
                    type: "text",
                    text: { body: "help" },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload);
    const req = new NextRequest("https://travis.run/api/whatsapp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": `sha256=${sign(body, "app_secret_test")}`,
      },
      body,
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; handled: number };
    expect(json.ok).toBe(true);
    expect(json.handled).toBe(1);
    expect(handleWhatsAppInbound).toHaveBeenCalledOnce();
  });
});
