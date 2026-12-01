import { addDays, daysBetween, type LocalDate } from "./dates";
import { assertOre, sum, type Ore } from "./money";

/**
 * Saldobegreppen. Grundregel: bara bokförda transaktioner och bankens
 * rapporterade saldo är verkliga pengar. Planerat och reserverat påverkar
 * aldrig det faktiska saldot. Se docs/decisions/0003-saldobegrepp.md.
 */

export type AccountKind = "everyday" | "savings" | "credit" | "cash";

export interface Account {
  id: string;
  kind: AccountKind;
  /** Saldo vid början av `openingDate`. */
  openingBalance: Ore;
  openingDate: LocalDate;
  archived?: boolean;
  /** Senaste saldo rapporterat av banken. Är auktoritativt när det finns. */
  bankBalance?: { asOf: LocalDate; balance: Ore } | null;
}

export interface BookedTransaction {
  accountId: string;
  amount: Ore; // negativt = pengar ut
  date: LocalDate;
  status: "booked" | "pending";
  /** Satt när en importerad transaktion ersatt den här manuella. */
  replacedBy?: string | null;
}

export interface PlannedItem {
  date: LocalDate;
  amount: Ore; // positivt = inkomst, negativt = utgift
  status: "planned" | "realized" | "skipped";
}

export function countsTowardBalance(tx: BookedTransaction, today: LocalDate): boolean {
  return tx.status === "booked" && !tx.replacedBy && tx.date <= today;
}

/** Faktiskt saldo för ett konto. */
export function accountBalance(
  account: Account,
  transactions: readonly BookedTransaction[],
  today: LocalDate,
): Ore {
  if (account.bankBalance) return account.bankBalance.balance;
  const own = transactions.filter(
    (tx) =>
      tx.accountId === account.id &&
      tx.date >= account.openingDate &&
      countsTowardBalance(tx, today),
  );
  return assertOre(account.openingBalance + sum(own.map((tx) => tx.amount)));
}

export interface OverviewInput {
  today: LocalDate;
  accounts: readonly Account[];
  transactions: readonly BookedTransaction[];
  /** Summan av avsättningar per aktivt sparmål. */
  goalReservations: readonly Ore[];
  planned: readonly PlannedItem[];
  buffer: Ore;
  /** Hur långt fram vi tittar om ingen inkomst är planerad. */
  fallbackHorizonDays?: number;
}

export interface Overview {
  actual: Ore;
  reserved: Ore;
  available: Ore;
  nextIncome: PlannedItem | null;
  periodEnd: LocalDate;
  plannedExpensesInPeriod: Ore;
  buffer: Ore;
  /** Kan vara negativt; gränssnittet visar då en varning. */
  freeToSpend: Ore;
  daysLeft: number;
  perDay: Ore;
}

export function overview(input: OverviewInput): Overview {
  const { today } = input;
  const active = input.accounts.filter((a) => !a.archived);
  const actual = sum(active.map((a) => accountBalance(a, input.transactions, today)));
  const reserved = sum(input.goalReservations.map((r) => Math.max(r, 0)));
  const available = actual - reserved;

  const upcoming = input.planned
    .filter((p) => p.status === "planned" && p.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  const nextIncome = upcoming.find((p) => p.amount > 0 && p.date > today) ?? null;
  const periodEnd = nextIncome?.date ?? addDays(today, input.fallbackHorizonDays ?? 30);

  const plannedExpensesInPeriod = -sum(
    upcoming.filter((p) => p.amount < 0 && p.date < periodEnd).map((p) => p.amount),
  );

  const freeToSpend = available - plannedExpensesInPeriod - input.buffer;
  const daysLeft = Math.max(daysBetween(today, periodEnd), 1);
  const perDay = freeToSpend > 0 ? Math.floor(freeToSpend / daysLeft) : 0;

  return {
    actual,
    reserved,
    available,
    nextIncome,
    periodEnd,
    plannedExpensesInPeriod,
    buffer: input.buffer,
    freeToSpend,
    daysLeft,
    perDay,
  };
}

export interface BalancePoint {
  date: LocalDate;
  balance: Ore;
}

/**
 * Totalt faktiskt saldo vid slutet av varje dag från `from` till `to`.
 * Används för saldodiagrammet. Bankkopplade konton hanteras senare
 * (då används bankens saldohistorik).
 */
export function balanceSeries(
  accounts: readonly Account[],
  transactions: readonly BookedTransaction[],
  from: LocalDate,
  to: LocalDate,
): BalancePoint[] {
  const active = accounts.filter((a) => !a.archived);
  const ids = new Set(active.map((a) => a.id));
  const opening = new Map(active.map((a) => [a.id, a]));
  const deltas = new Map<LocalDate, Ore>();
  let running = 0;

  for (const a of active) {
    if (a.openingDate <= from) running += a.openingBalance;
    else deltas.set(a.openingDate, (deltas.get(a.openingDate) ?? 0) + a.openingBalance);
  }
  for (const tx of transactions) {
    if (!ids.has(tx.accountId) || !countsTowardBalance(tx, to)) continue;
    if (tx.date < opening.get(tx.accountId)!.openingDate) continue;
    if (tx.date < from) running += tx.amount;
    else deltas.set(tx.date, (deltas.get(tx.date) ?? 0) + tx.amount);
  }

  const points: BalancePoint[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    running += deltas.get(d) ?? 0;
    points.push({ date: d, balance: running });
  }
  return points;
}
