/**
 * Bygger en kompakt, strukturerad kontext för AI-anrop: bara relevanta utdrag ur världsdatabasen
 * och sammanfattad historik – aldrig hela spelets historik.
 */
import { getRelation, sharedTier, treatiesOf } from "@/engine/relations";
import { gdpPerCapita, militaryStrength } from "@/engine/stats";
import type { WorldState } from "@/engine/types";
import { findCountries, findTreaties } from "./entities";
import { buildMemory, type MemoryItem } from "./memory";

export interface CountryBrief {
  id: string; name: string; government: string; gdpBn: number; gdpPerCapita: number; population: number;
  stability: number; approval: number; democracy: number; military: number; alignment: number;
  treaties: string[]; atWarWith: string[];
}

export interface DecisionContext {
  input: string;
  date: string;
  confirmed: boolean;
  player: CountryBrief;
  targets: (CountryBrief & { relationTo: number; relationFrom: number; sharedTier: number })[];
  treaties: { id: string; name: string; type: string; members: number; playerIsMember: boolean }[];
  recentDecisions: string[];
  /** Samtalsminne: senaste spelarmeddelanden med länder och ton. */
  memory: MemoryItem[];
  summaries: string[];
}

export function brief(w: WorldState, id: string): CountryBrief {
  const c = w.countries[id];
  return {
    id, name: c.name, government: c.government, gdpBn: Math.round(c.stats.gdp), gdpPerCapita: Math.round(gdpPerCapita(c.stats)),
    population: Math.round(c.stats.population * 10) / 10, stability: Math.round(c.stats.stability), approval: Math.round(c.stats.approval),
    democracy: Math.round(c.stats.democracy), military: militaryStrength(c.stats, c.nuclear), alignment: Math.round(c.alignment * 100) / 100,
    treaties: treatiesOf(w, id).map((t) => t.short),
    atWarWith: w.wars.flatMap((x) => (x.attackers.includes(id) ? x.defenders : x.defenders.includes(id) ? x.attackers : [])),
  };
}

export function buildContext(w: WorldState, input: string, confirmed = false): DecisionContext {
  const p = w.playerId;
  const targets = findCountries(w, input).filter((id) => id !== p).slice(0, 8);
  return {
    input, date: w.date, confirmed,
    player: brief(w, p),
    targets: targets.map((id) => ({ ...brief(w, id), relationTo: Math.round(getRelation(w, p, id)), relationFrom: Math.round(getRelation(w, id, p)), sharedTier: sharedTier(w, p, id) })),
    treaties: findTreaties(w, input).map((id) => {
      const t = w.treaties.find((x) => x.id === id)!;
      return { id, name: t.name, type: t.type, members: t.members.length, playerIsMember: t.members.includes(p) };
    }),
    recentDecisions: w.decisions.slice(-8).map((d) => `${d.date}: ${d.summary} (${d.verdict})`),
    summaries: w.summaries.slice(-3),
    memory: buildMemory(w),
  };
}
