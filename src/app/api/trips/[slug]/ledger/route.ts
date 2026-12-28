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
import { resolveTripBySlugOrId } from "@/lib/trips/access";
import {
  findActorMembership,
  resolveTripActor,
} from "@/lib/trips/membership";
import { isUniqueViolation } from "@/lib/webhooks/verify";

const HEADERS = { "Cache-Control": "no-store" };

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

async function requireLedgerAccess(
  request: NextRequest,
  slug: string,
): Promise<
  | { ok: true; tripId: string; memberId: string; actorId: string }
  | { ok: false; response: Response }
> {
  if (!isDatabaseConfigured()) {
    // Demo fallback when Postgres is unset (local / preview without DB).
    return { ok: true, tripId: slug, memberId: "demo", actorId: "demo" };
  }

  const { actor, rawGuest } = await resolveTripActor(request);
  // No Better Auth session and no guest cookie: require identity before trip lookup.
  if (!actor && !rawGuest) {
    return {
      ok: false,
      response: json({ ok: false, error: "Sign in required" }, 401),
    };
  }

  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, slug);
  if (!trip) {
    return { ok: false, response: json({ ok: false, error: "Trip not found" }, 404) };
  }

  const member = await findActorMembership(db, trip.id, actor, rawGuest);
  if (!member) {
    return {
      ok: false,
      response: json({ ok: false, error: "Trip membership required" }, 403),
    };
  }

  const actorId =
    actor?.kind === "user"
      ? actor.userId
      : actor?.kind === "guest"
        ? actor.guestId
        : member.id;

  return { ok: true, tripId: trip.id, memberId: member.id, actorId };
}

/**
 * GET /api/trips/[slug]/ledger
 * Returns ledger entries, per-member nets, and minimal settlements.
 * Accepts trip UUID or public slug. Requires auth + trip membership when DB is configured.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  if (!isDatabaseConfigured()) return emptyLedger(slug);

  const access = await requireLedgerAccess(request, slug);
  if (!access.ok) return access.response;

  try {
    const db = requireDb();
    const entries = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.tripId, access.tripId))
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
      tripId: access.tripId,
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
 * POST /api/trips/[slug]/ledger
 * Inserts an idempotent ledger entry when splits sum exactly to amountCents.
 * Requires auth + trip membership when DB is configured.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  await connection();
  const { slug: rawSlug } = await context.params;
  const slug = (rawSlug ?? "").trim();
  if (!slug) return json({ ok: false, error: "Missing trip slug" }, 400);

  if (!isDatabaseConfigured()) {
    return json(
      { ok: false, configured: false, error: "DATABASE_URL is not configured" },
      503,
    );
  }

  const access = await requireLedgerAccess(request, slug);
  if (!access.ok) return access.response;

  try {
    const body = (await request.json()) as PostBody;
    const entryType = typeof body.entryType === "string" ? body.entryType : "";
    if (!ENTRY_TYPES.has(entryType)) {
      return json({ ok: false, error: "Invalid entryType" }, 400);
    }

    const payerMemberId =
      typeof body.payerMemberId === "string" ? body.payerMemberId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payerMemberId)) {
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
      typeof body.bookingId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.bookingId)
        ? body.bookingId
        : null;

    const db = requireDb();
    const tripId = access.tripId;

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
