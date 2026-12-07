// Rule-based strategic and tactical AI. It obeys the same rules and fog of war as the player.

import { breached } from "./walls";
import { RECIPES, type EquipId, type ProdItem } from "../data/goods";
import { KINGDOMS } from "../data/kingdoms";
import { TECHS } from "../data/tech";
import { GUNS, WEAPONS, isCavalry, isRanged, type Kit } from "../data/units";
import { Rng } from "../core/rng";
import type { World } from "../world/world";
import { hostile, pathTo, proficiency } from "./battle";
import { allied } from "./control";
import { declareWar, evaluate, propose, strength, warBetween, warScore, canDeclareWar, hasTreaty, monthlyIncome } from "./diplomacy";
import { anyWar, atWar, foodNeedPerDay, ownedSettlements, setPolicy, soldiersOf, avgHappiness } from "./economy";
import { checkFormation, createFormation, equipmentNeeds, recruit, type FormationRequest } from "./military";
import { addOrder, expandWorkshops, sellGoods, buyGoods, workshopCost } from "./production";
import type { Formation, GameState, Kingdom, Settlement } from "./types";
import { canSee } from "./vision";
import { describeTerms, victorTerms } from "./war";

/**
 * Raiding tradition, 0..1: borderland, steppe, Slavic and Nordic realms live by the raid;
 * settled, rich crowns send armies instead.
 */
const RAIDERS: Record<string, number> = {
  scotland: 0.7, ireland: 0.8, denmark: 0.6, sweden: 0.7, novgorod: 0.8, muscovy: 0.8, lithuania: 0.8,
  poland: 0.5, pomerania: 0.5, teutonic: 0.3, crimea: 1, horde: 1, serbia: 0.6, bosnia: 0.6, albania: 0.7,
  wallachia: 0.8, moldavia: 0.8, aqqoyunlu: 0.8, karaman: 0.6, morocco: 0.5, tlemcen: 0.6, hafsid: 0.5, granada: 0.5,
};
const wealthOf = (id: string): number => KINGDOMS.find((d) => d.id === id)?.wealth ?? 0.8;

/**
 * How much a realm makes war by raiding rather than with its main army, 0.05..1.
 * Rich realms with no raiding tradition rarely send raiders; poor raiding peoples often do.
 */
export function raidiness(k: Kingdom): number {
  const culture = RAIDERS[k.id] ?? 0.15;
  return Math.max(0.05, Math.min(1, culture * 1.2 - (wealthOf(k.id) - 0.6) * 0.5));
}

/** Size of the standing army a realm aims for, relative: rich realms field big armies, raiding peoples small ones. */
export function armyScale(k: Kingdom): number {
  return (0.75 + 0.35 * wealthOf(k.id)) * (1 - 0.3 * raidiness(k));
}

const PERS = {
  aggressive: { army: 1.4, tax: 14, war: 0.14 },
  expansionist: { army: 1.25, tax: 13, war: 0.1 },
  defensive: { army: 1.0, tax: 11, war: 0.015 },
  cautious: { army: 0.85, tax: 11, war: 0.01 },
  diplomatic: { army: 0.85, tax: 11, war: 0.015 },
  mercantile: { army: 0.75, tax: 10, war: 0.03 },
};

interface Template { name: string; kit: Kit; share: number; ammo: number }
function templates(k: Kingdom): Template[] {
  const bowman = k.id === "england" || k.personality === "aggressive";
  const t: Template[] = [
    { name: "Spearmen", kit: { weapon: "spear", shield: true, armour: "light", helmet: true, mounted: false, lance: false }, share: 0.38, ammo: 0 },
    { name: bowman ? "Archers" : "Crossbowmen", kit: { weapon: bowman ? "bow" : "crossbow", shield: false, armour: "light", helmet: false, mounted: false, lance: false }, share: 0.25, ammo: 2 },
    { name: "Men-at-arms", kit: { weapon: "sword", shield: true, armour: "light", helmet: true, mounted: false, lance: false }, share: 0.17, ammo: 0 },
    { name: "Light Horse", kit: { weapon: "sword", shield: false, armour: "light", helmet: true, mounted: true, lance: true }, share: 0.12, ammo: 0 },
    { name: "Lances", kit: { weapon: "sword", shield: true, armour: "heavy", helmet: true, mounted: true, lance: true }, share: 0.08, ammo: 0 },
  ];
  if (["swiss", "milan"].includes(k.id)) t[0] = { ...t[0], name: "Pikemen", kit: { ...t[0].kit, weapon: "pike", shield: false } };
  if (["horde", "crimea", "ottoman", "karaman", "aqqoyunlu"].includes(k.id)) t[3] = { ...t[3], name: "Horse Archers", kit: { weapon: "bow", shield: false, armour: "light", helmet: true, mounted: true, lance: false }, share: 0.25, ammo: 2 };
  return t;
}

