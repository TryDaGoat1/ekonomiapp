// Procedural illustrated terrain tiles with level-of-detail decoration.

import { hash2, valueNoise } from "../core/rng";
import { CELL_KM, T, type World } from "../world/world";

export const TILE = 256;

type RGB = [number, number, number];
const PAL: Record<number, RGB> = {
  [T.Sea]: [111, 159, 184], [T.Lake]: [128, 176, 196], [T.Plains]: [184, 199, 140], [T.Farmland]: [214, 205, 146],
  [T.LightForest]: [150, 176, 108], [T.DenseForest]: [112, 146, 86], [T.Hills]: [186, 184, 138], [T.Mountains]: [168, 160, 140],
  [T.Peaks]: [233, 231, 224], [T.Marsh]: [160, 178, 146], [T.Steppe]: [212, 203, 154],
};
const SHALLOW: RGB = [160, 199, 208];

export class TerrainRenderer {
  private cache = new Map<string, HTMLCanvasElement>();
  private order: string[] = [];
  private queue: { key: string; level: number; tx: number; ty: number }[] = [];
  private queued = new Set<string>();
  overview: HTMLCanvasElement;
  private roadBoxes: [number, number, number, number][];
  private riverBoxes: [number, number, number, number][];
  private coastBoxes: [number, number, number, number][];

