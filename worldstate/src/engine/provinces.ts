/**
 * Provinser: statisk geografi (från scripts/build-provinces.mjs) och hjälpfunktioner för
 * ägande och kontroll. Världens tillstånd lagrar bara ägare (`provinceOwner`) och ockupation (`occupied`).
 */
import raw from "@/data/generated/provinces.json";
import seps from "@/data/generated/separatists.json";
import type { CountryId, WorldState } from "./types";

export interface ProvinceInfo {
  id: string;
  name: string;
  /** Territorium (admin 0-område) som provinsen hör till. */
  t: string;
  x: number;
  y: number;
  /** Värde (befolkning, yta, huvudstad) – används för krigsmål och storlek. */
  w: number;
  n: string[];
  coastal: boolean;
  capital: string;
}

type Raw = [string, string, string, number, number, number, number[], number, string];
const rows = raw as unknown as Raw[];
export const PROVINCES: ProvinceInfo[] = rows.map((r) => ({
  id: r[0], name: r[1], t: r[2], x: r[3], y: r[4], w: r[5], n: [], coastal: r[7] === 1, capital: r[8],
}));
rows.forEach((r, i) => { PROVINCES[i].n = r[6].map((j) => rows[j][0]); });
export const PROVINCE: Record<string, ProvinceInfo> = Object.fromEntries(PROVINCES.map((p) => [p.id, p]));
export const PROVINCES_OF_TERRITORY: Record<string, string[]> = {};
for (const p of PROVINCES) (PROVINCES_OF_TERRITORY[p.t] ??= []).push(p.id);

export interface SeparatistInfo { id: string; name: string; parent: string; flag: string | null; provinces: string[] }
export const SEPARATISTS: SeparatistInfo[] = seps as SeparatistInfo[];

/** Initialt ägande: varje provins tillhör sitt territoriums ägare. */
export function initialProvinceOwners(w: Pick<WorldState, "territories">): Record<string, CountryId | null> {
  return Object.fromEntries(PROVINCES.map((p) => [p.id, w.territories[p.t]?.owner ?? null]));
}

export const controllerOf = (w: WorldState, pid: string): CountryId | null => w.occupied[pid] ?? w.provinceOwner[pid] ?? null;

export function provincesOwnedBy(w: WorldState, id: CountryId): string[] {
  const out: string[] = [];
  for (const pid in w.provinceOwner) if (w.provinceOwner[pid] === id) out.push(pid);
  return out;
}

export function provincesControlledBy(w: WorldState, id: CountryId): string[] {
  const out: string[] = [];
  for (const pid in w.provinceOwner) if (controllerOf(w, pid) === id) out.push(pid);
  return out;
}

/** Huvudstadsprovinsen för ett land (den med huvudstad bland ägda provinser, annars den mest värdefulla). */
export function capitalProvince(w: WorldState, id: CountryId): string | null {
  const own = provincesOwnedBy(w, id);
  if (!own.length) return null;
  const c = w.countries[id];
  const named = own.find((p) => PROVINCE[p].capital && (PROVINCE[p].capital === c?.capital || PROVINCE[p].t === id));
  return named ?? own.reduce((a, b) => (PROVINCE[b].w > PROVINCE[a].w ? b : a));
}

/** Etikettpunkt för ett land: tyngdpunkt av ägda provinser kring huvudstaden. */
export function labelPoint(w: WorldState, id: CountryId, fallback?: { x: number; y: number }): { x: number; y: number } | null {
  const own = provincesOwnedBy(w, id);
  if (!own.length) return null;
  const capP = capitalProvince(w, id);
  if (fallback && capP && PROVINCE[capP].t === id) {
    // Den fasta etikettpunkten gäller bara så länge landet äger nästan hela sitt ursprungliga territorium.
    const core = PROVINCES_OF_TERRITORY[id] ?? [];
    const tot = core.reduce((s, p) => s + PROVINCE[p].w, 0);
    const kept = core.filter((p) => w.provinceOwner[p] === id).reduce((s, p) => s + PROVINCE[p].w, 0);
    if (tot && kept / tot > 0.9) return fallback;
  }
  const anchor = PROVINCE[capP ?? own[0]];
  // Bara provinser nära ankaret (undviker att utomeuropeiska öar drar etiketten ut i havet).
  const near = own.map((p) => PROVINCE[p]).filter((p) => Math.abs(p.x - anchor.x) < 25 && Math.abs(p.y - anchor.y) < 18);
  const tw = near.reduce((s, p) => s + Math.sqrt(p.w), 0);
  return { x: near.reduce((s, p) => s + p.x * Math.sqrt(p.w), 0) / tw, y: near.reduce((s, p) => s + p.y * Math.sqrt(p.w), 0) / tw };
}

/** Totalt provinsvärde för ett land (ägt) och andel som kontrolleras av fienden. */
export function occupationShare(w: WorldState, id: CountryId): number {
  let total = 0, lost = 0;
  for (const pid in w.provinceOwner) {
    if (w.provinceOwner[pid] !== id) continue;
    total += PROVINCE[pid].w;
    if (w.occupied[pid]) lost += PROVINCE[pid].w;
  }
  return total ? lost / total : 0;
}

const ownedWeight = (w: WorldState, id: CountryId) => {
  let s = 0;
  for (const pid in w.provinceOwner) if (w.provinceOwner[pid] === id) s += PROVINCE[pid].w;
  return s;
};

/**
 * Överför provinser (legalt ägande) och rensar ockupation. Befolkning och BNP följer med i
 * proportion till provinsernas värde (BNP minskar något: krigsskador och kapitalflykt).
 */
export function transferProvinces(w: WorldState, pids: string[], to: CountryId, gdpKeep = 0.8) {
  const byPrev: Record<string, number> = {};
  for (const pid of pids) { const o = w.provinceOwner[pid]; if (o && o !== to) byPrev[o] = (byPrev[o] ?? 0) + PROVINCE[pid].w; }
  const totals = Object.fromEntries(Object.keys(byPrev).map((o) => [o, ownedWeight(w, o)]));
  for (const pid of pids) { w.provinceOwner[pid] = to; delete w.occupied[pid]; }
  const dst = w.countries[to];
  for (const [o, moved] of Object.entries(byPrev)) {
    const src = w.countries[o];
    if (!src || !totals[o]) continue;
    const f = Math.min(1, moved / totals[o]);
    const pop = src.stats.population * f, gdp = src.stats.gdp * f;
    src.stats.population -= pop; src.stats.gdp -= gdp;
    if (dst) { dst.stats.population += pop; dst.stats.gdp += gdp * gdpKeep; }
  }
  syncTerritoryOwners(w);
}

/** Territoriets ägare = ägaren av flest provinsvärde i det (för kompatibilitet och etiketter). */
export function syncTerritoryOwners(w: WorldState) {
  for (const [tid, pids] of Object.entries(PROVINCES_OF_TERRITORY)) {
    const t = w.territories[tid];
    if (!t) continue;
    const score: Record<string, number> = {};
    for (const pid of pids) { const o = w.provinceOwner[pid]; if (o) score[o] = (score[o] ?? 0) + PROVINCE[pid].w; }
    const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
    t.owner = best ? best[0] : null;
  }
}

export const distance2 = (a: ProvinceInfo, b: ProvinceInfo) => {
  const dx = (a.x - b.x) * Math.cos(((a.y + b.y) / 2) * (Math.PI / 180));
  return dx * dx + (a.y - b.y) ** 2;
};