export function aiThink(st: GameState, world: World, k: Kingdom): void {
  if (!k.alive || k.player) return;
  const rng = new Rng(st.rng ^ k.capital * 7919);
  economy(st, k, rng);
  army(st, world, k, rng);
  diplomacy(st, world, k, rng);
  operations(st, world, k);
  st.rng = (st.rng + 1) | 0;
}

function economy(st: GameState, k: Kingdom, rng: Rng): void {
  const p = PERS[k.personality];
  const inc = monthlyIncome(k);
  const exp = Object.values(k.ledgerLast.expense).reduce((a, b) => a + b, 0);
  const happy = avgHappiness(st, k.id);
  let tax = p.tax + (k.gold < inc * 0.5 ? 3 : 0) + (anyWar(st, k.id) ? 2 : 0) - (happy < 40 ? 4 : 0);
  tax = Math.max(6, Math.min(22, tax));
  if (Math.abs(tax - k.policy.tax) >= 2 && !k.pending.some((q) => q.key === "tax")) setPolicy(st, k, "tax", tax);
  const war = anyWar(st, k.id);
  const wantMode = war && k.manpower < 500 && happy > 45 ? "mandatory" : !war && k.policy.recruitMode !== "voluntary" ? "voluntary" : k.policy.recruitMode;
  if (wantMode !== k.policy.recruitMode && !k.pending.some((q) => q.key === "recruitMode")) {
    setPolicy(st, k, "recruitMode", wantMode);
    setPolicy(st, k, "serviceRate", wantMode === "mandatory" ? 6 : 3);
  }
  k.policy.publicSpending = happy < 45 ? Math.min(inc * 0.08, 2000) : 0;
  k.researchBudget = Math.max(0, Math.round(inc * 0.05));
  if (!k.research) {
    const opts = TECHS.filter((t) => !k.tech.includes(t.id) && t.req.every((r) => k.tech.includes(r)));
    if (opts.length) {
      const pref: string[] = k.personality === "mercantile" ? ["state", "economy", "naval"] : k.personality === "aggressive" || k.personality === "expansionist" ? ["infantry", "gunpowder", "cavalry", "logistics"] : ["siege", "economy", "ranged", "infantry"];
      opts.sort((a, b) => (pref.includes(b.branch) ? 1 : 0) - (pref.includes(a.branch) ? 1 : 0) || a.cost - b.cost);
      k.research = opts[0].id;
    }
  }
  // food security and trade
  const need = foodNeedPerDay(st, k);
  if (k.stock.food > need * 500) sellGoods(st, k, "food", Math.floor(k.stock.food - need * 400));
  if (k.stock.food < need * 40 && k.gold > need * 60 * 5) buyGoods(st, k, "food", Math.floor(need * 30));
  if (k.stock.iron < 80 && k.gold > 2500) buyGoods(st, k, "iron", 100);
  if (k.stock.leather < 40 && k.gold > 2000) buyGoods(st, k, "leather", 60);
  if (k.stock.cloth < 40 && k.gold > 2000) buyGoods(st, k, "cloth", 60);
  if (k.gold > workshopCost(k).gold * 6 && k.workshops < 4 + ownedSettlements(st, k.id).length * 2 && exp < inc) expandWorkshops(k);
  if (k.debt > 0 && k.gold < 100 && rng.chance(0.3)) {
    // emergency: sell surplus equipment
    for (const e of ["spear", "bow", "shield"] as EquipId[]) if (k.equip[e] > 400) sellGoods(st, k, e, k.equip[e] - 300);
  }
}

