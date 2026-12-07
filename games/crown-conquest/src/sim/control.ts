// Territorial control, sieges and military supply.

import { breached, insideTown } from "./walls";
import { dayOf, seasonOf } from "../core/calendar";
import { fmt } from "../core/format";
import { T, type World } from "../world/world";
import { note } from "./battle";
import { addLedger, resupplyAmmo, removeFormation } from "./military";
import { atWar, popOf } from "./economy";
import type { Formation, GameState, Kingdom, Settlement } from "./types";
import { capitalFallen, ensureCapitals, surrenderOdds } from "./war";
import { isCavalry } from "../data/units";

export function allied(st: GameState, a: string, b: string): boolean {
  if (a === b) return true;
  return st.treaties.some((t) => (t.type === "alliance" || t.type === "vassal") && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
}

export function hasAccess(st: GameState, a: string, b: string): boolean {
  return allied(st, a, b) || st.treaties.some((t) => t.type === "access" && ((t.a === b && t.b === a) || (t.a === a && t.b === b)));
}

/** Hourly: occupation, sieges and assaults. */
export function hourlyControl(st: GameState, world: World): void {
  const byS = new Map<number, Formation[]>();
  const grid = settlementGrid(st);
  for (const f of st.formations) {
    if (f.embarked != null || f.routing) continue;
    for (const id of grid.get(Math.floor(f.x / 10) * 4096 + Math.floor(f.y / 10)) ?? []) {
      const s = st.settlements[id];
      if (Math.hypot(f.x - s.x, f.y - s.y) < 3) (byS.get(id) ?? byS.set(id, []).get(id)!).push(f);
    }
  }
  for (const s of st.settlements) {
    const near = byS.get(s.id) ?? [];
    if (!near.length && !s.siegeBy && s.occupation === 0) continue;
    const attackers = near.filter((f) => atWar(st, f.owner, s.controller));
    const defenders = near.filter((f) => allied(st, f.owner, s.controller));
    if (!attackers.length) {
      if (s.siegeBy) { s.siegeBy = null; s.siegeDays = 0; }
      s.occupation = Math.max(0, s.occupation - 1);
      // liberation by the rightful owner
      if (s.controller !== s.owner && near.some((f) => f.owner === s.owner) && !near.some((f) => f.owner === s.controller)) s.occupation = 0;
      continue;
    }
    if (defenders.some((f) => f.men > 50)) continue; // field battle must be decided first
    const lead = attackers.sort((a, b) => b.men - a.men)[0].owner;
    const atkMen = attackers.filter((f) => f.owner === lead).reduce((a, f) => a + f.men, 0);
    if (s.wallHp > 0 && s.garrison > 0) {
      if (s.siegeBy !== lead) { s.siegeBy = lead; s.siegeDays = 0; if (st.kingdoms[s.controller]?.player) note(st, 3, "war", `${s.name} is under siege by ${st.kingdoms[lead]?.name}.`, s.x, s.y); }
      // Walls stop a direct entry. The player's troops pour through a breach on their own;
      // an escalade over intact walls needs an explicit storm order and siege kits. The AI decides itself.
      const breach = breached(s);
      const kits = st.kingdoms[lead]?.equip.siegeKit ?? 0;
      const ordered = s.stormBy === lead && st.minute < (s.stormUntil ?? 0);
      // troops that got in through the breach fight in the streets whatever their order
      const inside = breach && attackers.some((f) => f.owner === lead && insideTown(world, s, f.x, f.y));
      const assault = lead !== st.player || ordered || inside || (breach && attackers.some((f) => f.owner === lead && f.order.type === "siege"));
      if (assault && (breach || (st.kingdoms[lead] && kits > 0 && atkMen > s.garrison * 3))) {
        const wallF = inside ? 0.4 : breach ? 1.4 : 3.2;
        if (!breach) st.kingdoms[lead].equip.siegeKit = Math.max(0, kits - Math.ceil(atkMen / 1500));
        const atkLoss = Math.min(atkMen * 0.03, s.garrison * 0.05 * wallF);
        const defLoss = Math.min(s.garrison, (atkMen * 0.012) / wallF);
        s.garrison -= defLoss;
        spreadLoss(st, attackers.filter((f) => f.owner === lead), atkLoss);
      }
      continue;
    }
    // no walls or no garrison: occupation progresses
    const strength = atkMen / (Math.max(0, s.garrison) + 400);
    s.garrison = Math.max(0, s.garrison - atkMen * 0.01);
    s.occupier = lead;
    s.occupation += Math.min(10, 1.5 + strength * 2);
    if (s.occupation >= 100) captureSettlement(st, world, s, lead);
  }
}

let gridCache: { n: number; g: Map<number, number[]> } | null = null;
/** Buckets of 10 km containing every settlement within 3 km of the bucket. */
export function settlementGrid(st: GameState): Map<number, number[]> {
  if (gridCache && gridCache.n === st.settlements.length) return gridCache.g;
  const g = new Map<number, number[]>();
  for (const s of st.settlements)
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const k = (Math.floor(s.x / 10) + dx) * 4096 + Math.floor(s.y / 10) + dy;
        (g.get(k) ?? g.set(k, []).get(k)!).push(s.id);
      }
  gridCache = { n: st.settlements.length, g };
  return g;
}

