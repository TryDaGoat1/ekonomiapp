// Walls as real obstacles: town walls (the drawn outline with its gates) and walls built on the
// map (palisades and stone walls with gates). Troops cannot walk through a wall. They pass
// through a gate that is open to them, through a hole knocked in the wall, or over it with
// ladders; otherwise they go around it or stop at it.
//
// A gate is open to its owner, allies and realms not at war with the owner. A town without
// a garrison leaves its gates open. Holes are opened by guns (several hits on one spot) or by
// troops hacking at a wooden palisade.

import type { World } from "../world/world";
import { atWar } from "./economy";
import { wallPlan } from "./townplan";
import type { GameState, Settlement, Structure } from "./types";

export type Pt = [number, number];

/** Half width of a gate and of a hole, km. */
export const GATE_HW = 0.012;
export const HOLE_HW = 0.011;
/** Distance kept from the wall at a passage, km. */
const STAND = 0.03;

// ---------------- town walls ----------------
export interface TownWall { id: number; pts: Pt[]; gates: number[]; cx: number; cy: number; ext: number }
const townCache = new Map<number, TownWall>();

export function townWall(world: World, s: Settlement): TownWall {
  let w = townCache.get(s.id);
  if (!w || w.cx !== s.x || w.cy !== s.y) {
    const p = wallPlan(world, s);
    const pts = p.wall.map(([x, y]) => [s.x + x, s.y + y] as Pt);
    w = { id: s.id, pts, gates: p.gates, cx: s.x, cy: s.y, ext: Math.max(...p.wall.map(([x, y]) => Math.hypot(x, y))) };
    townCache.set(s.id, w);
  }
  return w;
}

/** The town has standing walls (a palisade at least). */
export const townWalled = (s: Settlement): boolean => s.fort >= 1 && s.wallMax > 0 && s.wallHp > 0;

export const segDamage = (s: Settlement, j: number): number => s.wallDmg?.[j] ?? 0;
export const isHole = (s: Settlement, j: number): boolean => segDamage(s, j) >= 1;
/** A breach: a hole in the wall (or, in saves from before holes existed, walls below 35%). */
export const breached = (s: Settlement): boolean => !!s.wallDmg?.some((d) => d >= 1) || (s.wallMax > 0 && s.wallHp < s.wallMax * 0.35);

/** Older saves knew only a wall percentage: give a badly damaged wall one real hole. */
function legacyHole(world: World, s: Settlement): void {
  if (s.wallDmg?.some((d) => d >= 1) || !(s.wallMax > 0 && s.wallHp < s.wallMax * 0.35)) return;
  const n = townWall(world, s).pts.length;
  s.wallDmg = s.wallDmg ?? new Array(n).fill(0);
  s.wallDmg[(s.id * 7) % n] = 1;
}

/** Damage per hit on one stretch of wall: palisades splinter quickly, castle walls barely. */
export function hitPerShot(fort: number, gun: "cannon" | "catapult" | "trebuchet", starFort: boolean): number {
  const base = fort <= 1 ? 0.25 : fort === 2 ? 0.07 : 0.045;
  return base * (gun === "trebuchet" ? 1.5 : gun === "catapult" ? 0.5 : 1) * (starFort ? 0.7 : 1);
}

/** Damages one stretch of a town wall. Returns true if this opened a new hole. */
export function damageTownWall(world: World, s: Settlement, j: number, amount: number): boolean {
  const n = townWall(world, s).pts.length;
  if (!s.wallDmg || s.wallDmg.length !== n) s.wallDmg = new Array(n).fill(0);
  const was = s.wallDmg[j] >= 1;
  s.wallDmg[j] = Math.min(1.2, s.wallDmg[j] + amount);
  s.wallHp = Math.max(0.01, s.wallHp - s.wallMax * amount * 0.02);
  if (!was && s.wallDmg[j] >= 1) {
    // an open breach: the old siege rules use the 35% mark
    s.wallHp = Math.min(s.wallHp, s.wallMax * 0.34);
    return true;
  }
  return false;
}

/** Daily repairs while not besieged: holes are filled in about seven weeks. */
export function repairTownWall(s: Settlement): void {
  if (!s.wallDmg || s.siegeBy) return;
  let any = false;
  for (let j = 0; j < s.wallDmg.length; j++) if (s.wallDmg[j] > 0) { s.wallDmg[j] = Math.max(0, s.wallDmg[j] - 0.02); any = true; }
  if (!any) s.wallDmg = undefined;
}

