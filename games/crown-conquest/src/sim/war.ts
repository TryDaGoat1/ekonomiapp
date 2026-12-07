// War aims, peace terms, sieges and the treatment of captured towns.
// Peace terms are priced in "treaty points": the loser accepts when the victor's leverage
// (war score, exhaustion, relative strength and above all the fall of the capital) covers them.

import { breached } from "./walls";
import { hash2 } from "../core/rng";
import { fmt } from "../core/format";
import type { World } from "../world/world";
import { note, proficiency } from "./battle";
import { captureSettlement } from "./control";
import { applyProposal, monthlyIncome, warBetween, warScore, type Proposal } from "./diplomacy";
import { atWar, popOf } from "./economy";
import { addLedger } from "./military";
import type { GameState, Settlement, War } from "./types";

export type PeaceTerms = Extract<Proposal, { kind: "peace" }>;

const YEAR = 1440 * 365;

/** Records each side's capital the first time a war is looked at (also upgrades old saves). */
export function ensureCapitals(st: GameState, w: War): Record<string, number> {
  w.capitals ??= {};
  for (const k of [...w.attackers, ...w.defenders]) if (w.capitals[k] == null && st.kingdoms[k]) w.capitals[k] = st.kingdoms[k].capital;
  return w.capitals;
}

/** True when `victor` (or an ally in the same war) holds the capital `loser` had when the war began. */
export function capitalHeld(st: GameState, victor: string, loser: string): boolean {
  const w = warBetween(st, victor, loser);
  if (!w) return false;
  const id = ensureCapitals(st, w)[loser];
  const s = id != null ? st.settlements[id] : undefined;
  if (!s) return false;
  const side = w.attackers.includes(victor) ? w.attackers : w.defenders;
  return side.includes(s.controller);
}

function settlementValue(s: Settlement): number {
  return (s.kind === "city" ? 10 : s.kind === "castle" ? 7 : 5) + Math.min(6, popOf(s) / 20000);
}

/** Cost in treaty points of a set of peace terms demanded by `from` from `to`. */
export function peaceCost(st: GameState, from: string, to: string, p: PeaceTerms): { total: number; parts: [string, number][] } {
  const B = st.kingdoms[to];
  const parts: [string, number][] = [];
  const held = capitalHeld(st, from, to);
  const cedeIds = p.annex ? st.settlements.filter((s) => s.owner === to).map((s) => s.id) : p.cede;
  let land = 0;
  for (const id of cedeIds) {
    const s = st.settlements[id];
    if (!s) continue;
    let c = settlementValue(s) * (s.controller === from ? 1 : 2.2);
    if (s.id === B.capital) c += 15;
    land += c;
  }
  if (p.annex) parts.push(["Annex the whole realm", held ? Math.min(land, 45) : land * 1.2]);
  else if (land) parts.push([`Cede ${cedeIds.length} settlement${cedeIds.length > 1 ? "s" : ""}`, land]);
  const wealth = Math.max(300, B.gold + monthlyIncome(B) * 3);
  if (p.gold > 0) parts.push(["Reparations", (p.gold / wealth) * 25]);
  if ((p.reparations ?? 0) > 0) parts.push(["Yearly tribute (5 years)", ((p.reparations ?? 0) * 12 / Math.max(200, monthlyIncome(B) * 12)) * 40]);
  if (p.vassal && !p.annex) parts.push(["Vassalage", Math.min(50, 25 + 2 * st.settlements.filter((s) => s.owner === to).length)]);
  if (p.gold < 0) parts.push(["You pay gold", (p.gold / wealth) * 25]);
  return { total: parts.reduce((a, [, v]) => a + v, 0), parts };
}

