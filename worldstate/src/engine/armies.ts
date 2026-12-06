/**
 * Arméer: står vid städer, förflyttas längs provinsgrannar (eller sjövägen), strider om provinser
 * och påverkar krigets fronter. Datorstyrda arméer (och spelarens med "generalstab") flyttas mot fronten.
 */
import { coalitionSight, partnersOf, playerWarAny, steerOperation } from "./coalition";
import cities from "@/data/generated/cities.json";
import { addNews, applyAll, type ApplyResult } from "./actions";
import { addDays, dayOfMonth } from "./date";
import { capitalProvince, controllerOf, PROVINCE, provincesOwnedBy } from "./provinces";
import { isAtWar } from "./relations";
import { chance, nextRandom } from "./rng";
import { newId } from "./scenario";
import { militaryStrength } from "./stats";
import { sideOf } from "./war";
import { defenseStrength, fieldStrength, fightDay, seedHidden, supplyOf, tacticOf } from "./combat";
import { addArsenal, arsenalOf, doctrine, equipOf } from "./forces";
import type { Army, CountryId, War, WorldState } from "./types";

// ---------- Städer ----------
export interface City { name: string; pid: string; x: number; y: number; pop: number }
export const CITIES: City[] = (cities as [string, string, number, number, number][]).map(([name, pid, x, y, pop]) => ({ name, pid, x, y, pop }));
const BY_PROVINCE: Record<string, City[]> = {};
for (const c of CITIES) (BY_PROVINCE[c.pid] ??= []).push(c);
/** Största staden i provinsen (om någon finns i datan). */
export const cityOf = (pid: string): City | undefined => BY_PROVINCE[pid]?.[0];
/** Kartpunkt för en provins: största staden, annars provinsens mittpunkt. */
export function provincePoint(pid: string): { x: number; y: number } {
  const c = cityOf(pid);
  return c ? { x: c.x, y: c.y } : { x: PROVINCE[pid].x, y: PROVINCE[pid].y };
}
export const placeName = (pid: string) => (cityOf(pid)?.name ?? PROVINCE[pid]?.name ?? pid).replace(/\s+/g, " ");

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;

// ---------- Styrka ----------

/** Önskad total truppstyrka (tusental) utifrån befolkning, beredskap och militär styrka. */
export function troopTarget(w: WorldState, id: CountryId): number {
  const c = w.countries[id];
  if (!c?.alive) return 0;
  const ms = militaryStrength(c.stats, false);
  // Mobilisering i krig; den angripna sidan mobiliserar hårdast (nationellt försvar).
  const defending = w.wars.some((x) => x.defenders.includes(id));
  const mobilized = isAtWar(w, id) ? (defending ? 3.2 : 2) : 1;
  return Math.max(2, c.stats.population * (1.6 + c.stats.readiness / 30) * (0.35 + ms / 110) * mobilized);
}

/** Stridsvärde (soldater × dolda och synliga faktorer), se combat.ts. */
export function armyPower(w: WorldState, a: Army): number {
  return fieldStrength(w, a);
}

export function armiesByProvince(w: WorldState): Record<string, Army[]> {
  const m: Record<string, Army[]> = {};
  for (const a of w.armies ?? []) (m[a.location] ??= []).push(a);
  return m;
}

// ---------- Vänner och fiender ----------

export function enemies(w: WorldState, a: CountryId, b: CountryId): War | undefined {
  if (a === b) return undefined;
  return w.wars.find((x) => { const sa = sideOf(x, a), sb = sideOf(x, b); return sa >= 0 && sb >= 0 && sa !== sb; });
}
export function friendly(w: WorldState, a: CountryId, b: CountryId | null): boolean {
  if (!b) return false;
  if (a === b) return true;
  if (w.wars.some((x) => { const sa = sideOf(x, a); return sa >= 0 && sa === sideOf(x, b); })) return true;
  return w.treaties.some((t) => t.active && t.obligations.includes("mutual_defense") && t.members.includes(a) && t.members.includes(b));
}

