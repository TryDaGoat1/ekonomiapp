// Ships, fleets, transport, blockades and naval combat.

import { fmt } from "../core/format";
import { T, type World } from "../world/world";
import { note } from "./battle";
import { atWar } from "./economy";
import { addLedger } from "./military";
import type { Fleet, GameState, Kingdom, ShipOrder, ShipType } from "./types";

export const SHIPS: Record<ShipType, { name: string; hp: number; attack: number; cargo: number; crew: number; speed: number; gold: number; wood: number; iron: number; days: number; tech?: string; desc: string }> = {
  cog: { name: "Cog (transport)", hp: 100, attack: 4, cargo: 300, crew: 25, speed: 6, gold: 150, wood: 120, iron: 4, days: 40, desc: "Carries 300 soldiers." },
  merchant: { name: "Merchant hulk", hp: 80, attack: 2, cargo: 150, crew: 20, speed: 6, gold: 120, wood: 100, iron: 3, days: 35, desc: "Each one adds trade income at its home port." },
  galley: { name: "War galley", hp: 120, attack: 14, cargo: 80, crew: 150, speed: 8, gold: 260, wood: 150, iron: 10, days: 50, desc: "Light warship. Fast and good in coastal waters." },
  caravel: { name: "Caravel", hp: 110, attack: 10, cargo: 100, crew: 40, speed: 9, gold: 220, wood: 140, iron: 8, days: 45, desc: "Light armed sailing ship." },
  carrack: { name: "Carrack", hp: 260, attack: 28, cargo: 400, crew: 120, speed: 6.5, gold: 650, wood: 300, iron: 30, days: 90, tech: "carrack", desc: "Heavy warship and transport." },
};


export function fleetCargo(f: Fleet): number {
  return f.ships.reduce((a, s) => a + SHIPS[s.type].cargo, 0);
}

export function fleetPower(st: GameState, f: Fleet): number {
  const k = st.kingdoms[f.owner];
  return f.ships.reduce((a, s) => a + SHIPS[s.type].attack * (s.hp / SHIPS[s.type].hp), 0) * (0.6 + f.exp / 150) * (0.5 + f.morale / 200) * (k?.tech.includes("navalGuns") ? 1.4 : 1);
}

export function orderShip(st: GameState, k: Kingdom, type: ShipType, shipyardId: number): string | null {
  const d = SHIPS[type];
  if (d.tech && !k.tech.includes(d.tech)) return `Requires research: ${d.tech}.`;
  const yard = st.structures.find((s) => s.id === shipyardId && s.type === "shipyard" && s.owner === k.id && s.progress >= 1);
  if (!yard) return "You need a completed shipyard.";
  if (k.gold < d.gold) return `Not enough gold: need ${fmt(d.gold)}.`;
  if (k.stock.wood < d.wood) return `Insufficient wood: need ${fmt(d.wood)}.`;
  if (k.stock.iron < d.iron) return `Insufficient iron: need ${fmt(d.iron)}.`;
  if (k.recruits < d.crew) return `Not enough recruits for the crew: need ${d.crew}.`;
  k.gold -= d.gold; k.stock.wood -= d.wood; k.stock.iron -= d.iron; k.recruits -= d.crew;
  addLedger(k, "expense", "Shipbuilding", d.gold);
  shipQueue(st).push({ id: st.nextId++, owner: k.id, type, shipyard: yard.id, daysLeft: d.days });
  return null;
}

export function shipQueue(st: GameState): ShipOrder[] {
  return st.shipOrders;
}