/** How much the loser is prepared to give up, in the same treaty points. */
export function peaceLeverage(st: GameState, from: string, to: string, strengthRatio: number): { total: number; parts: [string, number][] } {
  const B = st.kingdoms[to];
  const parts: [string, number][] = [];
  const ws = warScore(st, from, to);
  parts.push(["War score", Math.max(-30, ws)]);
  if (B.warExhaustion > 5) parts.push(["Their war exhaustion", B.warExhaustion * 0.5]);
  parts.push(["Balance of armies", Math.max(-20, Math.min(40, (strengthRatio - 1) * 20))]);
  if (capitalHeld(st, from, to)) parts.push(["You hold their capital", 60]);
  parts.push(["Wish for peace", 8]);
  return { total: parts.reduce((a, [, v]) => a + v, 0), parts };
}

/** AI terms for a victor: annex small or broken realms, otherwise take what is occupied. */
export function victorTerms(st: GameState, from: string, to: string): PeaceTerms {
  const theirs = st.settlements.filter((s) => s.owner === to);
  const held = capitalHeld(st, from, to);
  if (held && (theirs.length <= 6 || st.kingdoms[from].personality !== "diplomatic")) return { kind: "peace", cede: [], gold: 0, vassal: false, annex: true };
  const occ = theirs.filter((s) => s.controller === from && s.id !== st.kingdoms[to].capital).map((s) => s.id);
  return { kind: "peace", cede: occ, gold: Math.round(st.kingdoms[to].gold * 0.25), vassal: held };
}

export function describeTerms(st: GameState, p: PeaceTerms): string {
  const out: string[] = [];
  if (p.annex) out.push("annexation of the whole realm");
  else if (p.cede.length) out.push(`cession of ${p.cede.map((i) => st.settlements[i]?.name).join(", ")}`);
  if (p.vassal && !p.annex) out.push("vassalage");
  if (p.gold > 0) out.push(`${fmt(p.gold)} gold in reparations`);
  if ((p.reparations ?? 0) > 0) out.push(`${fmt(p.reparations ?? 0)} gold a month for five years`);
  return out.length ? out.join(", ") : "a white peace";
}

/** Called when a realm's original capital falls: talks open at once. */
export function capitalFallen(st: GameState, world: World, victor: string, loser: string, s: Settlement): void {
  const V = st.kingdoms[victor], L = st.kingdoms[loser];
  if (!V || !L?.alive || !atWar(st, victor, loser)) return;
  if (st.events.some((e) => e.kind === "peaceConference" && e.data?.loser === loser && e.data?.victor === victor)) return;
  if (V.player) {
    st.events.push({
      id: st.nextId++, kingdom: victor, kind: "peaceConference", title: `${s.name} has fallen`,
      text: `With their capital in your hands, the envoys of ${L.ruler} come to the peace table. You may annex the whole of ${L.name}, or set your own terms: individual towns and castles, reparations, tribute or vassalage.`,
      options: [
        { label: `Annex all of ${L.name}`, effect: "annexAll", tip: "Every town and castle of the realm becomes yours. The war with them ends." },
        { label: "Set terms at the treaty table", effect: "treatyTable", tip: "Opens the peace treaty with them in Diplomacy." },
        { label: "Fight on", effect: "refuse", tip: "The talks end. You can still make peace later." },
      ],
      expires: st.minute + 1440 * 30, data: { victor, loser },
    });
    note(st, 3, "diplomacy", `Peace talks: ${L.name} asks for terms after the fall of ${s.name}.`, s.x, s.y);
    return;
  }
  const terms = victorTerms(st, victor, loser);
  if (L.player) {
    st.events.push({
      id: st.nextId++, kingdom: loser, kind: "peaceDemand", title: `${s.name} has fallen`,
      text: `${V.name} holds your capital and dictates terms: ${describeTerms(st, terms)}. Refusing means fighting on from what remains.`,
      options: [
        { label: "Accept the terms", effect: "acceptTerms", tip: "The war ends on their terms." },
        { label: "Fight on", effect: "fightOn", tip: "Stability −10, war exhaustion +10." },
      ],
      expires: st.minute + 1440 * 20, data: { from: victor, terms: JSON.stringify(terms) },
    });
    return;
  }
  applyProposal(st, world, victor, loser, terms);
}

// ---------------------------------------------------------------- sieges

