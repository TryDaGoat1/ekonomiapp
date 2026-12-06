// Treaties, war declarations, peace and AI evaluation of proposals.

import { RES_INFO, type ResId } from "../data/goods";
import { fmt } from "../core/format";
import { note, proficiency } from "./battle";
import { allied, checkElimination } from "./control";
import { atWar, kingdomPop, ownedSettlements, popOf } from "./economy";
import type { GameState, Kingdom, TreatyType, War } from "./types";
import type { World } from "../world/world";
import { addLedger } from "./military";
import { capitalHeld, peaceCost, peaceLeverage } from "./war";

export type Proposal =
  | { kind: "alliance" | "defensive" | "nonAggression" | "access" }
  | { kind: "trade"; res: ResId; amount: number; gold: number } // proposer sends amount of res per month for gold per month
  | { kind: "buy"; res: ResId; amount: number; gold: number } // proposer buys once
  | { kind: "sell"; res: ResId; amount: number; gold: number } // proposer sells once
  | { kind: "peace"; cede: number[]; gold: number; vassal: boolean; annex?: boolean; reparations?: number } // target cedes settlements (or proposer if negative gold); reparations = gold per month for five years
  | { kind: "ceasefire" }
  | { kind: "tribute"; gold: number } // target pays proposer each month
  | { kind: "vassal" }
  | { kind: "prisoners" };

export const PROPOSAL_NAME: Record<Proposal["kind"], string> = {
  alliance: "Military alliance", defensive: "Defensive alliance", nonAggression: "Non-aggression pact", access: "Military access",
  trade: "Recurring trade agreement", buy: "Purchase of goods", sell: "Sale of goods", peace: "Peace treaty", ceasefire: "Ceasefire",
  tribute: "Demand tribute", vassal: "Demand vassalisation", prisoners: "Prisoner exchange",
};

export function strength(st: GameState, kid: string): number {
  let s = 0;
  for (const f of st.formations) if (f.owner === kid) s += f.men * proficiency(f) * f.quality;
  for (const x of st.settlements) if (x.controller === kid) s += x.garrison * 0.4;
  return s;
}

export function hasTreaty(st: GameState, type: TreatyType, a: string, b: string): boolean {
  return st.treaties.some((t) => t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
}

export function warBetween(st: GameState, a: string, b: string): War | undefined {
  return st.wars.find((w) => (w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a)));
}

export function warScore(st: GameState, kid: string, other: string): number {
  const w = warBetween(st, kid, other);
  if (!w) return 0;
  return (w.score[kid] ?? 0) - (w.score[other] ?? 0) * 0.5;
}

function borders(st: GameState, a: string, b: string): boolean {
  const as = ownedSettlements(st, a), bs = ownedSettlements(st, b);
  return as.some((x) => bs.some((y) => Math.hypot(x.x - y.x, x.y - y.y) < 320));
}

export interface Verdict { accept: boolean; score: number; reasons: string[] }