export function insidePoly(pts: Pt[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

export function insideTown(world: World, s: Settlement, x: number, y: number): boolean {
  if (Math.abs(x - s.x) > 2 || Math.abs(y - s.y) > 2) return false;
  const w = townWall(world, s);
  if (Math.hypot(x - s.x, y - s.y) > w.ext) return false;
  return insidePoly(w.pts, x, y);
}

/** Gates open to this realm: its own, allied or neutral towns, or towns nobody defends. */
export function gateOpen(st: GameState, gateOwner: string, mover: string, undefended = false): boolean {
  if (mover === gateOwner || undefended) return true;
  if (mover === "rebels" || gateOwner === "rebels") return false;
  return !atWar(st, gateOwner, mover);
}

// ---------------- built walls ----------------
export const isBuiltWall = (b: Structure): boolean => (b.type === "palisade" || b.type === "stoneWall") && b.progress >= 1 && b.hp > 0;

export function damageBuiltWall(b: Structure, t: number, amount: number): boolean {
  const len = Math.max(0.001, Math.hypot(b.x2 - b.x, b.y2 - b.y));
  b.holes = b.holes ?? [];
  let h = b.holes.find((q) => Math.abs(q[0] - t) * len < HOLE_HW * 1.5);
  if (!h) { h = [Math.max(0, Math.min(1, t)), 0]; b.holes.push(h); }
  const was = h[1] >= 1;
  h[1] = Math.min(1.2, h[1] + amount);
  b.hp -= b.maxHp * amount * 0.02;
  return !was && h[1] >= 1;
}

// ---------------- crossings ----------------
export interface Passage { x: number; y: number; hw: number; kind: "gate" | "hole" }

/** One wall line as seen by a moving realm: its points, whether it is a closed ring, and where it can be passed. */
export interface Barrier {
  kind: "town" | "built";
  pts: Pt[];
  closed: boolean;
  passages: Passage[];
  town?: Settlement;
  walls?: Structure[]; // built: segment i is walls[i]
  /** For towns: whether this realm may climb it now (a storm with ladders has been ordered). */
  climb?: boolean;
}

export interface Crossing { b: Barrier; seg: number; t: number; x: number; y: number; open: boolean }

function segHit(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): [number, number] | null {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [t, u];
}

const open = (b: Barrier, x: number, y: number): boolean => b.passages.some((p) => Math.hypot(p.x - x, p.y - y) <= p.hw);

/** First wall crossed going from a to b, if any. */
export function firstCrossing(bars: Barrier[], ax: number, ay: number, bx: number, by: number): Crossing | null {
  let best: Crossing | null = null;
  for (const b of bars) {
    const n = b.pts.length, m = b.closed ? n : n - 1;
    for (let j = 0; j < m; j++) {
      const [cx, cy] = b.pts[j], [dx, dy] = b.pts[(j + 1) % n];
      const h = segHit(ax, ay, bx, by, cx, cy, dx, dy);
      if (!h || (best && h[0] >= best.t)) continue;
      const x = ax + (bx - ax) * h[0], y = ay + (by - ay) * h[0];
      best = { b, seg: j, t: h[0], x, y, open: open(b, x, y) };
    }
  }
  return best;
}

/** First wall crossed that may not be passed at the crossing point. */
export function firstBlock(bars: Barrier[], ax: number, ay: number, bx: number, by: number): Crossing | null {
  let best: Crossing | null = null;
  for (const b of bars) {
    const n = b.pts.length, m = b.closed ? n : n - 1;
    for (let j = 0; j < m; j++) {
      const [cx, cy] = b.pts[j], [dx, dy] = b.pts[(j + 1) % n];
      const h = segHit(ax, ay, bx, by, cx, cy, dx, dy);
      if (!h || (best && h[0] >= best.t)) continue;
      const x = ax + (bx - ax) * h[0], y = ay + (by - ay) * h[0];
      if (open(b, x, y)) continue;
      best = { b, seg: j, t: h[0], x, y, open: false };
    }
  }
  return best;
}

/**
 * Walls near a point as obstacles for one realm. `r` is the search radius in km.
 * Gates count as passages only if they are open to the mover.
 */
export function barriersNear(st: GameState, world: World, mover: string, x: number, y: number, r: number, grid?: Map<number, number[]>): Barrier[] {
  const out: Barrier[] = [];
  // towns
  const ids = grid ? (grid.get(Math.floor(x / 10) * 4096 + Math.floor(y / 10)) ?? []) : st.settlements.filter((s) => Math.abs(s.x - x) < r + 3 && Math.abs(s.y - y) < r + 3).map((s) => s.id);
  for (const id of ids) {
    const s = st.settlements[id];
    if (!townWalled(s) || Math.abs(s.x - x) > r + 2.5 || Math.abs(s.y - y) > r + 2.5) continue;
    const w = townWall(world, s);
    if (Math.hypot(s.x - x, s.y - y) > r + w.ext) continue;
    legacyHole(world, s);
    const passages: Passage[] = [];
    const gopen = gateOpen(st, s.controller, mover, s.garrison <= 0);
    if (gopen) for (const g of w.gates) passages.push({ x: w.pts[g][0], y: w.pts[g][1], hw: GATE_HW * 1.6, kind: "gate" });
    if (s.wallDmg) {
      for (let j = 0; j < w.pts.length; j++) if (s.wallDmg[j] >= 1) {
        const [ax, ay] = w.pts[j], [bx, by] = w.pts[(j + 1) % w.pts.length];
        passages.push({ x: (ax + bx) / 2, y: (ay + by) / 2, hw: Math.max(HOLE_HW, Math.hypot(bx - ax, by - ay) * 0.35), kind: "hole" });
      }
    }
    const climb = s.stormBy === mover && st.minute < (s.stormUntil ?? 0) && (st.kingdoms[mover]?.equip.siegeKit ?? 0) > 0;
    out.push({ kind: "town", pts: w.pts, closed: true, passages, town: s, climb });
  }
  // built walls, joined into chains
  const segs = st.structures.filter((b) => isBuiltWall(b) && Math.min(b.x, b.x2) < x + r && Math.max(b.x, b.x2) > x - r && Math.min(b.y, b.y2) < y + r && Math.max(b.y, b.y2) > y - r);
  if (segs.length) {
    const gates = st.structures.filter((b) => b.type === "gate" && b.progress >= 1 && b.hp > 0 && Math.abs(b.x - x) < r + 7 && Math.abs(b.y - y) < r + 7);
    for (const chain of chains(st, segs)) {
      const passages: Passage[] = [];
      for (const g of gates) if (gateOpen(st, g.owner, mover) && chain.walls.some((w) => distSeg(g.x, g.y, w.x, w.y, w.x2, w.y2) < 0.02)) passages.push({ x: g.x, y: g.y, hw: GATE_HW, kind: "gate" });
      for (const w of chain.walls) for (const [t, d] of w.holes ?? []) if (d >= 1) passages.push({ x: w.x + (w.x2 - w.x) * t, y: w.y + (w.y2 - w.y) * t, hw: HOLE_HW, kind: "hole" });
      out.push({ kind: "built", pts: chain.pts, closed: chain.closed, passages, walls: chain.walls });
    }
  }
  return out;
}

export function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12;
  const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(ax + u * dx - px, ay + u * dy - py);
}

const near2 = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;

/**
 * Joins wall segments that meet end to end into chains. A chain follows the full wall even
 * where segments lie outside the search box, so a detour goes around the whole wall.
 */
function chains(st: GameState, seed: Structure[]): { pts: Pt[]; walls: Structure[]; closed: boolean }[] {
  const all = st.structures.filter(isBuiltWall);
  const used = new Set<number>();
  const out: { pts: Pt[]; walls: Structure[]; closed: boolean }[] = [];
  for (const s0 of seed) {
    if (used.has(s0.id)) continue;
    used.add(s0.id);
    let pts: Pt[] = [[s0.x, s0.y], [s0.x2, s0.y2]];
    let walls: Structure[] = [s0];
    for (let dir = 0; dir < 2; dir++) {
      for (let guard = 0; guard < 400; guard++) {
        const end = dir === 0 ? pts[pts.length - 1] : pts[0];
        const nx = all.find((w) => !used.has(w.id) && (near2([w.x, w.y], end) || near2([w.x2, w.y2], end)));
        if (!nx) break;
        used.add(nx.id);
        const far: Pt = near2([nx.x, nx.y], end) ? [nx.x2, nx.y2] : [nx.x, nx.y];
        if (dir === 0) { pts.push(far); walls.push(nx); } else { pts = [far, ...pts]; walls = [nx, ...walls]; }
      }
    }
    const closed = pts.length > 3 && near2(pts[0], pts[pts.length - 1]);
    if (closed) pts = pts.slice(0, -1);
    out.push({ pts, walls, closed });
  }
  return out;
}

// ---------------- detours ----------------
export interface Waypoint { x: number; y: number; squeeze?: boolean; climb?: boolean }

const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax)) || 1;

