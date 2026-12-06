// Static world: terrain grid, elevation, rivers, roads and administrative regions.
// Regenerated deterministically from data + seed, never stored in saves.

import { fbm, valueNoise } from "../core/rng";
import { BOUNDS, LAND, MARSHES, RIDGES, RIVERS, STEPPES, WATER, type LL } from "../data/geography";
import { KINGDOMS, type SettlementKind } from "../data/kingdoms";
import { findPath, type PathMode } from "./path";

export const CELL_KM = 5;
const KM_PER_LAT = 111;
const KM_PER_LON = 111 * Math.cos((48.5 * Math.PI) / 180);

export enum T {
  Sea = 0, Lake, Plains, Farmland, LightForest, DenseForest, Hills, Mountains, Peaks, Marsh, Steppe,
}

export const TERRAIN_NAME: Record<T, string> = {
  [T.Sea]: "Sea", [T.Lake]: "Lake", [T.Plains]: "Plains", [T.Farmland]: "Farmland", [T.LightForest]: "Light forest",
  [T.DenseForest]: "Dense forest", [T.Hills]: "Hills", [T.Mountains]: "Mountains", [T.Peaks]: "Impassable peaks",
  [T.Marsh]: "Marsh", [T.Steppe]: "Steppe",
};

export interface SiteDef {
  idx: number;
  kingdom: string;
  name: string;
  kind: SettlementKind;
  capital: boolean;
  x: number;
  y: number;
  port: boolean;
}

export interface RegionStats {
  cells: number;
  fertile: number; // farmable cells weighted
  forest: number;
  hills: number;
  mountains: number;
  steppe: number;
  marsh: number;
  coast: boolean;
  river: boolean;
}

export const lonLatToKm = (lon: number, lat: number): [number, number] => [
  (lon - BOUNDS.lonMin) * KM_PER_LON,
  (BOUNDS.latMax - lat) * KM_PER_LAT,
];

const PASSES: LL[] = [
  [11.5, 47.0], [8.57, 46.55], [6.9, 45.25], [7.17, 45.87], [9.33, 46.5], [-1.32, 43.01], [-0.52, 42.8], [1.7, 42.5],
  [13.6, 47.45], [10.1, 62.0], [8.5, 60.6], [24.6, 45.6], [22.4, 44.65], [23.5, 49.0], [19.0, 42.9], [26.3, 42.8],
  [24.1, 42.9], [34.8, 37.3], [36.9, 37.5], [15.0, 47.6], [12.6, 47.2],
];

export class World {
  readonly W: number;
  readonly H: number;
  readonly widthKm: number;
  readonly heightKm: number;
  readonly terrain: Uint8Array;
  readonly elev: Float32Array;
  readonly river: Uint8Array;
  readonly road: Uint8Array;
  readonly bridge: Uint8Array;
  readonly region: Int16Array;
  readonly coastDist: Uint8Array; // distance to sea in cells, capped
  readonly landmass: Int32Array; // connected passable land id, -1 for water and peaks
  readonly sites: SiteDef[] = [];
  readonly regionStats: RegionStats[] = [];
  readonly riverLines: [number, number][][] = [];
  readonly roadLines: [number, number][][] = [];
  readonly coastLines: [number, number][][] = [];

  constructor(readonly seed: number) {
    this.widthKm = (BOUNDS.lonMax - BOUNDS.lonMin) * KM_PER_LON;
    this.heightKm = (BOUNDS.latMax - BOUNDS.latMin) * KM_PER_LAT;
    this.W = Math.ceil(this.widthKm / CELL_KM);
    this.H = Math.ceil(this.heightKm / CELL_KM);
    const n = this.W * this.H;
    this.terrain = new Uint8Array(n);
    this.elev = new Float32Array(n);
    this.river = new Uint8Array(n);
    this.road = new Uint8Array(n);
    this.bridge = new Uint8Array(n);
    this.region = new Int16Array(n).fill(-1);
    this.coastDist = new Uint8Array(n);
    this.landmass = new Int32Array(n).fill(-1);
    this.generate();
  }

