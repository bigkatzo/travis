/**
 * Browser-side intake-chat client helpers for /app/create.
 * Kept outside the page module so retry / network guards are unit-testable.
 */

import type { IntakeChatResponse } from "@/lib/ai/intake-chat";
import type { TripProfile } from "@/lib/ai/trip-profile";
import {
  ANON_CREDIT_LIMIT_CODE,
  ANON_CREDIT_LIMIT_MESSAGE,
} from "@/lib/security/anon-credits-shared";

export class AnonCreditLimitError extends Error {
  readonly code = ANON_CREDIT_LIMIT_CODE;
  constructor(message = ANON_CREDIT_LIMIT_MESSAGE) {
    super(message);
    this.name = "AnonCreditLimitError";
  }
}

export type IntakeChatRequestBody = {
  messages: Array<{ role: "user" | "assistant"; content: string; id?: string }>;
  profile: TripProfile;
  forceApproval?: boolean;
  clientTimeZone?: string;
};

/** iOS Safari often surfaces transient fetch failures as TypeError: Load failed. */
export function isTransientNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const message = err.message || "";
  if (err.name === "TypeError") {
    if (
      /load failed|failed to fetch|networkerror|network request failed|fetch failed/i.test(
        message,
      )
    ) {
      return true;
    }
  }
  if (/load failed|failed to fetch|networkerror|network request failed/i.test(message)) {
    return true;
  }
  return false;
}

type FetchLike = typeof fetch;

async function postIntakeChat(
  body: IntakeChatRequestBody,
  fetchImpl: FetchLike,
): Promise<IntakeChatResponse> {
  const res = await fetchImpl("/api/trips/intake-chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...body,
      clientTimeZone:
        body.clientTimeZone ||
        (typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : undefined),
    }),
  });
  const json = (await res.json().catch(() => ({}))) as IntakeChatResponse & {
    ok?: boolean;
    error?: string;
    message?: string;
    code?: string;
    requiresAuth?: boolean;
  };
  if (
    res.status === 402 ||
    res.status === 429 ||
    json.code === ANON_CREDIT_LIMIT_CODE
  ) {
    throw new AnonCreditLimitError(
      json.message || json.error || ANON_CREDIT_LIMIT_MESSAGE,
    );
  }
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || "Intake request failed");
  }
  return json;
}

/**
 * Call intake-chat and automatically retry ONCE on transient network errors
 * (e.g. iOS Safari TypeError: Load failed / Failed to fetch).
 */
export async function callIntakeChat(
  body: IntakeChatRequestBody,
  fetchImpl: FetchLike = fetch,
): Promise<IntakeChatResponse> {
  try {
    return await postIntakeChat(body, fetchImpl);
  } catch (err) {
    if (err instanceof AnonCreditLimitError) throw err;
    if (!isTransientNetworkError(err)) throw err;
    console.error("[intake-chat] transient network error, retrying once:", err);
    return await postIntakeChat(body, fetchImpl);
  }
}
