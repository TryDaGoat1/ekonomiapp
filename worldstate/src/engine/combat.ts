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
import { gdpPerCapita } from "./stats";
import { captureProvince, sideOf } from "./war";
import type { Army, CountryId, War, WorldState } from "./types";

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
}

/** Utrustning 0,55–1,45: rikedom och teknik, minus slitage av långt krig, plus vapenhjälp. */
export function equipment(w: WorldState, a: Army): number {
  const c = w.countries[a.owner];
  if (!c) return 1;
  const pc = gdpPerCapita(c.stats);
  const war = w.wars.find((x) => sideOf(x, a.owner) >= 0);
  const worn = war ? (war.exhaustion?.[sideOf(war, a.owner) as 0 | 1] ?? 0) / 400 : 0;
  const base = 0.6 + Math.log10(Math.max(500, pc) / 1000) * 0.22 + (c.stats.tech ?? 50) / 400;
  return Math.max(0.55, Math.min(1.4, base)) * (1 - worn) + (a.aid ?? 0) / 100;
}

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
  return a.size * quality * exp * morale * fatigue * supply * cmd * equipment(w, a);
}

/** Försvarets mångfaldigare i en provins: försvarsfördel, förskansning, städer och hemmaplan. */
function defenseBonus(w: WorldState, a: Army, pid: string): number {
  const dug = a.stance === "defend" ? 1 + Math.min(a.dug ?? 0, 30) / 60 : 1;
  const city = (cityOf(pid)?.pop ?? 0) > 1000 ? 1.15 : 1;
  const home = w.provinceOwner[pid] === a.owner ? 1.1 : 1;
  return 1.3 * dug * city * home;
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
  const sa = att.reduce((s, a) => s + attackStrength(w, a, pid), 0);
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
  return fieldStrength(w, a) * flank * offensive * liberation;
}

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
  for (const a of att) a.battle = { pid, day: (a.battle?.pid === pid ? a.battle.day : 0) + 1 };
  const day = Math.max(...att.map((a) => a.battle!.day));

  const sa = att.reduce((s, a) => s + attackStrength(w, a, pid), 0);
  const gs = gar[pid] > BREAK ? garrison(w, pid) * (0.5 + gar[pid] / 120) : 0;
  const sd = defenders.reduce((s, d) => s + fieldStrength(w, d) * defenseBonus(w, d, pid), 0) + gs;
  const r = sd / Math.max(0.01, sa);
  const la = Math.min(0.03, 0.004 * r ** 0.75 * (0.7 + nextRandom(w) * 0.6));
  const ld = Math.min(0.03, 0.004 * (1 / Math.max(0.01, r)) ** 0.75 * (0.7 + nextRandom(w) * 0.6));
  for (const a of att) { a.size *= 1 - la; moraleLoss(a, la, false); a.fatigue = Math.min(100, (a.fatigue ?? 0) + 2.5); }
  for (const d of defenders) { d.size *= 1 - ld; moraleLoss(d, ld, w.provinceOwner[pid] === d.owner); d.fatigue = Math.min(100, (d.fatigue ?? 0) + 2); d.dug = Math.max(0, (d.dug ?? 0) - 0.3); }
  gar[pid] = Math.max(0, gar[pid] - (ld * 180 + 0.5));
  const lost = att.reduce((s, a) => s + a.size, 0) * la + defenders.reduce((s, d) => s + d.size, 0) * ld;
  war.casualties = (war.casualties ?? 0) + lost + gs * ld * 0.1;

  const attBroken = wavg(att, (a) => a.morale) < BREAK || (day > 3 && sa < sd * 0.25) || day >= MAX_DAYS;
  const defArmiesBroken = defenders.filter((d) => d.morale < BREAK || d.size < 0.3);
  // Brutna försvarare drar sig tillbaka; resten fortsätter.
  for (const d of defArmiesBroken) {
    d.record = [d.record?.[0] ?? 0, (d.record?.[1] ?? 0) + 1];
    d.experience = Math.min(100, d.experience + 1);
    if (!retreatFrom(w, d, retreat)) w.armies = w.armies.filter((x) => x !== d);
  }
  const defLeft = defenders.filter((d) => !defArmiesBroken.includes(d));
  const defBroken = !defLeft.length && gar[pid] <= BREAK + 3;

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
    }
    if (player) {
      const liberated = w.provinceOwner[pid] === owner;
      addNews(w, { headline: liberated ? `${nm(w, owner)} liberates ${placeName(pid)}` : `${nm(w, owner)} wins the battle of ${placeName(pid)}`, body: `After ${day} day${day === 1 ? "" : "s"} of fighting, ${att.map((a) => a.name).join(" and ")} took ${placeName(pid)} from ${nm(w, ctrl)}.`, countries: [owner, ctrl], category: "conflict", importance: 2 });
    }
    return;
  }
  if (attBroken) {
    delete gar[pid];
    for (const a of att) {
      a.battle = undefined; a.path = []; a.progress = 0; a.target = undefined;
      a.morale = Math.max(0, a.morale - 6);
      a.experience = Math.min(100, a.experience + 2);
      a.record = [a.record?.[0] ?? 0, (a.record?.[1] ?? 0) + 1];
    }
    for (const d of defLeft) { d.record = [(d.record?.[0] ?? 0) + 1, d.record?.[1] ?? 0]; d.experience = Math.min(100, d.experience + 3); d.morale = Math.min(95, d.morale + 5); }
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