  // ---------- queries ----------
  idx(x: number, y: number): number {
    const cx = Math.min(this.W - 1, Math.max(0, Math.floor(x / CELL_KM)));
    const cy = Math.min(this.H - 1, Math.max(0, Math.floor(y / CELL_KM)));
    return cy * this.W + cx;
  }
  terrainAt(x: number, y: number): T {
    return this.terrain[this.idx(x, y)];
  }
  isWater(x: number, y: number): boolean {
    const t = this.terrainAt(x, y);
    return t === T.Sea || t === T.Lake;
  }
  /** Elevation 0..1 with sub-cell detail for tactical use. */
  elevAt(x: number, y: number): number {
    const fx = x / CELL_KM - 0.5, fy = y / CELL_KM - 0.5;
    const x0 = Math.max(0, Math.min(this.W - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(this.H - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
    const i = y0 * this.W + x0, e = this.elev;
    const base = (e[i] * (1 - tx) + e[i + 1] * tx) * (1 - ty) + (e[i + this.W] * (1 - tx) + e[i + this.W + 1] * tx) * ty;
    const t = this.terrain[this.idx(x, y)];
    const amp = t === T.Hills ? 0.05 : t === T.Mountains || t === T.Peaks ? 0.08 : t === T.Sea || t === T.Lake ? 0 : 0.015;
    return base + (valueNoise(x / 1.3, y / 1.3, this.seed + 7) - 0.5) * amp + (valueNoise(x / 0.45, y / 0.45, this.seed + 9) - 0.5) * amp * 0.4;
  }
  heightM(x: number, y: number): number {
    return Math.max(0, this.elevAt(x, y)) * 3200;
  }
  /** Speed factor 0..~1.6. 0 = impassable. */
  speedFactor(i: number, cavalry: boolean): number {
    const t = this.terrain[i];
    let s: number;
    switch (t) {
      case T.Sea: case T.Lake: case T.Peaks: return 0;
      case T.Plains: case T.Farmland: s = 1; break;
      case T.Steppe: s = 1.05; break;
      case T.LightForest: s = cavalry ? 0.6 : 0.72; break;
      case T.DenseForest: s = cavalry ? 0.3 : 0.45; break;
      case T.Hills: s = cavalry ? 0.6 : 0.7; break;
      case T.Mountains: s = cavalry ? 0.22 : 0.33; break;
      case T.Marsh: s = cavalry ? 0.22 : 0.35; break;
      default: s = 1;
    }
    if (this.river[i] && !this.bridge[i] && !this.road[i]) s *= 0.4;
    if (this.road[i]) s = Math.max(s * 1.7, t === T.Mountains ? 0.75 : 1.45);
    return s;
  }
  regionAt(x: number, y: number): number {
    return this.region[this.idx(x, y)];
  }
  path(ax: number, ay: number, bx: number, by: number, mode: PathMode): [number, number][] | null {
    return findPath(this, ax, ay, bx, by, mode);
  }

  // ---------- generation ----------
  private generate(): void {
    const t0 = performance.now();
    this.rasterize();
    this.buildElevation();
    this.buildRivers();
    this.classify();
    this.buildCoast();
    this.placeSites();
    this.buildLandmasses();
    this.buildRegions();
    this.buildRoads();
    this.buildStats();
    this.traceCoastLines();
    (globalThis as { __worldGenMs?: number }).__worldGenMs = performance.now() - t0;
  }

  private km(p: LL): [number, number] {
    return lonLatToKm(p[0], p[1]);
  }

  private fillPolygon(poly: LL[], value: number): void {
    const pts = poly.map((p) => this.km(p));
    const { W, H } = this;
    for (let cy = 0; cy < H; cy++) {
      const y = (cy + 0.5) * CELL_KM;
      const xs: number[] = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if (yi > y !== yj > y) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil(xs[k] / CELL_KM - 0.5));
        const c1 = Math.min(W - 1, Math.floor(xs[k + 1] / CELL_KM - 0.5));
        for (let cx = c0; cx <= c1; cx++) this.terrain[cy * W + cx] = value;
      }
    }
  }

  private rasterize(): void {
    this.terrain.fill(T.Sea);
    for (const p of LAND) this.fillPolygon(p, T.Plains);
    for (const p of WATER) this.fillPolygon(p, 255);
    // inland water bodies enclosed by land are lakes; seas (Black Sea etc.) are named in WATER but count as sea
    for (let i = 0; i < this.terrain.length; i++) if (this.terrain[i] === 255) this.terrain[i] = T.Sea;
    WATER.slice(5).forEach((p) => {
      // lakes: re-mark
      const pts = p.map((q) => this.km(q));
      const minX = Math.min(...pts.map((q) => q[0])), maxX = Math.max(...pts.map((q) => q[0]));
      const minY = Math.min(...pts.map((q) => q[1])), maxY = Math.max(...pts.map((q) => q[1]));
      for (let cy = Math.floor(minY / CELL_KM); cy <= Math.ceil(maxY / CELL_KM); cy++)
        for (let cx = Math.floor(minX / CELL_KM); cx <= Math.ceil(maxX / CELL_KM); cx++) {
          if (cx < 0 || cy < 0 || cx >= this.W || cy >= this.H) continue;
          const i = cy * this.W + cx;
          if (this.terrain[i] === T.Sea && pointInPoly((cx + 0.5) * CELL_KM, (cy + 0.5) * CELL_KM, pts)) this.terrain[i] = T.Lake;
        }
    });
  }

  private forEachNearPolyline(pts: [number, number][], radius: number, fn: (i: number, d: number, t: number) => void): void {
    const { W, H } = this;
    let total = 0;
    const segLen = pts.slice(1).map((p, k) => Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1]));
    segLen.forEach((l) => (total += l));
    const best = new Map<number, [number, number]>();
    let acc = 0;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
      const minX = Math.max(0, Math.floor((Math.min(ax, bx) - radius) / CELL_KM));
      const maxX = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + radius) / CELL_KM));
      const minY = Math.max(0, Math.floor((Math.min(ay, by) - radius) / CELL_KM));
      const maxY = Math.min(H - 1, Math.ceil((Math.max(ay, by) + radius) / CELL_KM));
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      for (let cy = minY; cy <= maxY; cy++)
        for (let cx = minX; cx <= maxX; cx++) {
          const px = (cx + 0.5) * CELL_KM, py = (cy + 0.5) * CELL_KM;
          const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
          const d = Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
          if (d > radius) continue;
          const i = cy * W + cx;
          const t = total > 0 ? (acc + u * segLen[k]) / total : 0;
          const prev = best.get(i);
          if (!prev || d < prev[0]) best.set(i, [d, t]);
        }
      acc += segLen[k];
    }
    best.forEach(([d, t], i) => fn(i, d, t));
  }

  private buildElevation(): void {
    const { W, H, elev, terrain, seed } = this;
    for (let cy = 0; cy < H; cy++)
      for (let cx = 0; cx < W; cx++) {
        const i = cy * W + cx;
        if (terrain[i] !== T.Plains) { elev[i] = -0.05; continue; }
        const x = cx * CELL_KM, y = cy * CELL_KM;
        elev[i] = 0.03 + 0.1 * fbm(x / 260, y / 260, 3, seed) + 0.14 * Math.max(0, fbm(x / 70, y / 70, 3, seed + 3) - 0.55);
      }
    for (const r of RIDGES) {
      const pts = r.pts.map((p) => this.km(p));
      this.forEachNearPolyline(pts, r.w, (i, d) => {
        if (terrain[i] !== T.Plains) return;
        const cx = i % W, cy = (i / W) | 0;
        const q = d / r.w;
        const prof = Math.pow(Math.max(0, 1 - q * q), 1.4);
        const rough = 0.55 + 0.7 * fbm(cx * CELL_KM / 35, cy * CELL_KM / 35, 4, seed + 11);
        elev[i] = Math.max(elev[i], elev[i] * 0.5 + r.h * prof * rough);
      });
    }
    for (const p of PASSES) {
      const [px, py] = this.km(p);
      this.forEachNearPolyline([[px, py], [px + 0.01, py]], 14, (i) => {
        if (elev[i] > 0.5) elev[i] = 0.5;
      });
    }
  }

  private buildRivers(): void {
    for (const r of RIVERS) {
      let pts = r.pts.map((p) => this.km(p));
      for (let k = 0; k < 2; k++) pts = chaikin(pts);
      // gentle meanders
      pts = pts.map(([x, y], k) => (k === 0 || k === pts.length - 1 ? [x, y] : [x + (valueNoise(x / 40, y / 40, this.seed + 21) - 0.5) * 9, y + (valueNoise(x / 40, y / 40, this.seed + 22) - 0.5) * 9]));
      this.riverLines.push(pts as [number, number][]);
      for (let k = 0; k + 1 < pts.length; k++) {
        const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL_KM * 0.4));
        for (let s = 0; s <= steps; s++) {
          const x = ax + ((bx - ax) * s) / steps, y = ay + ((by - ay) * s) / steps;
          const i = this.idx(x, y);
          if (this.terrain[i] === T.Plains) {
            this.river[i] = 1;
            this.elev[i] = Math.min(this.elev[i], 0.35) * 0.85;
          }
        }
      }
    }
  }

  private classify(): void {
    const { W, H, elev, terrain, seed } = this;
    const marshPts = MARSHES.map((m) => ({ c: this.km(m.c), r: m.r }));
    const steppePts = STEPPES.map((m) => ({ c: this.km(m.c), r: m.r }));
    const [, africaY] = lonLatToKm(0, 37.2);
    for (let cy = 0; cy < H; cy++)
      for (let cx = 0; cx < W; cx++) {
        const i = cy * W + cx;
        if (terrain[i] !== T.Plains) continue;
        const x = (cx + 0.5) * CELL_KM, y = (cy + 0.5) * CELL_KM;
        const e = elev[i];
        if (e > 0.7) { terrain[i] = T.Peaks; continue; }
        if (e > 0.4) { terrain[i] = T.Mountains; continue; }
        let marsh = 0, steppe = 0;
        for (const m of marshPts) { const d = Math.hypot(x - m.c[0], y - m.c[1]); if (d < m.r) marsh = Math.max(marsh, 1 - d / m.r); }
        for (const m of steppePts) { const d = Math.hypot(x - m.c[0], y - m.c[1]); if (d < m.r) steppe = Math.max(steppe, 1 - d / m.r); }
        const n1 = fbm(x / 45, y / 45, 4, seed + 5);
        if (marsh > 0 && n1 + marsh * 0.8 > 0.85 && e < 0.25) { terrain[i] = T.Marsh; continue; }
        if (e > 0.22) { terrain[i] = n1 > 0.62 ? T.LightForest : T.Hills; if (e > 0.27) terrain[i] = n1 > 0.68 ? T.DenseForest : T.Hills; continue; }
        // forest likelihood rises to the north and east
        const north = Math.max(0, Math.min(1, (this.heightKm * 0.55 - y) / (this.heightKm * 0.4)));
        const east = Math.max(0, Math.min(1, (x - this.widthKm * 0.45) / (this.widthKm * 0.4)));
        const dry = y > africaY - 60 && x < this.widthKm * 0.3 ? 0.2 : 0;
        const f = n1 + north * 0.14 + east * 0.08 - steppe * 0.5 - dry;
        if (steppe > 0.25 && n1 + steppe * 0.4 > 0.55) terrain[i] = T.Steppe;
        else if (f > 0.66) terrain[i] = T.DenseForest;
        else if (f > 0.56) terrain[i] = T.LightForest;
        else terrain[i] = T.Plains;
      }
  }

  private buildCoast(): void {
    const { W, H, terrain, coastDist } = this;
    coastDist.fill(255);
    const q: number[] = [];
    for (let i = 0; i < terrain.length; i++) if (terrain[i] === T.Sea) { coastDist[i] = 0; q.push(i); }
    for (let h = 0; h < q.length; h++) {
      const i = q[h], d = coastDist[i];
      if (d >= 30) continue;
      const cx = i % W, cy = (i / W) | 0;
      for (const [dx, dy] of N4) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (coastDist[j] > d + 1) { coastDist[j] = d + 1; q.push(j); }
      }
    }
  }

  private nearestLand(x: number, y: number): [number, number] {
    let best: [number, number] = [x, y], bd = Infinity;
    for (let r = 0; r <= 6; r++)
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const px = x + dx * CELL_KM, py = y + dy * CELL_KM;
          const t = this.terrainAt(px, py);
          if (t === T.Sea || t === T.Lake || t === T.Peaks) continue;
          const d = Math.hypot(dx, dy);
          if (d < bd) { bd = d; best = [Math.floor(px / CELL_KM) * CELL_KM + CELL_KM / 2, Math.floor(py / CELL_KM) * CELL_KM + CELL_KM / 2]; }
        }
    return bd === Infinity ? [x, y] : [x, y].every((v, k) => Math.abs(v - best[k]) < CELL_KM * 0.7) && !this.isWater(x, y) ? [x, y] : best;
  }

  private placeSites(): void {
    let idx = 0;
    for (const k of KINGDOMS)
      k.settlements.forEach(([name, lon, lat, kind], j) => {
        let [x, y] = lonLatToKm(lon, lat);
        if (this.isWater(x, y) || this.terrainAt(x, y) === T.Peaks) [x, y] = this.nearestLand(x, y);
        const i = this.idx(x, y);
        if (this.terrain[i] === T.Peaks || this.terrain[i] === T.Mountains) this.terrain[i] = T.Hills;
        const port = this.coastDist[i] <= 2;
        this.sites.push({ idx: idx++, kingdom: k.id, name, kind, capital: j === 0, x, y, port });
      });
  }

  private buildLandmasses(): void {
    const { W, H, terrain, landmass } = this;
    let id = 0;
    const q = new Int32Array(W * H);
    for (let i = 0; i < terrain.length; i++) {
      const t = terrain[i];
      if (landmass[i] >= 0 || t === T.Sea || t === T.Lake || t === T.Peaks) continue;
      let head = 0, tail = 0;
      q[tail++] = i; landmass[i] = id;
      while (head < tail) {
        const j = q[head++];
        const cx = j % W, cy = (j / W) | 0;
        for (const [dx, dy] of N8) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = ny * W + nx;
          const tk = terrain[k];
          if (landmass[k] >= 0 || tk === T.Sea || tk === T.Lake || tk === T.Peaks) continue;
          landmass[k] = id; q[tail++] = k;
        }
      }
      id++;
    }
  }
  /** True if both points are on the same connected land. */
  sameLand(ax: number, ay: number, bx: number, by: number): boolean {
    const a = this.landmass[this.idx(ax, ay)], b = this.landmass[this.idx(bx, by)];
    return a >= 0 && a === b;
  }

  private buildRegions(): void {
    // Multi-source Dijkstra over land; cost scaled by settlement importance.
    const { W, H, terrain, region } = this;
    const n = W * H;
    const dist = new Float32Array(n).fill(Infinity);
    const heap = new Heap(n);
    const weight = (k: SettlementKind, cap: boolean) => (cap ? 1.25 : k === "city" ? 1.1 : k === "town" ? 1.0 : 0.85);
    for (const s of this.sites) {
      const i = this.idx(s.x, s.y);
      if (dist[i] === 0) continue;
      dist[i] = 0; region[i] = s.idx; heap.push(i, 0);
    }
    const LIMIT = 75;
    while (heap.size) {
      const i = heap.pop();
      const d = dist[i];
      if (d > LIMIT) break;
      const cx = i % W, cy = (i / W) | 0;
      const site = this.sites[region[i]];
      const w = weight(site.kind, site.capital);
      for (const [dx, dy, l] of N8) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        const t = terrain[j];
        if (t === T.Sea || t === T.Lake) continue;
        let c = t === T.Mountains || t === T.Peaks ? 3.5 : t === T.Hills ? 1.4 : t === T.Marsh || t === T.DenseForest ? 1.5 : 1;
        if (this.river[j] && !this.river[i]) c += 1.2;
        const nd = d + (c * l) / w;
        if (nd < dist[j]) { dist[j] = nd; region[j] = region[i]; heap.push(j, nd); }
      }
    }
  }

  private buildRoads(): void {
    const pairs = new Set<string>();
    const sites = this.sites;
    for (const a of sites) {
      const near = sites
        .filter((b) => b !== a)
        .map((b) => ({ b, d: Math.hypot(a.x - b.x, a.y - b.y) }))
        .filter((o) => o.d < 360)
        .sort((p, q) => p.d - q.d)
        .slice(0, 3);
      for (const { b } of near) {
        const key = a.idx < b.idx ? `${a.idx}-${b.idx}` : `${b.idx}-${a.idx}`;
        pairs.add(key);
      }
    }
    const sorted = [...pairs].map((k) => k.split("-").map(Number)).sort((p, q) => {
      const dp = Math.hypot(sites[p[0]].x - sites[p[1]].x, sites[p[0]].y - sites[p[1]].y);
      const dq = Math.hypot(sites[q[0]].x - sites[q[1]].x, sites[q[0]].y - sites[q[1]].y);
      return dp - dq;
    });
    for (const [a, b] of sorted) {
      const A = sites[a], B = sites[b];
      const p = findPath(this, A.x, A.y, B.x, B.y, "road", 260);
      if (!p) continue;
      const line: [number, number][] = [];
      for (const [x, y] of p) {
        const i = this.idx(x, y);
        if (this.river[i]) this.bridge[i] = 1;
        this.road[i] = 1;
        line.push([x, y]);
      }
      this.roadLines.push(chaikin(chaikin(line)));
    }
  }

  private buildStats(): void {
    for (const s of this.sites) this.regionStats[s.idx] = { cells: 0, fertile: 0, forest: 0, hills: 0, mountains: 0, steppe: 0, marsh: 0, coast: s.port, river: false };
    for (let i = 0; i < this.region.length; i++) {
      const r = this.region[i];
      if (r < 0) continue;
      const st = this.regionStats[r];
      st.cells++;
      const t = this.terrain[i];
      if (t === T.Plains || t === T.Farmland) st.fertile += this.river[i] ? 1.3 : 1;
      else if (t === T.LightForest) { st.fertile += 0.5; st.forest += 0.6; }
      else if (t === T.DenseForest) { st.forest += 1; st.fertile += 0.15; }
      else if (t === T.Hills) { st.hills++; st.fertile += 0.45; }
      else if (t === T.Mountains || t === T.Peaks) st.mountains++;
      else if (t === T.Steppe) { st.steppe++; st.fertile += 0.35; }
      else if (t === T.Marsh) { st.marsh++; st.fertile += 0.1; }
      if (this.river[i]) st.river = true;
    }
    // farmland around settlements
    const { W } = this;
    for (const s of this.sites) {
      const rad = (s.kind === "city" ? 30 : s.kind === "town" ? 22 : 14) / CELL_KM;
      const cx0 = Math.floor(s.x / CELL_KM), cy0 = Math.floor(s.y / CELL_KM);
      for (let dy = -Math.ceil(rad); dy <= Math.ceil(rad); dy++)
        for (let dx = -Math.ceil(rad); dx <= Math.ceil(rad); dx++) {
          const cx = cx0 + dx, cy = cy0 + dy;
          if (cx < 0 || cy < 0 || cx >= W || cy >= this.H) continue;
          const i = cy * W + cx;
          const d = Math.hypot(dx, dy) / rad;
          if (d > 1) continue;
          const t = this.terrain[i];
          if ((t === T.Plains || t === T.LightForest || t === T.Steppe) && valueNoise(cx / 2.5, cy / 2.5, this.seed + 41) > d * 0.8 + 0.05) this.terrain[i] = T.Farmland;
        }
    }
  }

  private traceCoastLines(): void {
    // Marching squares over the land mask produces coastline segments, chained into polylines.
    const { W, H, terrain } = this;
    const land = (cx: number, cy: number) => {
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) return 0;
      const t = terrain[cy * W + cx];
      return t === T.Sea || t === T.Lake ? 0 : 1;
    };
    const segs: [number, number, number, number][] = [];
    for (let cy = -1; cy < H; cy++)
      for (let cx = -1; cx < W; cx++) {
        const a = land(cx, cy), b = land(cx + 1, cy), c = land(cx + 1, cy + 1), d = land(cx, cy + 1);
        const code = a * 8 + b * 4 + c * 2 + d;
        if (code === 0 || code === 15) continue;
        const X = (cx + 1) * CELL_KM, Y = (cy + 1) * CELL_KM, h = CELL_KM / 2;
        const top: [number, number] = [X, Y - h], right: [number, number] = [X + h, Y], bottom: [number, number] = [X, Y + h], left: [number, number] = [X - h, Y];
        const add = (p: [number, number], q: [number, number]) => segs.push([p[0], p[1], q[0], q[1]]);
        switch (code) {
          case 1: case 14: add(left, bottom); break;
          case 2: case 13: add(bottom, right); break;
          case 3: case 12: add(left, right); break;
          case 4: case 11: add(top, right); break;
          case 5: add(left, top); add(bottom, right); break;
          case 6: case 9: add(top, bottom); break;
          case 7: case 8: add(left, top); break;
          case 10: add(left, bottom); add(top, right); break;
        }
      }
    const key = (x: number, y: number) => `${Math.round(x * 10)},${Math.round(y * 10)}`;
    const adj = new Map<string, number[]>();
    segs.forEach((s, k) => {
      for (const p of [key(s[0], s[1]), key(s[2], s[3])]) {
        const l = adj.get(p);
        if (l) l.push(k); else adj.set(p, [k]);
      }
    });
    const used = new Uint8Array(segs.length);
    for (let k = 0; k < segs.length; k++) {
      if (used[k]) continue;
      used[k] = 1;
      const line: [number, number][] = [[segs[k][0], segs[k][1]], [segs[k][2], segs[k][3]]];
      for (;;) {
        const [lx, ly] = line[line.length - 1];
        const next = (adj.get(key(lx, ly)) ?? []).find((m) => !used[m]);
        if (next === undefined) break;
        used[next] = 1;
        const s = segs[next];
        line.push(key(s[0], s[1]) === key(lx, ly) ? [s[2], s[3]] : [s[0], s[1]]);
      }
      if (line.length > 3) this.coastLines.push(chaikin(line));
    }
  }
}

