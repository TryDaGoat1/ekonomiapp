/** Bygger startvärlden "World 2026" från genererad basdata och kurerade tabeller. */
import { initArmies } from "./armies";
import { coveredUpkeep } from "./forces";
import baseCountries from "@/data/generated/countries.json";
import baseTerritories from "@/data/generated/territories.json";
import * as C from "@/data/curated";
import { generateRelations } from "./relationGen";
import { STATS } from "./stats";
import { PROVINCES, initialProvinceOwners } from "./provinces";
import { initialMovements } from "./separatism";
import type { CountryState, Territory, WorldState } from "./types";

export const SCHEMA_VERSION = 3;
export const SCENARIO = { id: "world-2026", name: "World 2026", startDate: "2026-01-01" };

type Base = (typeof baseCountries)[number];

const INCOME_DEFAULTS: Record<string, Record<string, number>> = {
  "1": { gdpGrowth: 1.6, inflation: 2.6, unemployment: 5.5, debt: 75, taxRevenue: 34, corruption: 22, tech: 82, readiness: 55, energySecurity: 62, tradeOpenness: 80 },
  "2": { gdpGrowth: 2.8, inflation: 2.8, unemployment: 4, debt: 40, taxRevenue: 18, corruption: 40, tech: 70, readiness: 50, energySecurity: 70, tradeOpenness: 100 },
  "3": { gdpGrowth: 3, inflation: 5, unemployment: 8, debt: 60, taxRevenue: 21, corruption: 58, tech: 52, readiness: 45, energySecurity: 55, tradeOpenness: 60 },
  "4": { gdpGrowth: 4, inflation: 7, unemployment: 7, debt: 58, taxRevenue: 15, corruption: 68, tech: 35, readiness: 40, energySecurity: 42, tradeOpenness: 55 },
  "5": { gdpGrowth: 4.2, inflation: 10, unemployment: 6, debt: 50, taxRevenue: 11, corruption: 76, tech: 20, readiness: 35, energySecurity: 30, tradeOpenness: 50 },
};

function buildCountry(b: Base): CountryState {
  const tier = (b.income ?? "4").slice(0, 1);
  const inc = INCOME_DEFAULTS[tier] ?? INCOME_DEFAULTS["4"];
  const stats: Record<string, number> = Object.fromEntries(STATS.map((s) => [s.id, inc[s.id] ?? s.default]));
  const curated = b.id in C.GDP_2024 || b.id in C.POP_2024;
  stats.population = C.POP_2024[b.id] ?? (b.population ?? 1e6) / 1e6;
  stats.gdp = C.GDP_2024[b.id] ?? (b.gdpMusd ?? 1000) / 1000;
  stats.democracy = C.democracyFor(b.id) ?? (tier <= "2" ? 66 : 50);
  // Korruption hänger ihop med demokratinivå och inkomst.
  stats.corruption = Math.round((inc.corruption + (100 - stats.democracy) * 0.6) / 1.6);
  const pick = (table: Record<string, number>, stat: string) => { if (b.id in table) stats[stat] = table[b.id]; };
  pick(C.INFLATION, "inflation"); pick(C.DEBT, "debt"); pick(C.UNEMPLOYMENT, "unemployment");
  pick(C.GROWTH, "gdpGrowth"); pick(C.DEFENSE_PCT, "defenseSpending"); pick(C.TECH, "tech");
  stats.potentialGrowth = b.id === "UKR" || b.id === "RUS" ? 2.5 : stats.gdpGrowth;
  stats.stability = C.STABILITY[b.id] ?? Math.round(35 + stats.democracy * 0.3 + (5 - Number(tier)) * 4);
  stats.approval = Math.round(40 + (stats.stability - 50) * 0.3);
  stats.budgetBalance = stats.debt > 100 ? -4 : -2;
  if (C.NUCLEAR.includes(b.id)) stats.readiness = Math.max(stats.readiness, 60);

  return {
    id: b.id,
    name: b.name,
    officialName: b.officialName,
    flag: b.iso2,
    capital: b.capital,
    languages: b.languages,
    currency: b.currency,
    region: b.region,
    subregion: b.subregion,
    government: C.governmentFor(b.id, b.region),
    stats,
    alignment: C.westAlignmentFor(b.id, b.region),
    nuclear: C.NUCLEAR.includes(b.id),
    mapColor: b.mapColor ?? 1,
    nextElection: C.NEXT_ELECTION[b.id] ?? null,
    dataQuality: curated ? "curated" : "baseline",
    credibility: 70,
    notes: [],
    alive: true,
  };
}