function army(st: GameState, world: World, k: Kingdom, rng: Rng): void {
  void world;
  const p = PERS[k.personality];
  const mine = ownedSettlements(st, k.id);
  const adults = mine.reduce((a, s) => a + s.adults, 0);
  const war = anyWar(st, k.id);
  const inc = Math.max(500, monthlyIncome(k));
  const affordable = (inc * 0.45) / (1 * k.policy.wage + 0.25);
  const target = Math.min(adults * 0.004 * p.army * armyScale(k) * (war ? 1.5 : 1) * (st.difficulty === "hard" ? 1.15 : st.difficulty === "easy" ? 0.85 : 1), affordable);
  const have = soldiersOf(st, k.id) + k.recruits + k.mustering.reduce((a, m) => a + m.n, 0);
  if (have < target && k.manpower > 50) recruit(st, k, Math.min(k.manpower, target - have, Math.max(0, (k.gold - 200) / 0.5), 3000));
  // equipment
  const tpls = templates(k);
  const deficit = Math.max(0, target - soldiersOf(st, k.id));
  if (k.production.length < 5 && deficit > 100) {
    for (const t of tpls) {
      const n = Math.ceil((deficit * t.share) / 50) * 50;
      const needs = equipmentNeeds({ men: n, kit: t.kit, guns: 0, gunType: null, wagons: 0, ammoLoads: t.ammo });
      for (const [item, qty] of Object.entries(needs)) {
        if (item === "horses" || item === "stone") continue;
        const short = qty - k.equip[item as EquipId] - queued(k, item as ProdItem);
        if (short > 20 && RECIPES[item as ProdItem] && !k.production.some((o) => o.item === item)) addOrder(st, k, item as ProdItem, Math.min(short, 800));
      }
    }
    if (k.stock.charcoal < 60 && !k.production.some((o) => o.item === "charcoal")) addOrder(st, k, "charcoal", 120);
  }
  if (war && k.personality !== "mercantile" && k.equip.cannon < 2 && k.gold > 4000 && !k.production.some((o) => o.item === "cannon") && k.tech.includes("bombards") && rng.chance(0.15)) addOrder(st, k, "cannon", 2);
  if (k.equip.cannon > 0 && k.equip.cannonShot < 12 && !k.production.some((o) => o.item === "cannonShot")) addOrder(st, k, "cannonShot", 24);
  if (k.stock.gunpowder < 20 && !k.production.some((o) => o.item === "gunpowder") && k.stock.saltpetre > 10) addOrder(st, k, "gunpowder", 20);
  // raise formations
  const cap = st.settlements[k.capital];
  if (!cap || cap.controller !== k.id) return;
  for (const t of tpls) {
    if (k.recruits < 200) break;
    const want = Math.min(k.recruits, rng.int(300, 900));
    const req: FormationRequest = { name: `${t.name} of ${cap.name}`, men: Math.floor(want / 50) * 50, kit: t.kit, guns: 0, gunType: null, wagons: 0, ammoLoads: t.ammo, base: cap.id, commander: null };
    if (checkFormation(st, k, req).length === 0) {
      const f = createFormation(st, k, req);
      if (!Array.isArray(f)) {
        const c = st.commanders.find((c) => c.owner === k.id && c.status === "active" && c.formation == null);
        if (c) { c.formation = f.id; f.commander = c.id; }
      }
    }
  }
  if (k.equip.cannon > 0 && k.recruits >= k.equip.cannon * 8) {
    const n = k.equip.cannon;
    const req: FormationRequest = { name: `Great Guns of ${cap.name}`, men: n * 8, kit: { weapon: "none", shield: false, armour: "none", helmet: false, mounted: false, lance: false }, guns: n, gunType: "cannon", wagons: 0, ammoLoads: Math.min(3, Math.floor(k.equip.cannonShot / n / 3)), base: cap.id, commander: null };
    if (req.ammoLoads > 0 && checkFormation(st, k, req).length === 0) createFormation(st, k, req);
  }
  for (const f of st.formations) if (f.owner === k.id && f.base != null && !f.path && f.training < 60) f.drilling = true;
}

