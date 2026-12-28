/**
 * Cent-exact Travis Tab ledger math.
 * All amounts are integer minor units (cents). No floating-point money math.
 */

export type LedgerSplit = {
  memberId: string;
  amountCents: number;
};

export type LedgerEntryLike = {
  id?: string;
  entryType: string;
  payerMemberId: string;
  currency: string;
  amountCents: number;
  splitsJson: LedgerSplit[];
};

export type MemberBalance = {
  memberId: string;
  /** Positive = owed money; negative = owes. */
  netCents: number;
};

export type CurrencyBalances = {
  currency: string;
  members: MemberBalance[];
  /** Algebraic sum of member nets; must be 0 for a balanced ledger. */
  sumCents: number;
};

export type SettlementPlanLine = {
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
  currency: string;
};

export type TripBalanceResult = {
  byCurrency: CurrencyBalances[];
  settlements: SettlementPlanLine[];
};

export class LedgerValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerValidationError";
  }
}

const CURRENCY_RE = /^[A-Z]{3}$/;

/** True when value is a finite integer (including negative). */
export function isIntegerCents(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && Number.isFinite(value);
}

export function assertPositiveIntegerCents(value: unknown, label = "amountCents"): number {
  if (!isIntegerCents(value) || value <= 0) {
    throw new LedgerValidationError(`${label} must be a positive integer (cents)`);
  }
  return value;
}

export function assertNonZeroIntegerCents(value: unknown, label = "amountCents"): number {
  if (!isIntegerCents(value) || value === 0) {
    throw new LedgerValidationError(`${label} must be a non-zero integer (cents)`);
  }
  return value;
}

export function assertCurrencyCode(value: unknown): string {
  if (typeof value !== "string" || !CURRENCY_RE.test(value)) {
    throw new LedgerValidationError("currency must be a 3-letter ISO 4217 code");
  }
  return value;
}

/**
 * Validates splits: every line is integer cents, member ids present,
 * and sum(splits.amountCents) === amountCents exactly.
 */
export function validateSplits(
  amountCents: number,
  splits: LedgerSplit[],
): LedgerSplit[] {
  assertNonZeroIntegerCents(amountCents);
  if (!Array.isArray(splits) || splits.length === 0) {
    throw new LedgerValidationError("splits must be a non-empty array");
  }

  const normalized: LedgerSplit[] = [];
  let sum = 0;
  for (const split of splits) {
    if (!split || typeof split.memberId !== "string" || !split.memberId.trim()) {
      throw new LedgerValidationError("each split requires a memberId");
    }
    if (!isIntegerCents(split.amountCents) || split.amountCents < 0) {
      throw new LedgerValidationError("each split.amountCents must be a non-negative integer");
    }
    sum += split.amountCents;
    normalized.push({
      memberId: split.memberId.trim(),
      amountCents: split.amountCents,
    });
  }

  const target = Math.abs(amountCents);
  if (sum !== target) {
    throw new LedgerValidationError(
      `splits must sum to ${target} cents (got ${sum})`,
    );
  }
  return normalized;
}

/**
 * Apply one ledger entry into a mutable balance map for a single currency.
 * Refund reverses the charge direction so nets stay cent-exact.
 */
function applyEntry(
  balances: Map<string, number>,
  entry: LedgerEntryLike,
): void {
  const sign = entry.entryType === "refund" ? -1 : 1;
  const amount = assertNonZeroIntegerCents(entry.amountCents);
  const splits = validateSplits(amount, entry.splitsJson);

  const bump = (memberId: string, delta: number) => {
    balances.set(memberId, (balances.get(memberId) ?? 0) + delta);
  };

  bump(entry.payerMemberId, sign * Math.abs(amount));
  for (const split of splits) {
    bump(split.memberId, -sign * split.amountCents);
  }
}

/** Greedy debt simplification within one currency. */
export function simplifyDebtsForCurrency(
  currency: string,
  balances: Record<string, number>,
): SettlementPlanLine[] {
  const debtors = Object.entries(balances)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  const creditors = Object.entries(balances)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amount: v }))
    .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

  const result: SettlementPlanLine[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay > 0) {
      result.push({
        fromMemberId: debtors[i].id,
        toMemberId: creditors[j].id,
        amountCents: pay,
        currency,
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount === 0) i += 1;
    if (creditors[j].amount === 0) j += 1;
  }
  return result;
}

/**
 * Group ledger entries by currency, compute per-member nets, and a
 * minimal pairwise settlement plan. All arithmetic is integer cents.
 */
export function computeTripBalances(entries: LedgerEntryLike[]): TripBalanceResult {
  const byCurrencyMaps = new Map<string, Map<string, number>>();

  for (const entry of entries) {
    const currency = assertCurrencyCode(entry.currency);
    let map = byCurrencyMaps.get(currency);
    if (!map) {
      map = new Map();
      byCurrencyMaps.set(currency, map);
    }
    applyEntry(map, entry);
  }

  const byCurrency: CurrencyBalances[] = [];
  const settlements: SettlementPlanLine[] = [];

  for (const currency of [...byCurrencyMaps.keys()].sort()) {
    const map = byCurrencyMaps.get(currency)!;
    const record: Record<string, number> = {};
    let sumCents = 0;
    const members: MemberBalance[] = [];
    for (const memberId of [...map.keys()].sort()) {
      const netCents = map.get(memberId) ?? 0;
      record[memberId] = netCents;
      sumCents += netCents;
      members.push({ memberId, netCents });
    }
    if (sumCents !== 0) {
      throw new LedgerValidationError(
        `ledger imbalance in ${currency}: sum=${sumCents} (must be 0)`,
      );
    }
    byCurrency.push({ currency, members, sumCents });
    settlements.push(...simplifyDebtsForCurrency(currency, record));
  }

  return { byCurrency, settlements };
}
