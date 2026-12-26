/**
 * Exhaustive Tab money-math verification (Node, no browser).
 * Covers all 4 split modes, odd divisors, 4 currencies, mixed-currency
 * balances, net-zero conservation, and settle-up simplification.
 */
import assert from "node:assert/strict";
import {
  majorToMinor,
  minorToMajor,
  allocateByWeights,
  computeExpenseShares,
  convertMinor,
  convertSharesToBase,
  simplifyDebts,
  balancesNetZero,
  computeBalances,
  applySettlements,
} from "../public/plan/tab-math.js";

const RATES = {
  USD: { rate: 1 },
  EUR: { rate: 0.9365 },
  ILS: { rate: 3.3 },
  MXN: { rate: 19.9 },
};

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log("  ok  ", name);
  } catch (err) {
    console.error("  FAIL", name);
    console.error("       ", err.message);
    process.exitCode = 1;
  }
}

function sumShares(shares) {
  return shares.reduce((s, x) => s + x.amountMinor, 0);
}

function majorsOf(shares) {
  return shares.map(s => Number(minorToMajor(s.amountMinor).toFixed(2)));
}

console.log("\n=== majorToMinor / minorToMajor ===");
check("100 → 10000 cents", () => assert.equal(majorToMinor(100), 10000));
check("'100.00' → 10000", () => assert.equal(majorToMinor("100.00"), 10000));
check("'33.333' truncates to cents (33.33)", () => assert.equal(majorToMinor("33.333"), 3333));
check("float 0.1+0.2 style '0.30'", () => assert.equal(majorToMinor("0.30"), 30));
check("round-trip 1999 cents", () => assert.equal(majorToMinor(minorToMajor(1999)), 1999));

console.log("\n=== Hamilton allocateByWeights ===");
check("100.00 / 5 equal → 20.00×5", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const out = allocateByWeights(10000, ids.map(id => ({ id, weight: 1 })));
  assert.equal(sumShares(out), 10000);
  assert.deepEqual(majorsOf(out), [20, 20, 20, 20, 20]);
});
check("100.00 / 3 equal → 33.34, 33.33, 33.33", () => {
  const out = allocateByWeights(10000, [
    { id: "a", weight: 1 },
    { id: "b", weight: 1 },
    { id: "c", weight: 1 },
  ]);
  assert.equal(sumShares(out), 10000);
  assert.deepEqual(majorsOf(out), [33.34, 33.33, 33.33]);
});
check("100.00 / 7 equal sums exact", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  const out = allocateByWeights(10000, ids.map(id => ({ id, weight: 1 })));
  assert.equal(sumShares(out), 10000);
  // 10000 = 7*1428 + 4 → four rows get +1 cent
  assert.equal(out.filter(s => s.amountMinor === 1429).length, 4);
  assert.equal(out.filter(s => s.amountMinor === 1428).length, 3);
});
check("couple weights 1,1,1,2,2 on 100.00", () => {
  const out = allocateByWeights(10000, [
    { id: "Arik", weight: 1 },
    { id: "Batya", weight: 1 },
    { id: "Adina", weight: 1 },
    { id: "EG", weight: 2 },
    { id: "NS", weight: 2 },
  ]);
  assert.equal(sumShares(out), 10000);
});
check("zero weights fall back to equal", () => {
  const out = allocateByWeights(100, [
    { id: "a", weight: 0 },
    { id: "b", weight: 0 },
  ]);
  assert.equal(sumShares(out), 100);
  assert.deepEqual(out.map(s => s.amountMinor), [50, 50]);
});

console.log("\n=== computeExpenseShares modes × currencies ===");
const CURRENCIES = ["USD", "EUR", "MXN", "ILS"];
const PEOPLE = ["Arik", "Batya", "Adina", "Eitan & Gabi", "Noy & Sebas"];
const peopleW = id => (id.includes("&") ? 2 : 1);

