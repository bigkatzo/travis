import { describe, expect, it } from "vitest";
import { classifyWhatsAppIntent } from "@/lib/whatsapp/intent";
import { extractTripSlugFromText } from "@/lib/whatsapp/trip-link";
import { isOutboundAllowedInContext } from "@/lib/whatsapp/groups";
import { localWhatsAppReply } from "@/lib/whatsapp/voice";
import { extractInboundMessages } from "@/lib/whatsapp/types";

describe("extractTripSlugFromText", () => {
  it("parses travis.run /t links and bare codes", () => {
    expect(
      extractTripSlugFromText("join https://travis.run/t/mad-9k4x7p2q now"),
    ).toMatchObject({ slug: "mad-9k4x7p2q", source: "url" });
    expect(extractTripSlugFromText("code mad-9k4x7p2q")).toMatchObject({
      slug: "mad-9k4x7p2q",
      source: "bare_code",
    });
  });
});

describe("classifyWhatsAppIntent / reply routing", () => {
  it("routes bind, votes, expense, help, and questions", () => {
    expect(classifyWhatsAppIntent("https://travis.run/t/rio-89hrb3ne")).toEqual({
      kind: "bind_trip",
      link: { slug: "rio-89hrb3ne", source: "url" },
    });
    expect(classifyWhatsAppIntent("paid 120 dinner").kind).toBe("log_expense");
    expect(classifyWhatsAppIntent("who's winning the votes?").kind).toBe(
      "drop_votes_link",
    );
    expect(classifyWhatsAppIntent("drop the trip link").kind).toBe(
      "drop_trip_link",
    );
    expect(classifyWhatsAppIntent("help").kind).toBe("help");
    expect(classifyWhatsAppIntent("where's the destination?").kind).toBe(
      "trip_question",
    );
  });

  it("local voice replies stay short and include links when hinted", () => {
    const votes = localWhatsAppReply({
      tripSlug: "mad-9k4x7p2q",
      tripTitle: "Madrid",
      destination: "Madrid",
      startDate: null,
      endDate: null,
      currency: "EUR",
      memberCount: 4,
      captainName: "Ana",
      recent: [],
      userText: "votes?",
      hint: "votes",
    });
    expect(votes).toMatch(/tab=votes/);
    expect(votes).not.toMatch(/—/);

    const unbound = localWhatsAppReply({
      tripSlug: null,
      tripTitle: null,
      destination: null,
      startDate: null,
      endDate: null,
      currency: null,
      memberCount: null,
      captainName: null,
      recent: [],
      userText: "hi",
      hint: "unbound",
    });
    expect(unbound.toLowerCase()).toMatch(/link|trip/);
  });
});

describe("group outbound limits", () => {
  it("blocks interactive messages in groups", () => {
    expect(
      isOutboundAllowedInContext({ isGroup: true, kind: "interactive" }),
    ).toBe(false);
    expect(isOutboundAllowedInContext({ isGroup: true, kind: "text" })).toBe(
      true,
    );
    expect(
      isOutboundAllowedInContext({ isGroup: false, kind: "interactive" }),
    ).toBe(true);
  });
});

describe("extractInboundMessages", () => {
  it("pulls text messages and group id", () => {
    const msgs = extractInboundMessages({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "106540352242922" },
                contacts: [{ profile: { name: "Ana" }, wa_id: "14155550100" }],
                messages: [
                  {
                    from: "14155550100",
                    id: "wamid.TEST",
                    timestamp: "1749416383",
                    type: "text",
                    text: { body: "paid 40 taxis" },
                    group_id: "group_abc",
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({
      from: "14155550100",
      text: "paid 40 taxis",
      groupId: "group_abc",
      isGroup: true,
      chatId: "group_abc",
      profileName: "Ana",
    });
  });
});