/** Chance per day that a besieged garrison gives up. */
export function surrenderOdds(st: GameState, s: Settlement, by: string): number {
  const men = st.formations.filter((f) => f.owner === by && Math.hypot(f.x - s.x, f.y - s.y) < 3).reduce((a, f) => a + f.men * proficiency(f), 0);
  // a fed garrison behind sound walls holds out; hunger and breaches break it
  const food = s.garrisonFood <= 0 ? 0.3 : s.garrisonFood < 7 ? 0.1 : s.garrisonFood < 15 ? 0.03 : 0;
  const walls = !s.wallMax ? 0.08 : breached(s) ? 0.12 : (1 - s.wallHp / s.wallMax) * 0.05;
  const ratio = Math.min(0.03, (men / Math.max(60, s.garrison) / 10) * 0.02);
  const time = Math.min(0.05, s.siegeDays / 600);
  return Math.min(0.9, food + walls + ratio + time);
}

/** Daily: besieged garrisons may capitulate; the garrison becomes prisoners. */
export function dailySieges(st: GameState, world: World): void {
  const day = Math.floor(st.minute / 1440);
  for (const s of st.settlements) {
    const by = s.siegeBy;
    if (!by || !atWar(st, by, s.controller)) continue;
    if (hash2(s.id, day, st.seed ^ 0x5e1e) < surrenderOdds(st, s, by)) capitulate(st, world, s, by);
  }
}

export function capitulate(st: GameState, world: World, s: Settlement, by: string): void {
  const prev = s.controller;
  const K = st.kingdoms[by];
  if (K) K.prisoners[prev] = (K.prisoners[prev] ?? 0) + Math.round(s.garrison);
  if (K?.player || st.kingdoms[prev]?.player) note(st, 3, "war", `The garrison of ${s.name} surrendered after ${Math.round(s.siegeDays)} days.`, s.x, s.y);
  captureSettlement(st, world, s, by);
}

/** Player: send a herald. One attempt a day, slightly better odds than waiting. */
export function demandSurrender(st: GameState, world: World, s: Settlement, by: string): string {
  if (s.siegeBy !== by) return "You must be besieging the town to demand its surrender.";
  const day = Math.floor(st.minute / 1440);
  if ((s.parleyAt ?? -1) === day) return "The garrison already answered today.";
  s.parleyAt = day;
  const p = Math.min(0.95, surrenderOdds(st, s, by) * 1.4 + 0.02);
  if (hash2(s.id, day, st.seed ^ 0x9a41) < p) { capitulate(st, world, s, by); return ""; }
  return `The garrison of ${s.name} refuses (${Math.round(p * 100)}% chance). Keep up the siege, bombard the walls or storm them.`;
}

/** Player: order an assault for the next 12 hours. Needs a breach, or siege kits and numbers. */
export function stormCheck(st: GameState, s: Settlement, by: string): string | null {
  if (s.siegeBy !== by) return "Besiege the town first.";
  const men = st.formations.filter((f) => f.owner === by && Math.hypot(f.x - s.x, f.y - s.y) < 3).reduce((a, f) => a + f.men, 0);
  if (breached(s)) return null;
  if ((st.kingdoms[by]?.equip.siegeKit ?? 0) <= 0) return "The walls are intact: breach them with artillery first, or bring siege kits (ladders and rams).";
  if (men < s.garrison * 3) return `Escalade needs three times the garrison (${fmt(s.garrison * 3)} men).`;
  return null;
}

export function orderStorm(st: GameState, s: Settlement, by: string): string {
  const why = stormCheck(st, s, by);
  if (why) return why;
  s.stormBy = by; s.stormUntil = st.minute + 12 * 60;
  return "";
}

// ---------------------------------------------------------------- captured towns

export function canTreat(st: GameState, s: Settlement, by: string): string | null {
  if (s.controller !== by) return "You do not hold this town.";
  if (s.siegeBy) return "The town is under siege.";
  return null;
}

/** War levy: roughly doubles what the town yields, at a steady cost in happiness. */
export function setLevy(st: GameState, s: Settlement, by: string, on: boolean): string {
  const why = canTreat(st, s, by);
  if (why) return why;
  s.levy = on;
  return "";
}

