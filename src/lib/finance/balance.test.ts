import { describe, expect, it } from "vitest";
import { accountBalance, overview, type Account, type BookedTransaction } from "./balance";
import { kr } from "./money";

const today = "2026-12-10";
const checking: Account = { id: "a1", kind: "everyday", openingBalance: kr(10000), openingDate: "2026-12-01" };
const savings: Account = { id: "a2", kind: "savings", openingBalance: kr(20000), openingDate: "2026-12-01" };

const txs: BookedTransaction[] = [
  { accountId: "a1", amount: kr(-500), date: "2026-12-02", status: "booked" },
  { accountId: "a1", amount: kr(-75), date: "2026-12-05", status: "pending" },
  { accountId: "a1", amount: kr(-300), date: "2026-12-06", status: "booked", replacedBy: "imp1" },
  { accountId: "a1", amount: kr(-200), date: "2026-11-30", status: "booked" },
  { accountId: "a1", amount: kr(-100), date: "2026-12-12", status: "booked" },
  // överföring mellan egna konton: summan över konton blir 0
  { accountId: "a1", amount: kr(-1000), date: "2026-12-03", status: "booked" },
  { accountId: "a2", amount: kr(1000), date: "2026-12-03", status: "booked" },
];

describe("accountBalance", () => {
  it("räknar bara bokförda, ej ersatta transaktioner fram till idag", () => {
    expect(accountBalance(checking, txs, today)).toBe(kr(10000 - 500 - 1000));
  });

  it("bankens saldo vinner över manuella transaktioner", () => {
    const linked = { ...checking, bankBalance: { asOf: today, balance: kr(4321) } };
    expect(accountBalance(linked, txs, today)).toBe(kr(4321));
  });
});

describe("overview", () => {
  const base = {
    today,
    accounts: [checking, savings],
    transactions: txs,
    goalReservations: [kr(3000), kr(2000)],
    buffer: kr(2000),
  };

  it("planerad inkomst ökar aldrig det faktiska saldot", () => {
    const without = overview({ ...base, planned: [] });
    const withIncome = overview({
      ...base,
      planned: [{ date: "2026-12-25", amount: kr(30000), status: "planned" }],
    });
    expect(withIncome.actual).toBe(without.actual);
    expect(withIncome.available).toBe(without.available);
  });

  it("räknar tillgängligt, fritt att använda och per dag", () => {
    const o = overview({
      ...base,
      planned: [
        { date: "2026-12-15", amount: kr(-1200), status: "planned" },
        { date: "2026-12-25", amount: kr(30000), status: "planned" },
        { date: "2026-12-28", amount: kr(-5000), status: "planned" }, // efter lön
        { date: "2026-12-12", amount: kr(-999), status: "skipped" },
      ],
    });
    expect(o.actual).toBe(kr(8500 + 21000));
    expect(o.reserved).toBe(kr(5000));
    expect(o.available).toBe(kr(24500));
    expect(o.plannedExpensesInPeriod).toBe(kr(1200));
    expect(o.freeToSpend).toBe(kr(24500 - 1200 - 2000));
    expect(o.daysLeft).toBe(15);
    expect(o.perDay).toBe(Math.floor(kr(21300) / 15));
  });

  it("per dag blir 0 när bufferten inte räcker", () => {
    const o = overview({ ...base, buffer: kr(100000), planned: [] });
    expect(o.freeToSpend).toBeLessThan(0);
    expect(o.perDay).toBe(0);
  });
});

import { balanceSeries } from "./balance";

describe("balanceSeries", () => {
  it("slutar på samma saldo som accountBalance", () => {
    const series = balanceSeries([checking, savings], txs, "2026-12-01", today);
    expect(series).toHaveLength(10);
    expect(series.at(-1)!.balance).toBe(
      accountBalance(checking, txs, today) + accountBalance(savings, txs, today),
    );
    // överföringen den 3:e ändrar inte totalen
    expect(series[2].balance).toBe(series[1].balance);
  });
});