  constructor(private world: World) {
    this.overview = this.renderOverview();
    const box = (l: [number, number][]) => {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const [x, y] of l) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
      return [a, b, c, d] as [number, number, number, number];
    };
    this.roadBoxes = world.roadLines.map(box);
    this.riverBoxes = world.riverLines.map(box);
    this.coastBoxes = world.coastLines.map(box);
  }

  /** px per km at a tile level */
  static scale(level: number): number { return 0.125 * Math.pow(2, level); }

  private renderOverview(): HTMLCanvasElement {
    const w = this.world;
    const c = document.createElement("canvas");
    c.width = w.W; c.height = w.H;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(w.W, w.H);
    for (let cy = 0; cy < w.H; cy++)
      for (let cx = 0; cx < w.W; cx++) {
        const i = cy * w.W + cx;
        const [r, g, b] = this.colorAt((cx + 0.5) * CELL_KM, (cy + 0.5) * CELL_KM, 0.5);
        img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  /** Colour of the ground at a point. detail 0..1 controls the noise scale. */
  colorAt(x: number, y: number, detail: number): RGB {
    const w = this.world, seed = w.seed;
    const t = this.terrainJ(x, y);
    let base = PAL[t];
    if (t === T.Sea) {
      const cd = w.coastDist[w.idx(x, y)];
      const k = cd === 0 ? 1 : 0;
      const near = Math.max(0, 1 - (k * this.seaDepth(x, y)) / 3);
      base = mix(PAL[T.Sea], SHALLOW, near);
      const n = valueNoise(x / 25, y / 25, seed + 5) * 10 - 5;
      return [base[0] + n, base[1] + n, base[2] + n];
    }
    if (t === T.Lake) return base;
    const e = this.elevSmooth(x, y);
    // hillshade from the north-west
    const d = 1.2;
    const gx = this.elevSmooth(x + d, y) - this.elevSmooth(x - d, y);
    const gy = this.elevSmooth(x, y + d) - this.elevSmooth(x, y - d);
    let shade = 1 + (-gx - gy) * 6;
    shade = Math.max(0.72, Math.min(1.25, shade));
    if (t === T.Mountains || t === T.Hills) base = mix(base, [205, 196, 170], Math.min(1, Math.max(0, (e - 0.3) * 1.5)));
    if (t === T.Mountains && e > 0.58) base = mix(base, PAL[T.Peaks], (e - 0.58) * 4);
    const n = (valueNoise(x / (6 - detail * 5), y / (6 - detail * 5), seed + 9) - 0.5) * 18 + (valueNoise(x / 60, y / 60, seed + 3) - 0.5) * 14;
    return [base[0] * shade + n, base[1] * shade + n, base[2] * shade + n * 0.6];
  }

  /** Terrain with jittered sampling: organic boundaries between terrain types at every zoom. */
  terrainJ(x: number, y: number): T {
    const seed = this.world.seed;
    const jx = (valueNoise(x / 9, y / 9, seed + 101) - 0.5) * CELL_KM * 1.3 + (valueNoise(x / 1.1, y / 1.1, seed + 103) - 0.5) * 1.1;
    const jy = (valueNoise(x / 9, y / 9, seed + 102) - 0.5) * CELL_KM * 1.3 + (valueNoise(x / 1.1, y / 1.1, seed + 104) - 0.5) * 1.1;
    const t = this.world.terrain[this.world.idx(x + jx, y + jy)];
    // keep coasts where the coastline ink is
    if ((t === T.Sea) !== (this.world.terrain[this.world.idx(x, y)] === T.Sea)) return this.world.terrain[this.world.idx(x, y)];
    return t;
  }

  private seaDepth(x: number, y: number): number {
    // distance from land in cells (bilinear of coast distance isn't stored for sea, approximate by probing)
    const w = this.world;
    for (let r = 1; r <= 3; r++) {
      const s = r * CELL_KM;
      if (!w.isWater(x + s, y) || !w.isWater(x - s, y) || !w.isWater(x, y + s) || !w.isWater(x, y - s)) return r - 1;
    }
    return 3;
  }

  private elevSmooth(x: number, y: number): number {
    const w = this.world;
    const fx = x / CELL_KM - 0.5, fy = y / CELL_KM - 0.5;
    const x0 = Math.max(0, Math.min(w.W - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(w.H - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
    const i = y0 * w.W + x0, e = w.elev;
    const v = (Math.max(0, e[i]) * (1 - tx) + Math.max(0, e[i + 1]) * tx) * (1 - ty) + (Math.max(0, e[i + w.W]) * (1 - tx) + Math.max(0, e[i + w.W + 1]) * tx) * ty;
    return v + (valueNoise(x / 3, y / 3, w.seed + 77) - 0.5) * 0.03 * Math.min(1, v * 4);
  }

  get(level: number, tx: number, ty: number): HTMLCanvasElement | undefined {
    const key = `${level}/${tx}/${ty}`;
    const c = this.cache.get(key);
    if (c) return c;
    if (!this.queued.has(key)) { this.queued.add(key); this.queue.push({ key, level, tx, ty }); }
    return undefined;
  }

  /** Renders queued tiles within a time budget. Returns true if any tile was rendered. */
  work(budgetMs: number, keep: Set<string>): boolean {
    const t0 = performance.now();
    let did = false;
    this.queue = this.queue.filter((q) => keep.has(q.key) || (this.queued.delete(q.key), false));
    while (this.queue.length && performance.now() - t0 < budgetMs) {
      const q = this.queue.shift()!;
      this.queued.delete(q.key);
      this.cache.set(q.key, this.renderTile(q.level, q.tx, q.ty));
      this.order.push(q.key);
      did = true;
      if (this.order.length > 260) { const old = this.order.shift()!; this.cache.delete(old); }
    }
    return did;
  }

  pending(): number { return this.queue.length; }

  /** Cached tile without queueing. */
  peek(key: string): HTMLCanvasElement | undefined { return this.cache.get(key); }

  private renderTile(level: number, tx: number, ty: number): HTMLCanvasElement {
    const scale = TerrainRenderer.scale(level);
    const km = TILE / scale;
    const x0 = tx * km, y0 = ty * km;
    const c = document.createElement("canvas");
    c.width = TILE; c.height = TILE;
    const ctx = c.getContext("2d")!;
    // base colour: render at reduced resolution when zoomed far out, upscale smoothly
    const res = scale < 1 ? 64 : scale < 8 ? 128 : 256;
    const img = new ImageData(res, res);
    const detail = Math.min(1, Math.log2(scale + 1) / 7);
    for (let py = 0; py < res; py++)
      for (let px = 0; px < res; px++) {
        const x = x0 + ((px + 0.5) / res) * km, y = y0 + ((py + 0.5) / res) * km;
        let [r, g, b] = this.colorAt(x, y, detail);
        if (scale >= 24) {
          const t = this.terrainJ(x, y);
          if (t === T.Farmland) {
            // strip fields at close range
            const bx = Math.floor(x / 0.35), by = Math.floor(y / 0.25);
            const hv = hash2(bx, by, 5);
            const stripe = hv > 0.5 ? Math.floor((x * 8) % 2) : Math.floor((y * 8) % 2);
            const tone = hv * 22 - 11 + stripe * 6;
            r += tone; g += tone * 0.8; b += tone * 0.3;
          } else if (t === T.Plains || t === T.Steppe) {
            const n = (valueNoise(x * 6, y * 6, 31) - 0.5) * 14;
            r += n; g += n; b += n * 0.5;
          }
        }
        const o = (py * res + px) * 4;
        img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
      }
    if (res === TILE) ctx.putImageData(img, 0, 0);
    else {
      const tmp = document.createElement("canvas");
      tmp.width = res; tmp.height = res;
      tmp.getContext("2d")!.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(tmp, 0, 0, TILE, TILE);
    }
    const toPx = (x: number, y: number): [number, number] => [(x - x0) * scale, (y - y0) * scale];
    const inBox = (b: [number, number, number, number], m: number) => !(b[2] < x0 - m || b[0] > x0 + km + m || b[3] < y0 - m || b[1] > y0 + km + m);

    // coastline ink
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(70,90,95,0.55)";
    ctx.lineWidth = Math.max(0.6, Math.min(2.2, scale * 0.25));
    this.world.coastLines.forEach((l, k) => { if (inBox(this.coastBoxes[k], 5)) strokeLine(ctx, l, toPx); });

    this.decorate(ctx, level, x0, y0, km, scale);

    // rivers
    ctx.strokeStyle = "rgb(100,150,180)";
    this.world.riverLines.forEach((l, k) => {
      if (!inBox(this.riverBoxes[k], 5)) return;
      ctx.lineWidth = Math.max(0.8, Math.min(scale * 0.12, 26));
      strokeLine(ctx, l, toPx);
    });
    // roads
    if (scale >= 0.4) {
      const wd = Math.max(0.7, Math.min(scale * 0.012, 8));
      this.world.roadLines.forEach((l, k) => {
        if (!inBox(this.roadBoxes[k], 2)) return;
        ctx.strokeStyle = "rgba(120,92,60,0.75)";
        ctx.lineWidth = wd + (scale > 20 ? 2 : 0.6);
        ctx.setLineDash(scale < 2 ? [3, 2] : []);
        strokeLine(ctx, l, toPx);
        if (scale > 20) { ctx.strokeStyle = "rgba(205,184,140,0.95)"; ctx.lineWidth = wd; strokeLine(ctx, l, toPx); }
      });
      ctx.setLineDash([]);
    }
    return c;
  }

  /** Trees, mountains and marsh symbols, scaled by zoom level. */
  private decorate(ctx: CanvasRenderingContext2D, _level: number, x0: number, y0: number, km: number, scale: number): void {
    const w = this.world;
    const cellPx = CELL_KM * scale;
    const cx0 = Math.max(0, Math.floor(x0 / CELL_KM) - 1), cy0 = Math.max(0, Math.floor(y0 / CELL_KM) - 1);
    const cx1 = Math.min(w.W - 1, Math.ceil((x0 + km) / CELL_KM) + 1), cy1 = Math.min(w.H - 1, Math.ceil((y0 + km) / CELL_KM) + 1);
    if (cellPx >= 5 && cellPx < 70) {
      // strategic glyphs: one or several per cell
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++) {
          const t = w.terrain[cy * w.W + cx];
          const per = cellPx < 12 ? 1 : cellPx < 30 ? 2 : 4;
          for (let k = 0; k < per * per; k++) {
            const hx = hash2(cx * 4 + (k % per), cy * 4 + Math.floor(k / per), 11), hy = hash2(cx * 4 + (k % per), cy * 4 + Math.floor(k / per), 12);
            const x = (cx + ((k % per) + hx) / per) * CELL_KM, y = (cy + (Math.floor(k / per) + hy) / per) * CELL_KM;
            const px = (x - x0) * scale, py = (y - y0) * scale;
            if (px < -20 || py < -20 || px > TILE + 20 || py > TILE + 20) continue;
            const sz = cellPx / per;
            if (t === T.DenseForest || (t === T.LightForest && hx > 0.45)) tree(ctx, px, py, sz * (t === T.DenseForest ? 0.55 : 0.45), t === T.DenseForest);
            else if (t === T.Mountains || t === T.Peaks) mountain(ctx, px, py, sz * 0.9, t === T.Peaks || w.elev[cy * w.W + cx] > 0.6);
            else if (t === T.Hills && hx > 0.4) hill(ctx, px, py, sz * 0.7);
            else if (t === T.Marsh && hx > 0.3) marsh(ctx, px, py, sz * 0.5);
          }
        }
    } else if (cellPx >= 70) {
      // close range: individual trees on a jittered grid
      const spacing = scale > 300 ? 0.02 : scale > 120 ? 0.045 : 0.09;
      const gx0 = Math.floor(x0 / spacing), gy0 = Math.floor(y0 / spacing);
      const n = Math.ceil(km / spacing) + 1;
      if (n * n < 40000) {
        for (let gy = gy0 - 1; gy < gy0 + n; gy++)
          for (let gx = gx0 - 1; gx < gx0 + n; gx++) {
            const x = (gx + hash2(gx, gy, 21)) * spacing, y = (gy + hash2(gx, gy, 22)) * spacing;
            const t = this.terrainJ(x, y);
            const dense = t === T.DenseForest;
            if (!(dense || t === T.LightForest)) {
              if ((t === T.Plains || t === T.Farmland) && hash2(gx, gy, 23) > 0.985) tree(ctx, (x - x0) * scale, (y - y0) * scale, spacing * scale * 0.5, false);
              continue;
            }
            const dens = valueNoise(x / 0.6, y / 0.6, 41);
            if (!dense && dens < 0.5) continue;
            tree(ctx, (x - x0) * scale, (y - y0) * scale, spacing * scale * (dense ? 0.7 : 0.6), dense);
          }
      }
      for (let cy = cy0; cy <= cy1; cy++)
        for (let cx = cx0; cx <= cx1; cx++) {
          const t = w.terrain[cy * w.W + cx];
          if (t !== T.Mountains && t !== T.Peaks) continue;
          for (let k = 0; k < 6; k++) {
            const x = (cx + hash2(cx, cy * 7 + k, 13)) * CELL_KM, y = (cy + hash2(cx, cy * 7 + k, 14)) * CELL_KM;
            mountain(ctx, (x - x0) * scale, (y - y0) * scale, cellPx * 0.4, t === T.Peaks);
          }
        }
    }
  }
}

function strokeLine(ctx: CanvasRenderingContext2D, l: [number, number][], toPx: (x: number, y: number) => [number, number]): void {
  ctx.beginPath();
  l.forEach(([x, y], i) => { const [px, py] = toPx(x, y); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
  ctx.stroke();
}

function mix(a: RGB, b: RGB, t: number): RGB {
  t = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function tree(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, dense: boolean): void {
  if (r < 0.8) return;
  ctx.fillStyle = "rgba(40,55,30,0.25)";
  ctx.beginPath(); ctx.ellipse(x + r * 0.3, y + r * 0.35, r, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = dense ? "#557a40" : "#6c9150";
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  if (r > 2.5) {
    ctx.fillStyle = dense ? "#6b9150" : "#84a865";
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(45,60,35,0.6)"; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
  }
}

function mountain(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, snow: boolean): void {
  if (s < 2) return;
  const h = s * 0.8;
  ctx.fillStyle = "#9a8f7c";
  ctx.beginPath(); ctx.moveTo(x - s * 0.6, y + h * 0.4); ctx.lineTo(x, y - h * 0.6); ctx.lineTo(x + s * 0.6, y + h * 0.4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#c2b8a3";
  ctx.beginPath(); ctx.moveTo(x - s * 0.6, y + h * 0.4); ctx.lineTo(x, y - h * 0.6); ctx.lineTo(x - s * 0.05, y + h * 0.4); ctx.closePath(); ctx.fill();
  if (snow) {
    ctx.fillStyle = "#f4f2ec";
    ctx.beginPath(); ctx.moveTo(x - s * 0.2, y - h * 0.25); ctx.lineTo(x, y - h * 0.6); ctx.lineTo(x + s * 0.2, y - h * 0.25); ctx.closePath(); ctx.fill();
  }
  ctx.strokeStyle = "rgba(70,60,50,0.7)"; ctx.lineWidth = Math.max(0.5, s * 0.05);
  ctx.beginPath(); ctx.moveTo(x - s * 0.6, y + h * 0.4); ctx.lineTo(x, y - h * 0.6); ctx.lineTo(x + s * 0.6, y + h * 0.4); ctx.stroke();
}

function hill(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  if (s < 2) return;
  ctx.strokeStyle = "rgba(110,95,65,0.6)"; ctx.lineWidth = Math.max(0.5, s * 0.08);
  ctx.beginPath(); ctx.arc(x, y + s * 0.3, s * 0.55, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
}

function marsh(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  if (s < 2) return;
  ctx.strokeStyle = "rgba(70,110,120,0.6)"; ctx.lineWidth = Math.max(0.5, s * 0.07);
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + i * s * 0.25, y); ctx.lineTo(x + i * s * 0.3, y - s * 0.4); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(x - s * 0.5, y + 1); ctx.lineTo(x + s * 0.5, y + 1); ctx.stroke();
}
