/**
 * Krigsmodellen: fronter, ockupation av provinser, krigströtthet, kapitulation och fredsvillkor.
 * Körs varje speldag. Styrkan bygger på militär förmåga, beredskap, hållning, allierade och
 * utländskt stöd. All slump via världens RNG.
 */
import { spendRaw } from "./treasury";
import { armiesByProvince, armyPower } from "./armies";
import { addNews } from "./actions";
import { addDays, dayOfMonth, daysBetween } from "./date";
import {
  PROVINCE, capitalProvince, controllerOf, distance2, occupationShare, provincesControlledBy, provincesOwnedBy, transferProvinces,
} from "./provinces";
import { adjustBaseline, adjustMutual, getRelation, removeFromMatrix } from "./relations";
import { chance, nextRandom } from "./rng";
import { clampStat, militaryStrength } from "./stats";
import type { Army, CountryId, War, WorldState } from "./types";

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
export const sides = (war: War): [CountryId[], CountryId[]] => [war.attackers, war.defenders];
export const sideOf = (war: War, id: CountryId): 0 | 1 | -1 => (war.attackers.includes(id) ? 0 : war.defenders.includes(id) ? 1 : -1);

function ensure(war: War) {
  war.exhaustion ??= [0, 0];
  war.stance ??= {};
  war.captures ??= 0;
  war.casualties ??= 0;
  war.support ??= {};
  war.recent ??= [0, 0];
}

const STANCE = { offensive: 1.6, defensive: 0.45, normal: 1 } as const;

/** Stridskraft för en sida (godtycklig skala). */
export function sidePower(w: WorldState, war: War, side: 0 | 1): number {
  ensure(war);
  const members = sides(war)[side];
  const primary = members[0];
  let p = 0;
  for (const id of members) {
    const c = w.countries[id];
    if (!c?.alive) continue;
    const ms = militaryStrength(c.stats, false) + 5;
    // Allierade bidrar mindre (avstånd, egen säkerhet).
    p += ms ** 1.6 * (0.6 + c.stats.readiness / 250) * (id === primary ? 1 : 0.45);
  }
  for (const [id, s] of Object.entries(war.support!)) {
    const c = w.countries[id];
    if (s === side && c?.alive) p += (militaryStrength(c.stats, false) + 5) ** 1.6 * 0.12;
  }
  // Moraliskt och materiellt stöd från vänligt sinnade stater som inte deltar.
  const enemy = sides(war)[1 - side][0];
  let foreign = 0;
  for (const id of w.relationIds) {
    if (members.includes(id) || sides(war)[1 - side].includes(id) || war.support![id] !== undefined) continue;
    if (getRelation(w, id, primary) >= 66 && getRelation(w, id, enemy) <= 40) foreign += (militaryStrength(w.countries[id].stats, false) + 5) ** 1.6 * 0.02;
  }
  p += Math.min(foreign, p * 0.6);
  return p * (1 - war.exhaustion![side] / 220);
}

/** Krigsläge: positivt = anfallarsidan vinner. Bygger på ockuperat provinsvärde. */
export function warScore(w: WorldState, war: War): number {
  const [A, D] = sides(war);
  let a = 0, d = 0, totA = 0, totD = 0;
  for (const pid in w.provinceOwner) {
    const o = w.provinceOwner[pid];
    const ctrl = w.occupied[pid];
    if (o && D.includes(o)) { totD += PROVINCE[pid].w; if (ctrl && A.includes(ctrl)) a += PROVINCE[pid].w; }
    if (o && A.includes(o)) { totA += PROVINCE[pid].w; if (ctrl && D.includes(ctrl)) d += PROVINCE[pid].w; }
  }
  return Math.round(100 * ((totD ? a / totD : 0) - (totA ? d / totA : 0)));
}