function spreadLoss(st: GameState, fs: Formation[], n: number): void {
  const tot = fs.reduce((a, f) => a + f.men, 0);
  for (const f of fs) {
    const l = (n * f.men) / Math.max(1, tot);
    f.men -= l;
    f.morale -= (l / Math.max(1, f.men)) * 150;
    st.kingdoms[f.owner].stats.lost += l;
    if (f.men < 5) removeFormation(st, f);
  }
}

export function captureSettlement(st: GameState, world: World, s: Settlement, by: string): void {
  const prev = s.controller;
  const k = st.kingdoms[by];
  const capitalFell = st.wars.some((w) => (w.attackers.includes(by) || w.defenders.includes(by)) && ensureCapitals(st, w)[prev] === s.id);
  s.stormBy = null; s.levy = false;
  s.controller = by;
  s.occupation = 0; s.occupier = null; s.siegeBy = null; s.siegeDays = 0;
  s.garrison = 150;
  s.garrisonFood = 30;
  s.happiness = Math.max(0, s.happiness - 15);
  if (s.owner === by) s.happiness += 10;
  // loot
  const loot = popOf(s) * 0.004;
  k.gold += loot;
  addLedger(k, "income", "Loot & captured goods", loot);
  const pk = st.kingdoms[prev];
  if (pk) {
    const share = popOf(s) / Math.max(1, st.settlements.filter((x) => x.controller === prev).reduce((a, x) => a + popOf(x), 0) + popOf(s));
    for (const r of ["food", "iron", "wood"] as const) { const t = pk.stock[r] * share * 0.3; pk.stock[r] -= t; k.stock[r] += t; }
  }
  for (const f of st.formations) if (f.base === s.id && f.owner !== by) f.base = null;
  for (const w of st.wars) if (atWar(st, by, prev)) { w.score[by] = (w.score[by] ?? 0) + (s.kind === "city" ? 12 : 7); w.score[prev] = (w.score[prev] ?? 0) - (s.kind === "city" ? 12 : 7); }
  const text = `${st.kingdoms[by]?.name ?? by} captured ${s.name} from ${st.kingdoms[prev]?.name ?? prev}.`;
  st.chronicle.push({ t: st.minute, text, kingdom: by });
  if (by === st.player || prev === st.player) note(st, 3, "war", text, s.x, s.y);
  if (pk && pk.capital === s.id) moveCapital(st, pk);
  checkElimination(st, world, prev);
  if (capitalFell && pk?.alive) capitalFallen(st, world, by, prev, s);
}

export function moveCapital(st: GameState, k: Kingdom): void {
  const left = st.settlements.filter((x) => x.controller === k.id && x.owner === k.id).sort((a, b) => popOf(b) - popOf(a));
  if (left.length) k.capital = left[0].id;
}

export function checkElimination(st: GameState, _world: World, kid: string): void {
  const k = st.kingdoms[kid];
  if (!k || !k.alive) return;
  const held = st.settlements.filter((s) => s.controller === kid).length;
  if (held > 0) return;
  const owned = st.settlements.filter((s) => s.owner === kid);
  // annexed by the occupiers of its lands
  for (const s of owned) s.owner = s.controller;
  k.alive = false;
  for (const f of st.formations.filter((f) => f.owner === kid)) removeFormation(st, f);
  st.wars = st.wars.filter((w) => {
    w.attackers = w.attackers.filter((x) => x !== kid);
    w.defenders = w.defenders.filter((x) => x !== kid);
    return w.attackers.length > 0 && w.defenders.length > 0;
  });
  st.treaties = st.treaties.filter((t) => t.a !== kid && t.b !== kid);
  const text = `${k.name} has fallen and ceased to exist.`;
  st.chronicle.push({ t: st.minute, text });
  note(st, kid === st.player ? 3 : 2, "war", text);
}