export function evaluate(st: GameState, from: string, to: string, p: Proposal): Verdict {
  const A = st.kingdoms[from], B = st.kingdoms[to];
  const reasons: string[] = [];
  let score = 0;
  const rel = B.relations[from] ?? 0;
  score += rel * 0.4;
  reasons.push(`Relations ${rel >= 0 ? "+" : ""}${Math.round(rel)}`);
  const sA = strength(st, from), sB = strength(st, to);
  const ratio = sA / Math.max(1, sB);
  const pers = B.personality;
  const war = atWar(st, from, to);
  switch (p.kind) {
    case "alliance": case "defensive": {
      if (war) return { accept: false, score: -100, reasons: ["We are at war with you."] };
      const common = st.wars.filter((w) => (w.attackers.includes(to) || w.defenders.includes(to))).length;
      score += (p.kind === "defensive" ? 10 : 0) + (pers === "diplomatic" ? 15 : pers === "aggressive" ? -5 : 0);
      score += Math.min(20, ratio * 10) - 5;
      if (common && p.kind === "alliance") { score += 15; reasons.push("We need allies in our current war"); }
      if (borders(st, from, to)) { score += 5; reasons.push("We share a border"); }
      score -= 10; reasons.push("Alliances bind us to your wars");
      break;
    }
    case "nonAggression": {
      if (war) return { accept: false, score: -100, reasons: ["We are at war with you."] };
      score += 15 + (pers === "aggressive" || pers === "expansionist" ? -15 : 5);
      if (ratio > 1.3) { score += 10; reasons.push("Your army is stronger than ours"); }
      break;
    }
    case "access": {
      if (war) return { accept: false, score: -100, reasons: ["We are at war with you."] };
      score += allied(st, from, to) ? 30 : -5;
      if (ratio > 2) { score -= 10; reasons.push("We fear your armies on our soil"); }
      break;
    }
    case "trade": case "buy": case "sell": {
      if (war) return { accept: false, score: -100, reasons: ["No trade with the enemy."] };
      const value = RES_INFO[p.res].price * p.amount * (st.market[p.res] ?? 1);
      const margin = p.kind === "sell" || p.kind === "trade" ? (value - p.gold) : (p.gold - value);
      // trade: proposer sends goods and receives gold -> B pays gold for goods
      const pay = p.kind === "buy" ? -p.gold : p.gold;
      if (p.kind === "buy" && B.stock[p.res] < p.amount * 1.5) return { accept: false, score: -50, reasons: [`We cannot spare ${fmt(p.amount)} ${RES_INFO[p.res].name.toLowerCase()}.`] };
      if ((p.kind === "sell" || p.kind === "trade") && B.gold < pay * (p.kind === "trade" ? 3 : 1)) return { accept: false, score: -50, reasons: ["Our treasury cannot afford this."] };
      score += (margin / Math.max(1, value)) * 60 + (pers === "mercantile" ? 15 : 0) + 5;
      reasons.push(margin >= 0 ? "The price is favourable to us" : "The price is poor for us");
      break;
    }
    case "peace": {
      if (!war) return { accept: false, score: -100, reasons: ["We are not at war."] };
      const cost = peaceCost(st, from, to, p);
      const lev = peaceLeverage(st, from, to, ratio);
      score = lev.total - cost.total + rel * 0.1;
      reasons.length = 0;
      reasons.push(`Your leverage ${Math.round(lev.total)} against demands worth ${Math.round(cost.total)}`);
      for (const [n, v] of lev.parts) if (Math.abs(v) >= 1) reasons.push(`${n} ${v >= 0 ? "+" : ""}${Math.round(v)}`);
      if (!p.annex && p.cede.includes(B.capital) && !capitalHeld(st, from, to)) { score -= 60; reasons.push("We will never surrender our capital"); }
      return { accept: score >= 0, score, reasons };
    }
    case "ceasefire": {
      if (!war) return { accept: false, score: -100, reasons: ["We are not at war."] };
      score += B.warExhaustion * 0.5 - warScore(st, to, from) * 0.8 + 5;
      break;
    }
    case "tribute": {
      score += (ratio - 2) * 20 - (p.gold / Math.max(1, monthlyIncome(B))) * 60;
      reasons.push(ratio > 2 ? "Your might cannot be ignored" : "You are not strong enough to demand tribute");
      break;
    }
    case "vassal": {
      score += (ratio - 3.5) * 15 - 20 + (war ? -warScore(st, to, from) * 0.8 : 0);
      if (ownedSettlements(st, to).length > 4) { score -= 30; reasons.push("We are a proud realm"); }
      break;
    }
    case "prisoners": {
      const mine = A.prisoners[to] ?? 0, theirs = B.prisoners[from] ?? 0;
      score += 20 + (mine - theirs) / 50;
      break;
    }
  }
  if (pers === "cautious") score -= 5;
  return { accept: score > 0, score, reasons };
}

export function monthlyIncome(k: Kingdom): number {
  return Object.values(k.ledgerLast.income).reduce((a, b) => a + b, 0);
}

export function propose(st: GameState, world: World, from: string, to: string, p: Proposal): Verdict {
  const v = evaluate(st, from, to, p);
  if (!v.accept) {
    st.kingdoms[to].relations[from] = (st.kingdoms[to].relations[from] ?? 0) - 1;
    return v;
  }
  applyProposal(st, world, from, to, p);
  return v;
}