export function stepNaval(st: GameState, world: World, dt: number): void {
  if (Math.floor((st.minute + dt) / 1440) !== Math.floor(st.minute / 1440)) {
    const q = shipQueue(st);
    for (const o of q) {
      o.daysLeft--;
      if (o.daysLeft > 0) continue;
      const yard = st.structures.find((s) => s.id === o.shipyard);
      if (!yard) continue;
      const seaPos = nearestWater(world, yard.x, yard.y);
      let fl = st.fleets.find((f) => f.owner === o.owner && Math.hypot(f.x - seaPos[0], f.y - seaPos[1]) < 5);
      if (!fl) {
        fl = { id: st.nextId++, owner: o.owner, name: `Fleet ${st.fleets.filter((f) => f.owner === o.owner).length + 1}`, ships: [], crew: 0, exp: 10, morale: 70, x: seaPos[0], y: seaPos[1], path: null, order: "hold", target: null, cargo: [], battleCooldown: 0 };
        st.fleets.push(fl);
      }
      fl.ships.push({ type: o.type, hp: SHIPS[o.type].hp });
      fl.crew += SHIPS[o.type].crew;
      if (st.kingdoms[o.owner]?.player) note(st, 1, "construction", `${SHIPS[o.type].name} launched and joined ${fl.name}.`, fl.x, fl.y);
    }
    shipQueue(st).splice(0, q.length, ...q.filter((o) => o.daysLeft > 0));
    // upkeep and merchant income
    for (const f of st.fleets) {
      const k = st.kingdoms[f.owner];
      if (!k) continue;
      const up = f.ships.length * 2 + f.crew * (2 / 30);
      k.gold -= up; addLedger(k, "expense", "Naval upkeep", up);
      const merch = f.ships.filter((s) => s.type === "merchant").length;
      if (merch && f.order !== "blockade") { const g = merch * 4; k.gold += g; addLedger(k, "income", "Trade tariffs", g); }
      if (f.order === "blockade" && f.target != null) {
        const s = st.settlements[f.target];
        if (s && atWar(st, f.owner, s.controller)) { s.happiness = Math.max(0, s.happiness - 0.2); if (s.siegeBy) s.garrisonFood = Math.max(0, s.garrisonFood - 0.5); }
      }
      for (const s of f.ships) s.hp = Math.min(SHIPS[s.type].hp, s.hp + 1);
    }
  }
  for (const f of st.fleets) {
    if (f.path && f.path.length) {
      const sp = (f.ships.reduce((a, s) => Math.min(a, SHIPS[s.type].speed), 99)) * 1.852 * (dt / 60);
      let left = sp;
      while (left > 0 && f.path.length) {
        const [tx, ty] = f.path[0];
        const d = Math.hypot(tx - f.x, ty - f.y);
        if (d <= left) { f.x = tx; f.y = ty; f.path.shift(); left -= d; }
        else { f.x += ((tx - f.x) / d) * left; f.y += ((ty - f.y) / d) * left; left = 0; }
      }
      if (!f.path.length) f.path = null;
    }
    for (const id of f.cargo) {
      const g = st.formations.find((x) => x.id === id);
      if (g) { g.x = f.x; g.y = f.y; }
    }
    if (f.battleCooldown > 0) f.battleCooldown -= dt;
  }
  // naval combat once per hour between hostile fleets within 4 km
  if (Math.floor(st.minute / 60) !== Math.floor((st.minute - dt) / 60)) {
    for (const a of st.fleets) for (const b of st.fleets) {
      if (a.id >= b.id || !atWar(st, a.owner, b.owner) || Math.hypot(a.x - b.x, a.y - b.y) > 4) continue;
      navalCombat(st, a, b);
    }
    st.fleets = st.fleets.filter((f) => f.ships.length > 0);
  }
}

function navalCombat(st: GameState, a: Fleet, b: Fleet): void {
  const pa = fleetPower(st, a), pb = fleetPower(st, b);
  damage(st, b, pa * 1.5);
  damage(st, a, pb * 1.5);
  a.morale -= (pb / Math.max(1, pa)) * 6; b.morale -= (pa / Math.max(1, pb)) * 6;
  a.exp = Math.min(100, a.exp + 1); b.exp = Math.min(100, b.exp + 1);
  for (const [f, other] of [[a, b], [b, a]] as const) {
    if (f.morale < 15 && f.ships.length) {
      // retreat to the nearest friendly port
      const port = st.settlements.filter((s) => s.controller === f.owner && s.port).sort((p, q) => Math.hypot(p.x - f.x, p.y - f.y) - Math.hypot(q.x - f.x, q.y - f.y))[0];
      if (port) f.path = [[port.x, port.y]];
      void other;
    }
  }
  if (st.kingdoms[a.owner]?.player || st.kingdoms[b.owner]?.player) note(st, 3, "war", `Naval battle: ${a.name} (${a.ships.length} ships) against ${b.name} (${b.ships.length} ships).`, a.x, a.y);
}