for (const curr of CURRENCIES) {
  check(`${curr} Shares 1x×5 of 100 → 20.00 each`, () => {
    const shares = computeExpenseShares({
      amountMinor: 10000,
      splitIds: PEOPLE,
      splitMode: "shares",
      shareWeights: Object.fromEntries(PEOPLE.map(id => [id, 1])),
    });
    assert.equal(sumShares(shares), 10000);
    assert.ok(shares.every(s => s.amountMinor === 2000), JSON.stringify(shares));
  });

  check(`${curr} Equally couple-weighted of 100 sums exact`, () => {
    const shares = computeExpenseShares({
      amountMinor: 10000,
      splitIds: PEOPLE,
      splitMode: "equal",
    }, peopleW);
    assert.equal(sumShares(shares), 10000);
  });

  check(`${curr} % 20 each of 100 → 20.00×5`, () => {
    const shares = computeExpenseShares({
      amountMinor: 10000,
      splitIds: PEOPLE,
      splitMode: "percent",
      percents: Object.fromEntries(PEOPLE.map(id => [id, 20])),
    });
    assert.equal(sumShares(shares), 10000);
    assert.ok(shares.every(s => s.amountMinor === 2000));
  });

  check(`${curr} Exact 20×5 of 100`, () => {
    const shares = computeExpenseShares({
      amountMinor: 10000,
      splitIds: PEOPLE,
      splitMode: "exact",
      exactMinors: Object.fromEntries(PEOPLE.map(id => [id, 2000])),
    });
    assert.equal(sumShares(shares), 10000);
  });
}

check("% repeating 33.33/33.33/33.34 of 100", () => {
  const ids = ["a", "b", "c"];
  const shares = computeExpenseShares({
    amountMinor: 10000,
    splitIds: ids,
    splitMode: "percent",
    percents: { a: 33.33, b: 33.33, c: 33.34 },
  });
  assert.equal(sumShares(shares), 10000);
});

check("% equal thirds via relative weights sum exact", () => {
  const ids = ["a", "b", "c"];
  const shares = computeExpenseShares({
    amountMinor: 10000,
    splitIds: ids,
    splitMode: "percent",
    percents: { a: 1 / 3 * 100, b: 1 / 3 * 100, c: 1 / 3 * 100 },
  });
  assert.equal(sumShares(shares), 10000);
});

check("USD 100 / 3 Shares → 33.34, 33.33, 33.33", () => {
  const ids = ["a", "b", "c"];
  const shares = computeExpenseShares({
    amountMinor: 10000,
    splitIds: ids,
    splitMode: "shares",
    shareWeights: { a: 1, b: 1, c: 1 },
  });
  assert.deepEqual(majorsOf(shares), [33.34, 33.33, 33.33]);
});

console.log("\n=== FX convertMinor + balanced share conversion ===");
check("ILS 100 → EUR is single-rounded", () => {
  const eur = convertMinor(10000, "ILS", "EUR", RATES);
  // 100 / 3.3 * 0.9365 * 100 = 2837.878… → 2838
  assert.equal(eur, 2838);
});
check("balanced ILS 100 / 5 → EUR shares sum to converted total", () => {
  const native = allocateByWeights(10000, PEOPLE.map(id => ({ id, weight: 1 })));
  const { baseTotal, shares } = convertSharesToBase(native, 10000, "ILS", "EUR", RATES);
  assert.equal(sumShares(shares), baseTotal);
  assert.equal(baseTotal, convertMinor(10000, "ILS", "EUR", RATES));
});
check("independent per-row FX would drift — balanced does not", () => {
  const native = allocateByWeights(10000, PEOPLE.map(id => ({ id, weight: 1 })));
  const naive = native.map(s => convertMinor(s.amountMinor, "ILS", "EUR", RATES));
  const naiveSum = naive.reduce((a, b) => a + b, 0);
  const convertedTotal = convertMinor(10000, "ILS", "EUR", RATES);
  // Document that naive sum can drift:
  assert.notEqual(naiveSum, convertedTotal);
  const { baseTotal, shares } = convertSharesToBase(native, 10000, "ILS", "EUR", RATES);
  assert.equal(sumShares(shares), baseTotal);
  assert.equal(baseTotal, convertedTotal);
});

