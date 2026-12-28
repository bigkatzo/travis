import { LedgerValidationError } from "@/lib/ledger/tab";

export class IdempotencyOwnershipError extends LedgerValidationError {
  constructor(message = "idempotencyKey is already in use for another booking or trip") {
    super(message);
    this.name = "IdempotencyOwnershipError";
  }
}

/** Ensure a replayed ledger row belongs to the same trip, booking, and entry type. */
export function assertLedgerIdempotencyOwnership(
  existing: {
    tripId: string;
    bookingId?: string | null;
    entryType?: string;
    payerMemberId?: string;
  },
  expected: {
    tripId: string;
    bookingId: string | null;
    entryType?: string;
    payerMemberId?: string;
  },
): void {
  if (existing.tripId !== expected.tripId) {
    throw new IdempotencyOwnershipError("idempotencyKey is already in use for another trip");
  }
  if ((existing.bookingId ?? null) !== expected.bookingId) {
    throw new IdempotencyOwnershipError("idempotencyKey is already in use for another booking");
  }
  if (expected.entryType && existing.entryType !== expected.entryType) {
    throw new IdempotencyOwnershipError("idempotencyKey is already in use for a different ledger entry type");
  }
  if (expected.payerMemberId && existing.payerMemberId !== expected.payerMemberId) {
    throw new IdempotencyOwnershipError("idempotencyKey is already in use for another payer");
  }
}