const queued = (k: Kingdom, item: ProdItem) => k.production.filter((o) => o.item === item).reduce((a, o) => a + o.qty - o.done, 0);

function diplomacy(st: GameState, world: World, k: Kingdom, rng: Rng): void {
  const day = Math.floor(st.minute / 1440);
  if (day - k.ai.lastWarCheck < 30) return;
  k.ai.lastWarCheck = day;
  const p = PERS[k.personality];
  const myStr = strength(st, k.id);
  const mine = ownedSettlements(st, k.id);
  const neighbours = st.order.filter((o) => {
    const K = st.kingdoms[o];
    if (!K.alive || o === k.id) return false;
    return ownedSettlements(st, o).some((s) => mine.some((m) => Math.hypot(m.x - s.x, m.y - s.y) < 330));
  });
  // seek peace in bad wars
  for (const w of st.wars.filter((w) => w.attackers.includes(k.id) || w.defenders.includes(k.id))) {
    const enemies = w.attackers.includes(k.id) ? w.defenders : w.attackers;
    for (const e of enemies) {
      const E = st.kingdoms[e];
      if (!E?.alive) continue;
      const ws = warScore(st, k.id, e);
      const months = (st.minute - w.start) / 1440 / 30;
      if (months < 4) continue;
      if (ws > 25 && !E.player) {
        // demand occupied land
        const occ = st.settlements.filter((s) => s.owner === e && s.controller === k.id && s.id !== E.capital).map((s) => s.id).slice(0, 3);
        const v = propose(st, world, k.id, e, { kind: "peace", cede: occ, gold: Math.round(E.gold * 0.2), vassal: false });
        if (v.accept) return;
      }
      if (ws > 30 && E.player && !st.events.some((x) => (x.kind === "peaceDemand" || x.kind === "peaceOffer") && x.data?.from === k.id)) {
        const terms = victorTerms(st, k.id, e);
        if (terms.cede.length || terms.annex) {
          st.events.push({
            id: st.nextId++, kingdom: e, kind: "peaceDemand", title: `${k.name} demands terms`,
            text: `Envoys of ${k.ruler} offer peace in return for ${describeTerms(st, terms)}.`,
            options: [
              { label: "Accept the terms", effect: "acceptTerms", tip: "The war ends on their terms." },
              { label: "Refuse", effect: "refuse", tip: "The war continues." },
            ],
            expires: st.minute + 1440 * 20, data: { from: k.id, terms: JSON.stringify(terms) },
          });
          continue;
        }
      }
      if ((ws < -10 || k.warExhaustion > 45) && !E.player) {
        const v = propose(st, world, k.id, e, { kind: "peace", cede: [], gold: 0, vassal: false });
        if (v.accept) return;
      }
      if ((ws < -15 || k.warExhaustion > 50) && E.player && !st.events.some((x) => x.kind === "peaceOffer" && x.data?.from === k.id)) {
        st.events.push({
          id: st.nextId++, kingdom: e, kind: "peaceOffer", title: `${k.name} sues for peace`,
          text: `Envoys of ${k.ruler} arrive asking to end the war. They offer a white peace${k.gold > 1000 ? ` and ${Math.round(k.gold * 0.15)} gold in reparations` : ""}.`,
          options: [
            { label: "Accept the peace", effect: "acceptPeace", tip: "War ends. Occupied lands return to their owners." },
            { label: "Refuse and fight on", effect: "refuse", tip: "The war continues." },
          ],
          expires: st.minute + 1440 * 20, data: { from: k.id, gold: k.gold > 1000 ? Math.round(k.gold * 0.15) : 0 },
        });
      }
    }
  }
  if (anyWar(st, k.id)) return;
  // alliances with friendly neighbours
  for (const n of neighbours) {
    const N = st.kingdoms[n];
    if (N.player || allied(st, k.id, n)) continue;
    if ((k.relations[n] ?? 0) > 35 && rng.chance(0.2)) propose(st, world, k.id, n, { kind: "defensive" });
  }
  // war
  if (k.stability < 40 || !rng.chance(p.war)) return;
  let best: string | null = null, bestScore = 0;
  for (const n of neighbours) {
    if (canDeclareWar(st, k.id, n)) continue;
    if (hasTreaty(st, "nonAggression", k.id, n) && k.personality !== "aggressive") continue;
    const N = st.kingdoms[n];
    // estimated strength of the target and its defensive allies (public knowledge, with uncertainty)
    const allies = st.treaties.filter((t) => (t.type === "alliance" || t.type === "defensive") && (t.a === n || t.b === n)).map((t) => (t.a === n ? t.b : t.a));
    const theirs = [n, ...allies].reduce((a, x) => a + strength(st, x), 0) * (0.85 + rng.next() * 0.3);
    const ratio = myStr / Math.max(1, theirs);
    const sc = ratio - 1.8 - (k.relations[n] ?? 0) / 100 + (N.player && st.difficulty === "easy" ? -0.5 : 0);
    if (sc > bestScore) { bestScore = sc; best = n; }
  }
  if (best) declareWar(st, k.id, best);
}

