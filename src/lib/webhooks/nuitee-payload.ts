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

/** Exact event names we act on (lowercase). */
export const NUITEE_CONFIRM_EVENTS = new Set([
  "booking.book",
  "booking.confirmed",
  "booking.booked",
]);

export const NUITEE_CANCEL_EVENTS = new Set([
  "booking.cancel",
  "booking.cancelled",
  "booking.canceled",
]);

export function resolveNuiteeEventName(payload: NuiteeWebhookPayload): string {
  const candidates = [
    payload.event_name,
    payload.event,
    payload.type,
    payload.event_type,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/** Safely parse a value that may already be an object or a JSON string. */
export function parsePossiblyStringifiedJson(
  value: unknown,
): Record<string, unknown> | null {
  if (value == null) return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    // book_error nests another JSON string under response
    if (typeof parsed === "string") {
      return parsePossiblyStringifiedJson(parsed);
    }
  } catch {
    return null;
  }
  return null;
}

function readBookingId(obj: Record<string, unknown> | null | undefined): string | null {
  if (!obj) return null;
  for (const key of ["bookingId", "booking_id", "clientReference", "client_reference"]) {
    const value = obj[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  // Nested error envelopes: { response: "{ \"bookingId\": ... }" }
  const nested = parsePossiblyStringifiedJson(obj.response);
  if (nested && nested !== obj) {
    return readBookingId(nested);
  }
  return null;
}

function readStatus(obj: Record<string, unknown> | null | undefined): string | null {
  if (!obj) return null;
  const status = obj.status;
  if (typeof status === "string" && status.trim()) return status.trim();
  const nested = parsePossiblyStringifiedJson(obj.response);
  if (nested && nested !== obj) return readStatus(nested);
  return null;
}

export type ParsedNuiteeWebhook = {
  eventName: string;
  eventNameLower: string;
  bookingId: string | null;
  status: string | null;
  request: Record<string, unknown> | null;
  response: Record<string, unknown> | null;
  action: "confirm" | "cancel" | "ignore";
};

/**
 * Extract booking id + action from a Nuitee webhook payload.
 * Prefer JSON-stringified `response.bookingId`, then top-level / data fields.
 */
export function parseNuiteeWebhookPayload(
  payload: NuiteeWebhookPayload,
): ParsedNuiteeWebhook {
  const eventName = resolveNuiteeEventName(payload);
  const eventNameLower = eventName.toLowerCase();
  const request = parsePossiblyStringifiedJson(payload.request);
  const response = parsePossiblyStringifiedJson(payload.response);

  const bookingId =
    readBookingId(response) ||
    readBookingId(request) ||
    (typeof payload.bookingId === "string" ? payload.bookingId.trim() : null) ||
    (typeof payload.booking_id === "string" ? payload.booking_id.trim() : null) ||
    (typeof payload.data?.bookingId === "string" ? payload.data.bookingId.trim() : null) ||
    (typeof payload.data?.booking_id === "string" ? payload.data.booking_id.trim() : null) ||
    null;

  const status =
    readStatus(response) ||
    (typeof payload.status === "string" ? payload.status.trim() : null) ||
    (typeof payload.data?.status === "string" ? payload.data.status.trim() : null) ||
    null;

  let action: ParsedNuiteeWebhook["action"] = "ignore";
  if (NUITEE_CANCEL_EVENTS.has(eventNameLower)) {
    action = "cancel";
  } else if (NUITEE_CONFIRM_EVENTS.has(eventNameLower)) {
    action = "confirm";
  } else if (status) {
    const s = status.toLowerCase();
    if (s === "cancelled" || s === "canceled") action = "cancel";
    else if (s === "confirmed" || s === "booked" || s === "completed") action = "confirm";
  }

  return {
    eventName,
    eventNameLower,
    bookingId,
    status,
    request,
    response,
    action,
  };
}
