import { connection } from "next/server";
import { convertToModelMessages, type UIMessage } from "ai";
import {
  AiGatewayAuthError,
  isAiGatewayConfigured,
  streamTravisChat,
} from "@/lib/ai/gateway";
import { createTravisTools, TRAVIS_ASSISTANT_SYSTEM } from "@/lib/ai/tools";

type ChatBody = {
  messages?: UIMessage[];
  tripId?: string;
};

/**
 * POST /api/ai/chat
 * Streaming Travis assistant for in-trip chat (typed tools + playbook system prompt).
 */
export async function POST(req: Request) {
  await connection();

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

  if (!body.messages?.length) {
    return Response.json(
      { ok: false, error: "messages are required" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const modelMessages = await convertToModelMessages(body.messages);
    const result = await streamTravisChat({
      system: `${TRAVIS_ASSISTANT_SYSTEM}${
        body.tripId ? `\nCurrent tripId: ${body.tripId}` : ""
      }`,
      messages: modelMessages,
      tools: createTravisTools(),
    });

    return result.toUIMessageStreamResponse({
      headers: { "Cache-Control": "no-store" },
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
