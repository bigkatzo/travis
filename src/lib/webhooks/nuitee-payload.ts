/**
 * Parse Nuitee / LiteAPI webhook envelopes.
 * Live payloads stringify `request` / `response` as JSON strings and put
 * bookingId inside `response` (see LiteAPI webhook docs).
 */

export type NuiteeWebhookPayload = {
  id?: string;
  event_id?: string;
  type?: string;
  event?: string;
  event_type?: string;
  event_name?: string;
  status?: string;
  bookingId?: string;
  booking_id?: string;
  request?: unknown;
  response?: unknown;
  data?: {
    bookingId?: string;
    booking_id?: string;
    status?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

/** Exact event names we act on. */
export const NUITEE_CONFIRM_EVENTS = new Set(["booking.book", "booking.confirmed"]);
export const NUITEE_CANCEL_EVENTS = new Set(["booking.cancel", "booking.cancelled"]);
export const NUITEE_FAIL_EVENTS = new Set(["booking.book_error"]);

export function resolveNuiteeEventName(payload: NuiteeWebhookPayload): string {
  const candidates = [payload.event_name, payload.event, payload.type, payload.event_type];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

type Json = Record<string, unknown>;

function decode(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
}

/** Safely parse a value that may already be an object or a JSON string. */
export function parsePossiblyStringifiedJson(value: unknown): Json | null {
  let parsed = decode(value);
  // Tolerate a double-encoded envelope.
  if (typeof parsed === "string" && parsed.trim().startsWith("{")) parsed = decode(parsed);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Json) : null;
}

function field(sources: Array<Json | null | undefined>, keys: string[]): string | null {
  for (const source of sources) {
    if (!source) continue;
    for (const key of keys) {
      const value = source[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
  }
  return null;
}

export type ParsedNuiteeWebhook = {
  eventName: string;
  bookingId: string | null;
  prebookId: string | null;
  clientReference: string | null;
  status: string | null;
  request: Json | null;
  response: Json | null;
  action: "confirm" | "cancel" | "fail" | "ignore";
};

export function parseNuiteeWebhookPayload(payload: NuiteeWebhookPayload): ParsedNuiteeWebhook {
  const eventName = resolveNuiteeEventName(payload);
  const request = parsePossiblyStringifiedJson(payload.request);
  const response = parsePossiblyStringifiedJson(payload.response);
  const nestedResponse = parsePossiblyStringifiedJson(response?.response);
  const responseData = parsePossiblyStringifiedJson(response?.data);
  const sources = [response, responseData, nestedResponse, request, payload.data, payload];

  // Some events send the bare booking id as a JSON string in `request`.
  const bareRequest = request ? null : decode(payload.request);
  const bookingId =
    field(sources, ["bookingId", "booking_id"]) ??
    (typeof bareRequest === "string" && bareRequest.trim() ? bareRequest.trim() : null);
  const prebookId = field(sources, ["prebookId", "prebook_id"]);
  const clientReference = field(sources, ["clientReference", "client_reference"]);
  const status = field([response, responseData, payload.data, payload], ["status"]);

  let action: ParsedNuiteeWebhook["action"] = "ignore";
  if (NUITEE_CONFIRM_EVENTS.has(eventName)) {
    const normalized = status?.toUpperCase();
    if (!normalized || normalized === "CONFIRMED") action = "confirm";
  } else if (NUITEE_CANCEL_EVENTS.has(eventName)) {
    action = "cancel";
  } else if (NUITEE_FAIL_EVENTS.has(eventName)) {
    action = "fail";
  }

  return { eventName, bookingId, prebookId, clientReference, status, request, response, action };
}
