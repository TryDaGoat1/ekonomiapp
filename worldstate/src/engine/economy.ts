/** Månatlig regelbaserad ekonomisk och inrikespolitisk utveckling för alla länder. */
import { clampStat, gdpPerCapita } from "./stats";
import { getBaseline, getRelation, isAtWar, relationCap } from "./relations";
import { nextRandom } from "./rng";
import type { CountryState, WorldState } from "./types";

const approach = (v: number, target: number, rate: number) => v + (target - v) * rate;

export function monthlyEconomy(w: WorldState) {
  const sanctionLoss: Record<string, number> = {};
  const totalGdp = Object.values(w.countries).reduce((s, c) => s + (c.alive ? c.stats.gdp : 0), 0);
  for (const s of w.sanctions) {
    const [from, to] = s.split(">");
    const F = w.countries[from];
    if (!F?.alive) continue;
    sanctionLoss[to] = (sanctionLoss[to] ?? 0) + (F.stats.gdp / totalGdp) * 6;
    sanctionLoss[from] = (sanctionLoss[from] ?? 0) + 0.02;
  }
  for (const c of Object.values(w.countries)) if (c.alive) updateCountry(w, c, Math.min(5, sanctionLoss[c.id] ?? 0));
}

function updateCountry(w: WorldState, c: CountryState, sanctionHit: number) {
  const s = c.stats;
  const war = isAtWar(w, c.id);
  const noise = () => (nextRandom(w) - 0.5);
  let target = s.potentialGrowth - sanctionHit;
  if (war) target -= 3;
  if (s.stability < 30) target -= 2;
  if (s.inflation > 30) target -= 1.5;
  if (s.debt > 150) target -= 0.7;
  s.gdpGrowth = clampStat("gdpGrowth", approach(s.gdpGrowth, target, 0.2) + noise() * 0.3);
  s.gdp = Math.max(0.05, s.gdp * Math.pow(1 + s.gdpGrowth / 100, 1 / 12));

  const pc = gdpPerCapita(s);
  const popGrowth = pc > 30000 ? 0.3 : pc > 10000 ? 0.8 : pc > 3000 ? 1.5 : 2.4;
  s.population *= 1 + popGrowth / 1200;

  const anchor = 2.5 + Math.max(0, -s.budgetBalance - 3) * 1.2 + (sanctionHit > 0.5 ? 4 : 0) + (war ? 6 : 0);
  s.inflation = clampStat("inflation", approach(s.inflation, anchor, 0.03) + noise() * 0.2);
  s.debt = clampStat("debt", s.debt + -s.budgetBalance / 12 - (s.debt * (s.gdpGrowth + s.inflation)) / 1200);
  s.unemployment = clampStat("unemployment", s.unemployment + (s.potentialGrowth - s.gdpGrowth) * 0.04 + noise() * 0.05);

  const approvalTarget = 45 + (s.gdpGrowth - 2) * 3 - Math.max(0, s.inflation - 3) * 0.6 - Math.max(0, s.unemployment - 6) * 0.8 + (s.stability - 50) * 0.15;
  s.approval = clampStat("approval", approach(s.approval, approvalTarget, 0.08) + noise() * 1.5);
  const stabilityTarget = 28 + s.democracy * 0.22 + s.approval * 0.3 + Math.min(12, Math.log10(Math.max(1, pc)) * 3) - (war ? 12 : 0) - s.corruption * 0.08;
  s.stability = clampStat("stability", approach(s.stability, stabilityTarget, 0.04) + noise() * 0.8);
  s.readiness = clampStat("readiness", approach(s.readiness, 30 + s.defenseSpending * 6 + (war ? 20 : 0), 0.03));
}

/** Relationer driver långsamt mot sitt strukturella jämviktsvärde. */
export function monthlyRelationDrift(w: WorldState) {
  const ids = w.relationIds, n = ids.length;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const k = i * n + j;
      const cur = w.relations[k];
      const base = w.relationBaseline[k];
      let next = cur + (base - cur) * 0.05 + (nextRandom(w) - 0.5) * 0.8;
      if (next > 69) next = Math.min(next, relationCap(w, ids[i], ids[j]));
      w.relations[k] = Math.round(Math.max(0, Math.min(100, next)) * 10) / 10;
    }
}

export { getBaseline, getRelation };
