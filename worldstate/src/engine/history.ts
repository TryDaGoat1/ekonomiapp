/**
 * Historik och andra länders statsfinanser.
 * - Månatliga ögonblicksbilder av spelarens land (för diagrammen i inrikesfönstret).
 * - Datorstyrda länder med tom kassa kan hamna i skuldkris: de sparar, får räddningslån av en rik vän
 *   (ibland spelaren, som då får välja) eller ställer in betalningarna.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays } from "./date";
import { openDilemma } from "./dilemmas";
import { getRelation } from "./relations";
import { chance, nextRandom } from "./rng";
import { gdpPerCapita, militaryStrength } from "./stats";
import { fiscalRoom } from "./treasury";
import type { CountryId, ISODate, WorldState } from "./types";

export interface Snapshot { d: ISODate; gdp: number; growth: number; debt: number; balance: number; approval: number; stability: number; military: number; room: number; inflation: number }
export const HISTORY_MAX = 360;

export function snapshot(w: WorldState): Snapshot {
  const c = w.countries[w.playerId];
  const s = c.stats;
  const r = (v: number) => Math.round(v * 10) / 10;
  return { d: w.date, gdp: r(s.gdp), growth: r(s.gdpGrowth), debt: r(s.debt), balance: r(s.budgetBalance), approval: r(s.approval), stability: r(s.stability), military: r(militaryStrength(s, !!c.nuclear)), room: fiscalRoom(w, w.playerId).score, inflation: r(s.inflation) };
}

export function monthlyHistory(w: WorldState) {
  const h = (w.history ??= []);
  if (h.at(-1)?.d === w.date) return;
  h.push(snapshot(w));
  if (h.length > HISTORY_MAX) h.splice(0, h.length - HISTORY_MAX);
}

const st = (country: CountryId, stat: string, delta: number): EngineAction => ({ type: "stat", country, stat, delta });

/** Månatligt: datorstyrda länder med tom kassa kan få skuldkris (högst en per land och tre år). */
export function monthlyForeignDebt(w: WorldState): CountryId | null {
  for (const c of Object.values(w.countries)) {
    if (!c.alive || c.id === w.playerId) continue;
    if ((w.foreignDebt?.[c.id] ?? "") > w.date) continue;
    if (fiscalRoom(w, c.id).score >= 8 || !chance(w, 0.12)) continue;
    (w.foreignDebt ??= {})[c.id] = addDays(w.date, 365 * 3);
    // Rik vän som kan låna ut – spelaren om relationen är god och kassan räcker.
    const friends = Object.values(w.countries).filter((x) => x.alive && x.id !== c.id && x.stats.gdp > c.stats.gdp * 2 && gdpPerCapita(x.stats) > 12000 && getRelation(w, x.id, c.id) >= 55)
      .sort((a, b) => getRelation(w, b.id, c.id) - getRelation(w, a.id, c.id));
    const p = w.countries[w.playerId];
    if (friends.some((f) => f.id === p.id) && fiscalRoom(w, p.id).score >= 45) {
      const pct = Math.round(Math.min(1.5, (c.stats.gdp * 0.04) / p.stats.gdp * 100) * 100) / 100;
      openDilemma(w, `bailout_${c.id}`, `${c.name} asks us for a rescue loan`,
        `${c.name} is running out of money and markets will no longer lend to it. Its government asks us for about $${Math.round(c.stats.gdp * 0.04)} bn (${pct}% of our GDP). Without help it may default – with consequences for everyone who trades with it.`, [
          { label: "Lend the money", hint: `Costs ${pct}% of our GDP; strong goodwill and influence`, actions: [{ type: "spend", country: p.id, pct, label: `Rescue loan to ${c.name}` }, { type: "relation", from: c.id, to: p.id, delta: 14, lasting: 0.7 }, { type: "credibility", country: p.id, delta: 2 }, st(c.id, "stability", 3), { type: "spend", country: c.id, pct: -4, label: `Rescue loan from ${p.name}` }] },
          { label: "Lend with strict conditions", hint: `Costs ${pct}% of our GDP; they must cut spending – less gratitude`, actions: [{ type: "spend", country: p.id, pct, label: `Conditional loan to ${c.name}` }, { type: "relation", from: c.id, to: p.id, delta: 5 }, st(c.id, "budgetBalance", 2), st(c.id, "approval", -5), { type: "spend", country: c.id, pct: -4, label: `Rescue loan from ${p.name}` }] },
          { label: "Refuse", hint: "No cost; they may default and remember", actions: [{ type: "relation", from: c.id, to: p.id, delta: -5 }] },
        ], 2, 20);
      return c.id;
    }
    const lender = friends.find((f) => f.id !== p.id);
    const roll = nextRandom(w);
    let acts: EngineAction[];
    let headline: string, body: string;
    if (lender && roll < 0.5) {
      acts = [{ type: "spend", country: c.id, pct: -4, label: `Rescue loan from ${lender.name}` }, { type: "relation", from: c.id, to: lender.id, delta: 10 }, st(c.id, "budgetBalance", 1)];
      headline = `${lender.name} bails out ${c.name}`; body = `A rescue loan from ${lender.name} averts default in ${c.name}, in exchange for reforms.`;
    } else if (roll < 0.8) {
      acts = [st(c.id, "budgetBalance", 3), st(c.id, "approval", -8), st(c.id, "stability", -4), st(c.id, "gdpGrowth", -1)];
      headline = `${c.name} announces harsh austerity`; body = `To regain market confidence, ${c.name} cuts spending and raises taxes. Unions call for strikes.`;
    } else {
      acts = [{ type: "spend", country: c.id, pct: -c.stats.debt * 0.3, label: "Default" }, st(c.id, "gdpGrowth", -4), st(c.id, "approval", -10), st(c.id, "inflation", 8), { type: "credibility", country: c.id, delta: -15 }];
      headline = `${c.name} defaults on its debt`; body = `${c.name} has stopped paying its creditors. Banks are closed and the currency is in free fall.`;
    }
    applyAll(w, acts);
    addNews(w, { headline, body, countries: [c.id, ...(lender ? [lender.id] : [])], category: "economy", importance: c.stats.gdp > 500 ? 3 : 2 });
    return c.id;
  }
  return null;
}