/** Provinser som sidan kan anfalla: landfront först, annars kustinvasion. */
interface Target { pid: string; from: CountryId; weight: number; naval: boolean; liberation: boolean; nuclear: boolean }
function targets(w: WorldState, war: War, side: 0 | 1, byProv: Record<string, Army[]>): Target[] {
  const mine = new Set(sides(war)[side]), theirs = new Set(sides(war)[1 - side]);
  const out: Target[] = [];
  // Arméer: egna arméer vid fronten ökar chansen, fientliga i eller nära provinsen minskar den.
  const near = (pid: string, set: Set<string>) => [pid, ...PROVINCE[pid].n].reduce((s, p) => s + (byProv[p] ?? []).filter((a) => set.has(a.owner)).reduce((t, a) => t + armyPower(w, a) * (p === pid ? 1 : 0.4), 0), 0);
  const armyFactor = (pid: string) => (1 + near(pid, mine) / 40) / (1 + near(pid, theirs) / 40);
  for (const pid in w.provinceOwner) {
    const ctrl = controllerOf(w, pid);
    if (!ctrl || !theirs.has(ctrl)) continue;
    const info = PROVINCE[pid];
    const front = info.n.find((n) => { const c = controllerOf(w, n); return c && mine.has(c); });
    if (!front) continue;
    const owner = w.provinceOwner[pid]!;
    const liberation = mine.has(owner);
    const isCap = capitalProvince(w, owner) === pid;
    out.push({ pid, from: controllerOf(w, front)!, weight: (liberation ? 3 : 1) * (isCap ? 1.4 : 1) * info.w ** 0.3 * armyFactor(pid), naval: false, liberation, nuclear: !!w.countries[owner]?.nuclear });
  }
  if (out.length) return out;
  // Kustinvasion: närmaste fientliga kustprovinser inom räckhåll från egna kustprovinser.
  const myCoast = [...mine].flatMap((id) => provincesControlledBy(w, id)).filter((p) => PROVINCE[p].coastal);
  const theirCoast = [...theirs].flatMap((id) => provincesControlledBy(w, id)).filter((p) => PROVINCE[p].coastal);
  for (const t of theirCoast) {
    let best = Infinity, from: string | null = null;
    for (const m of myCoast) { const d = distance2(PROVINCE[t], PROVINCE[m]); if (d < best) { best = d; from = m; } }
    if (from && best < 15 * 15) { const o = w.provinceOwner[t]!; out.push({ pid: t, from: controllerOf(w, from)!, weight: 1 / (1 + best), naval: true, liberation: mine.has(o), nuclear: !!w.countries[o]?.nuclear }); }
  }
  return out;
}

function pickWeighted<T extends { weight: number }>(w: WorldState, list: T[]): T {
  const total = list.reduce((s, x) => s + x.weight, 0);
  let r = nextRandom(w) * total;
  for (const x of list) { r -= x.weight; if (r <= 0) return x; }
  return list[list.length - 1];
}

/** Daglig krigsrunda för alla krig. */
export function processWars(w: WorldState) {
  const byProv = armiesByProvince(w);
  for (const war of [...w.wars]) {
    if (!w.wars.includes(war)) continue;
    ensure(war);
    const pw: [number, number] = [sidePower(w, war, 0), sidePower(w, war, 1)];
    for (const side of [0, 1] as const) {
      const lead = sides(war)[side][0];
      const stance = STANCE[war.stance![lead] ?? "normal"];
      const enemyStance = war.stance![sides(war)[1 - side][0]] === "defensive" ? 0.6 : 1;
      const ratio = pw[side] / Math.max(1, pw[1 - side]);
      const p = 0.014 * Math.max(0.15, Math.min(4, ratio)) * stance * enemyStance * (war.intensity / 60);
      if (!chance(w, Math.min(0.6, p))) continue;
      const list = targets(w, war, side, byProv);
      if (!list.length) continue;
      const t = pickWeighted(w, list);
      if (t.naval && !chance(w, 0.3)) continue;
      if (!t.liberation && !chance(w, t.nuclear ? 0.2 : 0.6)) continue;
      captureProvince(w, war, side, t.pid, t.from, t.naval);
      if (!w.wars.includes(war)) break;
    }
    if (!w.wars.includes(war)) continue;
    if (chance(w, 0.06)) strike(w, war, pw);
    // Krigströtthet och förluster.
    for (const side of [0, 1] as const) {
      const lead = sides(war)[side][0];
      war.exhaustion![side] = Math.min(100, war.exhaustion![side] + 0.035 + (war.stance![lead] === "offensive" ? 0.05 : 0));
    }
    war.casualties! += (0.02 + nextRandom(w) * 0.06) * (war.intensity / 60);
    if (dayOfMonth(w.date) === 1) monthlyWarEffects(w, war);
    if (!w.wars.includes(war)) continue;
    if (dayOfMonth(w.date) % 7 === 0) frontReport(w, war);
    checkCapitulation(w, war);
  }
}

