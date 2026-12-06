/**
 * Strider mellan arméer. Ett slag pågår dag för dag tills en sida bryts (moralen rasar) eller ett tidstak nås.
 * Styrkan bygger på synliga värden (soldater, moral, erfarenhet) och dolda: utbildning (landets verkliga
 * stridsduglighet), utrustning (rikedom och teknik), befälets skicklighet, trötthet, försörjning,
 * förskansning, hemmaplan och hur länge kriget har pågått. De dolda värdena visas aldrig som siffror.
 */
import { addNews } from "./actions";
import { cityOf, enemies, friendly, placeName, troopTarget } from "./armies";
import { controllerOf, PROVINCE } from "./provinces";
import { nextRandom } from "./rng";
import { equipOf, doctrine } from "./forces";
import { captureProvince, sideOf } from "./war";
import type { Army, CountryId, Tactic, War, WorldState } from "./types";

// ---------- Dolda värden ----------

/**
 * Uppskattad stridsduglighet (utbildning, doktrin, stridsvana) för länders väpnade styrkor, 0–100.
 * Spelvärden, inte officiell statistik. Övriga länder får ett värde från teknik och beredskap.
 */
export const TROOP_SKILL: Record<string, number> = {
  USA: 88, ISR: 87, GBR: 84, FRA: 82, AUS: 82, SGP: 80, NZL: 80, FIN: 80, KOR: 78, CAN: 78, NOR: 78,
  UKR: 76, SWE: 76, DNK: 76, NLD: 76, JPN: 74, POL: 74, TUR: 74, CHE: 74, DEU: 72, EST: 72, ITA: 70,
  ESP: 70, CZE: 70, LTU: 70, LVA: 68, GRC: 66, IND: 66, VNM: 66, COL: 66, CHL: 66, ARE: 66, JOR: 66,
  AZE: 66, AUT: 66, BEL: 68, PRT: 68, IRL: 66, CHN: 64, PAK: 64, TWN: 64, HUN: 64, ROU: 64, GEO: 64,
  RUS: 62, SRB: 62, ARM: 62, BRA: 60, IDN: 60, THA: 60, MYS: 60, QAT: 60, IRN: 58, MAR: 58, ARG: 58,
  BGR: 58, MEX: 56, DZA: 56, ZAF: 56, PHL: 56, PER: 56, KAZ: 56, ETH: 55, BLR: 55, CUB: 55, EGY: 54,
  KEN: 54, BGD: 54, KWT: 52, PRK: 52, SAU: 50, NGA: 50, MMR: 48, IRQ: 45, YEM: 45, VEN: 45, SYR: 42,
  SDN: 42, LBY: 40, AFG: 35,
};

