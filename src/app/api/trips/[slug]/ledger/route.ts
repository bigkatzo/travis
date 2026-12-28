import { and, asc, eq } from "drizzle-orm";
import { connection, type NextRequest } from "next/server";
import { isDatabaseConfigured, requireDb, schema } from "@/db";
import { getAuth, isAuthConfigured } from "@/lib/auth";
import {
  computeTripBalances,
  LedgerValidationError,
  validateSplits,
  assertCurrencyCode,
  assertNonZeroIntegerCents,
  type LedgerSplit,
} from "@/lib/ledger/tab";
import { assertLedgerIdempotencyOwnership, IdempotencyOwnershipError } from "@/lib/ledger/idempotency";
import {
  assertBookingMutator,
  findTripMembership,
  resolveTripBySlugOrId,
} from "@/lib/trips/access";
import { findActorMembership, hasGuestSession, readGuestCookie } from "@/lib/trips/membership";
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
  | { ok: true; tripId: string; userId: string; guest?: boolean }
  | { ok: false; response: Response }
> {
  if (!isDatabaseConfigured()) {
    // Demo fallback when Postgres is unset (local / preview without DB).
    return { ok: true, tripId: slug, userId: "demo" };
  }

  if (!isAuthConfigured()) {
    return {
      ok: false,
      response: json(
        { ok: false, configured: false, error: "Database auth is not configured" },
        503,
      ),
    };
  }

  const session = await getAuth().api.getSession({ headers: request.headers });
  const userId = session?.user?.id ?? null;
  const rawGuest = readGuestCookie(request);
  const guestCookie = hasGuestSession(rawGuest) ? rawGuest : null;
  if (!userId && !guestCookie) {
    return { ok: false, response: json({ ok: false, error: "Sign in required" }, 401) };
  }

  const db = requireDb();
  const trip = await resolveTripBySlugOrId(db, slug);
  if (!trip) {
    return { ok: false, response: json({ ok: false, error: "Trip not found" }, 404) };
  }

  const member = userId ? await findTripMembership(db, trip.id, userId) : null;
  if (member && userId) return { ok: true, tripId: trip.id, userId };

  const guestMember = guestCookie
    ? await findActorMembership(db, trip.id, null, guestCookie)
    : null;
  if (!guestMember) {
    return {
      ok: false,
      response: json({ ok: false, error: "Trip membership required" }, 403),
    };
  }

  return { ok: true, tripId: trip.id, userId: guestMember.userId ?? guestMember.id, guest: true };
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

    if (access.guest) {
      const isVoid =
        entryType === "refund" && idempotencyKey.startsWith(`tab:${tripId}:void:`);
      if (entryType !== "group_expense" && !isVoid) {
        return json({ ok: false, error: "Guests can only record group expenses" }, 403);
      }
      if (bookingId || body.stripePaymentIntentId || body.stripeRefundId) {
        return json({ ok: false, error: "Guests can only record group expenses" }, 403);
      }
      const roster = await db
        .select({ id: schema.tripMembers.id })
        .from(schema.tripMembers)
        .where(eq(schema.tripMembers.tripId, tripId));
      const ids = new Set(roster.map((m) => m.id));
      if (!ids.has(payerMemberId) || splits.some((s) => !ids.has(s.memberId))) {
        return json({ ok: false, error: "Payer and splits must be trip members" }, 400);
      }
      if (isVoid) {
        const targetId = idempotencyKey.slice(`tab:${tripId}:void:`.length);
        const [target] = /^[0-9a-f-]{36}$/i.test(targetId)
          ? await db
              .select()
              .from(schema.ledgerEntries)
              .where(and(eq(schema.ledgerEntries.tripId, tripId), eq(schema.ledgerEntries.id, targetId)))
              .limit(1)
          : [];
        if (
          !target ||
          target.entryType !== "group_expense" ||
          target.payerMemberId !== payerMemberId ||
          target.currency !== currency ||
          Math.abs(target.amountCents) !== Math.abs(amountCents) ||
          JSON.stringify(target.splitsJson.map((s) => [s.memberId, s.amountCents])) !==
            JSON.stringify(splits.map((s) => [s.memberId, s.amountCents]))
        ) {
          return json({ ok: false, error: "Reversal must match the original expense" }, 400);
        }
      }
    }

    if (bookingId) {
      const bookingAccess = await assertBookingMutator(db, bookingId, access.userId);
      if (!bookingAccess.ok || bookingAccess.booking.tripId !== tripId) {
        return json({ ok: false, error: "Booking owner or trip Captain required" }, 403);
      }
    }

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
      assertLedgerIdempotencyOwnership(existing, {
        tripId,
        bookingId,
        entryType,
        payerMemberId,
      });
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
    if (error instanceof IdempotencyOwnershipError) {
      return json({ ok: false, error: "idempotencyKey is already in use" }, 409);
    }
    if (error instanceof LedgerValidationError) {
      return json({ ok: false, error: error.message }, 400);
    }
    console.error("[travis/ledger/post]", error);
    return json({ ok: false, error: "Failed to write ledger entry" }, 500);
  }
}