/** Two points either side of a passage, the mover's side first. */
function through(c: Crossing, p: { x: number; y: number }, fx: number, fy: number, climb = false): Waypoint[] {
  const b = c.b, n = b.pts.length;
  // wall direction at the passage: the segment nearest to it
  let bj = 0, bd = Infinity;
  for (let j = 0; j < (b.closed ? n : n - 1); j++) {
    const d = distSeg(p.x, p.y, b.pts[j][0], b.pts[j][1], b.pts[(j + 1) % n][0], b.pts[(j + 1) % n][1]);
    if (d < bd) { bd = d; bj = j; }
  }
  const [ax, ay] = b.pts[bj], [bx, by] = b.pts[(bj + 1) % n];
  const l = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / l, ny = (bx - ax) / l;
  let sd = side(ax, ay, bx, by, fx, fy) * side(ax, ay, bx, by, ax + nx, ay + ny);
  // a curved town wall: the mover's side is inside or outside the town, not the side of one stretch
  if (b.kind === "town" && insidePoly(b.pts, p.x + nx * STAND * sd, p.y + ny * STAND * sd) !== insidePoly(b.pts, fx, fy)) sd = -sd;
  return [
    { x: p.x + nx * STAND * sd, y: p.y + ny * STAND * sd, squeeze: true, climb },
    { x: p.x - nx * STAND * sd, y: p.y - ny * STAND * sd, squeeze: true, climb },
  ];
}

