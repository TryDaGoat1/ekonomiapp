// Player- and AI-placed military structures: walls, towers, forts, depots, bridges, ports.

import type { ResId } from "../data/goods";
import { fmt } from "../core/format";
import { T, type World } from "../world/world";
import { note } from "./battle";
import { hasAccess } from "./control";
import { addLedger } from "./military";
import type { GameState, Kingdom, Structure, StructureType } from "./types";

export interface StructDef {
  name: string;
  line: boolean; // placed point-to-point, costs per km
  gold: number;
  res: Partial<Record<ResId, number>>;
  labour: number; // worker-days (per km for lines)
  hp: number; // per km for lines
  desc: string;
  field: boolean; // may be built near own troops outside own territory
}

export const STRUCTS: Record<StructureType, StructDef> = {
  palisade: { name: "Wooden palisade", line: true, gold: 40, res: { wood: 120 }, labour: 400, hp: 900, field: true, desc: "Blocks all movement: enemies must go around, break it or climb it; your own troops need a gate. Covers defenders behind it (×1.6). Per km." },
  stoneWall: { name: "Stone wall", line: true, gold: 160, res: { stone: 320 }, labour: 1600, hp: 4000, field: false, desc: "Strong wall: blocks all movement except through your gates, hard to break. Covers defenders (×2.2). Per km." },
  trench: { name: "Defensive trench", line: true, gold: 20, res: {}, labour: 300, hp: 99999, field: true, desc: "Earthworks giving cover (×1.3). Per km." },
  gate: { name: "Gate", line: false, gold: 20, res: { wood: 20, iron: 2 }, labour: 60, hp: 300, field: true, desc: "Placed on your own wall. Your troops (and allies) march through it; enemies cannot." },
  watchtower: { name: "Watchtower", line: false, gold: 60, res: { wood: 40, stone: 20 }, labour: 200, hp: 200, field: true, desc: "Sees 32 km." },
  tower: { name: "Defensive tower", line: false, gold: 150, res: { stone: 120 }, labour: 600, hp: 1200, field: false, desc: "Sees 22 km; a formation inside gains ×1.6 cover." },
  fort: { name: "Fort", line: false, gold: 600, res: { wood: 200, stone: 300 }, labour: 3000, hp: 3000, field: false, desc: "Strongpoint: ×2 cover, supply for 15 km." },
  castle: { name: "Castle", line: false, gold: 3000, res: { stone: 1500, iron: 40 }, labour: 15000, hp: 9000, field: false, desc: "Major fortress: ×2.6 cover, supply for 15 km." },
  depot: { name: "Supply depot", line: false, gold: 100, res: { wood: 60 }, labour: 300, hp: 400, field: true, desc: "Supplies armies within 45 km from the royal granaries." },
  camp: { name: "Military camp", line: false, gold: 40, res: { wood: 30 }, labour: 100, hp: 300, field: true, desc: "Field camp: light cover, supply for 15 km." },
  barracks: { name: "Barracks", line: false, gold: 300, res: { wood: 80, stone: 60 }, labour: 800, hp: 800, field: false, desc: "Formations drilling within 25 km train 30% faster." },
  trainingGround: { name: "Training ground", line: false, gold: 200, res: { wood: 40 }, labour: 400, hp: 300, field: false, desc: "Training cap +10 for formations within 25 km." },
  bridge: { name: "Bridge", line: false, gold: 150, res: { wood: 60, stone: 40 }, labour: 500, hp: 600, field: true, desc: "Must be placed on a river. Removes the crossing penalty." },
  port: { name: "Port", line: false, gold: 400, res: { wood: 150, stone: 100 }, labour: 1200, hp: 800, field: false, desc: "Coastal. Turns a nearby settlement into a port (trade +40%)." },
  shipyard: { name: "Shipyard", line: false, gold: 500, res: { wood: 200 }, labour: 1500, hp: 800, field: false, desc: "Coastal. Required to build ships." },
};

export function structureCost(type: StructureType, x: number, y: number, x2: number, y2: number): { gold: number; res: Partial<Record<ResId, number>>; labour: number; hp: number; km: number } {
  const d = STRUCTS[type];
  const km = d.line ? Math.max(0.05, Math.hypot(x2 - x, y2 - y)) : 1;
  const res: Partial<Record<ResId, number>> = {};
  for (const [r, n] of Object.entries(d.res)) res[r as ResId] = Math.ceil((n ?? 0) * km);
  return { gold: Math.ceil(d.gold * km), res, labour: Math.ceil(d.labour * km), hp: Math.ceil(d.hp * km), km };
}