console.log("\n=== Balances, net-zero, settle-up ===");
check("single ILS expense → net-zero balances", () => {
  const expenses = [{
    amountMinor: 10000,
    currency: "ILS",
    payerId: "Arik",
    splitIds: PEOPLE,
    splitMode: "shares",
    shareWeights: Object.fromEntries(PEOPLE.map(id => [id, 1])),
  }];
  const bal = computeBalances(expenses, PEOPLE, RATES, "EUR", peopleW);
  assert.ok(balancesNetZero(bal), JSON.stringify(bal));
});

check("mixed ILS+USD+EUR+MXN expenses → net-zero", () => {
  const expenses = [
    {
      amountMinor: 10000, currency: "ILS", payerId: "Arik",
      splitIds: PEOPLE, splitMode: "shares",
      shareWeights: Object.fromEntries(PEOPLE.map(id => [id, 1])),
    },
    {
      amountMinor: 5000, currency: "USD", payerId: "Batya",
      splitIds: ["Arik", "Batya", "Adina"], splitMode: "equal",
    },
    {
      amountMinor: 21000, currency: "EUR", payerId: "Adina",
      splitIds: PEOPLE, splitMode: "percent",
      percents: Object.fromEntries(PEOPLE.map(id => [id, 20])),
    },
    {
      amountMinor: 19900, currency: "MXN", payerId: "Eitan & Gabi",
      splitIds: ["Eitan & Gabi", "Noy & Sebas", "Arik"],
      splitMode: "exact",
      exactMinors: { "Eitan & Gabi": 9900, "Noy & Sebas": 5000, Arik: 5000 },
    },
  ];
  const bal = computeBalances(expenses, PEOPLE, RATES, "EUR", peopleW);
  assert.ok(balancesNetZero(bal), JSON.stringify(bal));
  const debts = simplifyDebts(bal, 0);
  const paid = {};
  const recv = {};
  for (const d of debts) {
    paid[d.from] = (paid[d.from] || 0) + d.amountMinor;
    recv[d.to] = (recv[d.to] || 0) + d.amountMinor;
  }
  for (const id of PEOPLE) {
    const net = bal[id] || 0;
    if (net < 0) assert.equal(paid[id] || 0, -net, id + " debt");
    if (net > 0) assert.equal(recv[id] || 0, net, id + " credit");
  }
  const after = applySettlements(bal, debts);
  for (const id of PEOPLE) assert.equal(after[id], 0, id + " unsettled after settle");
});

check("declined traveler omitted from split still nets zero", () => {
  const active = PEOPLE.filter(id => id !== "Adina");
  const expenses = [{
    amountMinor: 10000,
    currency: "USD",
    payerId: "Arik",
    splitIds: active,
    splitMode: "shares",
    shareWeights: Object.fromEntries(active.map(id => [id, 1])),
  }];
  // Adina remains in the member list (historical / declined) with zero activity
  const bal = computeBalances(expenses, PEOPLE, RATES, "EUR", peopleW);
  assert.equal(bal.Adina, 0);
  assert.ok(balancesNetZero(bal));
});

check("demo EUR expenses → net-zero", () => {
  const demo = [
    { amountMinor: 42000, currency: "EUR", payerId: "Arik", splitIds: PEOPLE, splitMode: "equal" },
    { amountMinor: 21000, currency: "EUR", payerId: "Batya", splitIds: PEOPLE, splitMode: "equal" },
    { amountMinor: 9800, currency: "EUR", payerId: "Arik", splitIds: PEOPLE.slice(0, 4), splitMode: "equal" },
  ];
  const bal = computeBalances(demo, PEOPLE, RATES, "EUR", peopleW);
  assert.ok(balancesNetZero(bal), JSON.stringify(bal));
});

console.log(`\n${passed} checks passed${process.exitCode ? " (with failures)" : ""}\n`);
if (!process.exitCode) process.exit(0);
