/**
 * Swappable model router through Vercel AI Gateway.
 * Auth: AI_GATEWAY_API_KEY locally, or Vercel OIDC in production/preview.
 */

import { generateText, Output, streamText, type ModelMessage } from "ai";
import type { z } from "zod";

export class AiGatewayAuthError extends Error {
  constructor(
    message = "AI Gateway is not configured. Set AI_GATEWAY_API_KEY for local use, or deploy on Vercel for OIDC auth.",
  ) {
    super(message);
    this.name = "AiGatewayAuthError";
  }
}

const DEFAULT_PLANNER_MODEL = "anthropic/claude-sonnet-4.5";
const DEFAULT_FAST_MODEL = "openai/gpt-4.1-mini";

export function getPlannerModel(): string {
  return process.env.TRAVIS_PLANNER_MODEL?.trim() || DEFAULT_PLANNER_MODEL;
}

export function getFastModel(): string {
  return process.env.TRAVIS_FAST_MODEL?.trim() || DEFAULT_FAST_MODEL;
}

/**
 * True when local API key is set, or when running on Vercel (OIDC available),
 * or when an explicit OIDC token is present.
 */
export function isAiGatewayConfigured(): boolean {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim() ||
      process.env.VERCEL === "1",
  );
}

export function assertAiGatewayConfigured(): void {
  if (!isAiGatewayConfigured()) {
    throw new AiGatewayAuthError();
  }
}

export type StructuredGenerationResult<T> = {
  object: T;
  model: string;
  text: string | undefined;
};

/**
 * Structured object generation via AI Gateway (plain model string).
 * Uses generateText + Output.object (AI SDK v6+/v7).
 */
export async function generateStructured<T>(options: {
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
  model?: string;
}): Promise<StructuredGenerationResult<T>> {
  assertAiGatewayConfigured();
  const model = options.model ?? getPlannerModel();

  const result = await generateText({
    model,
    system: options.system,
    prompt: options.prompt,
    output: Output.object({ schema: options.schema }),
  });

  if (result.output === undefined || result.output === null) {
    throw new Error("AI Gateway returned no structured object");
  }

  return {
    object: result.output as T,
    model,
    text: result.text,
  };
}

export async function streamTravisChat(options: {
  system: string;
  messages: ModelMessage[];
  tools?: Parameters<typeof streamText>[0]["tools"];
  model?: string;
}) {
  assertAiGatewayConfigured();
  const model = options.model ?? getPlannerModel();

  return streamText({
    model,
    system: options.system,
    messages: options.messages,
    tools: options.tools,
  });
}
