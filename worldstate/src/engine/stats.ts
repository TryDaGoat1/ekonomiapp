/**
 * Registret över landsegenskaper. Nya egenskaper läggs till här med standardvärde;
 * äldre sparfiler får automatiskt standardvärdet (se storage/migrate).
 */
export type StatCategory = "economy" | "politics" | "military" | "society";
export type StatFormat = "pct" | "index" | "usd_bn" | "millions" | "usd";

export interface StatDef {
  id: string;
  label: string;
  category: StatCategory;
  format: StatFormat;
  min: number;
  max: number;
  default: number;
  /** Högre värde är bättre för landet (styr färg i UI). */
  higherIsBetter: boolean | null;
  source: string;
}

export const STATS: StatDef[] = [
  { id: "population", label: "Population", category: "society", format: "millions", min: 0, max: 1e5, default: 1, higherIsBetter: null, source: "UN/IMF approx. 2024 or Natural Earth 2019" },
  { id: "gdp", label: "GDP", category: "economy", format: "usd_bn", min: 0, max: 1e6, default: 1, higherIsBetter: true, source: "IMF approx. 2024 or Natural Earth 2019" },
  { id: "gdpGrowth", label: "GDP growth", category: "economy", format: "pct", min: -30, max: 30, default: 2.5, higherIsBetter: true, source: "Game estimate" },
  { id: "potentialGrowth", label: "Trend growth", category: "economy", format: "pct", min: -10, max: 15, default: 2.5, higherIsBetter: true, source: "Game model" },
  { id: "inflation", label: "Inflation", category: "economy", format: "pct", min: -10, max: 1000, default: 4, higherIsBetter: false, source: "Game estimate" },
  { id: "unemployment", label: "Unemployment", category: "economy", format: "pct", min: 0, max: 60, default: 6, higherIsBetter: false, source: "Game estimate" },
  { id: "debt", label: "Public debt", category: "economy", format: "pct", min: 0, max: 400, default: 60, higherIsBetter: false, source: "Game estimate (% of GDP)" },
  { id: "taxRevenue", label: "Tax revenue", category: "economy", format: "pct", min: 0, max: 60, default: 20, higherIsBetter: null, source: "Game estimate (% of GDP)" },
  { id: "budgetBalance", label: "Budget balance", category: "economy", format: "pct", min: -40, max: 40, default: -2, higherIsBetter: true, source: "Game estimate (% of GDP)" },
  { id: "tradeOpenness", label: "Trade openness", category: "economy", format: "pct", min: 0, max: 400, default: 60, higherIsBetter: null, source: "Game estimate (exports+imports, % of GDP)" },
  { id: "energySecurity", label: "Energy security", category: "economy", format: "index", min: 0, max: 100, default: 50, higherIsBetter: true, source: "Game estimate" },
  { id: "stability", label: "Political stability", category: "politics", format: "index", min: 0, max: 100, default: 55, higherIsBetter: true, source: "Game estimate" },
  { id: "approval", label: "Government approval", category: "politics", format: "index", min: 0, max: 100, default: 48, higherIsBetter: true, source: "Game estimate" },
  { id: "democracy", label: "Democracy level", category: "politics", format: "index", min: 0, max: 100, default: 50, higherIsBetter: true, source: "Game estimate (index-like)" },
  { id: "corruption", label: "Corruption", category: "politics", format: "index", min: 0, max: 100, default: 50, higherIsBetter: false, source: "Game estimate" },
  { id: "defenseSpending", label: "Defense budget", category: "military", format: "pct", min: 0, max: 60, default: 1.5, higherIsBetter: null, source: "SIPRI-level approx. or estimate (% of GDP)" },
  { id: "readiness", label: "Military readiness", category: "military", format: "index", min: 0, max: 100, default: 45, higherIsBetter: true, source: "Game estimate" },
  { id: "tech", label: "Technology level", category: "military", format: "index", min: 0, max: 100, default: 45, higherIsBetter: true, source: "Game estimate" },
];

export const STAT_BY_ID: Record<string, StatDef> = Object.fromEntries(STATS.map((s) => [s.id, s]));

export function clampStat(id: string, v: number): number {
  const d = STAT_BY_ID[id];
  if (!d) return v;
  return Math.min(d.max, Math.max(d.min, v));
}

/** Härledda mått – beräknas, lagras inte. */
export function gdpPerCapita(stats: Record<string, number>): number {
  return (stats.gdp * 1e9) / Math.max(1, stats.population * 1e6);
}

export function defenseBudgetUsdBn(stats: Record<string, number>): number {
  return (stats.gdp * stats.defenseSpending) / 100;
}

/** Militär styrka 0–100: logaritm av försvarsbudget justerat för teknik, beredskap och kärnvapen. */
export function militaryStrength(stats: Record<string, number>, nuclear: boolean): number {
  const budget = Math.max(0.01, defenseBudgetUsdBn(stats));
  const base = Math.log10(budget * 1000) * 18; // 10 mn USD ≈ 18, 1000 mdr ≈ 108
  const v = base * (0.55 + stats.tech / 220) * (0.75 + stats.readiness / 400) + (nuclear ? 10 : 0);
  return Math.round(Math.max(0, Math.min(100, v - 20)));
}
