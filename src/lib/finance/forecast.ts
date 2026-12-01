import { addDays, type LocalDate } from "./dates";
import { type Ore } from "./money";
import type { PlannedItem } from "./balance";

/**
 * Enkel, förklarbar prognos: startsaldo + planerade poster på sina datum +
 * ett genomsnittligt rörligt dagsutfall. Resultatet är alltid en
 * uppskattning och sparas aldrig som transaktioner. Byggs ut i etapp 6.
 */
export function simpleForecast(
  startBalance: Ore,
  planned: readonly PlannedItem[],
  dailyVariable: Ore,
  from: LocalDate,
  days: number,
): Array<{ date: LocalDate; balance: Ore }> {
  const byDate = new Map<LocalDate, Ore>();
  for (const p of planned) {
    if (p.status !== "planned" || p.date <= from) continue;
    byDate.set(p.date, (byDate.get(p.date) ?? 0) + p.amount);
  }
  const out = [{ date: from, balance: startBalance }];
  let running = startBalance;
  for (let i = 1; i <= days; i++) {
    const d = addDays(from, i);
    running += (byDate.get(d) ?? 0) - Math.abs(dailyVariable);
    out.push({ date: d, balance: running });
  }
  return out;
}

/**
 * Typiskt rörligt dagsutfall: medianen av dagliga utgifter de senaste
 * `days` dagarna, så att enstaka stora köp inte drar iväg prognosen.
 */
export function typicalDailySpend(dailySpend: readonly Ore[]): Ore {
  if (dailySpend.length === 0) return 0;
  const sorted = [...dailySpend].map(Math.abs).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