export function captureProvince(w: WorldState, war: War, side: 0 | 1, pid: string, by: CountryId, naval: boolean) {
  const owner = w.provinceOwner[pid]!;
  const prevCtrl = controllerOf(w, pid)!;
  const mine = sides(war)[side];
  if (mine.includes(owner)) delete w.occupied[pid];
  else w.occupied[pid] = by;
  war.captures! += 1;
  war.recent![side] += 1;
  war.exhaustion![1 - side] = Math.min(100, war.exhaustion![1 - side] + 0.8);
  war.exhaustion![side] = Math.min(100, war.exhaustion![side] + 0.25);
  war.casualties! += 0.3 + nextRandom(w) * 1.5;
  const info = PROVINCE[pid];
  const lostCap = !mine.includes(owner) && capitalProvince(w, owner) === pid;
  const firstBlood = war.captures === 1;
  const playerInvolved = [...war.attackers, ...war.defenders].includes(w.playerId);
  if (lostCap) {
    const c = w.countries[owner];
    if (c) { c.stats.stability = clampStat("stability", c.stats.stability - 12); c.stats.approval = clampStat("approval", c.stats.approval - 8); }
    addNews(w, { headline: info.capital ? `${nm(w, owner)}'s capital ${info.capital} falls to ${nm(w, by)}` : `${nm(w, by)} seizes ${nm(w, owner)}'s seat of government in ${info.name}`, body: `${nm(w, by)} forces have taken control of ${info.capital || info.name}. The government of ${nm(w, owner)} has relocated and vows to fight on.`, countries: [by, owner], category: "conflict", importance: 3, breaking: true, consequences: ["Capital occupied", "Stability collapses", "Capitulation more likely"] });
  } else if (firstBlood || naval) {
    addNews(w, { headline: naval ? `${nm(w, by)} lands troops in ${info.name}` : `${nm(w, by)} forces advance into ${info.name}`, body: naval ? `An amphibious operation by ${nm(w, by)} established a foothold on the coast of ${nm(w, prevCtrl)}.` : `Front lines shifted as ${nm(w, by)} took control of ${info.name} (${nm(w, owner)}).`, countries: [by, owner], category: "conflict", importance: playerInvolved || firstBlood ? 2 : 1 });
  }
}

const STRIKES = [
  ["Missile strikes hit", "Cruise missiles struck infrastructure and military sites in"],
  ["Drone swarm targets", "Waves of attack drones hit energy facilities in"],
  ["Air raid on", "Bombers struck military bases and logistics hubs in"],
  ["Naval clash off", "Warships exchanged fire in waters near"],
  ["Sabotage cripples", "Saboteurs disabled rail lines and a power station in"],
] as const;