/** Grannskap från basdata (landgränser). */
export const BORDERS: Record<string, string[]> = Object.fromEntries(baseCountries.map((c) => [c.id, c.borders]));
export const LANDLOCKED = new Set(baseCountries.filter((c) => c.landlocked).map((c) => c.id));
export const ALT_NAMES: Record<string, string[]> = Object.fromEntries(baseCountries.map((c) => [c.id, c.altNames]));
export const COUNTRY_LABELS: Record<string, { x: number; y: number; rank: number }> = Object.fromEntries(
  baseCountries.map((c) => [c.id, { x: c.labelX ?? c.latlng[1], y: c.labelY ?? c.latlng[0], rank: c.labelRank ?? 5 }]),
);
export const LABEL_POINTS: Record<string, { x: number; y: number; minLabel: number }> = Object.fromEntries(
  baseTerritories.map((t) => [t.id, { x: t.labelX, y: t.labelY, minLabel: t.minLabel }]),
);

export function createWorld(playerId: string, seed = Date.now() % 2147483647): WorldState {
  const countries: Record<string, CountryState> = {};
  for (const b of baseCountries) countries[b.id] = buildCountry(b);
  const territories: Record<string, Territory> = {};
  for (const t of baseTerritories) territories[t.id] = { id: t.id, name: t.name, owner: t.owner, disputedBy: t.disputedBy };

  const w: WorldState = {
    schemaVersion: SCHEMA_VERSION,
    scenarioId: SCENARIO.id,
    seed,
    rngState: seed,
    date: SCENARIO.startDate,
    startDate: SCENARIO.startDate,
    playerId,
    countries,
    territories,
    provinceOwner: {},
    occupied: {},
    movements: initialMovements(),
    dilemmas: [],
    votes: [],
    armies: [],
    relationIds: Object.keys(countries).sort(),
    relations: [],
    relationBaseline: [],
    treaties: C.TREATIES.map((t) => ({
      id: t.id, name: t.name, short: t.short, type: t.type, capTier: t.capTier,
      members: t.members.split(" ").filter((m) => m in countries), hub: t.hub,
      obligations: t.obligations, founded: t.founded, active: true,
    })),
    wars: C.WARS.map((x) => ({ ...x, exhaustion: [44, 50] as [number, number] })),
    sanctions: [...new Set(C.SANCTIONS.map(([a, b]) => `${a}>${b}`))],
    negotiations: [],
    scheduled: [],
    news: [],
    decisions: [],
    chat: [],
    summaries: [],
    settings: { autoPauseImportance: 3, difficulty: "standard" },
    nextId: 1,
  };
  w.provinceOwner = initialProvinceOwners(w);
  w.occupied = initialOccupation();
  generateRelations(w, { borders: BORDERS });
  initArmies(w);
  coveredUpkeep(w, w.playerId);
  w.debtBase = Object.fromEntries(Object.values(w.countries).map((c) => [c.id, c.stats.debt]));
  return w;
}

export function newId(w: WorldState, prefix: string): string {
  return `${prefix}_${(w.nextId++).toString(36)}`;
}

/** Ockupation vid start (de facto-kontroll 2026). */
const START_OCCUPATION: { by: string; territory: string; names: string[] }[] = [
  { by: "RUS", territory: "UKR", names: ["Crimea", "Sevastopol", "Luhans'k", "Donets'k"] },
];
export function initialOccupation(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const o of START_OCCUPATION)
    for (const p of PROVINCES) if (p.t === o.territory && o.names.includes(p.name)) out[p.id] = o.by;
  return out;
}