function addTreaty(st: GameState, type: TreatyType, a: string, b: string, until = 0, terms?: { res?: ResId; amount?: number; gold?: number }) {
  st.treaties = st.treaties.filter((t) => !(t.type === type && ((t.a === a && t.b === b) || (t.a === b && t.b === a))));
  st.treaties.push({ id: st.nextId++, type, a, b, until, terms });
}

export function applyProposal(st: GameState, world: World, from: string, to: string, p: Proposal): void {
  const A = st.kingdoms[from], B = st.kingdoms[to];
  const rel = (v: number) => { A.relations[to] = clamp100((A.relations[to] ?? 0) + v); B.relations[from] = clamp100((B.relations[from] ?? 0) + v); };
  switch (p.kind) {
    case "alliance": case "defensive": case "nonAggression": case "access":
      addTreaty(st, p.kind, from, to, p.kind === "nonAggression" ? st.minute + 1440 * 365 * 5 : 0); rel(10); break;
    case "trade": addTreaty(st, "trade", from, to, st.minute + 1440 * 365, { res: p.res, amount: p.amount, gold: p.gold }); rel(5); break;
    case "buy":
      A.gold -= p.gold; B.gold += p.gold; B.stock[p.res] -= p.amount;
      addLedger(A, "expense", "Imports", p.gold); addLedger(B, "income", "Resource exports", p.gold);
      st.shipments.push({ to: from, res: p.res, amount: p.amount, from: to, arrive: st.minute + 1440 * deliveryDays(st, from, to) });
      rel(2); break;
    case "sell":
      B.gold -= p.gold; A.gold += p.gold; A.stock[p.res] -= p.amount;
      addLedger(B, "expense", "Imports", p.gold); addLedger(A, "income", "Resource exports", p.gold);
      st.shipments.push({ to, res: p.res, amount: p.amount, from, arrive: st.minute + 1440 * deliveryDays(st, from, to) });
      rel(2); break;
    case "peace": makePeace(st, world, from, to, p); break;
    case "ceasefire": {
      const w = warBetween(st, from, to);
      if (w) endWar(st, w, from, to);
      addTreaty(st, "truce", from, to, st.minute + 1440 * 90);
      break;
    }
    case "tribute": addTreaty(st, "tribute", to, from, st.minute + 1440 * 365 * 3, { gold: p.gold }); rel(-15); break;
    case "vassal": {
      addTreaty(st, "vassal", from, to, 0);
      const w = warBetween(st, from, to);
      if (w) endWar(st, w, from, to);
      rel(-10);
      break;
    }
    case "prisoners": {
      const a = A.prisoners[to] ?? 0, b = B.prisoners[from] ?? 0;
      A.prisoners[to] = 0; B.prisoners[from] = 0;
      // returned prisoners rejoin as recruits after a march home
      A.mustering.push({ n: b, day: Math.floor(st.minute / 1440) + 20 });
      B.mustering.push({ n: a, day: Math.floor(st.minute / 1440) + 20 });
      rel(8);
      break;
    }
  }
  if (A.player || B.player) {
    const text = `${A.name} and ${B.name} agreed: ${PROPOSAL_NAME[p.kind].toLowerCase()}.`;
    note(st, 2, "diplomacy", text);
    st.chronicle.push({ t: st.minute, text });
  }
}

const clamp100 = (v: number) => Math.max(-100, Math.min(100, v));

export function deliveryDays(st: GameState, a: string, b: string): number {
  const ca = st.settlements[st.kingdoms[a].capital], cb = st.settlements[st.kingdoms[b].capital];
  if (!ca || !cb) return 20;
  const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
  return Math.max(4, Math.round(d / (ca.port && cb.port ? 120 : 40)));
}

