import { addMonths, daysBetween, monthsUntil, type LocalDate } from "./dates";
import { type Ore } from "./money";

/**
 * Sparmålsberäkningar. Sparmål är virtuella reservationer och flyttar aldrig
 * riktiga pengar. Alla belopp i öre.
 */

export interface GoalInput {
  target: Ore;
  saved: Ore;
  targetDate?: LocalDate | null;
  /** Planerat sparande per månad. */
  monthlyPlan?: Ore | null;
  /** När planen började och hur mycket som var sparat då; används för före/efter plan. */
  planStart?: { date: LocalDate; saved: Ore } | null;
}

export type GoalStatus = "done" | "on_track" | "behind" | "no_plan" | "no_deadline" | "overdue";

export interface GoalPlan {
  remaining: Ore;
  monthsLeft: number | null;
  requiredPerMonth: Ore | null;
  requiredPerWeek: Ore | null;
  /** När målet nås med nuvarande månadssparande. */
  projectedDate: LocalDate | null;
  status: GoalStatus;
  /** Positivt = före plan, negativt = efter plan. */
  aheadBy: Ore | null;
  /** Realistiskt nytt slutdatum när målet ligger efter. */
  suggestedDate: LocalDate | null;
}

const ceilDiv = (a: number, b: number) => Math.ceil(a / b);

export function planGoal(goal: GoalInput, today: LocalDate): GoalPlan {
  const remaining = Math.max(goal.target - goal.saved, 0);
  const monthly = goal.monthlyPlan && goal.monthlyPlan > 0 ? goal.monthlyPlan : null;

  const projectedDate =
    remaining === 0 ? today : monthly ? addMonths(today, ceilDiv(remaining, monthly)) : null;

  let monthsLeft: number | null = null;
  let requiredPerMonth: Ore | null = null;
  let requiredPerWeek: Ore | null = null;
  if (goal.targetDate) {
    monthsLeft = monthsUntil(today, goal.targetDate);
    const daysLeft = daysBetween(today, goal.targetDate);
    const weeksLeft = Math.ceil(daysLeft / 7);
    requiredPerMonth = monthsLeft > 0 ? ceilDiv(remaining, monthsLeft) : remaining;
    requiredPerWeek = weeksLeft > 0 ? ceilDiv(remaining, weeksLeft) : remaining;
  }

  let aheadBy: Ore | null = null;
  if (goal.planStart && goal.targetDate && goal.targetDate > goal.planStart.date) {
    const total = daysBetween(goal.planStart.date, goal.targetDate);
    const elapsed = Math.min(Math.max(daysBetween(goal.planStart.date, today), 0), total);
    const toSave = goal.target - goal.planStart.saved;
    const expected = goal.planStart.saved + Math.round((toSave * elapsed) / total);
    aheadBy = goal.saved - expected;
  }

  let status: GoalStatus;
  if (remaining === 0) status = "done";
  else if (!goal.targetDate) status = "no_deadline";
  else if (goal.targetDate < today) status = "overdue";
  else if (!monthly) status = "no_plan";
  else status = projectedDate! <= goal.targetDate ? "on_track" : "behind";

  const suggestedDate = status === "behind" || status === "overdue" ? projectedDate : null;

  return {
    remaining,
    monthsLeft,
    requiredPerMonth,
    requiredPerWeek,
    projectedDate,
    status,
    aheadBy,
    suggestedDate,
  };
}

export interface Feasibility {
  requiredPerMonth: Ore;
  monthlySurplus: Ore;
  shortfall: Ore;
  realistic: boolean;
}

/**
 * Räcker det genomsnittliga månadsöverskottet till alla sparmål samtidigt?
 * Mål utan slutdatum räknas med sitt planerade månadssparande.
 */
export function goalsFeasibility(
  goals: readonly GoalInput[],
  monthlySurplus: Ore,
  today: LocalDate,
): Feasibility {
  let required = 0;
  for (const g of goals) {
    const plan = planGoal(g, today);
    if (plan.status === "done") continue;
    required += plan.requiredPerMonth ?? g.monthlyPlan ?? 0;
  }
  const shortfall = Math.max(required - monthlySurplus, 0);
  return { requiredPerMonth: required, monthlySurplus, shortfall, realistic: shortfall === 0 };
}