export function validatePlacement(st: GameState, world: World, k: Kingdom, type: StructureType, x: number, y: number, x2: number, y2: number): string[] {
  const errs: string[] = [];
  const d = STRUCTS[type];
  const c = structureCost(type, x, y, x2, y2);
  if (k.gold < c.gold) errs.push(`Not enough gold: need ${fmt(c.gold)}, have ${fmt(k.gold)}.`);
  for (const [r, n] of Object.entries(c.res)) if (k.stock[r as ResId] < (n ?? 0)) errs.push(`Insufficient ${r}: need ${fmt(n ?? 0)}, have ${fmt(k.stock[r as ResId])}.`);
  if (d.line && c.km > 6) errs.push("A wall section may be at most 6 km long.");
  const pts: [number, number][] = d.line ? [[x, y], [x2, y2], [(x + x2) / 2, (y + y2) / 2]] : [[x, y]];
  for (const [px, py] of pts) {
    const t = world.terrainAt(px, py);
    if (t === T.Sea || t === T.Lake) { errs.push("Construction location is invalid: water."); break; }
    if (t === T.Peaks) { errs.push("Construction location is invalid: impassable peaks."); break; }
  }
  const r = world.regionAt(x, y);
  const own = r >= 0 && hasAccess(st, k.id, st.settlements[r].controller) && st.settlements[r].controller === k.id;
  const troops = st.formations.some((f) => f.owner === k.id && Math.hypot(f.x - x, f.y - y) < 3);
  if (!own && !(d.field && troops)) errs.push(d.field ? "Must be in your territory or within 3 km of your troops." : "Must be built inside your own territory.");
  if (type === "bridge" && !world.river[world.idx(x, y)]) errs.push("A bridge must be placed on a river.");
  if (type === "gate" && !wallUnder(st, k.id, x, y)) errs.push("A gate must be placed on one of your own walls or palisades.");
  if ((type === "port" || type === "shipyard") && world.coastDist[world.idx(x, y)] > 2) errs.push("Must be placed on the coast.");
  if ((type === "barracks" || type === "trainingGround" || type === "shipyard") && !st.settlements.some((s) => s.controller === k.id && Math.hypot(s.x - x, s.y - y) < 25)) errs.push("Must be within 25 km of one of your settlements.");
  return errs;
}

export function placeStructure(st: GameState, world: World, k: Kingdom, type: StructureType, x: number, y: number, x2 = x, y2 = y): Structure | string[] {
  const errs = validatePlacement(st, world, k, type, x, y, x2, y2);
  if (errs.length) return errs;
  const c = structureCost(type, x, y, x2, y2);
  k.gold -= c.gold;
  addLedger(k, "expense", "Construction", c.gold);
  for (const [r, n] of Object.entries(c.res)) k.stock[r as ResId] -= n ?? 0;
  if (type === "gate") { const w = wallUnder(st, k.id, x, y)!; [x, y] = w; x2 = x; y2 = y; } // snap onto the wall line
  const s: Structure = { id: st.nextId++, owner: k.id, type, x, y, x2: STRUCTS[type].line ? x2 : x, y2: STRUCTS[type].line ? y2 : y, hp: c.hp * 0.1, maxHp: c.hp, progress: 0, labour: c.labour };
  st.structures.push(s);
  return s;
}

export function buildRate(st: GameState, k: Kingdom, s: Structure): number {
  // crews: civilian builders plus soldiers within 2 km helping
  let r = 120 * (k.tech.includes("masonry") ? 1.25 : 1);
  for (const f of st.formations) if (f.owner === k.id && !f.path && Math.hypot(f.x - s.x, f.y - s.y) < 2) r += f.men * 0.3;
  return r;
}

export function dailyConstruction(st: GameState, world: World): void {
  for (const s of st.structures) {
    const k = st.kingdoms[s.owner];
    if (!k) continue;
    if (s.progress < 1) {
      const total = s.labour / Math.max(0.0001, 1 - s.progress);
      const rate = buildRate(st, k, s);
      s.labour = Math.max(0, s.labour - rate);
      s.progress = total > 0 ? 1 - s.labour / total : 1;
      s.hp = Math.max(s.hp, s.maxHp * s.progress);
      if (s.labour <= 0) {
        s.progress = 1;
        s.hp = s.maxHp;
        applyStructure(st, world, s);
        if (k.player) note(st, 1, "construction", `${STRUCTS[s.type].name} completed.`, s.x, s.y);
      }
    } else if (s.hp < s.maxHp && s.hp > 0) s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.01);
  }
  st.structures = st.structures.filter((s) => s.hp > 0 || s.progress < 1);
}

/** World-altering effects of completed structures. Also re-applied after loading a save. */
export function applyStructure(st: GameState, world: World, s: Structure): void {
  if (s.progress < 1) return;
  if (s.type === "bridge") { const i = world.idx(s.x, s.y); world.bridge[i] = 1; world.road[i] = 1; }
  if (s.type === "port") {
    const near = st.settlements.filter((x) => Math.hypot(x.x - s.x, x.y - s.y) < 25).sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
    if (near) near.port = true;
  }
}

export function structureAt(st: GameState, x: number, y: number, r: number): Structure | undefined {
  return st.structures.find((s) => {
    if (s.x === s.x2 && s.y === s.y2) return Math.hypot(s.x - x, s.y - y) < r;
    const dx = s.x2 - s.x, dy = s.y2 - s.y, l2 = dx * dx + dy * dy;
    const u = Math.max(0, Math.min(1, ((x - s.x) * dx + (y - s.y) * dy) / l2));
    return Math.hypot(s.x + u * dx - x, s.y + u * dy - y) < r;
  });
}

/** The nearest point on one of the realm's walls within 60 m, if any (gates sit on walls). */
export function wallUnder(st: GameState, owner: string, x: number, y: number): [number, number] | null {
  let best: [number, number] | null = null, bd = 0.06;
  for (const w of st.structures) {
    if (w.owner !== owner || (w.type !== "palisade" && w.type !== "stoneWall")) continue;
    const dx = w.x2 - w.x, dy = w.y2 - w.y, l2 = dx * dx + dy * dy || 1e-12;
    const u = Math.max(0, Math.min(1, ((x - w.x) * dx + (y - w.y) * dy) / l2));
    const px = w.x + u * dx, py = w.y + u * dy, d = Math.hypot(px - x, py - y);
    if (d < bd) { bd = d; best = [px, py]; }
  }
  return best;
}