function makePeace(st: GameState, world: World, from: string, to: string, p: Extract<Proposal, { kind: "peace" }>): void {
  const A = st.kingdoms[from], B = st.kingdoms[to];
  const cede = p.annex ? st.settlements.filter((s) => s.owner === to).map((s) => s.id) : p.cede;
  for (const id of cede) {
    const s = st.settlements[id];
    s.owner = from;
    s.controller = from;
    s.autonomy = "direct";
    s.siegeBy = null; s.siegeDays = 0; s.occupation = 0; s.occupier = null;
  }
  if (p.annex) {
    // towns the annexed realm held of third parties go back to their owners
    for (const s of st.settlements) if (s.controller === to && s.owner !== to) s.controller = s.owner;
    // the realm's treasury and stores pass to the victor
    A.gold += Math.max(0, B.gold); addLedger(A, "income", "Annexed treasury", Math.max(0, B.gold)); B.gold = 0;
    for (const r of Object.keys(B.stock) as ResId[]) { A.stock[r] += B.stock[r]; B.stock[r] = 0; }
  }
  // occupied lands not ceded return to their owners
  for (const s of st.settlements) {
    if (s.owner === to && s.controller === from) s.controller = to;
    if (s.owner === from && s.controller === to) s.controller = from;
  }
  if (p.gold > 0) { const g = Math.min(B.gold, p.gold); B.gold -= g; A.gold += g; addLedger(A, "income", "War reparations", g); addLedger(B, "expense", "War reparations", g); }
  if (p.gold < 0) { const g = Math.min(A.gold, -p.gold); A.gold -= g; B.gold += g; addLedger(B, "income", "War reparations", g); addLedger(A, "expense", "War reparations", g); }
  if (p.vassal && !p.annex) addTreaty(st, "vassal", from, to, 0);
  if ((p.reparations ?? 0) > 0 && !p.annex) addTreaty(st, "tribute", to, from, st.minute + 1440 * 365 * 5, { gold: p.reparations });
  const w = warBetween(st, from, to);
  if (w) endWar(st, w, from, to);
  if (!p.annex) addTreaty(st, "truce", from, to, st.minute + 1440 * 365 * 2);
  for (const f of st.formations) {
    // armies on foreign soil walk home
    const r = world.regionAt(f.x, f.y);
    if (r >= 0 && (f.owner === from || f.owner === to) && st.settlements[r].controller !== f.owner && !allied(st, f.owner, st.settlements[r].controller)) {
      const cap = st.settlements[st.kingdoms[f.owner].capital];
      if (cap) { f.order = { type: "move", x: cap.x, y: cap.y }; f.path = null; }
    }
  }
  const text = p.annex ? `${A.name} annexed ${B.name}.` : `Peace between ${A.name} and ${B.name}.${cede.length ? ` Ceded: ${cede.map((i) => st.settlements[i].name).join(", ")}.` : ""}`;
  st.chronicle.push({ t: st.minute, text });
  note(st, A.player || B.player ? 3 : 1, "diplomacy", text);
  checkElimination(st, world, to);
}

function endWar(st: GameState, w: War, a: string, b: string): void {
  if (w.attackers.includes(a) || w.defenders.includes(a)) { w.attackers = w.attackers.filter((x) => x !== a); w.defenders = w.defenders.filter((x) => x !== a); }
  if (w.attackers.includes(b) || w.defenders.includes(b)) { w.attackers = w.attackers.filter((x) => x !== b); w.defenders = w.defenders.filter((x) => x !== b); }
  if (!w.attackers.length || !w.defenders.length) st.wars = st.wars.filter((x) => x !== w);
}

export function canDeclareWar(st: GameState, a: string, b: string): string | null {
  if (a === b) return "You cannot declare war on yourself.";
  if (atWar(st, a, b)) return "Already at war.";
  if (hasTreaty(st, "truce", a, b)) return "A truce is in force. Breaking it is not possible yet.";
  if (allied(st, a, b)) return "You must first break the alliance.";
  if (hasTreaty(st, "vassal", a, b)) return "You cannot attack your own vassal or overlord.";
  return null;
}

