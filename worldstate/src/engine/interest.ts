/**
 * Intressemodell: hur ett land värderar ett förslag utifrån sina egna intressen.
 * Deterministisk kärna + begränsat slumpinslag. Används av förhandlingar, AI-länder och mock-AI.
 */
import { nextRandom } from "./rng";
import { getRelation, hasSanction, isAtWar, sharedTier, treatiesOf } from "./relations";
import { militaryStrength } from "./stats";
import type { CountryId, NegotiationKind, WorldState } from "./types";

export interface Evaluation { score: number; reasons: string[] }

export function evaluateProposal(
  w: WorldState, evaluator: CountryId, proposer: CountryId, kind: NegotiationKind,
  opts: { treatyId?: string; enemy?: CountryId; noise?: boolean } = {},
): Evaluation {
  const E = w.countries[evaluator], P = w.countries[proposer];
  const reasons: string[] = [];
  const rel = getRelation(w, evaluator, proposer);
  let s = (rel - 50) * 0.8;
  reasons.push(rel >= 55 ? `Good relations with ${P.name} (${Math.round(rel)})` : rel < 40 ? `Poor relations with ${P.name} (${Math.round(rel)})` : `Neutral relations (${Math.round(rel)})`);
  const alignGap = Math.abs(E.alignment - P.alignment);
  s += 10 - alignGap * 12;
  if (alignGap > 1) reasons.push("Opposing geopolitical orientation");
  if (P.credibility < 45) { s -= 10; reasons.push(`${P.name} has a record of breaking agreements`); }

  switch (kind) {
    case "alliance": {
      s -= 8; // ömsesidigt försvar är ett tungt åtagande
      if (isAtWar(w, proposer)) { s -= 35; reasons.push(`${P.name} is at war – an alliance would mean entanglement`); }
      // Konflikt med befintliga allierade
      const rivals = treatiesOf(w, evaluator).filter((t) => t.type === "defense" || t.capTier >= 2)
        .flatMap((t) => t.members).filter((m) => m !== evaluator && getRelation(w, m, proposer) < 28);
      if (rivals.length) { s -= 30; reasons.push(`Existing allies (${uniq(rivals).slice(0, 3).map((r) => w.countries[r].name).join(", ")}) are hostile to ${P.name}`); }
      const ms = militaryStrength(P.stats, P.nuclear), me = militaryStrength(E.stats, E.nuclear);
      if (ms > me + 15) { s += 10; reasons.push(`${P.name} offers meaningful security`); }
      if (me > ms + 25) { s -= 8; reasons.push(`Little security benefit from ${P.name}`); }
      break;
    }
    case "trade": {
      s += 12;
      if (hasSanction(w, evaluator, proposer) || hasSanction(w, proposer, evaluator)) { s -= 40; reasons.push("Sanctions are in force between the two countries"); }
      if (P.stats.gdp > E.stats.gdp * 2) { s += 6; reasons.push(`Access to the larger ${P.name} market`); }
      if (sharedTier(w, evaluator, proposer) >= 1) { s -= 4; reasons.push("Already closely integrated"); }
      if (w.treaties.some((t) => t.type === "integration" && t.members.includes(evaluator) && !t.members.includes(proposer))) {
        s -= 10; reasons.push(`${E.name}'s trade policy is set by its customs union`);
      }
      break;
    }
    case "union": {
      s -= 45; reasons.push("Giving up sovereignty is deeply unpopular");
      const lang = E.languages.some((l) => P.languages.includes(l));
      if (lang) { s += 12; reasons.push("Shared language and culture"); }
      if (rel >= 85) { s += 14; reasons.push("Already deeply integrated"); }
      if (E.stats.gdp > P.stats.gdp * 3) { s -= 10; reasons.push(`${E.name} would carry the costs of the union`); }
      if (E.stats.democracy >= 60) { s -= 6; reasons.push("A referendum would be required"); }
      if (E.stats.stability < 35) { s += 6; reasons.push("A weak government sees benefits in union"); }
      break;
    }
    case "peace": {
      const war = w.wars.find((x) => [x.attackers, x.defenders].some((side) => side.includes(evaluator)) && [x.attackers, x.defenders].some((side) => side.includes(proposer)));
      if (war) {
        const months = Math.max(0, (Date.parse(w.date) - Date.parse(war.started)) / 2.6e9);
        s += 30 + Math.min(25, months / 3);
        reasons.push(`War fatigue after ${Math.round(months)} months`);
        const me = militaryStrength(E.stats, E.nuclear), mp = militaryStrength(P.stats, P.nuclear);
        if (me > mp + 10) { s -= 25; reasons.push(`${E.name} believes it can win militarily`); }
        if (E.stats.stability < 35) { s += 10; reasons.push("Domestic pressure to end the war"); }
      } else s += 20;
      break;
    }
    case "join_treaty": {
      const t = w.treaties.find((x) => x.id === opts.treatyId);
      if (t?.id === "eu" && P.stats.democracy < 70) { s -= 40; reasons.push("Does not meet democratic accession criteria"); }
      if (t?.id === "eu" && P.region !== "Europe") { s -= 60; reasons.push("Not a European state"); }
      if (t?.id === "nato" && isAtWar(w, proposer)) { s -= 50; reasons.push("Applicant is at war"); }
      if (t?.id === "nato" && !["Europe", "Americas"].includes(P.region)) { s -= 45; reasons.push("Outside the North Atlantic area"); }
      if (t && P.alignment < 0) { s -= 20; reasons.push("Applicant's orientation clashes with the bloc"); }
      s += 8;
      break;
    }
    case "custom":
      break;
  }
  if (opts.noise !== false) s += (nextRandom(w) - 0.5) * 14;
  return { score: Math.round(s), reasons };
}

export type Response = "accept" | "counter" | "reject";
export function responseFor(score: number): Response {
  return score >= 14 ? "accept" : score >= 0 ? "counter" : "reject";
}

/** Sannolikhet (0–100) som visas för spelaren: grov uppskattning utan slump. */
export function feasibilityFor(w: WorldState, parties: CountryId[], proposer: CountryId, kind: NegotiationKind, treatyId?: string): number {
  if (!parties.length) return 50;
  const scores = parties.map((p) => evaluateProposal(w, p, proposer, kind, { treatyId, noise: false }).score);
  const worst = Math.min(...scores);
  return Math.round(Math.max(2, Math.min(95, 50 + worst * 2.2)));
}

const uniq = <T,>(a: T[]) => [...new Set(a)];