// ---------------- operations ----------------
function knownEnemies(st: GameState, k: Kingdom): { x: number; y: number; men: number; id: number; visible: boolean }[] {
  return Object.values(k.intel).filter((e) => atWar(st, k.id, e.owner) && st.minute - e.seen < 1440 * 4).map((e) => ({ x: e.x, y: e.y, men: e.est, id: e.id, visible: e.visible }));
}

function operations(st: GameState, world: World, k: Kingdom): void {
  const field = st.formations.filter((f) => f.owner === k.id && f.embarked == null);
  if (!field.length) return;
  const cap = st.settlements[k.capital];
  if (!cap) return;
  const war = anyWar(st, k.id);
  const all = field.filter((f) => !f.routing && f.men >= 50);
  if (!war) for (const f of all) delete f.raid;
  // raiding starts once the front has formed: after a month for raiding peoples, later for settled realms
  const rd = raidiness(k);
  const raiding = war && st.wars.some((w) => (w.attackers.includes(k.id) || w.defenders.includes(k.id)) && st.minute - w.start > 1440 * (30 + 60 * (1 - rd)));
  const army = raiding ? raids(st, world, k, all) : all;
  const myMen = army.reduce((a, f) => a + f.men * proficiency(f), 0);
  const cx = army.reduce((a, f) => a + f.x * f.men, 0) / Math.max(1, army.reduce((a, f) => a + f.men, 0));
  const cy = army.reduce((a, f) => a + f.y * f.men, 0) / Math.max(1, army.reduce((a, f) => a + f.men, 0));
  if (!war) {
    k.ai.stance = "build";
    for (const f of army) if (f.base == null && !f.path && f.order.type === "hold") { f.order = { type: "garrison", target: cap.id, x: cap.x, y: cap.y }; }
    return;
  }
  const enemies = knownEnemies(st, k);
  const mine = ownedSettlements(st, k.id);
  // threats inside our lands
  const threats = enemies.filter((e) => mine.some((s) => Math.hypot(s.x - e.x, s.y - e.y) < 60));
  const threatMen = threats.reduce((a, e) => a + e.men * 0.75, 0);
  if (threats.length && threatMen > myMen * 1.4) {
    // outmatched: concentrate in the strongest fortress and hold
    k.ai.stance = "defend";
    const fort = mine.filter((s) => s.fort > 0).sort((a, b) => b.fort - a.fort || Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0] ?? cap;
    marchArmy(st, world, army, fort.x, fort.y, "garrison", fort.id);
    return;
  }
  if (threats.length) {
    k.ai.stance = "defend";
    const t = threats.filter((e) => world.sameLand(cx, cy, e.x, e.y)).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
    if (t) { marchArmy(st, world, army, t.x, t.y, "move"); return; }
  }
  // offensive: pick an enemy settlement
  k.ai.stance = "attack";
  const supplyLow = army.filter((f) => f.supply < 3).length > army.length / 2;
  if (supplyLow) { marchArmy(st, world, army, cap.x, cap.y, "garrison", cap.id); return; }
  let target: Settlement | null = k.ai.target != null ? st.settlements[k.ai.target] : null;
  if (!target || !atWar(st, k.id, target.controller)) {
    const cands = st.settlements.filter((s) => atWar(st, k.id, s.controller) && s.controller !== "rebels" && world.sameLand(cx, cy, s.x, s.y));
    cands.sort((a, b) => score(b) - score(a));
    target = cands[0] ?? null;
    k.ai.target = target?.id ?? null;
  }
  function score(s: Settlement): number {
    const d = Math.hypot(s.x - cx, s.y - cy);
    return -d / 40 - s.fort * 1.5 - s.garrison / 800 + (s.kind === "city" ? 3 : 1) + (s.owner === k.id ? 5 : 0);
  }
  if (!target) return;
  // only commit if the visible defenders near the target are beatable
  const def = enemies.filter((e) => Math.hypot(e.x - target!.x, e.y - target!.y) < 40).reduce((a, e) => a + e.men * 0.8, 0) + target.garrison * 0.5;
  if (def > myMen * 1.3) { marchArmy(st, world, army, cap.x, cap.y, "garrison", cap.id); k.ai.target = null; return; }
  marchArmy(st, world, army, target.x, target.y, "siege", target.id);
}

