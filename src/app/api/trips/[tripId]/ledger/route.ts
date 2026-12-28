import { asc, eq } from "drizzle-orm";
import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import {
  computeTripBalances,
  LedgerValidationError,
  validateSplits,
  assertCurrencyCode,
  assertNonZeroIntegerCents,
  type LedgerSplit,
} from "@/lib/ledger/tab";
import { isUniqueViolation } from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ENTRY_TYPES = new Set([
  "booking_charge",
  "group_expense",
  "settlement",
  "refund",
  "fee",
  "adjustment",
]);

function json(data: Record<string, unknown>, status = 200) {
  return Response.json(data, { status, headers: HEADERS });
}

function emptyLedger(tripId: string) {
  return json({
    ok: true,
    configured: false,
    tripId,
    entries: [],
    balances: [],
    settlements: [],
  });
}

/**
 * GET /api/trips/[tripId]/ledger
 * Returns ledger entries, per-member nets, and minimal settlements.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ tripId: string }> },
) {
  await connection();
  const { tripId } = await context.params;
  if (!UUID_RE.test(tripId)) return json({ ok: false, error: "Invalid tripId" }, 400);

  if (!isDatabaseConfigured()) return emptyLedger(tripId);

  try {
    const db = requireDb();
    const entries = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.tripId, tripId))
      .orderBy(asc(schema.ledgerEntries.createdAt));

    const computed = computeTripBalances(
      entries.map((row) => ({
        id: row.id,
        entryType: row.entryType,
        payerMemberId: row.payerMemberId,
        currency: row.currency,
        amountCents: row.amountCents,
        splitsJson: row.splitsJson,
      })),
    );

    return json({
      ok: true,
      configured: true,
      tripId,
      entries,
      balances: computed.byCurrency,
      settlements: computed.settlements,
    });
  } catch (error) {
    console.error("[travis/ledger/get]", error);
    return json({ ok: false, error: "Failed to load ledger" }, 500);
  }
}

type PostBody = {
  entryType?: unknown;
  payerMemberId?: unknown;
  currency?: unknown;
  amountCents?: unknown;
  splits?: unknown;
  bookingId?: unknown;
  note?: unknown;
  idempotencyKey?: unknown;
  stripePaymentIntentId?: unknown;
  stripeRefundId?: unknown;
};

/**
 * POST /api/trips/[tripId]/ledger
 * Inserts an idempotent ledger entry when splits sum exactly to amountCents.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tripId: string }> },
) {
  await connection();
  const { tripId } = await context.params;
  if (!UUID_RE.test(tripId)) return json({ ok: false, error: "Invalid tripId" }, 400);

  if (!isDatabaseConfigured()) {
    return json(
      { ok: false, configured: false, error: "DATABASE_URL is not configured" },
      503,
    );
  }

  try {
    const body = (await request.json()) as PostBody;
    const entryType = typeof body.entryType === "string" ? body.entryType : "";
    if (!ENTRY_TYPES.has(entryType)) {
      return json({ ok: false, error: "Invalid entryType" }, 400);
    }

    const payerMemberId =
      typeof body.payerMemberId === "string" ? body.payerMemberId : "";
    if (!UUID_RE.test(payerMemberId)) {
      return json({ ok: false, error: "payerMemberId must be a UUID" }, 400);
    }

    const idempotencyKey =
      typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
    if (!idempotencyKey) {
      return json({ ok: false, error: "idempotencyKey is required" }, 400);
    }

    const amountCents = assertNonZeroIntegerCents(body.amountCents);
    const currency = assertCurrencyCode(
      typeof body.currency === "string" ? body.currency.trim().toUpperCase() : body.currency,
    );
    const splits = validateSplits(amountCents, (body.splits as LedgerSplit[]) ?? []);

    const bookingId =
      typeof body.bookingId === "string" && UUID_RE.test(body.bookingId)
        ? body.bookingId
        : null;

    const db = requireDb();

    let inserted: typeof schema.ledgerEntries.$inferSelect;
    try {
      const [row] = await db
        .insert(schema.ledgerEntries)
        .values({
          tripId,
          bookingId,
          entryType: entryType as typeof schema.ledgerEntries.$inferInsert.entryType,
          payerMemberId,
          currency,
          amountCents,
          splitsJson: splits,
          stripePaymentIntentId:
            typeof body.stripePaymentIntentId === "string"
              ? body.stripePaymentIntentId
              : null,
          stripeRefundId:
            typeof body.stripeRefundId === "string" ? body.stripeRefundId : null,
          note: typeof body.note === "string" ? body.note : null,
          idempotencyKey,
        })
        .returning();
      inserted = row;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const [existing] = await db
        .select()
        .from(schema.ledgerEntries)
        .where(eq(schema.ledgerEntries.idempotencyKey, idempotencyKey))
        .limit(1);
      if (!existing) throw error;
      inserted = existing;
    }

    const entries = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.tripId, tripId))
      .orderBy(asc(schema.ledgerEntries.createdAt));

    const computed = computeTripBalances(
      entries.map((row) => ({
        id: row.id,
        entryType: row.entryType,
        payerMemberId: row.payerMemberId,
        currency: row.currency,
        amountCents: row.amountCents,
        splitsJson: row.splitsJson,
      })),
    );

    return json({
      ok: true,
      configured: true,
      tripId,
      entry: inserted,
      entries,
      balances: computed.byCurrency,
      settlements: computed.settlements,
    });
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return json({ ok: false, error: error.message }, 400);
    }
    console.error("[travis/ledger/post]", error);
    return json({ ok: false, error: "Failed to write ledger entry" }, 500);
  }
}
