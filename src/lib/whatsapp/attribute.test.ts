import { describe, expect, it } from "vitest";
import { attributeWhatsAppSenderLocal } from "@/lib/whatsapp/attribute";

describe("WhatsApp attribution by phone", () => {
  const members = [
    {
      id: "m1",
      displayName: "Ana",
      phoneNumber: "+1 (415) 555-0100",
      whatsappPhone: null,
    },
    {
      id: "m2",
      displayName: "Bo",
      phoneNumber: null,
      whatsappPhone: "972501111111",
    },
  ];

  it("matches formatting variants of the same phone", () => {
    const hit = attributeWhatsAppSenderLocal({
      phone: "14155550100",
      members,
    });
    expect(hit.externalId).toBe("14155550100");
    expect(hit.member?.id).toBe("m1");
  });

  it("matches whatsappPhone column", () => {
    const hit = attributeWhatsAppSenderLocal({
      phone: "+972-50-111-1111",
      members,
    });
    expect(hit.member?.id).toBe("m2");
  });

  it("returns null member when phone is new", () => {
    const hit = attributeWhatsAppSenderLocal({
      phone: "15551234567",
      members,
    });
    expect(hit.externalId).toBe("15551234567");
    expect(hit.member).toBeNull();
  });

  it("rejects short phones", () => {
    const hit = attributeWhatsAppSenderLocal({ phone: "123", members });
    expect(hit.externalId).toBeNull();
    expect(hit.member).toBeNull();
  });
});