/**
 * Raiding parties: a share of the army (light and mounted troops first) is detached to strike
 * enemy towns behind the front. How many depends on the realm's raiding tradition and wealth
 * (raidiness): poor raiding peoples send several, rich crowns seldom one. Raiders mostly go
 * cross-country; the main army keeps to the roads. Returns the formations left for the main army.
 */
function raids(st: GameState, world: World, k: Kingdom, army: Formation[]): Formation[] {
  const rng = new Rng((st.rng ^ (k.capital * 2654435761)) >>> 0);
  const total = army.reduce((a, f) => a + f.men, 0);
  const rd = raidiness(k);
  const max = Math.round(rd * (k.personality === "aggressive" || k.personality === "expansionist" ? 3.4 : k.personality === "cautious" ? 1.6 : 2.6));
  const raiders = army.filter((f) => f.raid);
  for (const f of raiders) {
    const t = st.settlements[f.raid!.target];
    const there = t && Math.hypot(t.x - f.x, t.y - f.y) < 3;
    const walled = t && !breached(t) && t.garrison > 0 && f.men < t.garrison * 3;
    const over = !t || st.minute > f.raid!.until || f.men < 80 || f.supply < 2 || !atWar(st, k.id, t.controller) || (there && walled);
    if (over) {
      const next = f.men >= 80 && f.supply >= 2 && st.minute <= f.raid!.until ? raidTarget(st, world, k, f, rng, t?.id) : null;
      if (next) sendRaid(st, world, f, next, f.raid!.route, f.raid!.until);
      else delete f.raid;
    } else if (f.order.type !== "siege" && f.order.type !== "attack" && f.order.type !== "charge") sendRaid(st, world, f, t, f.raid!.route, f.raid!.until);
  }
  let n = army.filter((f) => f.raid).length;
  let raidMen = army.filter((f) => f.raid).reduce((a, f) => a + f.men, 0);
  const pool = army.filter((f) => !f.raid && f.guns === 0 && f.wagons === 0 && f.men >= 150 && f.men <= 1500)
    .sort((a, b) => (isCavalry(b.role) ? 1 : 0) - (isCavalry(a.role) ? 1 : 0) || a.men - b.men);
  for (const f of pool) {
    if (n >= max || army.length - n < 2 || raidMen + f.men > total * (0.08 + 0.27 * rd) || !rng.chance(0.15 + 0.45 * rd)) break;
    const t = raidTarget(st, world, k, f, rng);
    if (!t) continue;
    sendRaid(st, world, f, t, rng.chance(0.3) ? "road" : "wild", st.minute + 1440 * 45);
    n++; raidMen += f.men;
    if (st.kingdoms[t.controller]?.player) st.chronicle.push({ t: st.minute, text: `${k.name} sent raiders towards ${t.name}.`, kingdom: k.id });
  }
  return army.filter((f) => !f.raid);
}