/** Kortaste väg längs land genom vänligt territorium; målet får vara fientligt (anfall). Sjöväg som reserv. */
export function findPath(w: WorldState, owner: CountryId, from: string, to: string, maxSteps = 400): string[] | null {
  if (from === to) return [];
  const destCtrl = controllerOf(w, to);
  const destOk = friendly(w, owner, destCtrl) || (destCtrl && enemies(w, owner, destCtrl));
  if (!destOk) return null;
  const prev: Record<string, string> = { [from]: "" };
  const q = [from];
  let steps = 0;
  while (q.length && steps++ < 4000) {
    const cur = q.shift()!;
    for (const n of PROVINCE[cur].n) {
      if (n in prev) continue;
      if (n !== to && !friendly(w, owner, controllerOf(w, n))) continue;
      prev[n] = cur;
      if (n === to) {
        const path = [n];
        for (let p = cur; p !== from; p = prev[p]) path.unshift(p);
        return path.length <= maxSteps ? path : null;
      }
      q.push(n);
    }
  }
  // Genom fiendehållen mark (t.ex. för att befria ockuperade provinser): varje steg blir ett slag.
  const through = hostilePath(w, owner, from, to, Math.min(maxSteps, 60));
  if (through) return through;
  // Sjöväg: till närmaste egna kustprovins och därifrån över havet.
  if (!PROVINCE[to].coastal) return null;
  const coast = Object.keys(prev).filter((p) => PROVINCE[p].coastal);
  if (!coast.length) return null;
  const dist = (p: string) => (PROVINCE[p].x - PROVINCE[to].x) ** 2 + (PROVINCE[p].y - PROVINCE[to].y) ** 2;
  const port = coast.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  const path: string[] = [];
  for (let p = port; p !== from; p = prev[p]) path.unshift(p);
  return [...path, `~${to}`];
}

function hostilePath(w: WorldState, owner: CountryId, from: string, to: string, maxSteps: number): string[] | null {
  const prev: Record<string, string> = { [from]: "" };
  const q = [from];
  while (q.length) {
    const cur = q.shift()!;
    for (const n of PROVINCE[cur].n) {
      if (n in prev) continue;
      const c = controllerOf(w, n);
      if (!friendly(w, owner, c) && !(c && enemies(w, owner, c))) continue;
      prev[n] = cur;
      if (n === to) {
        const path = [n];
        for (let p = cur; p !== from; p = prev[p]) path.unshift(p);
        return path.length <= maxSteps ? path : null;
      }
      q.push(n);
    }
  }
  return null;
}

// ---------- Skapande ----------

export function nextArmyName(w: WorldState, owner: CountryId): string {
  let n = 0;
  for (const a of w.armies ?? []) if (a.owner === owner) { const m = a.name.match(/^Army (\d+)$/); if (m) n = Math.max(n, +m[1]); }
  return `Army ${n + 1}`;
}

/** Provinser rankade som garnisonsorter: huvudstaden först, sedan största städerna, sedan provinsvärde. */
function garrisonSites(w: WorldState, id: CountryId): string[] {
  const own = provincesOwnedBy(w, id).filter((p) => !w.occupied[p]);
  const cap = capitalProvince(w, id);
  const score = (p: string) => (p === cap ? 1e9 : 0) + (cityOf(p)?.pop ?? 0) * 10 + PROVINCE[p].w;
  return own.sort((a, b) => score(b) - score(a));
}

export function createArmy(w: WorldState, owner: CountryId, size: number, location: string, name?: string): Army {
  const a: Army = { id: newId(w, "army"), owner, name: name ?? nextArmyName(w, owner), size: Math.max(1, Math.round(size * 10) / 10),
    morale: 70, experience: 10, location, stance: "defend", auto: true, dug: 0, created: w.date, record: [0, 0] };
  seedHidden(w, a);
  (w.armies ??= []).push(a);
  return a;
}

/** Startarméer för alla länder (deterministiskt – ingen slump). */
export function initArmies(w: WorldState) {
  w.armies = [];
  for (const c of Object.values(w.countries)) {
    if (!c.alive) continue;
    const ms = militaryStrength(c.stats, false);
    const sites = garrisonSites(w, c.id);
    if (!sites.length) continue;
    const n = Math.max(1, Math.min(sites.length, Math.round(1 + ms / 16), 7));
    const total = troopTarget(w, c.id);
    for (let i = 0; i < n; i++) {
      const share = n === 1 ? 1 : i === 0 ? 0.3 : 0.7 / (n - 1);
      createArmy(w, c.id, total * share, sites[i]);
    }
    if (c.id === w.playerId) for (const a of w.armies) if (a.owner === c.id) a.auto = false;
  }
}

// ---------- Order ----------

