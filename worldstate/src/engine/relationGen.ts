/**
 * Regelbaserad generering av startrelationer – inga AI-anrop.
 * Steg: (1) strukturell modell (orientering, avtal, grannskap, region, styrelseskick),
 * (2) deterministiskt brus per riktat par, (3) kurerade justeringar, (4) regeltak.
 * Granska resultatet med `pnpm relations:report`.
 */
import { RELATION_OVERRIDES } from "@/data/curated";
import { hash01 } from "./rng";
import { relationCap, sharedTier } from "./relations";
import type { WorldState } from "./types";

export interface GenInput {
  borders: Record<string, string[]>;
}

export function structuralRelation(w: WorldState, a: string, b: string, borders: Record<string, string[]>): number {
  const A = w.countries[a], B = w.countries[b];
  let v = 50;
  const diff = Math.abs(A.alignment - B.alignment); // 0..2
  v += 4 - diff * 10; // +4 .. −16
  if (A.alignment > 0.7 && B.alignment > 0.7) v += 4;
  if (A.alignment * B.alignment < -0.36) v -= 10; // tydligt motsatta läger

  // Gemensamma avtal
  let treatyBonus = 0;
  for (const t of w.treaties) {
    if (!t.members.includes(a) || !t.members.includes(b)) continue;
    if (t.hub && a !== t.hub && b !== t.hub) continue;
    treatyBonus += t.capTier === 2 ? 18 : t.capTier === 1 ? (t.type === "defense" ? 12 : 8) : 3;
  }
  v += Math.min(20, treatyBonus);

  const neighbours = borders[a]?.includes(b);
  if (neighbours) v += diff > 1 ? -8 : 3;
  if (A.subregion && A.subregion === B.subregion) v += 4;
  else if (A.region === B.region) v += 2;

  const da = A.stats.democracy, db = B.stats.democracy;
  if (da >= 70 && db >= 70) v += 4;
  else if (da < 35 && db < 35) v += 3;

  // Asymmetri: små länder värderar stormakter starkare (positivt eller negativt).
  const bigB = B.stats.gdp > 1500, smallA = A.stats.gdp < 100;
  if (bigB && smallA) v += (v - 50) * 0.15;

  // Deterministiskt brus ±4 per riktat par.
  v += (hash01(a + ">" + b) - 0.5) * 8;
  return v;
}

export function generateRelations(w: WorldState, input: GenInput) {
  const ids = w.relationIds, n = ids.length;
  const rel = new Array<number>(n * n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      rel[i * n + j] = i === j ? 100 : structuralRelation(w, ids[i], ids[j], input.borders);

  const pos = new Map(ids.map((c, i) => [c, i]));
  for (const o of RELATION_OVERRIDES) {
    const i = pos.get(o.a), j = pos.get(o.b);
    if (i === undefined || j === undefined) continue;
    rel[i * n + j] = o.ab;
    rel[j * n + i] = o.ba;
  }
  for (const war of w.wars)
    for (const a of war.attackers)
      for (const d of war.defenders) {
        const i = pos.get(a)!, j = pos.get(d)!;
        rel[i * n + j] = Math.min(rel[i * n + j], 5);
        rel[j * n + i] = Math.min(rel[j * n + i], 5);
      }

  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const k = i * n + j;
      rel[k] = Math.round(Math.max(0, Math.min(relationCap(w, ids[i], ids[j]), rel[k])));
    }
  w.relations = rel;
  w.relationBaseline = rel.slice();
}

/** Sammanställning för granskning av startrelationerna. */
export function relationReport(w: WorldState) {
  const ids = w.relationIds, n = ids.length;
  const buckets: Record<string, number> = {};
  const violations: string[] = [];
  let asym: { pair: string; d: number }[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const v = w.relations[i * n + j];
      const b = v >= 100 ? "100" : v >= 90 ? "90-99" : v >= 70 ? "70-89" : v >= 55 ? "55-69" : v >= 40 ? "40-54" : v >= 30 ? "30-39" : v >= 15 ? "15-29" : "0-14";
      buckets[b] = (buckets[b] ?? 0) + 1;
      const tier = sharedTier(w, ids[i], ids[j]);
      if ((v > 69 && tier < 1) || (v > 89 && tier < 2) || (v > 99 && tier < 3)) violations.push(`${ids[i]}>${ids[j]}=${v}`);
      if (j > i) asym.push({ pair: `${ids[i]}/${ids[j]}`, d: Math.abs(v - w.relations[j * n + i]) });
    }
  asym = asym.sort((x, y) => y.d - x.d).slice(0, 10);
  return { total: n * (n - 1), buckets, violations, mostAsymmetric: asym };
}