function raidTarget(st: GameState, world: World, k: Kingdom, f: Formation, rng: Rng, not?: number): Settlement | null {
  let best: Settlement | null = null, bs = -Infinity;
  for (const s of st.settlements) {
    if (s.id === not || s.controller === "rebels" || !atWar(st, k.id, s.controller)) continue;
    const d = Math.hypot(s.x - f.x, s.y - f.y);
    if (d > 320 || !world.sameLand(f.x, f.y, s.x, s.y)) continue;
    const open = s.wallHp <= 0 || s.garrison <= 0 ? 3 : breached(s) ? 1 : s.fort <= 1 && f.men > s.garrison * 3 ? 0.5 : -3;
    const sc = -d / 60 + open - s.garrison / 500 + (s.owner === k.id ? 2 : 0) + rng.next() * 1.5;
    if (sc > bs) { bs = sc; best = s; }
  }
  return best;
}

function sendRaid(st: GameState, world: World, f: Formation, t: Settlement, route: "road" | "wild", until: number): void {
  void st;
  f.raid = { target: t.id, route, until };
  const a = (f.id * 2.399) % (Math.PI * 2);
  const x = t.x + Math.cos(a) * 0.9, y = t.y + Math.sin(a) * 0.9;
  f.order = { type: "siege", x, y, target: t.id };
  f.path = null; f.base = null; f.drilling = false;
  pathTo({ world }, f, x, y);
  if (!isCavalry(f.role)) f.shape = "column";
}

/** Moves a group in a line, ranged in front of infantry when deploying, artillery and supply behind. */
function marchArmy(st: GameState, world: World, army: Formation[], x: number, y: number, type: "move" | "siege" | "garrison", target?: number): void {
  if (!army.length) return;
  const cx = army.reduce((a, f) => a + f.x, 0) / army.length, cy = army.reduce((a, f) => a + f.y, 0) / army.length;
  const dir = Math.atan2(y - cy, x - cx);
  const px = Math.cos(dir + Math.PI / 2), py = Math.sin(dir + Math.PI / 2);
  const sorted = [...army].sort((a, b) => rank(a) - rank(b));
  sorted.forEach((f, i) => {
    const slot = i - (sorted.length - 1) / 2;
    const back = f.guns > 0 || f.wagons > 0 ? -0.5 : isRanged(f.role) ? 0.15 : 0;
    const tx = x + px * slot * 0.45 - Math.cos(dir) * (0.4 - back), ty = y + py * slot * 0.45 - Math.sin(dir) * (0.4 - back);
    const o = f.order;
    if ((o.type === type && o.x != null && Math.hypot(o.x - tx, (o.y ?? 0) - ty) < 3 && (f.path || Math.hypot(f.x - tx, f.y - ty) < 1)) || f.routing) return;
    if (f.order.type === "attack" || f.order.type === "charge") return; // engaged by tactical AI
    f.order = { type, x: tx, y: ty, target, facing: dir };
    f.path = null;
    if (type === "garrison" && Math.hypot(f.x - x, f.y - y) < 1) { f.base = target ?? null; f.order = { type: "hold" }; }
    else if (!(Math.hypot(tx - f.x, ty - f.y) > 15 && pathTo({ world }, f, tx, ty, "road"))) pathTo({ world }, f, tx, ty);
    f.drilling = false;
    if (f.shape !== "column" && Math.hypot(tx - f.x, ty - f.y) > 15 && !isCavalry(f.role)) f.shape = "column";
  });
}

const rank = (f: Formation) => (isRanged(f.role) && f.guns === 0 ? 0 : isCavalry(f.role) ? 2 : f.guns > 0 || f.wagons > 0 ? 3 : 1);

