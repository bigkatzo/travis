import type { Expense, Settlement } from "./types";

/** Net balance in trip-currency minor units: positive = owed money, negative = owes. */
export function computeBalances(
  memberIds: string[],
  expenses: Expense[],
  settlements: Settlement[],
): Record<string, number> {
  const balances: Record<string, number> = Object.fromEntries(
    memberIds.map((id) => [id, 0]),
  );

  for (const expense of expenses) {
    for (const payer of expense.payers) {
      if (balances[payer.memberId] !== undefined) {
        balances[payer.memberId] += Math.round(
          payer.paidMinor * expense.fxRateToTripCurrency,
        );
      }
    }
    for (const split of expense.splits) {
      if (balances[split.memberId] !== undefined) {
        balances[split.memberId] -= Math.round(
          split.owedMinor * expense.fxRateToTripCurrency,
        );
      }
    }
  }

  for (const s of settlements) {
    if (balances[s.fromMemberId] !== undefined) balances[s.fromMemberId] += s.amountMinor;
    if (balances[s.toMemberId] !== undefined) balances[s.toMemberId] -= s.amountMinor;
  }

  return balances;
}

/** Greedy debt simplification → who owes whom. */
export function simplifyDebts(
  balances: Record<string, number>,
): Array<{ from: string; to: string; amountMinor: number }> {
  const debtors = Object.entries(balances)
    .filter(([, v]) => v < -0.5)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort((a, b) => b.amount - a.amount);
  const creditors = Object.entries(balances)
    .filter(([, v]) => v > 0.5)
    .map(([id, v]) => ({ id, amount: v }))
    .sort((a, b) => b.amount - a.amount);

  const result: Array<{ from: string; to: string; amountMinor: number }> = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay > 0.5) {
      result.push({
        from: debtors[i].id,
        to: creditors[j].id,
        amountMinor: Math.round(pay),
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount < 0.5) i += 1;
    if (creditors[j].amount < 0.5) j += 1;
  }
  return result;
}

export function equalSplits(
  memberIds: string[],
  amountMinor: number,
): Array<{ memberId: string; owedMinor: number }> {
  if (memberIds.length === 0) return [];
  const base = Math.floor(amountMinor / memberIds.length);
  let remainder = amountMinor - base * memberIds.length;
  return memberIds.map((memberId) => {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    return { memberId, owedMinor: base + extra };
  });
}

/**
 * Equal-per-person splits: couples (weight 2) owe twice a solo seat.
 * Matches `/plan` Tab `travelerShareWeight` behavior.
 */
export function weightedSplits(
  shares: Array<{ memberId: string; weight?: number }>,
  amountMinor: number,
): Array<{ memberId: string; owedMinor: number }> {
  if (shares.length === 0) return [];
  const weights = shares.map((s) => ({
    memberId: s.memberId,
    weight: Math.max(1, Math.trunc(s.weight ?? 1)),
  }));
  const totalWeight = weights.reduce((sum, s) => sum + s.weight, 0);
  if (totalWeight <= 0) return equalSplits(shares.map((s) => s.memberId), amountMinor);

  const exact = weights.map((s) => ({
    memberId: s.memberId,
    exact: (amountMinor * s.weight) / totalWeight,
  }));
  const floors = exact.map((s) => ({
    memberId: s.memberId,
    owedMinor: Math.floor(s.exact),
    frac: s.exact - Math.floor(s.exact),
  }));
  let remainder = amountMinor - floors.reduce((sum, s) => sum + s.owedMinor, 0);
  floors
    .slice()
    .sort((a, b) => b.frac - a.frac)
    .forEach((row) => {
      if (remainder <= 0) return;
      const target = floors.find((f) => f.memberId === row.memberId);
      if (target) {
        target.owedMinor += 1;
        remainder -= 1;
      }
    });
  return floors.map(({ memberId, owedMinor }) => ({ memberId, owedMinor }));
}

export function formatMoney(minor: number, currency: string): string {
  const amount = minor / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}
