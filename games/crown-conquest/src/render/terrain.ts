// Terrain tile cache. Tiles are painted by a small pool of Web Workers; only tiles
// that are on screen are requested, stale requests are dropped before they are sent,
// and the cache is bounded. Without worker support the same painter runs on the
// main thread within a per-frame time budget.

import type { World } from "../world/world";
import { TerrainPainter, tileScale, type TerrainInit } from "./terrainPaint";

export { TILE } from "./terrainPaint";

type Tile = HTMLCanvasElement | ImageBitmap;
interface Req { key: string; level: number; tx: number; ty: number }

const canWork = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" &&
  (() => { try { return !!new OffscreenCanvas(1, 1).getContext("2d"); } catch { return false; } })();

export class TerrainRenderer {
  private cache = new Map<string, Tile>();
  private queue: Req[] = [];
  private queued = new Set<string>();
  private inFlight = new Map<string, number>(); // key -> worker index
  private workers: Worker[] = [];
  private busy: number[] = [];
  private painter: TerrainPainter;
  private fresh = false;
  overview: HTMLCanvasElement;
  maxTiles = 220;

  constructor(world: World) {
    const data: TerrainInit = {
      W: world.W, H: world.H, seed: world.seed,
      terrain: world.terrain, elev: world.elev, coastDist: world.coastDist,
      roadLines: world.roadLines, riverLines: world.riverLines, coastLines: world.coastLines,
    };
    this.painter = new TerrainPainter(data);
    this.overview = document.createElement("canvas");
    this.overview.width = world.W; this.overview.height = world.H;
    this.overview.getContext("2d")!.putImageData(new ImageData(this.painter.overviewPixels(), world.W, world.H), 0, 0);
    if (canWork) {
      const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
      for (let i = 0; i < n; i++) {
        try {
          const w = new Worker(new URL("./tileWorker.ts", import.meta.url), { type: "module" });
          w.onmessage = (e: MessageEvent<{ key: string; bmp?: ImageBitmap; error?: string }>) => this.receive(i, e.data);
          w.onerror = () => this.dropWorkers();
          w.postMessage({ type: "init", data });
          this.workers.push(w);
          this.busy.push(0);
        } catch { this.dropWorkers(); break; }
      }
    }
  }

  /** px per km at a tile level */
  static scale(level: number): number { return tileScale(level); }

  /** Falls back to painting on the main thread. */
  private dropWorkers(): void {
    for (const w of this.workers) w.terminate();
    this.workers = []; this.busy = [];
    for (const key of this.inFlight.keys()) this.queued.delete(key);
    this.inFlight.clear();
  }

  private receive(worker: number, m: { key: string; bmp?: ImageBitmap; error?: string }): void {
    this.busy[worker] = Math.max(0, (this.busy[worker] ?? 1) - 1);
    this.inFlight.delete(m.key);
    this.queued.delete(m.key);
    if (m.bmp) { this.store(m.key, m.bmp); this.fresh = true; }
  }

  private store(key: string, t: Tile): void {
    this.cache.delete(key); // re-insert: Map order is the recency order
    this.cache.set(key, t);
    while (this.cache.size > this.maxTiles) {
      const old = this.cache.keys().next().value as string;
      const o = this.cache.get(old);
      if (o && "close" in o) o.close();
      this.cache.delete(old);
    }
  }

  get(level: number, tx: number, ty: number): Tile | undefined {
    const key = `${level}/${tx}/${ty}`;
    const c = this.cache.get(key);
    if (c) { this.cache.delete(key); this.cache.set(key, c); return c; }
    if (!this.queued.has(key)) { this.queued.add(key); this.queue.push({ key, level, tx, ty }); }
    return undefined;
  }

  /** Cached tile without queueing. */
  peek(key: string): Tile | undefined { return this.cache.get(key); }

  /**
   * Hands queued tiles that are still wanted to idle workers (or paints them here
   * within the budget). Returns true when new tiles arrived since the last call.
   */
  work(budgetMs: number, keep: Set<string>): boolean {
    this.queue = this.queue.filter((q) => keep.has(q.key) || this.inFlight.has(q.key) || (this.queued.delete(q.key), false));
    if (this.workers.length) {
      for (let i = 0; i < this.workers.length && this.queue.length; i++) {
        while (this.busy[i] < 2 && this.queue.length) {
          const q = this.queue.shift()!;
          this.inFlight.set(q.key, i);
          this.busy[i]++;
          this.workers[i].postMessage({ type: "tile", ...q });
        }
      }
    } else {
      const t0 = performance.now();
      while (this.queue.length && performance.now() - t0 < budgetMs) {
        const q = this.queue.shift()!;
        this.queued.delete(q.key);
        this.store(q.key, this.painter.renderTile(q.level, q.tx, q.ty, (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }));
        this.fresh = true;
      }
    }
    const f = this.fresh;
    this.fresh = false;
    return f;
  }

  pending(): number { return this.queue.length + this.inFlight.size; }
  threads(): number { return this.workers.length; }
}

