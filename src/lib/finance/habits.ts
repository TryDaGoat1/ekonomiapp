import { type Ore } from "./money";

/**
 * Vad en vana kostar över tid om den fortsätter.
 * 75 kr tre gånger i veckan => 11 700 kr per år.
 */
export function habitCost(amountPerTime: Ore, timesPerWeek: number) {
  const perWeek = Math.round(amountPerTime * timesPerWeek);
  const perYear = perWeek * 52;
  const perMonth = Math.round(perYear / 12);
  return { perWeek, perMonth, perYear };
}

export type Cadence = "weekly" | "monthly" | "quarterly" | "yearly";

const PER_YEAR: Record<Cadence, number> = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1 };

/** En återkommande kostnad omräknad till månad och år. */
export function recurringCost(amount: Ore, cadence: Cadence) {
  const perYear = amount * PER_YEAR[cadence];
  return { perMonth: Math.round(perYear / 12), perYear };
}