export const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]] as const;

export function chaikin(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts;
  const out: [number, number][] = [pts[0]];
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1];
    out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function pointInPoly(x: number, y: number, pts: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < xi + ((y - yi) / (yj - yi)) * (xj - xi)) inside = !inside;
  }
  return inside;
}

/** Binary min-heap of cell indices keyed by float priority. */
export class Heap {
  private ids: Int32Array;
  private keys: Float32Array;
  size = 0;
  constructor(cap: number) {
    this.ids = new Int32Array(cap);
    this.keys = new Float32Array(cap);
  }
  push(id: number, key: number): void {
    if (this.size >= this.ids.length) {
      const ni = new Int32Array(this.ids.length * 2); ni.set(this.ids); this.ids = ni;
      const nk = new Float32Array(this.keys.length * 2); nk.set(this.keys); this.keys = nk;
    }
    let i = this.size++;
    const { ids, keys } = this;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      ids[i] = ids[p]; keys[i] = keys[p]; i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop(): number {
    const { ids, keys } = this;
    const top = ids[0];
    const lastId = ids[--this.size], lastKey = keys[this.size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= lastKey) break;
      ids[i] = ids[c]; keys[i] = keys[c]; i = c;
    }
    ids[i] = lastId; keys[i] = lastKey;
    return top;
  }
  clear(): void { this.size = 0; }
}
