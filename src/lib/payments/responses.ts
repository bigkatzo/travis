import { NextResponse } from "next/server";
import { LedgerValidationError } from "@/lib/ledger/tab";

const HEADERS = { "Cache-Control": "no-store" };

export function paymentsOk<T extends Record<string, unknown>>(data: T, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status, headers: HEADERS });
}

export function paymentsUnavailable(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 503, headers: HEADERS });
}

export function paymentsBadRequest(error: string) {
  return NextResponse.json({ ok: false, error }, { status: 400, headers: HEADERS });
}

export function paymentsUnauthorized(error = "Sign in required") {
  return NextResponse.json({ ok: false, error }, { status: 401, headers: HEADERS });
}

export function paymentsForbidden(error = "Forbidden") {
  return NextResponse.json({ ok: false, error }, { status: 403, headers: HEADERS });
}

export function paymentsNotFound(error = "Not found") {
  return NextResponse.json({ ok: false, error }, { status: 404, headers: HEADERS });
}

export function paymentsConflict(error: string, code?: string, extra?: Record<string, unknown>) {
  return NextResponse.json(
    { ok: false, error, ...(code ? { code } : {}), ...extra },
    { status: 409, headers: HEADERS },
  );
}

export function paymentsUnprocessable(error: string, code?: string) {
  return NextResponse.json(
    { ok: false, error, ...(code ? { code } : {}) },
    { status: 422, headers: HEADERS },
  );
}

export function paymentsError(error: unknown, fallback = "Payment request failed") {
  if (error instanceof LedgerValidationError && error.name === "IdempotencyOwnershipError") {
    return paymentsConflict(error.message, "idempotency_conflict");
  }
  if (error instanceof SyntaxError) return paymentsBadRequest("Invalid JSON body");
  if (error instanceof LedgerValidationError) {
    return paymentsBadRequest(error.message);
  }
  const message = error instanceof Error ? error.message : fallback;
  console.error("[travis/payments]", error);
  return NextResponse.json({ ok: false, error: message }, { status: 500, headers: HEADERS });
}
