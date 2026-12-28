/**
 * Interchangeable model router for Travis.
 * Resolves cheap_fast / balanced / reasoning tiers via travis-schema and
 * optionally calls an external LLM when a gateway / provider key is set.
 */

import { meterAiCallCostMicrocents } from "@/lib/ai/metering";
import {
  DEFAULT_MODEL_ROUTE_CONFIG,
  resolveGatewayModel,
  resolveModelTier,
  type ModelRouteTask,
  type ModelTier,
} from "@/lib/travis-schema";

export type ModelRouterJsonResult<T> = {
  ok: true;
  data: T;
  model: string;
  tier: ModelTier;
  source: "llm";
  costMicrocents: number;
} | {
  ok: false;
  reason: "no_key" | "request_failed" | "invalid_json";
  detail?: string;
};

function hasLlmKey(): boolean {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.OPENAI_API_KEY?.trim() ||
      process.env.ANTHROPIC_API_KEY?.trim(),
  );
}

function resolveEndpoint(): {
  url: string;
  headers: Record<string, string>;
  model: string;
} | null {
  const gatewayKey = process.env.AI_GATEWAY_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const model = resolveGatewayModel("chat_triage");

  if (gatewayKey) {
    return {
      url:
        process.env.AI_GATEWAY_URL?.trim() ||
        "https://ai-gateway.vercel.sh/v1/chat/completions",
      headers: {
        Authorization: `Bearer ${gatewayKey}`,
        "Content-Type": "application/json",
      },
      model:
        process.env.AI_GATEWAY_MODEL?.trim() ||
        model.replace(/^gateway\//, "openai/gpt-4o-mini"),
    };
  }

  if (openaiKey) {
    return {
      url: "https://api.openai.com/v1/chat/completions",
      headers: {
        Authorization: `Bearer ${openaiKey}`,
        "Content-Type": "application/json",
      },
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    };
  }

  if (anthropicKey) {
    // Anthropic Messages API is different; treat as unavailable for OpenAI-shaped calls.
    // Callers fall back to the local planner.
    return null;
  }

  return null;
}

export class ModelRouter {
  /** Whether an external LLM key is configured for this process. */
  static isConfigured(): boolean {
    return hasLlmKey() && resolveEndpoint() !== null;
  }

  static tierFor(task: ModelRouteTask = "chat_triage"): ModelTier {
    return resolveModelTier(task, DEFAULT_MODEL_ROUTE_CONFIG);
  }

  static modelFor(task: ModelRouteTask = "chat_triage"): string {
    return resolveGatewayModel(task, DEFAULT_MODEL_ROUTE_CONFIG);
  }

  /**
   * Ask the cheap_fast model for a JSON object. Returns ok:false when no key
   * is present or the request fails so callers can use a local planner.
   */
  static async completeJson<T>(opts: {
    system: string;
    user: string;
    task?: ModelRouteTask;
  }): Promise<ModelRouterJsonResult<T>> {
    const task = opts.task ?? "chat_triage";
    const tier = resolveModelTier(task);
    const endpoint = resolveEndpoint();

    if (!endpoint) {
      return { ok: false, reason: "no_key" };
    }

    try {
      const res = await fetch(endpoint.url, {
        method: "POST",
        headers: endpoint.headers,
        body: JSON.stringify({
          model: endpoint.model,
          temperature: 0.3,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: opts.system },
            { role: "user", content: opts.user },
          ],
        }),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        return {
          ok: false,
          reason: "request_failed",
          detail: detail.slice(0, 400),
        };
      }

      const body = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: unknown;
        provider_metadata?: unknown;
        providerMetadata?: unknown;
      };
      const content = body.choices?.[0]?.message?.content?.trim();
      if (!content) {
        return { ok: false, reason: "invalid_json", detail: "empty content" };
      }

      const data = JSON.parse(content) as T;
      return {
        ok: true,
        data,
        model: endpoint.model,
        tier,
        source: "llm",
        costMicrocents: meterAiCallCostMicrocents({
          usedLlm: true,
          model: endpoint.model,
          usage: body.usage,
          providerMetadata: body.providerMetadata ?? body.provider_metadata,
        }),
      };
    } catch (err) {
      return {
        ok: false,
        reason: "request_failed",
        detail: err instanceof Error ? err.message : "unknown",
      };
    }
  }
}