const mod2pi = (a: number): number => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

function polyLen(pts: Pt[]): number { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; }

/**
 * A way past a wall that blocks the straight line from (fx, fy) to (tx, ty): through the
 * cheapest open passage, or around the end of the wall, or around a town that is only in the
 * way. Returns null when there is no way past (a closed wall without an open passage).
 */
export function detour(c: Crossing, fx: number, fy: number, tx: number, ty: number, canClimb: boolean): Waypoint[] | null {
  const b = c.b, n = b.pts.length;
  const cost = (p: { x: number; y: number }) => Math.hypot(p.x - fx, p.y - fy) + Math.hypot(tx - p.x, ty - p.y);
  let best: { w: Waypoint[]; cost: number } | null = null;
  const consider = (w: Waypoint[], extra: number) => { const k = extra; if (!best || k < best.cost) best = { w, cost: k }; };
  if (b.kind === "town") {
    const inF = insidePoly(b.pts, fx, fy), inT = insidePoly(b.pts, tx, ty);
    if (inF === inT) {
      // only in the way: walk around outside the wall, the shorter way
      const cx = b.town!.x, cy = b.town!.y;
      const out = (i: number): Waypoint => { const [x, y] = b.pts[i]; const d = Math.hypot(x - cx, y - cy) || 1; return { x: x + ((x - cx) / d) * 0.06, y: y + ((y - cy) / d) * 0.06 }; };
      // vertices between the mover's bearing and the goal's bearing, either way round the town
      const af = Math.atan2(fy - cy, fx - cx), dg = mod2pi(Math.atan2(ty - cy, tx - cx) - af);
      const da = b.pts.map(([x, y]) => mod2pi(Math.atan2(y - cy, x - cx) - af));
      const order = b.pts.map((_, i) => i);
      const fwd = order.filter((i) => da[i] > 0 && da[i] < dg).sort((p, q) => da[p] - da[q]).map(out);
      const bwd = order.filter((i) => da[i] > dg).sort((p, q) => da[q] - da[p]).map(out);
      const len = (w: Waypoint[]) => polyLen([[fx, fy], ...w.map((p) => [p.x, p.y] as Pt), [tx, ty]]);
      consider(len(fwd) < len(bwd) ? fwd : bwd, Math.min(len(fwd), len(bwd)));
    }
    for (const p of b.passages) if (inF !== inT || p.kind === "gate") consider(through(c, p, fx, fy), cost(p));
    if (!best && canClimb && b.climb && inF !== inT) consider(through(c, { x: c.x, y: c.y }, fx, fy, true), cost(c));
    return best ? (best as { w: Waypoint[] }).w : null;
  }
  // built wall
  for (const p of b.passages) consider(through(c, p, fx, fy), cost(p));
  if (!b.closed) {
    // around either end, keeping to the mover's side of the wall
    const s0 = side(b.pts[c.seg][0], b.pts[c.seg][1], b.pts[c.seg + 1][0], b.pts[c.seg + 1][1], fx, fy);
    const pushed = (i: number): Waypoint => {
      const a0 = b.pts[Math.max(0, i - 1)], a1 = b.pts[Math.max(1, i)];
      const l = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) || 1;
      return { x: b.pts[i][0] - ((a1[1] - a0[1]) / l) * 0.03 * s0, y: b.pts[i][1] + ((a1[0] - a0[0]) / l) * 0.03 * s0 };
    };
    for (const dir of [1, -1]) {
      const w: Waypoint[] = [];
      let i = dir > 0 ? c.seg + 1 : c.seg;
      for (; i > 0 && i < n - 1; i += dir) w.push(pushed(i));
      // past the end of the wall
      const end = b.pts[i], prev = b.pts[i - dir];
      const l = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
      w.push({ x: end[0] + ((end[0] - prev[0]) / l) * 0.05, y: end[1] + ((end[1] - prev[1]) / l) * 0.05 });
      consider(w, polyLen([[fx, fy], ...w.map((p) => [p.x, p.y] as Pt), [tx, ty]]));
    }
  }
  if (canClimb) consider(through(c, { x: c.x, y: c.y }, fx, fy, true), cost(c) + 0.6);
  return best ? (best as { w: Waypoint[] }).w : null;
}