/** Flyg-, robot- och sjöstrider: skadar ekonomi och stabilitet utan att flytta fronten. */
function strike(w: WorldState, war: War, pw: [number, number]) {
  const side: 0 | 1 = chance(w, pw[0] / (pw[0] + pw[1])) ? 0 : 1;
  const by = sides(war)[side][0], target = sides(war)[1 - side][0];
  const t = w.countries[target];
  if (!t || !w.countries[by]) return;
  const own = provincesOwnedBy(w, target).filter((p) => !w.occupied[p]);
  if (!own.length) return;
  // Mål nära angriparen (räckvidd) och med högt värde.
  const base = PROVINCE[capitalProvince(w, by) ?? own[0]];
  const score = (p: string) => PROVINCE[p].w / (1 + distance2(PROVINCE[p], base) / 60);
  const pid = own.sort((a, b) => score(b) - score(a))[Math.floor(nextRandom(w) * Math.min(5, own.length))];
  const place = PROVINCE[pid].capital || PROVINCE[pid].name;
  const [head, body] = STRIKES[Math.floor(nextRandom(w) * STRIKES.length)];
  const sev = 0.5 + nextRandom(w);
  t.stats.gdpGrowth = clampStat("gdpGrowth", t.stats.gdpGrowth - 0.06 * sev);
  t.stats.stability = clampStat("stability", t.stats.stability - 0.4 * sev);
  t.stats.readiness = clampStat("readiness", t.stats.readiness - 0.5 * sev);
  war.exhaustion![1 - side] = Math.min(100, war.exhaustion![1 - side] + 0.3);
  war.casualties! += 0.05 + nextRandom(w) * 0.3;
  const player = [by, target].includes(w.playerId);
  addNews(w, { headline: `${head} ${place} (${t.name})`, body: `${body} ${place}. ${w.countries[by].name} claimed responsibility. Damage is described as ${sev > 1.2 ? "severe" : "significant"}.`, countries: [by, target], category: "conflict", importance: player && sev > 1.3 ? 2 : 1, consequences: ["Economic damage", "Stability down"] });
}

function frontReport(w: WorldState, war: War) {
  const [ga, gd] = war.recent!;
  if (!ga && !gd) return;
  war.recent = [0, 0];
  const a = war.attackers[0], d = war.defenders[0];
  const s = warScore(w, war);
  const who = ga > gd ? a : gd > ga ? d : null;
  addNews(w, {
    headline: who ? `${nm(w, who)} gains ground in the ${war.name}` : `Fierce fighting, little movement in the ${war.name}`,
    body: `Over the past week ${nm(w, a)} took ${ga} and ${nm(w, d)} took ${gd} province${ga + gd === 1 ? "" : "s"}. War score ${s > 0 ? "+" : ""}${s} (${s > 0 ? nm(w, a) : s < 0 ? nm(w, d) : "even"}). Estimated casualties: ${Math.round(war.casualties!)}k.`,
    countries: [a, d], category: "conflict", importance: 1,
  });
}

function monthlyWarEffects(w: WorldState, war: War) {
  const months = daysBetween(war.started, w.date) / 30;
  // Datorstyrda huvudparter väljer hållning efter styrkeförhållandet.
  const pw = [sidePower(w, war, 0), sidePower(w, war, 1)];
  for (const side of [0, 1] as const) {
    const lead = sides(war)[side][0];
    if (!lead || lead === w.playerId) continue;
    const r = pw[side] / Math.max(1, pw[1 - side]);
    war.stance![lead] = r > 1.4 && war.exhaustion![side] < 60 ? "offensive" : r < 0.75 ? "defensive" : "normal";
  }
  // Utmattade datorstyrda krig kan sluta i vapenstillestånd längs fronten.
  const involvesPlayer = [...war.attackers, ...war.defenders].includes(w.playerId);
  if (!involvesPlayer && Math.max(...war.exhaustion!) > 78 && chance(w, 0.2)) {
    const a = war.attackers[0], d = war.defenders[0];
    const r = endWar(w, war, null);
    addNews(w, { headline: `Ceasefire ends the ${war.name}`, body: `Exhausted after ${Math.round(months)} months of fighting, ${nm(w, a)} and ${nm(w, d)} agreed to a ceasefire.${r.annexed ? ` ${r.annexed} occupied province${r.annexed === 1 ? "" : "s"} remain under the control of ${r.winner === 0 ? nm(w, a) : nm(w, d)}.` : " Pre-war borders are restored."}`, countries: [a, d], category: "conflict", importance: 3, breaking: true, consequences: ["War over", r.annexed ? "Borders redrawn" : "Status quo restored"] });
    return;
  }
  for (const [i, list] of sides(war).entries()) {
    for (const [k, id] of list.entries()) {
      const c = w.countries[id];
      if (!c?.alive) continue;
      const f = k === 0 ? 1 : 0.4;
      const occ = occupationShare(w, id);
      c.stats.gdpGrowth = clampStat("gdpGrowth", c.stats.gdpGrowth - (0.25 + occ * 2) * f);
      spendRaw(w, id, 0.3 * f, "War costs (monthly)");
      c.stats.readiness = clampStat("readiness", c.stats.readiness + 1.5 * f);
      // Samling kring flaggan de första månaderna, sedan krigströtthet (starkare i demokratier).
      const rally = months < 3 ? 1.5 : -(0.5 + (war.exhaustion![i] / 40) * (c.stats.democracy > 60 ? 1.5 : 0.7));
      c.stats.approval = clampStat("approval", c.stats.approval + rally * f);
      c.stats.stability = clampStat("stability", c.stats.stability - (0.4 + occ * 3) * f);
    }
  }
}