export function orderMove(w: WorldState, armyId: string, to: string): ApplyResult {
  const a = w.armies.find((x) => x.id === armyId);
  if (!a) return { ok: false, error: "Unknown army" };
  if (!PROVINCE[to]) return { ok: false, error: "Unknown destination" };
  const path = findPath(w, a.owner, a.location, to);
  if (path === null) {
    const ctrl = controllerOf(w, to);
    return { ok: false, error: ctrl && !friendly(w, a.owner, ctrl) && !enemies(w, a.owner, ctrl) ? `${a.name} cannot enter ${nm(w, ctrl)} – we are not at war with them` : `No route for ${a.name} to ${placeName(to)}` };
  }
  const zone = path.find((p) => (w.dmz?.[p] ?? "") > w.date);
  if (zone) return { ok: false, error: `${placeName(zone)} is a demilitarized zone under the peace treaty` };
  a.path = path; a.progress = 0; a.target = to;
  if (a.owner === w.playerId) a.auto = false;
  const days = path.reduce((s, p) => s + (p.startsWith("~") ? 8 : 2), 0);
  const hostile = enemies(w, a.owner, controllerOf(w, to) ?? "");
  return { ok: true, effect: `${a.name} ${hostile ? "advances on" : "moves to"} ${placeName(to)} (${path.length} step${path.length === 1 ? "" : "s"}, about ${days} days${path.some((p) => p.startsWith("~")) ? ", partly by sea" : ""})` };
}

// ---------- Daglig runda ----------

function retreat(w: WorldState, a: Army): boolean {
  const seen = new Set([a.location]);
  let frontier = [a.location];
  for (let d = 0; d < 8 && frontier.length; d++) {
    const next: string[] = [];
    for (const p of frontier) for (const n of PROVINCE[p].n) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (friendly(w, a.owner, controllerOf(w, n))) { a.location = n; a.path = []; a.morale = Math.max(5, a.morale - 15); a.size *= 0.9; a.dug = 0; return true; }
      next.push(n);
    }
    frontier = next;
  }
  return false;
}

export function processArmies(w: WorldState) {
  if (!w.armies) return;
  w.armies = w.armies.filter((a) => w.countries[a.owner]?.alive && a.size >= 0.3);
  const attacks: Record<string, { pid: string; war: War; list: Army[] }> = {};
  for (const a of [...w.armies]) {
    // Ockuperad position → reträtt eller förintelse.
    if (!friendly(w, a.owner, controllerOf(w, a.location))) {
      if (!retreat(w, a)) {
        w.armies = w.armies.filter((x) => x !== a);
        if (a.owner === w.playerId || controllerOf(w, a.location) === w.playerId)
          addNews(w, { headline: `${nm(w, a.owner)}'s ${a.name} destroyed`, body: `Encircled and cut off, ${a.name} has surrendered near ${placeName(a.location)}.`, countries: [a.owner], category: "conflict", importance: 3 });
        continue;
      }
    }
    const next = a.path?.[0];
    if (!next) {
      a.battle = undefined;
      rest(w, a);
      continue;
    }
    const naval = next.startsWith("~");
    const pid = naval ? next.slice(1) : next;
    const ctrl = controllerOf(w, pid);
    if (friendly(w, a.owner, ctrl)) {
      a.battle = undefined;
      a.progress = (a.progress ?? 0) + tacticOf(a).speed;
      a.fatigue = Math.min(100, (a.fatigue ?? 0) + 0.8 * tacticOf(a).fatigue);
      if (a.progress >= (naval ? 8 : 2)) { a.location = pid; a.path!.shift(); a.progress = 0; a.dug = 0; if (!a.path!.length) a.target = undefined; }
      continue;
    }
    const war = ctrl ? enemies(w, a.owner, ctrl) : undefined;
    if (!war) { a.path = []; a.target = undefined; a.battle = undefined; continue; }
    if (naval) a.morale = Math.max(0, a.morale - 0.5);
    if ((a.progress ?? 0) < 0) { a.progress! += 1; continue; } // vila efter erövring
    const key = `${pid}|${war.id}|${sideOf(war, a.owner)}`;
    (attacks[key] ??= { pid, war, list: [] }).list.push(a);
  }
  for (const k in attacks) {
    const g = attacks[k];
    const live = g.list.filter((a) => w.armies.includes(a));
    if (live.length && w.wars.includes(g.war)) fightDay(w, g.pid, live, g.war, (a) => retreat(w, a));
  }
  if (w.garrisons) for (const pid in w.garrisons) if (!w.armies.some((a) => a.battle?.pid === pid)) delete w.garrisons[pid];
  if (dayOfMonth(w.date) === 1) monthlyArmies(w);
  if (dayOfMonth(w.date) % 7 === 3) generalStaff(w);
}

