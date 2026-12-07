// Player orders to groups of formations: spreads units into a line around the target,
// keeping ranged troops in front, cavalry on the wings and guns and wagons behind.

import { isCavalry, isRanged } from "../data/units";
import { pathTo } from "../sim/battle";
import { footprint } from "../sim/military";
import type { Formation, GameState, OrderType } from "../sim/types";
import type { World } from "../world/world";

const rank = (f: Formation) => (isRanged(f.role) && f.guns === 0 ? 0 : isCavalry(f.role) ? 2 : f.guns > 0 || f.wagons > 0 ? 3 : 1);

/** Lays formations out along a line from (x0,y0) to (x1,y1), facing perpendicular (to the left of the drag direction). */
export function lineOrder(st: GameState, world: World, fs: Formation[], x0: number, y0: number, x1: number, y1: number, type: OrderType = "move"): string | null {
  if (!fs.length) return null;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const facing = ang - Math.PI / 2;
  const sorted = [...fs].sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  const front = sorted.filter((f) => rank(f) <= 1), back = sorted.filter((f) => rank(f) === 3), wings = sorted.filter((f) => rank(f) === 2);
  const widths = front.map((f) => footprint(f)[0]);
  const total = widths.reduce((a, b) => a + b, 0) + Math.max(0, front.length - 1) * 0.03;
  const scale = len > total ? len / total : 1;
  let pos = -Math.max(len, total) / 2;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const ux = Math.cos(ang), uy = Math.sin(ang), fx = Math.cos(facing), fy = Math.sin(facing);
  let fail = 0;
  const place = (f: Formation, along: number, fwd: number) => {
    const tx = cx + ux * along + fx * fwd, ty = cy + uy * along + fy * fwd;
    if (!assign(world, f, type, tx, ty, facing)) fail++;
  };
  front.forEach((f, i) => { const w = widths[i] * scale; place(f, pos + w / 2, isRanged(f.role) ? 0.08 : 0); pos += w + 0.03 * scale; });
  const half = Math.max(len, total) / 2;
  wings.forEach((f, i) => place(f, (i % 2 ? 1 : -1) * (half + 0.15 + Math.floor(i / 2) * 0.2), -0.05));
  back.forEach((f, i) => place(f, (i - (back.length - 1) / 2) * 0.12, -0.35));
  return fail ? `${fail} formation${fail > 1 ? "s" : ""} found no land route.` : null;
}

/** Group move to a point, keeping the group's current relative arrangement when it is compact,
 * otherwise forming a line facing the direction of travel. */
export function groupOrder(st: GameState, world: World, fs: Formation[], x: number, y: number, type: OrderType = "move", target?: number): string | null {
  if (!fs.length) return null;
  const cx = fs.reduce((a, f) => a + f.x, 0) / fs.length, cy = fs.reduce((a, f) => a + f.y, 0) / fs.length;
  const dist = Math.hypot(x - cx, y - cy);
  const dir = Math.atan2(y - cy, x - cx);
  if (fs.length === 1) {
    return assign(world, fs[0], type, x, y, dist > 0.05 ? dir : fs[0].facing, target) ? null : `${fs[0].name}: no land route.`;
  }
  const spread = Math.max(...fs.map((f) => Math.hypot(f.x - cx, f.y - cy)));
  let fail = 0;
  if (spread < 2.5 && dist < 30) {
    for (const f of fs) if (!assign(world, f, type, x + (f.x - cx), y + (f.y - cy), dir, target)) fail++;
  } else {
    const w = fs.reduce((a, f) => a + footprint(f)[0], 0) + fs.length * 0.03;
    const px = Math.cos(dir + Math.PI / 2), py = Math.sin(dir + Math.PI / 2);
    const r = lineOrder(st, world, fs, x - (px * w) / 2, y - (py * w) / 2, x + (px * w) / 2, y + (py * w) / 2, type);
    if (r) return r;
    if (target != null) for (const f of fs) f.order.target = target;
  }
  return fail ? `${fail} formation${fail > 1 ? "s" : ""} found no land route.` : null;
}

function assign(world: World, f: Formation, type: OrderType, x: number, y: number, facing: number, target?: number): boolean {
  f.order = { type, x, y, facing, target };
  f.path = null;
  f.barrage = null;
  f.drilling = false;
  if (f.base != null && Math.hypot(x - f.x, y - f.y) > 0.05) f.base = null;
  if (Math.hypot(x - f.x, y - f.y) < 0.02) { f.facing = facing; return true; }
  const ok = pathTo({ world }, f, x, y);
  if (!ok) { f.order = { type: "hold" }; return false; }
  if (f.shape !== "column" && Math.hypot(x - f.x, y - f.y) > 15 && !isCavalry(f.role)) f.shape = "column";
  return true;
}

export function targetOrder(fs: Formation[], type: "attack" | "charge" | "pursue" | "follow" | "guard" | "escort", target: Formation): void {
  fs.forEach((f, i) => {
    if (f.id === target.id) return;
    f.order = { type, target: target.id, offset: type === "follow" || type === "escort" || type === "guard" ? [-0.25 - 0.12 * i, ((i % 3) - 1) * 0.15] : undefined };
    f.path = null;
    f.drilling = false;
    f.base = null;
    f.barrage = null;
  });
}

export function simpleOrder(fs: Formation[], type: "hold" | "defend" | "fortify" | "retreat" | "regroup"): void {
  for (const f of fs) {
    f.order = type === "defend" || type === "hold" || type === "fortify" ? { type, x: f.x, y: f.y, facing: f.facing } : { type };
    f.path = null;
    f.barrage = null;
    f.drilling = false;
  }
}

export function patrolOrder(world: World, fs: Formation[], pts: [number, number][]): void {
  for (const f of fs) {
    f.barrage = null;
    f.order = { type: "patrol", points: pts.map(([x, y]) => [x, y]), patrolIdx: 0 };
    f.path = null; f.base = null; f.drilling = false;
    void world;
  }
}

export function faceOrder(fs: Formation[], facing: number): void {
  for (const f of fs) { f.facing = facing; if (f.order.facing != null) f.order.facing = facing; }
}

/**
 * Area fire: missile troops and guns rain on a circle or along a line until ordered otherwise.
 * Out of range they first walk forward until the area is in range. Anyone inside the area is hit,
 * your own men included.
 */
export function barrageOrder(fs: Formation[], x: number, y: number, shape: "circle" | "line"): number {
  let n = 0;
  for (const f of fs) {
    if (!isRanged(f.role) || f.ammo <= 0) continue;
    const ang = Math.atan2(y - f.y, x - f.x) + Math.PI / 2; // a line faces the shooters
    f.barrage = { x, y, shape, ang };
    f.order = { type: "hold", x: f.x, y: f.y, facing: Math.atan2(y - f.y, x - f.x) };
    f.path = null; f.drilling = false; f.fire = "atWill";
    n++;
  }
  return n;
}