function damage(st: GameState, f: Fleet, dmg: number): void {
  while (dmg > 0 && f.ships.length) {
    const s = f.ships[Math.floor((st.minute + f.id) % f.ships.length)];
    const hit = Math.min(dmg, s.hp);
    s.hp -= hit; dmg -= hit;
    if (s.hp <= 0) {
      f.ships = f.ships.filter((x) => x !== s);
      f.crew = Math.max(0, f.crew - SHIPS[s.type].crew);
      // soldiers aboard drown in proportion
      const lost = SHIPS[s.type].cargo;
      for (const id of [...f.cargo]) {
        const g = st.formations.find((x) => x.id === id);
        if (!g) continue;
        const take = Math.min(g.men, lost / Math.max(1, f.cargo.length));
        g.men -= take;
        if (g.men < 5) { st.formations = st.formations.filter((x) => x !== g); f.cargo = f.cargo.filter((x) => x !== id); }
      }
    }
  }
}

export function nearestWater(world: World, x: number, y: number): [number, number] {
  for (let r = 0; r < 10; r++)
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++) {
        const px = x + dx * 5, py = y + dy * 5;
        if (world.terrainAt(px, py) === T.Sea) return [Math.floor(px / 5) * 5 + 2.5, Math.floor(py / 5) * 5 + 2.5];
      }
  return [x, y];
}

export function nearestLand(world: World, x: number, y: number): [number, number] | null {
  for (let r = 0; r < 6; r++)
    for (let dx = -r; dx <= r; dx++)
      for (let dy = -r; dy <= r; dy++) {
        const px = x + dx * 5, py = y + dy * 5;
        const t = world.terrainAt(px, py);
        if (t !== T.Sea && t !== T.Lake && t !== T.Peaks) return [Math.floor(px / 5) * 5 + 2.5, Math.floor(py / 5) * 5 + 2.5];
      }
  return null;
}

export function embark(st: GameState, fl: Fleet, formationIds: number[]): string | null {
  const used = fl.cargo.reduce((a, id) => a + (st.formations.find((f) => f.id === id)?.men ?? 0), 0);
  let cap = fleetCargo(fl) - used;
  for (const id of formationIds) {
    const f = st.formations.find((x) => x.id === id);
    if (!f || f.owner !== fl.owner) continue;
    if (Math.hypot(f.x - fl.x, f.y - fl.y) > 8) return `${f.name} must be within 8 km of the fleet to embark.`;
    if (f.men > cap) return `Not enough room: ${f.name} has ${Math.round(f.men)} men, ${Math.round(cap)} places left.`;
    cap -= f.men;
    f.embarked = fl.id; f.path = null; f.base = null; f.order = { type: "hold" };
    fl.cargo.push(f.id);
  }
  return null;
}

export function disembark(st: GameState, world: World, fl: Fleet): string | null {
  const land = nearestLand(world, fl.x, fl.y);
  if (!land) return "No coast within reach. Move the fleet next to land.";
  for (const id of fl.cargo) {
    const f = st.formations.find((x) => x.id === id);
    if (!f) continue;
    f.embarked = null;
    f.x = land[0] + ((f.id % 5) - 2) * 0.3; f.y = land[1] + ((f.id % 3) - 1) * 0.3;
    f.fatigue = Math.min(100, f.fatigue + 20);
  }
  fl.cargo = [];
  return null;
}

export function moveFleet(world: World, fl: Fleet, x: number, y: number): string | null {
  const p = world.path(fl.x, fl.y, x, y, "naval");
  if (!p) return "No sea route to that point.";
  fl.path = p.slice(1);
  return null;
}