// ---------- supply ----------
export function supplySource(st: GameState, world: World, f: Formation): { inSupply: boolean; why: string } {
  const r = world.regionAt(f.x, f.y);
  if (r >= 0) {
    const s = st.settlements[r];
    if (s && hasAccess(st, f.owner, s.controller) && !s.siegeBy) return { inSupply: true, why: `Supplied from ${s.name}` };
  }
  const k = st.kingdoms[f.owner];
  const mag = k?.tech.includes("magazines") ? 1.5 : 1;
  for (const d of st.structures) {
    if (d.owner !== f.owner || d.progress < 1) continue;
    const range = d.type === "depot" ? 45 * mag : d.type === "camp" || d.type === "fort" || d.type === "castle" ? 15 : 0;
    if (range && Math.hypot(d.x - f.x, d.y - f.y) < range) return { inSupply: true, why: `Supplied from depot` };
  }
  for (const g of st.formations) {
    if (g.owner === f.owner && g.wagons > 0 && g !== f && Math.hypot(g.x - f.x, g.y - f.y) < 6) return { inSupply: true, why: `Supplied by ${g.name}` };
  }
  return { inSupply: false, why: "Out of supply" };
}

export function supplyCapacity(f: Formation, k: Kingdom): number {
  const wagonDays = (f.wagons * 2 * (k.tech.includes("wagonFort") ? 1.3 : 1)) / (Math.max(1, f.men) * 0.0007);
  return 12 + Math.min(120, wagonDays);
}

/** Daily logistics, attrition, pay and recovery. */
export function dailySupply(st: GameState, world: World): void {
  const winter = seasonOf(st.minute) === "Winter";
  for (const f of [...st.formations]) {
    if (f.embarked != null) { f.supply = Math.max(0, f.supply - 0.5); continue; }
    const k = st.kingdoms[f.owner];
    if (!k) continue;
    const cap = supplyCapacity(f, k);
    const src = supplySource(st, world, f);
    const logi = st.commanders.some((c) => c.formation === f.id && c.traits.includes("logistics")) ? 0.75 : 1;
    const need = f.men * 0.0007 * (winter ? 1.3 : 1) * (f.kit.mounted ? 1.6 : 1);
    if (src.inSupply) {
      const want = (cap - f.supply) * need + need;
      const got = Math.min(k.stock.food, want);
      k.stock.food -= got;
      k.flowNow.food = (k.flowNow.food ?? 0) - got;
      f.supply = Math.min(cap, f.supply - 1 + got / Math.max(0.0001, need));
      if (f.wagons > 0) {
        // wagon trains also refill the formations they support
      }
      if (f.base != null || src.why.startsWith("Supplied from depot")) resupplyAmmo(k, f);
      f.health = Math.min(100, f.health + 2);
    } else {
      // forage
      const t = world.terrainAt(f.x, f.y);
      const forage = winter ? 0.1 : t === T.Farmland ? 0.7 : t === T.Plains || t === T.Steppe ? 0.4 : t === T.LightForest ? 0.25 : 0.1;
      const cavPenalty = isCavalry(f.role) && winter ? 1.2 : 1;
      f.supply = Math.max(0, f.supply - (1 - forage * Math.min(1, 2000 / Math.max(500, f.men))) * logi * cavPenalty);
      const r = world.regionAt(f.x, f.y);
      if (r >= 0 && forage > 0.2) { const s = st.settlements[r]; if (s.controller !== f.owner) s.happiness = Math.max(0, s.happiness - 0.3); }
    }
    if (f.supply <= 0) {
      f.health = Math.max(0, f.health - 5);
      f.morale = Math.max(0, f.morale - 3);
      const loss = f.men * 0.01;
      f.men -= loss;
      k.stats.lost += loss;
      if (k.player && dayOf(st.minute) % 5 === 0) note(st, 2, "military", `${f.name} is starving: ${fmt(loss)} men lost to attrition.`, f.x, f.y);
    }
    if (winter && f.base == null && world.terrainAt(f.x, f.y) === T.Mountains) f.men -= f.men * 0.004;
    // pay
    if (k.unpaid > 0) {
      f.unpaidDays++;
      if (f.unpaidDays > 14) {
        f.morale = Math.max(0, f.morale - 1);
        const desert = f.men * 0.005;
        f.men -= desert;
        k.demob.push({ n: Math.round(desert), day: dayOf(st.minute) + 10 });
      }
    } else f.unpaidDays = 0;
    if (f.base != null) {
      f.fatigue = Math.max(0, f.fatigue - 25);
      const s = st.settlements[f.base];
      if (!s || s.controller !== f.owner) f.base = null;
    } else if (!f.path) f.fatigue = Math.max(0, f.fatigue - 15);
    if (f.men < 5) removeFormation(st, f);
  }
  // sieges consume the garrison's food
  for (const s of st.settlements) {
    if (!s.siegeBy) continue;
    s.siegeDays++;
    s.garrisonFood = Math.max(0, s.garrisonFood - 1);
    if (s.garrisonFood <= 0) {
      s.garrison = Math.max(0, s.garrison * 0.96 - 5);
      s.happiness = Math.max(0, s.happiness - 1);
    }
    if (s.siegeDays > 40) for (const f of st.formations) if (f.owner === s.siegeBy && Math.hypot(f.x - s.x, f.y - s.y) < 3) f.health = Math.max(20, f.health - 0.6);
  }
}