export function dailyLevies(st: GameState): void {
  for (const s of st.settlements) {
    if (!s.levy) continue;
    const k = st.kingdoms[s.controller];
    if (!k) { s.levy = false; continue; }
    const g = popOf(s) * 0.0004 * Math.max(0.2, s.happiness / 60);
    k.gold += g; addLedger(k, "income", "War levies", g);
    s.happiness = Math.max(0, s.happiness - (s.owner === s.controller ? 0.25 : 0.4));
    s.unrest = Math.min(100, s.unrest + 0.3);
  }
}

export function plunderLoot(s: Settlement): number { return popOf(s) * 0.04; }

/** Sack the town: gold and goods now, people killed or fled, a lasting grudge. */
export function plunder(st: GameState, s: Settlement, by: string): string {
  const why = canTreat(st, s, by);
  if (why) return why;
  if (s.sackedAt != null && st.minute - s.sackedAt < YEAR) return "There is nothing left to take: the town was sacked less than a year ago.";
  const k = st.kingdoms[by];
  const gold = plunderLoot(s);
  k.gold += gold; addLedger(k, "income", "Plunder", gold);
  k.stock.food += popOf(s) * 0.002;
  k.stock.iron += popOf(s) * 0.0004;
  k.stock.cloth += popOf(s) * 0.0004;
  scale(s, 0.9);
  for (const key of Object.keys(s.dev) as (keyof Settlement["dev"])[]) s.dev[key] = Math.round(s.dev[key] * 0.85);
  s.happiness = Math.max(0, s.happiness - 40);
  s.unrest = Math.min(100, s.unrest + 40);
  s.sackedAt = st.minute;
  s.levy = false;
  grudge(st, s, by, 20, 3);
  st.chronicle.push({ t: st.minute, text: `${k.name} sacked ${s.name}.`, kingdom: by });
  return "";
}

/** Burn the town to the ground after sacking it: walls, houses and most people are gone. */
export function burn(st: GameState, s: Settlement, by: string): string {
  const why = canTreat(st, s, by);
  if (why) return why;
  if (Object.values(st.kingdoms).some((k) => k.alive && k.capital === s.id && k.id === by)) return "You cannot burn your own capital.";
  if (s.burnedAt != null && st.minute - s.burnedAt < YEAR * 2) return "The town is already in ashes.";
  if (s.sackedAt == null || st.minute - s.sackedAt >= YEAR) plunder(st, s, by);
  const k = st.kingdoms[by];
  scale(s, 0.3);
  for (const key of Object.keys(s.dev) as (keyof Settlement["dev"])[]) s.dev[key] = Math.round(s.dev[key] * 0.4);
  s.fort = 0; s.wallHp = 0; s.wallMax = 0; s.wallDmg = undefined; s.garrison = 0; s.garrisonFood = 0;
  s.happiness = 0;
  s.unrest = 100;
  s.port = s.port && popOf(s) > 4000;
  s.burnedAt = st.minute;
  grudge(st, s, by, 40, 10);
  k.stability = Math.max(0, k.stability - 3);
  for (const f of st.formations) if (f.base === s.id) f.base = null;
  const w = warBetween(st, by, s.owner);
  if (w && s.owner !== by) { w.score[by] = (w.score[by] ?? 0) + 4; }
  const text = `${k.name} burned ${s.name} to the ground.`;
  st.chronicle.push({ t: st.minute, text, kingdom: by });
  note(st, 3, "war", text, s.x, s.y);
  return "";
}

function scale(s: Settlement, f: number): void {
  s.children = Math.round(s.children * f);
  s.adults = Math.round(s.adults * f);
  s.elderly = Math.round(s.elderly * f);
}

function grudge(st: GameState, s: Settlement, by: string, owner: number, others: number): void {
  for (const k of Object.values(st.kingdoms)) {
    if (k.id === by) continue;
    k.relations[by] = Math.max(-100, (k.relations[by] ?? 0) - (k.id === s.owner || k.id === s.core ? owner : others));
  }
}