/** Kapitulation när huvudstaden fallit och stora delar ockuperats, eller vid total utmattning. */
function checkCapitulation(w: WorldState, war: War) {
  for (const side of [0, 1] as const) {
    for (const id of [...sides(war)[side]]) {
      if (!w.wars.includes(war)) return;
      const share = occupationShare(w, id);
      const cap = capitalProvince(w, id);
      const capLost = !!cap && !!w.occupied[cap];
      const ex = war.exhaustion![side];
      const primary = sides(war)[side][0] === id;
      const nuclear = !!w.countries[id]?.nuclear;
      const collapse = nuclear ? share >= 0.9 : share >= 0.8 || (capLost && share >= 0.45) || (primary && ex >= 96 && share >= 0.15);
      // Allierade som inte förlorar mark kan dra sig ur när de är utmattade.
      if (!primary && ex >= 85 && share < 0.05 && chance(w, 0.01)) { leaveWar(w, war, id); continue; }
      if (collapse && id !== w.playerId) capitulate(w, war, id);
      else if (collapse && id === w.playerId && primary) capitulate(w, war, id);
    }
  }
}

export function leaveWar(w: WorldState, war: War, id: CountryId) {
  // Provinser ockuperade av eller från landet återlämnas.
  for (const pid in w.occupied) if (w.occupied[pid] === id || w.provinceOwner[pid] === id) delete w.occupied[pid];
  war.attackers = war.attackers.filter((x) => x !== id);
  war.defenders = war.defenders.filter((x) => x !== id);
  addNews(w, { headline: `${nm(w, id)} withdraws from the ${war.name}`, body: `Facing mounting losses and public pressure, ${nm(w, id)} signed a separate ceasefire.`, countries: [id], category: "conflict", importance: 2 });
}

/**
 * Ett land kapitulerar: ockuperade provinser annekteras av ockupanten. Om nästan inget återstår
 * upphör landet att existera. Kapitulerar en huvudpart tar kriget slut.
 */
export function capitulate(w: WorldState, war: War, id: CountryId) {
  const side = sideOf(war, id) as 0 | 1;
  const c = w.countries[id];
  const victors = sides(war)[1 - side];
  const main = victors[0];
  const lostP = Object.keys(w.occupied).filter((p) => w.provinceOwner[p] === id);
  const byOcc: Record<string, string[]> = {};
  for (const p of lostP) (byOcc[w.occupied[p]] ??= []).push(p);
  for (const [occ, ps] of Object.entries(byOcc)) transferProvinces(w, ps, occ);
  const remaining = provincesOwnedBy(w, id);
  const primary = sides(war)[side][0] === id;
  const conquered = id !== w.playerId && daysBetween(war.started, w.date) > 240 && remaining.reduce((s, p) => s + PROVINCE[p].w, 0) < 6 && remaining.length <= 3;
  if (conquered) {
    transferProvinces(w, remaining, main);
    eliminateCountry(w, id, main);
  } else if (c) {
    c.stats.stability = clampStat("stability", c.stats.stability - 15);
    c.stats.approval = clampStat("approval", c.stats.approval - 15);
    c.credibility = Math.max(0, c.credibility - 10);
  }
  const names = Object.keys(byOcc).map((o) => nm(w, o));
  addNews(w, {
    headline: conquered ? `${c?.name ?? id} ceases to exist after defeat by ${nm(w, main)}` : `${c?.name ?? id} capitulates to ${nm(w, main)}`,
    body: conquered
      ? `The remaining forces of ${c?.name ?? id} have surrendered. Its territory has been annexed by ${names.join(" and ") || nm(w, main)}. Most governments refuse to recognize the conquest.`
      : `${c?.name ?? id} has signed an instrument of surrender. ${lostP.length} occupied province${lostP.length === 1 ? "" : "s"} ${lostP.length === 1 ? "is" : "are"} annexed by ${names.join(" and ") || nm(w, main)}.`,
    countries: [id, ...victors].filter((x) => w.countries[x]), category: "conflict", importance: 3, breaking: true,
    consequences: [conquered ? "A state has disappeared" : "Borders redrawn", "Global condemnation of annexation"],
  });
  // Omvärlden: annektering bryter mot folkrätten.
  for (const o of Object.keys(byOcc)) for (const x of w.relationIds) if (x !== o && w.countries[x]?.stats.democracy > 60) adjustBaseline(w, x, o, -4);
  if (primary) endWar(w, war, 1 - side as 0 | 1);
  else {
    war.attackers = war.attackers.filter((x) => x !== id);
    war.defenders = war.defenders.filter((x) => x !== id);
  }
}