/** Tactical battle control every few minutes when enemies are close. */
export function aiTactics(st: GameState, k: Kingdom): void {
  const mine = st.formations.filter((f) => f.owner === k.id && f.embarked == null && !f.routing);
  if (!mine.length) return;
  const foes = st.formations.filter((f) => f.embarked == null && hostile(st, mine[0], f) && canSee(k.id, f));
  if (!foes.length) return;
  for (const f of mine) {
    const close = foes.filter((e) => Math.hypot(e.x - f.x, e.y - f.y) < 3);
    if (!close.length) continue;
    if (f.shape === "column") f.shape = isCavalry(f.role) ? "wedge" : f.kit.weapon === "pike" || f.kit.weapon === "spear" ? "spearWall" : "line";
    const nearMen = mine.filter((g) => Math.hypot(g.x - f.x, g.y - f.y) < 3).reduce((a, g) => a + g.men * proficiency(g) * (g.morale / 100), 0);
    const enemyMen = close.reduce((a, e) => a + e.men * proficiency(e) * (e.morale / 100), 0);
    if (nearMen < enemyMen * 0.4 && mine.reduce((a, g) => a + g.morale, 0) / mine.length < 45) {
      const cap = st.settlements[k.capital];
      if (cap) { f.order = { type: "retreat", x: cap.x, y: cap.y }; f.path = null; }
      continue;
    }
    const nearest = close.sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
    const engagedFoes = close.filter((e) => e.lastCombat > st.minute - 10);
    if (f.guns > 0 || f.wagons > 0) {
      // protect artillery: stay back, fire if in range
      const rng = f.gunType ? GUNS[f.gunType].range : 0;
      if (Math.hypot(nearest.x - f.x, nearest.y - f.y) < 0.4) { f.order = { type: "retreat" }; f.path = null; }
      else if (f.gunType && Math.hypot(nearest.x - f.x, nearest.y - f.y) < rng) { f.order = { type: "hold" }; f.fire = "atWill"; }
      continue;
    }
    if (isRanged(f.role) && f.ammo > 0) {
      const range = WEAPONS[f.kit.weapon].range;
      f.fire = "atWill";
      if (Math.hypot(nearest.x - f.x, nearest.y - f.y) < 0.08 && f.role !== "mountedArchers") { f.order = { type: "retreat" }; f.path = null; }
      else if (Math.hypot(nearest.x - f.x, nearest.y - f.y) > range) { f.order = { type: "attack", target: nearest.id }; f.path = null; }
      else f.order = { type: "hold" };
      continue;
    }
    if (isCavalry(f.role)) {
      // look for an exposed flank, ranged or artillery target
      const soft = close.filter((e) => isRanged(e.role) || e.guns > 0 || engagedFoes.includes(e)).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
      const tgt = soft ?? nearest;
      if (tgt.kit.weapon === "pike" || (tgt.kit.weapon === "spear" && !engagedFoes.includes(tgt))) {
        if (!soft) { f.order = { type: "hold" }; continue; }
      }
      if (f.order.type !== "charge" || f.order.target !== tgt.id) { f.order = { type: "charge", target: tgt.id }; f.path = null; }
      continue;
    }
    // infantry: hold good ground if defending, otherwise advance
    if (k.ai.stance === "defend" && !engagedFoes.length) { f.order = { type: "hold" }; continue; }
    if (f.order.type !== "attack" || f.order.target !== nearest.id) { f.order = { type: "attack", target: nearest.id }; f.path = null; }
  }
}

/** Rebel bands march on the settlement they rose in. */
export function rebelThink(st: GameState): void {
  for (const f of st.formations) {
    if (f.owner !== "rebels" || f.path || f.routing) continue;
    const target = st.settlements.filter((s) => s.controller !== "rebels").sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
    if (target && Math.hypot(target.x - f.x, target.y - f.y) > 0.5) { f.order = { type: "siege", x: target.x, y: target.y, target: target.id }; }
  }
}

export { evaluate, warBetween };