/** Chance per day that a besieged settlement surrenders (see war.ts). */
export function surrenderChance(st: GameState, s: Settlement, by: string): number {
  return surrenderOdds(st, s, by);
}

const SIGHT: Partial<Record<string, number>> = { watchtower: 32, tower: 22, fort: 20, castle: 20, camp: 10 };

/** Hourly: the player's watchtowers and forts report enemy columns entering their sight. */
export function watchReports(st: GameState, world: World): void {
  const P = st.player;
  const posts = st.structures.filter((d) => d.owner === P && d.progress >= 1 && d.hp > 0 && SIGHT[d.type]);
  if (!posts.length) return;
  for (const f of st.formations) {
    if (f.embarked != null || f.owner === P || (f.spotted != null && st.minute - f.spotted < 1440 * 2) || !atWar(st, P, f.owner)) continue;
    const d = posts.find((d) => Math.hypot(d.x - f.x, d.y - f.y) < (SIGHT[d.type] ?? 0));
    if (!d) continue;
    f.spotted = st.minute;
    const town = st.settlements.filter((s) => s.controller === P).sort((a, b) => Math.hypot(a.x - f.x, a.y - f.y) - Math.hypot(b.x - f.x, b.y - f.y))[0];
    const t = world.terrainAt(f.x, f.y);
    const route = world.road[world.idx(f.x, f.y)] ? "on the road" : t === T.DenseForest || t === T.LightForest ? "moving through the forest" : "moving cross-country";
    const near = town ? ` ${Math.round(Math.hypot(town.x - f.x, town.y - f.y))} km from ${town.name}` : "";
    note(st, f.men > 800 ? 3 : 2, "war", `${d.type === "watchtower" ? "Watchtower" : "Lookouts"}: ~${fmt(Math.round(f.men / 50) * 50)} ${st.kingdoms[f.owner]?.name ?? f.owner} troops ${route}${near}.`, f.x, f.y);
  }
}

/** Daily: raiders in enemy land carry off food and coin from the countryside. */
export function dailyRaids(st: GameState, world: World): void {
  for (const f of st.formations) {
    if (!f.raid || f.embarked != null || f.routing) continue;
    const r = world.regionAt(f.x, f.y);
    const s = r >= 0 ? st.settlements[r] : undefined;
    if (!s || !atWar(st, f.owner, s.controller)) continue;
    const K = st.kingdoms[f.owner], V = st.kingdoms[s.controller];
    if (!K || !V) continue;
    const food = Math.min(V.stock.food, f.men * 0.004);
    const gold = Math.min(V.gold, popOf(s) * 0.0003);
    V.stock.food -= food; K.stock.food += food * 0.5;
    V.gold -= gold; K.gold += gold;
    addLedger(K, "income", "Loot & captured goods", gold);
    if (s.happiness > 30) s.happiness = Math.max(30, s.happiness - 0.5); // raids anger, but rarely cause revolts alone
    f.supply = Math.min(f.supply + 1, 30);
  }
}