export function declareWar(st: GameState, a: string, b: string): string | null {
  const why = canDeclareWar(st, a, b);
  if (why) return why;
  const A = st.kingdoms[a], B = st.kingdoms[b];
  // breaking a non-aggression pact damages stability and reputation
  if (hasTreaty(st, "nonAggression", a, b)) { A.stability = Math.max(0, A.stability - 15); for (const k of Object.values(st.kingdoms)) k.relations[a] = (k.relations[a] ?? 0) - 10; }
  st.treaties = st.treaties.filter((t) => !((t.a === a && t.b === b) || (t.a === b && t.b === a)) || t.type === "truce");
  const defenders = [b, ...st.treaties.filter((t) => (t.type === "alliance" || t.type === "defensive" || t.type === "vassal") && (t.a === b || t.b === b)).map((t) => (t.a === b ? t.b : t.a))].filter((x, i, arr) => arr.indexOf(x) === i && x !== a && st.kingdoms[x]?.alive);
  const attackers = [a, ...st.treaties.filter((t) => (t.type === "alliance" || t.type === "vassal") && (t.a === a || t.b === a)).map((t) => (t.a === a ? t.b : t.a))].filter((x, i, arr) => arr.indexOf(x) === i && !defenders.includes(x) && st.kingdoms[x]?.alive);
  st.wars.push({ id: st.nextId++, attackers, defenders, start: st.minute, score: { [a]: 0, [b]: 0 }, name: `${A.name.split(" ").pop()}–${B.name.split(" ").pop()} War` });
  A.relations[b] = Math.min(A.relations[b] ?? 0, -50);
  B.relations[a] = Math.min(B.relations[a] ?? 0, -60);
  const text = `${A.name} declared war on ${B.name}.${defenders.length > 1 ? ` Allies joined: ${defenders.slice(1).map((d) => st.kingdoms[d].name).join(", ")}.` : ""}`;
  st.chronicle.push({ t: st.minute, text });
  note(st, attackers.includes(st.player) || defenders.includes(st.player) ? 3 : 1, "war", text);
  return null;
}

/** Monthly: relation drift, treaty expiry, recurring trade and tribute. */
export function monthlyDiplomacy(st: GameState): void {
  for (const a of st.order) {
    const A = st.kingdoms[a];
    if (!A.alive) continue;
    for (const b of st.order) {
      if (a === b) continue;
      let v = A.relations[b] ?? 0;
      const target = atWar(st, a, b) ? -60 : allied(st, a, b) ? 50 : hasTreaty(st, "trade", a, b) ? 20 : 0;
      v += (target - v) * 0.04;
      A.relations[b] = clamp100(v);
    }
  }
  st.treaties = st.treaties.filter((t) => t.until === 0 || t.until > st.minute);
  for (const t of st.treaties) {
    const A = st.kingdoms[t.a], B = st.kingdoms[t.b];
    if (!A?.alive || !B?.alive) continue;
    if (t.type === "trade" && t.terms?.res) {
      const amt = Math.min(A.stock[t.terms.res], t.terms.amount ?? 0);
      const g = ((t.terms.gold ?? 0) * amt) / Math.max(1, t.terms.amount ?? 1);
      if (B.gold >= g && amt > 0) {
        A.stock[t.terms.res] -= amt; B.gold -= g; A.gold += g;
        addLedger(A, "income", "Resource exports", g); addLedger(B, "expense", "Imports", g);
        st.shipments.push({ to: t.b, res: t.terms.res, amount: amt, from: t.a, arrive: st.minute + 1440 * deliveryDays(st, t.a, t.b) });
      }
    }
    if (t.type === "tribute" && t.terms?.gold) {
      const g = Math.min(A.gold, t.terms.gold);
      A.gold -= g; B.gold += g; addLedger(A, "expense", "Tribute paid", g); addLedger(B, "income", "Tribute", g);
    }
    if (t.type === "vassal") {
      const inc = monthlyIncome(B) * 0.1;
      const g = Math.min(B.gold, inc);
      B.gold -= g; A.gold += g; addLedger(B, "expense", "Vassal dues", g); addLedger(A, "income", "Vassal payments", g);
    }
  }
  // war exhaustion grows during wars
  for (const w of st.wars) for (const k of [...w.attackers, ...w.defenders]) {
    const K = st.kingdoms[k];
    if (K) K.warExhaustion = Math.min(100, K.warExhaustion + 0.8);
  }
}

export function relationLabel(v: number): string {
  return v > 60 ? "Friendly" : v > 25 ? "Cordial" : v > -25 ? "Neutral" : v > -60 ? "Hostile" : "Hated";
}

export function kingdomSummary(st: GameState, kid: string): { pop: number; settlements: number; soldiers: number } {
  return { pop: kingdomPop(st, kid), settlements: ownedSettlements(st, kid).length, soldiers: st.formations.filter((f) => f.owner === kid).reduce((a, f) => a + f.men, 0) };
}

export const popOfSettlement = popOf;
