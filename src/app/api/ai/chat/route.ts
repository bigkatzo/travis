import { connection } from "next/server";
import { convertToModelMessages } from "ai";
import {
  AiGatewayAuthError,
  isAiGatewayConfigured,
  streamTravisChat,
  type IntelligenceTier,
} from "@/lib/ai/gateway";
import { normalizeChatMessages, type LooseChatMessage } from "@/lib/ai/messages";
import { createTravisTools, TRAVIS_ASSISTANT_SYSTEM } from "@/lib/ai/tools";
import { enforceIpRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

type ChatBody = {
  messages?: LooseChatMessage[];
  tripId?: string;
  /** Optional intelligence tier. Defaults to fast for quick chat / execution. */
  tier?: IntelligenceTier;
};

/**
 * POST /api/ai/chat
 * Streaming Travis assistant for in-trip chat (typed tools + playbook system prompt).
 * Accepts AI SDK UIMessage `{ role, parts }` and plain `{ role, content }` messages.
 */
export async function POST(req: Request) {
  await connection();

  const limited = await enforceIpRateLimit(req, RATE_LIMITS.aiChat);
  if (limited) return limited;

  if (!isAiGatewayConfigured()) {
    return Response.json(
      {
        ok: false,
        error:
          "AI Gateway is not configured. Set AI_GATEWAY_API_KEY for local use, or deploy on Vercel for OIDC auth.",
        code: "ai_gateway_unconfigured",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: ChatBody;
  try {
    body = (await req.json()) as ChatBody;
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (body.tier && !["fast", "structured", "deep"].includes(body.tier)) {
    return Response.json(
      { ok: false, error: 'tier must be "fast" | "structured" | "deep"' },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const uiMessages = normalizeChatMessages(body.messages);
  if (!uiMessages.length) {
    return Response.json(
      { ok: false, error: "messages are required" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const tier: IntelligenceTier = body.tier ?? "fast";

  try {
    const modelMessages = await convertToModelMessages(uiMessages);
    const result = await streamTravisChat({
      system: `${TRAVIS_ASSISTANT_SYSTEM}${
        body.tripId ? `\nCurrent tripId: ${body.tripId}` : ""
      }`,
      messages: modelMessages,
      tools: createTravisTools(),
      tier,
    });

    return result.toUIMessageStreamResponse({
      headers: {
        "Cache-Control": "no-store",
        "X-Travis-AI-Tier": result.meta.tier,
        "X-Travis-AI-Model": result.meta.model,
      },
    });
  } catch (error) {
    if (error instanceof AiGatewayAuthError) {
      return Response.json(
        { ok: false, error: error.message, code: "ai_gateway_unconfigured" },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    console.error("[travis/ai/chat]", error);
    return Response.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "chat failed",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
