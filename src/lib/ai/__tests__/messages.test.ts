import { describe, expect, it } from "vitest";
import { convertToModelMessages } from "ai";
import { normalizeChatMessages } from "@/lib/ai/messages";

describe("normalizeChatMessages", () => {
  it("accepts AI SDK UIMessage parts format", async () => {
    const messages = normalizeChatMessages([
      {
        id: "m1",
        role: "user",
        parts: [{ type: "text", text: "Find cheaper stays near Retiro" }],
      },
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.parts).toEqual([
      { type: "text", text: "Find cheaper stays near Retiro" },
    ]);
    await expect(convertToModelMessages(messages)).resolves.toBeTruthy();
  });

  it("accepts plain { role, content } without throwing on parts.some", async () => {
    const messages = normalizeChatMessages([
      { role: "user", content: "What is our group budget so far?" },
      { role: "assistant", content: "You are at $420 per person." },
    ]);

    expect(messages).toHaveLength(2);
    expect(messages[0]?.parts?.[0]).toEqual({
      type: "text",
      text: "What is our group budget so far?",
    });
    expect(messages[0]?.parts).toBeDefined();
    // This is the failure mode the chat route must avoid:
    // convertToModelMessages -> message.parts.some(...)
    await expect(convertToModelMessages(messages)).resolves.toMatchObject([
      { role: "user" },
      { role: "assistant" },
    ]);
  });

  it("does not throw when parts is missing or empty", () => {
    expect(() =>
      normalizeChatMessages([
        { role: "user" },
        { role: "user", parts: [] },
        { role: "user", content: null },
      ]),
    ).not.toThrow();

    const messages = normalizeChatMessages([
      { role: "user" },
      { role: "user", parts: [] },
    ]);
    for (const message of messages) {
      expect(Array.isArray(message.parts)).toBe(true);
    }
  });

  it("returns [] for non-array input", () => {
    expect(normalizeChatMessages(undefined)).toEqual([]);
    expect(normalizeChatMessages(null)).toEqual([]);
  });
});