/**
 * Avslutar ett krig. Vinnarsidan (eller sidan med bäst krigsläge) behåller ockuperade provinser
 * som annekteras; förlorarsidans ockupationer återlämnas. Utan vinnare: vapenstillestånd längs fronten.
 */
export function endWar(w: WorldState, war: War, winner: 0 | 1 | null) {
  const s = warScore(w, war);
  const win = winner ?? (Math.abs(s) >= 8 ? (s > 0 ? 0 : 1) : null);
  const winners = win === null ? [] : sides(war)[win];
  const annex: Record<string, string[]> = {};
  for (const pid of Object.keys(w.occupied)) {
    const occ = w.occupied[pid], owner = w.provinceOwner[pid];
    const inWar = [...war.attackers, ...war.defenders];
    if (!inWar.includes(occ) || !owner || !inWar.includes(owner)) continue;
    if (winners.includes(occ)) (annex[occ] ??= []).push(pid);
    else delete w.occupied[pid];
  }
  for (const [occ, ps] of Object.entries(annex)) transferProvinces(w, ps, occ);
  w.wars = w.wars.filter((x) => x !== war);
  const a = war.attackers[0], d = war.defenders[0];
  w.truces ??= {};
  for (const x of war.attackers) for (const y of war.defenders) w.truces[truceKey(x, y)] = addDays(w.date, 1095);
  if (a && d && w.countries[a]?.alive && w.countries[d]?.alive) adjustMutual(w, a, d, 10);
  const n = Object.values(annex).reduce((t, x) => t + x.length, 0);
  return { annexed: n, winner: win };
}

/** Landet upphör att existera (erövrat). Avtal, krig och sanktioner rensas. */
export function eliminateCountry(w: WorldState, id: CountryId, successor: CountryId) {
  const c = w.countries[id];
  if (!c?.alive) return;
  transferProvinces(w, provincesOwnedBy(w, id), successor);
  for (const pid in w.occupied) if (w.occupied[pid] === id) delete w.occupied[pid];
  for (const t of w.treaties) { t.members = t.members.filter((m) => m !== id); if (t.members.length < 2 || (t.hub && !t.members.includes(t.hub))) t.active = false; }
  for (const war of w.wars) { war.attackers = war.attackers.filter((m) => m !== id); war.defenders = war.defenders.filter((m) => m !== id); }
  w.wars = w.wars.filter((x) => x.attackers.length && x.defenders.length);
  w.sanctions = w.sanctions.filter((s) => !s.split(">").includes(id));
  for (const n of w.negotiations) if ((n.status === "open" || n.status === "countered") && (n.parties.includes(id) || n.proposer === id)) n.status = "withdrawn";
  c.alive = false;
  c.notes.push(`Conquered by ${nm(w, successor)} (${w.date})`);
  removeFromMatrix(w, id);
}

export const truceKey = (a: CountryId, b: CountryId) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** Sant om paret nyligen slutit fred (inga nya krig mellan dem på tre år). */
export const inTruce = (w: WorldState, a: CountryId, b: CountryId) => (w.truces?.[truceKey(a, b)] ?? "") > w.date;