/** Vila: förskansning, återhämtad moral (lägre tak i långa krig) och minskad trötthet. */
function rest(w: WorldState, a: Army) {
  a.dug = Math.min(60, (a.dug ?? 0) + tacticOf(a).dig);
  if (a.momentum !== undefined && a.momentum !== 50) a.momentum += a.momentum > 50 ? -Math.min(0.3, a.momentum - 50) : Math.min(0.3, 50 - a.momentum);
  a.fatigue = Math.max(0, (a.fatigue ?? 0) - 3);
  const war = w.wars.find((x) => sideOf(x, a.owner) >= 0);
  const ex = war ? (war.exhaustion?.[sideOf(war, a.owner) as 0 | 1] ?? 0) : 0;
  const cap = war ? Math.max(45, 82 - ex * 0.35) : 85;
  if (a.morale < cap) a.morale = Math.min(cap, a.morale + 0.35 * (supplyOf(w, a) / 100));
  a.aid = a.aid ? (a.aid > 0 ? Math.max(0, a.aid - 0.05) : Math.min(0, a.aid + 0.04)) : a.aid;
}

/** Förstärkningar mot målstyrkan; länder utan armé får en ny vid huvudstaden. */
function monthlyArmies(w: WorldState) {
  const by: Record<string, Army[]> = {};
  for (const a of w.armies) (by[a.owner] ??= []).push(a);
  for (const c of Object.values(w.countries)) {
    if (!c.alive) continue;
    const list = by[c.id] ?? [];
    const target = troopTarget(w, c.id);
    const cur = list.reduce((s, a) => s + a.size, 0);
    // Spelaren sköter sina arméer själv: inga gratis nya arméer och ingen tillväxt i fredstid. I krig fylls
    // förlusterna på med inkallade (kostar lön) så länge armén har utrustning att ge dem.
    const player = c.id === w.playerId;
    if (!list.length) { if (player) continue; const site = garrisonSites(w, c.id)[0]; if (site) createArmy(w, c.id, target * 0.5, site); continue; }
    if (player && !isAtWar(w, c.id)) continue;
    if (cur < target) {
      const add = (target - cur) * (isAtWar(w, c.id) ? (player ? 0.05 : 0.12) : 0.06);
      for (const a of list) {
        const extra = (add * a.size) / Math.max(1, cur);
        if (player) {
          // De inkallade får utrustning ur vapenlagret så långt det räcker; annars sjunker arméns utrustningsgrad.
          const e = equipOf(w, a), take = Math.min(arsenalOf(w, c.id), (extra * e) / 100);
          if (take > 0) addArsenal(w, c.id, -take);
          a.equip = Math.min(100, (e * a.size + take * 100) / (a.size + extra));
        }
        a.size += extra;
      }
      if (player) applyAll(w, [{ type: "spend", country: c.id, pct: ((add * doctrine(w, c.id).wage) / Math.max(1, c.stats.gdp)) * 100, label: "Wartime call-ups" }]);
    } else if (!player && cur > target * 1.3) for (const a of list) a.size *= 0.98;
  }
}

/** Frontprovinser för ett land i ett krig: egna/allierade provinser som gränsar till fiendekontroll. */
export function frontProvinces(w: WorldState, owner: CountryId, war: War): string[] {
  const side = sideOf(war, owner);
  const foes = new Set(side === 0 ? war.defenders : war.attackers);
  const out: string[] = [];
  for (const pid in w.provinceOwner) {
    if (!friendly(w, owner, controllerOf(w, pid))) continue;
    if (PROVINCE[pid].n.some((n) => { const c = controllerOf(w, n); return c && foes.has(c); })) out.push(pid);
  }
  return out;
}

