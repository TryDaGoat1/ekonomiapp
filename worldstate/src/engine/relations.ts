/** Riktade relationer, nivåer och regler för relationstak. */
import type { CountryId, WorldState } from "./types";

export const RELATION_LEVELS = [
  { min: 100, id: "integrated", label: "Exceptional integration" },
  { min: 90, id: "deep", label: "Deep Integration" },
  { min: 70, id: "allied", label: "Allied" },
  { min: 55, id: "friendly", label: "Friendly" },
  { min: 40, id: "neutral", label: "Neutral" },
  { min: 30, id: "tense", label: "Tense" },
  { min: 15, id: "hostile", label: "Hostile" },
  { min: 0, id: "enemies", label: "Arch Enemies" },
] as const;
export type RelationLevelId = (typeof RELATION_LEVELS)[number]["id"];

export function relationLevel(v: number) {
  return RELATION_LEVELS.find((l) => v >= l.min) ?? RELATION_LEVELS[RELATION_LEVELS.length - 1];
}

export function indexOf(w: WorldState, id: CountryId): number {
  return w.relationIds.indexOf(id);
}

/** Cache för index-uppslag per världsinstans och matrisstorlek. */
const indexCache = new WeakMap<CountryId[], Map<CountryId, number>>();
function idx(w: WorldState, id: CountryId): number {
  let m = indexCache.get(w.relationIds);
  if (!m) {
    m = new Map(w.relationIds.map((c, i) => [c, i]));
    indexCache.set(w.relationIds, m);
  }
  return m.get(id) ?? -1;
}

export function getRelation(w: WorldState, from: CountryId, to: CountryId): number {
  const i = idx(w, from), j = idx(w, to);
  if (i < 0 || j < 0) return 50;
  return w.relations[i * w.relationIds.length + j];
}

/** Treaty-tier som två länder delar (högsta). Hubbavtal räknas bara mellan nav och medlem. */
export function sharedTier(w: WorldState, a: CountryId, b: CountryId): number {
  let tier = 0;
  for (const t of w.treaties) {
    if (!t.active || t.capTier <= tier) continue;
    if (!t.members.includes(a) || !t.members.includes(b)) continue;
    if (t.hub && a !== t.hub && b !== t.hub) continue;
    tier = t.capTier;
  }
  return tier;
}

/** Högsta tillåtna relationsvärde mellan två länder enligt reglerna. */
export function relationCap(w: WorldState, a: CountryId, b: CountryId): number {
  const tier = sharedTier(w, a, b);
  return tier >= 3 ? 100 : tier === 2 ? 99 : tier === 1 ? 89 : 69;
}

export function setRelation(w: WorldState, from: CountryId, to: CountryId, value: number): number {
  const i = idx(w, from), j = idx(w, to);
  if (i < 0 || j < 0 || i === j) return 0;
  const v = Math.round(Math.max(0, Math.min(relationCap(w, from, to), value)) * 10) / 10;
  w.relations[i * w.relationIds.length + j] = v;
  return v;
}

export function adjustRelation(w: WorldState, from: CountryId, to: CountryId, delta: number): number {
  return setRelation(w, from, to, getRelation(w, from, to) + delta);
}

export function adjustMutual(w: WorldState, a: CountryId, b: CountryId, delta: number, deltaBack = delta) {
  adjustRelation(w, a, b, delta);
  adjustRelation(w, b, a, deltaBack);
}

export function getBaseline(w: WorldState, from: CountryId, to: CountryId): number {
  const i = idx(w, from), j = idx(w, to);
  if (i < 0 || j < 0) return 50;
  return w.relationBaseline[i * w.relationIds.length + j];
}

export function adjustBaseline(w: WorldState, from: CountryId, to: CountryId, delta: number) {
  const i = idx(w, from), j = idx(w, to);
  if (i < 0 || j < 0 || i === j) return;
  const k = i * w.relationIds.length + j;
  w.relationBaseline[k] = Math.max(0, Math.min(100, w.relationBaseline[k] + delta));
}

/** Klipper alla relationer till gällande tak (efter att avtal ändrats). */
export function enforceCaps(w: WorldState) {
  const ids = w.relationIds, n = ids.length;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const k = i * n + j;
      if (w.relations[k] > 69) {
        const cap = relationCap(w, ids[i], ids[j]);
        if (w.relations[k] > cap) w.relations[k] = cap;
      }
    }
}

/** Tar bort ett land ur matrisen (t.ex. vid union). */
export function removeFromMatrix(w: WorldState, id: CountryId) {
  const n = w.relationIds.length, r = indexOf(w, id);
  if (r < 0) return;
  const keep = (k: number) => Math.floor(k / n) !== r && k % n !== r;
  w.relations = w.relations.filter((_, k) => keep(k));
  w.relationBaseline = w.relationBaseline.filter((_, k) => keep(k));
  w.relationIds = w.relationIds.filter((c) => c !== id);
}

/** Lägger till ett nytt land i matrisen med givna startvärden (kopierade från ett befintligt land). */
export function addToMatrix(w: WorldState, id: CountryId, copyFrom?: CountryId) {
  const n = w.relationIds.length, src = copyFrom ? indexOf(w, copyFrom) : -1;
  const rel: number[] = [], base: number[] = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= n; j++) {
      const oi = i === n ? src : i, oj = j === n ? src : j;
      const v = i === j ? 100 : oi >= 0 && oj >= 0 ? w.relations[oi * n + oj] : 50;
      const b = i === j ? 100 : oi >= 0 && oj >= 0 ? w.relationBaseline[oi * n + oj] : 50;
      rel.push(oi === oj && i !== j ? 60 : v);
      base.push(oi === oj && i !== j ? 60 : b);
    }
  w.relationIds = [...w.relationIds, id];
  w.relations = rel;
  w.relationBaseline = base;
}

export function isAtWar(w: WorldState, a: CountryId, b?: CountryId): boolean {
  return w.wars.some((war) => {
    const sides = [war.attackers, war.defenders];
    if (!b) return sides.some((s) => s.includes(a));
    return (war.attackers.includes(a) && war.defenders.includes(b)) || (war.attackers.includes(b) && war.defenders.includes(a));
  });
}

export function hasSanction(w: WorldState, from: CountryId, to: CountryId) {
  return w.sanctions.includes(`${from}>${to}`);
}

export function treatiesOf(w: WorldState, id: CountryId) {
  return w.treaties.filter((t) => t.active && t.members.includes(id));
}
