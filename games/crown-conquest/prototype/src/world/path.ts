// A* path finding on the terrain grid with reusable buffers.

import { CELL_KM, Heap, N8, T, type World } from "./world";

export const pathStats = { calls: 0, fails: 0, expanded: 0 };
export type PathMode = "foot" | "cavalry" | "road" | "naval" | "wild";

let cap = 0;
let g: Float32Array, came: Int32Array, stamp: Uint32Array, closed: Uint32Array;
let gen = 1;
let heap: Heap;

function ensure(n: number): void {
  if (cap >= n) return;
  cap = n;
  g = new Float32Array(n);
  came = new Int32Array(n);
  stamp = new Uint32Array(n);
  closed = new Uint32Array(n);
  heap = new Heap(1 << 16);
}

function cellCost(w: World, i: number, mode: PathMode): number {
  const t = w.terrain[i];
  if (mode === "naval") return t === T.Sea ? 1 : 0;
  if (mode === "road") {
    if (t === T.Sea || t === T.Lake || t === T.Peaks) return 0;
    let c = t === T.Mountains ? 6 : t === T.Hills ? 2.2 : t === T.Marsh ? 4 : t === T.DenseForest ? 2.2 : t === T.LightForest ? 1.4 : 1;
    if (w.river[i]) c += 3;
    if (w.road[i]) c *= 0.35;
    return 1 / c;
  }
  if (mode === "wild") {
    // raiders avoiding the roads: forest cover is welcome, roads and open farmland are shunned
    const sp = w.speedFactor(i, false);
    if (sp <= 0) return 0;
    return sp * (w.road[i] ? 0.45 : t === T.LightForest || t === T.DenseForest ? 1.35 : t === T.Farmland ? 0.8 : 1);
  }
  return w.speedFactor(i, mode === "cavalry");
}

/** Returns waypoints in km, or null if unreachable. maxKm limits the search window. */
export function findPath(w: World, ax: number, ay: number, bx: number, by: number, mode: PathMode, maxKm = 1400): [number, number][] | null {
  const { W, H } = w;
  ensure(W * H);
  gen++;
  heap.clear();
  const sx = Math.floor(ax / CELL_KM), sy = Math.floor(ay / CELL_KM);
  const tx = Math.floor(bx / CELL_KM), ty = Math.floor(by / CELL_KM);
  if (sx < 0 || sy < 0 || tx < 0 || ty < 0 || sx >= W || tx >= W || sy >= H || ty >= H) return null;
  let s = sy * W + sx, t = ty * W + tx;
  if (mode === "naval") {
    const ns = nearestSea(w, s), nt = nearestSea(w, t);
    if (ns < 0 || nt < 0) return null;
    s = ns; t = nt;
  }
  if (s === t) return [[bx, by]];
  if (mode !== "naval" && cellCost(w, t, mode) <= 0) return null;
  if (mode !== "naval" && (w.landmass[s] < 0 || w.landmass[s] !== w.landmass[t])) return null;
  const pad = Math.ceil(maxKm / CELL_KM / 3);
  const minX = Math.max(0, Math.min(sx, tx) - pad), maxX = Math.min(W - 1, Math.max(sx, tx) + pad);
  const minY = Math.max(0, Math.min(sy, ty) - pad), maxY = Math.min(H - 1, Math.max(sy, ty) + pad);
  const maxSpeed = mode === "road" ? 1 / 0.35 : mode === "naval" ? 1 : mode === "wild" ? 1.6 : 1.15; // inflated heuristic: faster, near-optimal
  const hw = mode === "road" ? 1.0 : 1.05;
  const h = (i: number) => {
    const x = i % W, y = (i / W) | 0;
    return (Math.hypot(x - tx, y - ty) / maxSpeed) * hw;
  };
  const dc = Math.hypot(sx - tx, sy - ty);
  const maxExpand = Math.min(300000, Math.max(4000, dc * dc * 6));
  g[s] = 0; stamp[s] = gen; came[s] = -1;
  heap.push(s, h(s));
  let found = false, expanded = 0;
  while (heap.size) {
    const i = heap.pop();
    if (closed[i] === gen) continue;
    closed[i] = gen;
    if (i === t) { found = true; break; }
    if (++expanded > maxExpand) break;
    const cx = i % W, cy = (i / W) | 0;
    const gi = g[i];
    for (const [dx, dy, l] of N8) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < minX || ny < minY || nx > maxX || ny > maxY) continue;
      const j = ny * W + nx;
      if (closed[j] === gen) continue;
      let sp = cellCost(w, j, mode);
      if (sp <= 0) continue;
      if (dx !== 0 && dy !== 0 && mode !== "naval") {
        // no diagonal squeezing between two impassable cells
        if (cellCost(w, cy * W + nx, mode) <= 0 && cellCost(w, ny * W + cx, mode) <= 0) continue;
      }
      const ng = gi + l / sp;
      if (stamp[j] !== gen || ng < g[j]) {
        stamp[j] = gen; g[j] = ng; came[j] = i;
        heap.push(j, ng + h(j));
      }
    }
  }
  pathStats.calls++; pathStats.expanded += expanded;
  if (!found) { pathStats.fails++; return null; }
  const cells: number[] = [];
  for (let i = t; i !== -1; i = came[i]) cells.push(i);
  cells.reverse();
  const pts: [number, number][] = cells.map((i) => [((i % W) + 0.5) * CELL_KM, (((i / W) | 0) + 0.5) * CELL_KM]);
  pts[0] = [ax, ay];
  pts[pts.length - 1] = [bx, by];
  return mode === "road" ? pts : smooth(w, pts, mode);
}

function nearestSea(w: World, i: number): number {
  if (w.terrain[i] === T.Sea) return i;
  const cx = i % w.W, cy = (i / w.W) | 0;
  let best = -1, bd = Infinity;
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= w.W || y >= w.H) continue;
      const j = y * w.W + x, d = dx * dx + dy * dy;
      if (w.terrain[j] === T.Sea && d < bd) { bd = d; best = j; }
    }
  return best;
}

/** Removes waypoints when the straight segment is no slower than the path it replaces. */
function smooth(w: World, pts: [number, number][], mode: PathMode): [number, number][] {
  const out: [number, number][] = [pts[0]];
  let a = 0;
  while (a < pts.length - 1) {
    let b = Math.min(pts.length - 1, a + 24);
    for (; b > a + 1; b--) if (clearLine(w, pts[a], pts[b], pts.slice(a, b + 1), mode)) break;
    out.push(pts[b]);
    a = b;
  }
  return out;
}

function clearLine(w: World, p: [number, number], q: [number, number], via: [number, number][], mode: PathMode): boolean {
  const cost = (x: number, y: number) => {
    const sp = cellCost(w, w.idx(x, y), mode);
    return sp <= 0 ? Infinity : 1 / sp;
  };
  const steps = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (CELL_KM * 0.5));
  let direct = 0;
  for (let s = 0; s < steps; s++) {
    const c = cost(p[0] + ((q[0] - p[0]) * (s + 0.5)) / steps, p[1] + ((q[1] - p[1]) * (s + 0.5)) / steps);
    if (!isFinite(c)) return false;
    direct += c * 0.5;
  }
  let path = 0;
  for (let k = 0; k + 1 < via.length; k++) {
    const l = Math.hypot(via[k + 1][0] - via[k][0], via[k + 1][1] - via[k][1]) / CELL_KM;
    path += cost(via[k + 1][0], via[k + 1][1]) * l;
  }
  return direct <= path * 1.02 + 0.01;
}