/** Generalstaben: automatiska arméer flyttas till fronten och anfaller när läget är gynnsamt. */
function generalStaff(w: WorldState) {
  const fronts: Record<string, string[]> = {};
  for (const a of w.armies) {
    if (a.op && steerOperation(w, a)) continue;
    if (!a.auto || a.path?.length) continue;
    const war = w.wars.find((x) => sideOf(x, a.owner) >= 0);
    if (!war) {
      // Fred: tillbaka hem om armén står utomlands.
      if (w.provinceOwner[a.location] !== a.owner) {
        const home = garrisonSites(w, a.owner)[0];
        if (home) { const p = findPath(w, a.owner, a.location, home); if (p) a.path = p; }
      }
      continue;
    }
    const mine = w.armies.filter((x) => x.owner === a.owner);
    const cap = capitalProvince(w, a.owner);
    const front = (fronts[a.owner + war.id] ??= frontProvinces(w, a.owner, war));
    if (!front.length) continue;
    // Den första armén stannar som huvudstadsgarnison om huvudstaden inte själv är front.
    if (mine.length > 1 && mine[0] === a && a.location === cap && !front.includes(cap)) continue;
    const offensive = a.owner === w.playerId ? a.stance === "attack" : (war.stance?.[a.owner] ?? "normal") !== "defensive";
    if (front.includes(a.location)) {
      if (!offensive) { a.stance = a.owner === w.playerId ? a.stance : "defend"; continue; }
      const targets = PROVINCE[a.location].n.filter((n) => { const ctrl = controllerOf(w, n); return ctrl && enemies(w, a.owner, ctrl); });
      if (!targets.length) continue;
      // Befria egen mark först, annars svagaste fiendeprovinsen.
      const best = targets.map((t) => ({ t, d: defenseStrength(w, t, a.owner) * (w.provinceOwner[t] === a.owner ? 0.6 : 1) }))
        .sort((x, y) => x.d - y.d)[0];
      if (armyPower(w, a) > best.d * (a.owner === w.playerId ? 1 : 1.4) && a.morale > 45 && (a.fatigue ?? 0) < 60) { a.path = [best.t]; a.progress = 0; if (a.owner !== w.playerId) a.stance = "attack"; }
      continue;
    }
    // Till närmaste frontprovins (BFS på vänligt område), sprid ut arméerna.
    const taken = new Set(w.armies.filter((x) => x.owner === a.owner && x !== a).map((x) => x.path?.at(-1) ?? x.location));
    const free = front.filter((f) => !taken.has(f));
    const goal = nearest(w, a, free.length ? free : front);
    if (goal) { const p = findPath(w, a.owner, a.location, goal, 60); if (p) a.path = p; }
  }
}

function nearest(w: WorldState, a: Army, list: string[]): string | null {
  const here = PROVINCE[a.location];
  let best: string | null = null, bd = Infinity;
  for (const p of list) { const d = (PROVINCE[p].x - here.x) ** 2 + (PROVINCE[p].y - here.y) ** 2; if (d < bd) { bd = d; best = p; } }
  return best;
}

// ---------- Hjälp för rådgivaren ----------

/** Hitta armé utifrån text: "army 1", "army1", "1st army", "first army" eller eget namn. */
export function findArmy(w: WorldState, owner: CountryId, text: string): Army | undefined {
  const mine = w.armies.filter((a) => a.owner === owner);
  const low = text.toLowerCase();
  const named = mine.filter((a) => low.includes(a.name.toLowerCase())).sort((x, y) => y.name.length - x.name.length)[0];
  if (named) return named;
  const ORD: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
  const m = low.match(/\b(?:army|armé|armen)\s*(?:no\.?|nr\.?|#)?\s*(\d+)\b/) ?? low.match(/\b(\d+)(?:st|nd|rd|th|:e|:a)?\s+(?:army|armé)\b/);
  const o = low.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+army\b/);
  const n = m ? +m[1] : o ? ORD[o[1]] : null;
  return n ? mine.find((a) => a.name === `Army ${n}`) : undefined;
}

/** Närmaste egna provins som gränsar till ett land (för "move closer to the Russian border"). */
export function borderProvince(w: WorldState, a: Army, toward: CountryId): string | null {
  const list: string[] = [];
  for (const pid in w.provinceOwner) {
    if (!friendly(w, a.owner, controllerOf(w, pid))) continue;
    if (PROVINCE[pid].n.some((n) => controllerOf(w, n) === toward)) list.push(pid);
  }
  return nearest(w, a, list);
}

export function armyDays(a: Army): number {
  return (a.path ?? []).reduce((s, p) => s + (p.startsWith("~") ? 8 : 2), 0) - (a.progress ?? 0);
}

export const isIntel = (w: WorldState, from: CountryId, to: CountryId) => (w.intel?.[`${from}>${to}`] ?? "") >= w.date;
export const intelUntil = (w: WorldState, days: number) => addDays(w.date, days);

/** Arméer som visas på kartan: egna, främmande trupper på vår mark och länder vi har insyn i (delad underrättelse eller spioner). */
export function visibleArmies(w: WorldState, keep?: string | null): Army[] {
  const p = w.playerId;
  const war = playerWarAny(w);
  const partners = new Set(war ? partnersOf(w, war) : []);
  const sight = coalitionSight(w);
  return (w.armies ?? []).filter((a) => a.owner === p || w.provinceOwner[a.location] === p || isIntel(w, p, a.owner) || a.id === keep || partners.has(a.owner) || sight.has(a.location));
}