/** Enkel deterministisk spridning 0–1 från armé-id (ingen slump förbrukas). */
function jitter(id: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

export function troopSkill(w: WorldState, id: CountryId): number {
  const s = w.countries[id]?.stats;
  return TROOP_SKILL[id] ?? Math.max(25, Math.min(70, 30 + (s?.tech ?? 50) * 0.25 + (s?.readiness ?? 50) * 0.2));
}

/** Fyll i dolda värden för en ny (eller gammal) armé. */
export function seedHidden(w: WorldState, a: Army) {
  a.training ??= Math.round(Math.max(15, Math.min(98, troopSkill(w, a.owner) + (jitter(a.id, 1) - 0.5) * 16)));
  a.cmd ??= Math.round(25 + jitter(a.id, 2) * 70);
  a.fatigue ??= 0;
  a.equip ??= doctrine(w, a.owner).typical;
  a.momentum ??= 50;
}

/**
 * Utrustningens verkan: väger mycket tungt. Full utrustning är nästan nio gånger så verkningsfull som nästan
 * ingen – en liten välutrustad armé med fart och erfarenhet kan slå en mångdubbelt större, dåligt utrustad.
 * Landets teknik ger lite extra; långt krig sliter; vapenhjälp från andra länder lägger till.
 */
export function equipment(w: WorldState, a: Army): number {
  const c = w.countries[a.owner];
  if (!c) return 1;
  const e = equipOf(w, a) / 100;
  const war = w.wars.find((x) => sideOf(x, a.owner) >= 0);
  const worn = war ? (war.exhaustion?.[sideOf(war, a.owner) as 0 | 1] ?? 0) / 400 : 0;
  const tech = 0.85 + (c.stats.tech ?? 50) / 600;
  return Math.max(0.12, ((0.25 + 2.75 * e ** 1.5) / 1.5) * tech * (1 - worn) + (a.aid ?? 0) / 100);
}

/** Momentum: segrar och framryckning ger fart (upp till +20 %), nederlag tar den (ned till −20 %). */
export const momentumFactor = (a: Army) => 0.75 + (a.momentum ?? 50) / 200;

export interface TacticInfo { label: string; text: string; use: "attack" | "defend" | "any"; attack: number; losses: number; fatigue: number; breakAt: number; holdTo: number; speed: number; defense: number; dig: number; maxDays: number }
/** Taktiker. breakAt: moral då armén ger upp; holdTo: andel av styrkan vid slagets början den slåss ned till. */
export const TACTICS: Record<Tactic, TacticInfo> = {
  balanced: { label: "Balanced", text: "Fights normally and breaks off when morale collapses.", use: "any", attack: 1, losses: 1, fatigue: 1, breakAt: 22, holdTo: 0, speed: 1, defense: 1, dig: 1, maxDays: 45 },
  assault: { label: "All-out assault", text: "Presses on until the province is taken or the army is nearly destroyed. Heavy losses.", use: "attack", attack: 1.15, losses: 1.35, fatigue: 1.3, breakAt: 6, holdTo: 0.2, speed: 1, defense: 0.95, dig: 1, maxDays: 90 },
  cautious: { label: "Cautious advance", text: "Probes the defenses and pulls back early to save lives.", use: "attack", attack: 0.85, losses: 0.7, fatigue: 0.8, breakAt: 45, holdTo: 0.85, speed: 0.9, defense: 1, dig: 1, maxDays: 30 },
  blitz: { label: "Blitz", text: "Moves fast and strikes hard in the first days, then tires quickly.", use: "attack", attack: 1.3, losses: 1.1, fatigue: 2, breakAt: 22, holdTo: 0, speed: 1.6, defense: 0.9, dig: 0.5, maxDays: 30 },
  siege: { label: "Siege", text: "Surrounds and starves the defenders: slow, but few losses.", use: "attack", attack: 0.6, losses: 0.45, fatigue: 0.6, breakAt: 22, holdTo: 0, speed: 1, defense: 1, dig: 1, maxDays: 150 },
  hold: { label: "Hold at all costs", text: "Defends to the last: does not retreat while it can still fight.", use: "defend", attack: 0.9, losses: 1.1, fatigue: 1, breakAt: 5, holdTo: 0, speed: 1, defense: 1.1, dig: 1, maxDays: 45 },
  fortify: { label: "Fortify", text: "Digs in twice as fast and deeper; slow to move.", use: "defend", attack: 0.85, losses: 0.9, fatigue: 0.8, breakAt: 22, holdTo: 0, speed: 0.7, defense: 1.05, dig: 2, maxDays: 45 },
  elastic: { label: "Elastic defense", text: "Gives ground early to save the army and makes the attacker pay for every step.", use: "defend", attack: 0.9, losses: 0.75, fatigue: 1, breakAt: 45, holdTo: 0, speed: 1.1, defense: 0.95, dig: 1, maxDays: 45 },
};
export const tacticOf = (a: Army) => TACTICS[a.tactic ?? "balanced"] ?? TACTICS.balanced;

/** Försörjning 0–100: hemma full, på vänligt område god, i fiendeland eller till sjöss sämre. */
export function supplyOf(w: WorldState, a: Army): number {
  const home = w.provinceOwner[a.location] === a.owner;
  if (home) return 100;
  const nb = PROVINCE[a.location].n;
  const share = nb.filter((n) => friendly(w, a.owner, controllerOf(w, n))).length / Math.max(1, nb.length);
  // Långa försörjningslinjer: varje steg bort från eget land (eller allierat land) kostar.
  const dist = stepsHome(w, a);
  return Math.round(Math.max(20, 45 + 40 * share - Math.max(0, dist - 1) * 7));
}

function stepsHome(w: WorldState, a: Army): number {
  const home = (p: string) => { const o = w.provinceOwner[p]; return o === a.owner || (!!o && !w.occupied[p] && friendly(w, a.owner, o)); };
  if (home(a.location)) return 0;
  const seen = new Set([a.location]);
  let frontier = [a.location];
  for (let d = 1; d <= 8; d++) {
    const next: string[] = [];
    for (const p of frontier) for (const n of PROVINCE[p].n) {
      if (seen.has(n)) continue;
      if (home(n)) return d;
      seen.add(n); next.push(n);
    }
    frontier = next;
  }
  return 9;
}

/** Armén som stridande styrka utan hänsyn till anfall/försvar. */
export function fieldStrength(w: WorldState, a: Army): number {
  const quality = 0.55 + (a.training ?? troopSkill(w, a.owner)) / 110;
  const exp = 0.8 + a.experience / 250;
  const morale = 0.35 + a.morale / 120;
  const fatigue = 1 - (a.fatigue ?? 0) / 220;
  const supply = 0.4 + supplyOf(w, a) / 166;
  const cmd = 0.9 + (a.cmd ?? 50) / 500;
  return a.size * quality * exp * morale * fatigue * supply * cmd * equipment(w, a) * momentumFactor(a);
}

/** Försvarets mångfaldigare i en provins: försvarsfördel, förskansning, städer och hemmaplan. */
function defenseBonus(w: WorldState, a: Army, pid: string): number {
  const t = tacticOf(a);
  const dug = a.stance === "defend" ? 1 + Math.min(a.dug ?? 0, t.dig > 1 ? 45 : 30) / 60 : 1;
  const city = (cityOf(pid)?.pop ?? 0) > 1000 ? 1.15 : 1;
  const home = w.provinceOwner[pid] === a.owner ? 1.1 : 1;
  return 1.3 * dug * city * home * t.defense;
}

/** Ockupations- eller hemvärnsstyrka som försvarar en provins även utan armé. */
function garrison(w: WorldState, pid: string): number {
  const ctrl = controllerOf(w, pid)!;
  const occupied = w.provinceOwner[pid] !== ctrl;
  const proxy = { id: "g" + pid, owner: ctrl, size: 1, morale: 60, experience: 10, location: pid, stance: "defend", auto: true, created: w.date, training: troopSkill(w, ctrl) - 8, cmd: 50, fatigue: 0 } as Army;
  const base = (4 + PROVINCE[pid].w * 2 + troopTarget(w, ctrl) * 0.08) * (occupied ? 0.4 : 1);
  return fieldStrength(w, proxy) * base * (occupied ? 1 : 1.3);
}

// ---------- Slag ----------

export interface BattleView { pid: string; day: number; attackers: Army[]; defenders: Army[]; odds: number }

/** Pågående slag som berör ett land (för gränssnittet). */
export function battlesFor(w: WorldState, id: CountryId): BattleView[] {
  const by: Record<string, Army[]> = {};
  for (const a of w.armies ?? []) if (a.battle) (by[a.battle.pid] ??= []).push(a);
  const out: BattleView[] = [];
  for (const pid in by) {
    const att = by[pid];
    const ctrl = controllerOf(w, pid);
    const defenders = (w.armies ?? []).filter((x) => x.location === pid && x.owner !== att[0].owner && enemies(w, x.owner, att[0].owner));
    if (!att.some((a) => a.owner === id) && ctrl !== id && !defenders.some((d) => d.owner === id) && w.provinceOwner[pid] !== id) continue;
    out.push({ pid, day: Math.max(...att.map((a) => a.battle!.day)), attackers: att, defenders, odds: battleOdds(w, pid, att, defenders) });
  }
  return out;
}

/** Ungefärlig chans 0–1 att anfallarna vinner (används för "läget" i gränssnittet och av generalstaben). */
export function battleOdds(w: WorldState, pid: string, att: Army[], def: Army[]): number {
  const sa = att.reduce((s, a) => s + attackStrength(w, a, pid), 0) * pincer(att);
  const sd = def.reduce((s, d) => s + fieldStrength(w, d) * defenseBonus(w, d, pid), 0) + garrison(w, pid) * (w.garrisons?.[pid] ?? 60) / 60;
  return sa ** 2 / (sa ** 2 + sd ** 2);
}

/** Uppskattad försvarsstyrka i en provins (för generalstabens målval). */
export function defenseStrength(w: WorldState, pid: string, against: CountryId): number {
  return (w.armies ?? []).filter((x) => x.location === pid && enemies(w, x.owner, against)).reduce((s, d) => s + fieldStrength(w, d) * defenseBonus(w, d, pid), 0) + garrison(w, pid);
}

function attackStrength(w: WorldState, a: Army, pid: string): number {
  const nb = PROVINCE[pid].n;
  const flank = 0.6 + 0.4 * (nb.filter((n) => friendly(w, a.owner, controllerOf(w, n))).length / Math.max(1, nb.length));
  const war = enemies(w, a.owner, controllerOf(w, pid) ?? "");
  const offensive = war?.stance?.[a.owner] === "offensive" ? 1.1 : 1;
  const liberation = w.provinceOwner[pid] === a.owner ? 1.15 : 1; // eget land: befolkningen hjälper till
  const t = tacticOf(a);
  const tac = a.tactic === "blitz" ? ((a.battle?.day ?? 0) <= 5 ? t.attack : 0.9) : t.attack;
  return fieldStrength(w, a) * flank * offensive * liberation * tac;
}

/** Anfall från flera håll: varje extra riktning +20 % (högst +50 %) och hårdare tryck på försvararnas moral. */
export function directions(att: Army[]): number { return new Set(att.map((a) => a.location)).size; }
export const pincer = (att: Army[]) => Math.min(1.5, 1 + 0.2 * (directions(att) - 1));

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const MAX_DAYS = 45;
const BREAK = 22;

function moraleLoss(a: Army, frac: number, home: boolean) {
  const steady = 1.2 - (a.training ?? 50) / 250;
  a.morale = Math.max(0, a.morale - (frac * 180 + 0.4) * steady * (home ? 0.8 : 1));
}

function wavg(list: Army[], f: (a: Army) => number) {
  const t = list.reduce((s, a) => s + a.size, 0);
  return t ? list.reduce((s, a) => s + f(a) * a.size, 0) / t : 0;
}

/**
 * En stridsdag om provinsen `pid` för alla arméer som anfaller den. Returnerar arméer som ska bort.
 * Anropas en gång per provins och dag från processArmies.
 */
export function fightDay(w: WorldState, pid: string, att: Army[], war: War, retreat: (a: Army) => boolean) {
  const ctrl = controllerOf(w, pid)!;
  const owner = att[0].owner;
  const side = sideOf(war, owner) as 0 | 1;
  const defenders = w.armies.filter((x) => x.location === pid && enemies(w, x.owner, owner));
  const player = att.some((a) => a.owner === w.playerId) || ctrl === w.playerId || w.provinceOwner[pid] === w.playerId || defenders.some((d) => d.owner === w.playerId);
  for (const a of att) seedHidden(w, a);
  for (const d of defenders) seedHidden(w, d);
  const gar = (w.garrisons ??= {});
  if (gar[pid] === undefined) {
    gar[pid] = w.provinceOwner[pid] === ctrl ? 65 : 50;
    if (player) addNews(w, { headline: `Battle of ${placeName(pid)} begins`, body: `${att.map((a) => `${nm(w, a.owner)}'s ${a.name}`).join(" and ")} attacked ${placeName(pid)}${defenders.length ? `, defended by ${defenders.map((d) => d.name).join(", ")}` : ""}.`, countries: [owner, ctrl], category: "conflict", importance: 2 });
  }
  for (const a of att) a.battle = a.battle?.pid === pid ? { ...a.battle, day: a.battle.day + 1 } : { pid, day: 1, start: a.size };
  const day = Math.max(...att.map((a) => a.battle!.day));
  const dirs = directions(att);

  const sa = att.reduce((s, a) => s + attackStrength(w, a, pid), 0) * pincer(att);
  const gs = gar[pid] > BREAK ? garrison(w, pid) * (0.5 + gar[pid] / 120) : 0;
  const sd = defenders.reduce((s, d) => s + fieldStrength(w, d) * defenseBonus(w, d, pid), 0) + gs;
  const r = sd / Math.max(0.01, sa);
  const elastic = defenders.some((d) => d.tactic === "elastic") ? 1.2 : 1;
  const siege = att.some((a) => a.tactic === "siege");
  const la = Math.min(0.03, 0.004 * r ** 0.75 * (0.7 + nextRandom(w) * 0.6)) * elastic;
  const ld = Math.min(0.03, 0.004 * (1 / Math.max(0.01, r)) ** 0.75 * (0.7 + nextRandom(w) * 0.6));
  for (const a of att) {
    const t = tacticOf(a), l = Math.min(0.045, la * t.losses);
    a.size *= 1 - l; moraleLoss(a, l, false);
    a.fatigue = Math.min(100, (a.fatigue ?? 0) + 2.5 * t.fatigue);
    a.equip = Math.max(0, equipOf(w, a) - l * 8);
  }
  for (const d of defenders) {
    const t = tacticOf(d), l = Math.min(0.045, ld * t.losses);
    d.size *= 1 - l; moraleLoss(d, l * (1 + 0.25 * (dirs - 1)), w.provinceOwner[pid] === d.owner);
    d.fatigue = Math.min(100, (d.fatigue ?? 0) + 2 * t.fatigue); d.dug = Math.max(0, (d.dug ?? 0) - 0.3);
    d.equip = Math.max(0, equipOf(w, d) - l * 8);
    if (siege) d.morale = Math.max(0, d.morale - 0.6);
  }
  gar[pid] = Math.max(0, gar[pid] - (ld * 180 + 0.5) * (siege ? 2 : 1) * (1 + 0.15 * (dirs - 1)));
  const lost = att.reduce((s, a) => s + a.size, 0) * la + defenders.reduce((s, d) => s + d.size, 0) * ld;
  war.casualties = (war.casualties ?? 0) + lost + gs * ld * 0.1;

  // Varje anfallande armé avgör själv om den ger upp, efter sin taktik.
  const quits = (a: Army) => {
    const t = tacticOf(a);
    return a.morale < t.breakAt || a.size < (a.battle?.start ?? a.size) * t.holdTo || day >= t.maxDays || (a.tactic !== "assault" && day > 3 && sa < sd * (a.tactic === "cautious" ? 0.6 : 0.25));
  };
  const gaveUp = att.filter(quits);
  for (const a of gaveUp) {
    a.battle = undefined; a.path = []; a.progress = 0; a.target = undefined;
    a.morale = Math.max(0, a.morale - 6); a.momentum = Math.max(0, (a.momentum ?? 50) - 12);
    a.experience = Math.min(100, a.experience + 2);
    a.record = [a.record?.[0] ?? 0, (a.record?.[1] ?? 0) + 1];
  }
  const stay = att.filter((a) => !gaveUp.includes(a));
  const attBroken = !stay.length;
  const defArmiesBroken = defenders.filter((d) => d.morale < tacticOf(d).breakAt || d.size < 0.3);
  // Brutna försvarare drar sig tillbaka; resten fortsätter.
  for (const d of defArmiesBroken) {
    d.record = [d.record?.[0] ?? 0, (d.record?.[1] ?? 0) + 1];
    d.experience = Math.min(100, d.experience + 1);
    d.momentum = Math.max(0, (d.momentum ?? 50) - 15);
    if (!retreatFrom(w, d, retreat)) w.armies = w.armies.filter((x) => x !== d);
  }
  const defLeft = defenders.filter((d) => !defArmiesBroken.includes(d));
  const defBroken = !defLeft.length && gar[pid] <= BREAK + 3;
  att = stay.length ? stay : att;

  if (defBroken && !attBroken) {
    captureProvince(w, war, side, pid, owner, false);
    delete gar[pid];
    for (const a of att) {
      a.battle = undefined;
      if (a.path?.[0] === pid || a.path?.[0] === "~" + pid) { a.location = pid; a.path = a.path.slice(1); if (!a.path.length) a.target = undefined; }
      a.progress = -8; a.dug = 0; // omgruppering efter erövring
      a.experience = Math.min(100, a.experience + 4); a.morale = Math.min(95, a.morale + 8);
      a.training = Math.min(98, (a.training ?? 50) + 0.5);
      a.record = [(a.record?.[0] ?? 0) + 1, a.record?.[1] ?? 0];
      a.momentum = Math.min(100, (a.momentum ?? 50) + 12);
    }
    if (player) {
      const liberated = w.provinceOwner[pid] === owner;
      addNews(w, { headline: liberated ? `${nm(w, owner)} liberates ${placeName(pid)}` : `${nm(w, owner)} wins the battle of ${placeName(pid)}`, body: `After ${day} day${day === 1 ? "" : "s"} of fighting, ${att.map((a) => a.name).join(" and ")} took ${placeName(pid)} from ${nm(w, ctrl)}.`, countries: [owner, ctrl], category: "conflict", importance: 2 });
    }
    return;
  }
  if (attBroken) {
    delete gar[pid];
    for (const d of defLeft) { d.record = [(d.record?.[0] ?? 0) + 1, d.record?.[1] ?? 0]; d.experience = Math.min(100, d.experience + 3); d.morale = Math.min(95, d.morale + 5); d.momentum = Math.min(100, (d.momentum ?? 50) + 8); }
    if (player) addNews(w, { headline: `${nm(w, owner)}'s attack on ${placeName(pid)} fails`, body: `After ${day} day${day === 1 ? "" : "s"} of fighting, ${att.map((a) => a.name).join(" and ")} broke off the assault on ${placeName(pid)}.`, countries: [owner, ctrl], category: "conflict", importance: 2 });
  }
}

/** Reträtt bort från fienden; om ingen väg finns kapitulerar armén. */
function retreatFrom(w: WorldState, d: Army, retreat: (a: Army) => boolean): boolean {
  d.battle = undefined;
  const here = d.location;
  const ok = retreat(d);
  if (!ok) return false;
  if (d.location === here) return false;
  return true;
}
