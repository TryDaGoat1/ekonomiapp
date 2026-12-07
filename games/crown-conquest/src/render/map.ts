// Map renderer: terrain tiles, map-mode overlays, borders, fog of war, settlements,
// structures, formations (markers far out, soldier blocks up close), fleets and battles.

import { clamp, fmt } from "../core/format";
import { hash2 } from "../core/rng";
import { baseRadius, drawTownGeo, townFrameStart, townGeo, townPending } from "./town";
import { ROLE_INFO, isCavalry } from "../data/units";
import { STRUCTS } from "../sim/construction";
import { allied } from "../sim/control";
import { atWar, popOf } from "../sim/economy";
import { footprint } from "../sim/military";
import type { Fleet, Formation, GameState, Settlement } from "../sim/types";
import { canSee, visibility } from "../sim/vision";
import { CELL_KM, T, type World } from "../world/world";
import { Camera } from "./camera";
import { flagImage } from "./flags";
import { iconPath } from "./icons";
import { TILE, TerrainRenderer } from "./terrain";
import { SoldierLayer } from "./soldiers";
import { barrageSize } from "../sim/battle";

export type MapMode = "political" | "terrain" | "resources" | "population" | "trade" | "intelligence" | "supply" | "control";
export const MAP_MODES: { id: MapMode; name: string; key: string }[] = [
  { id: "political", name: "Political", key: "1" },
  { id: "terrain", name: "Terrain", key: "2" },
  { id: "resources", name: "Resources", key: "3" },
  { id: "population", name: "Population", key: "4" },
  { id: "trade", name: "Trade", key: "5" },
  { id: "intelligence", name: "Intelligence", key: "6" },
  { id: "supply", name: "Supply", key: "7" },
  { id: "control", name: "Control", key: "8" },
];

export interface ViewState {
  selected: Set<number>;
  settlement: number | null;
  fleet: number | null;
  hover: { kind: "formation" | "settlement" | "fleet" | "ghost"; id: number } | null;
  box: [number, number, number, number] | null; // screen px
  line: { x0: number; y0: number; x1: number; y1: number } | null; // world km, facing/line drag
  placement: { type: string; x: number; y: number; x2: number; y2: number; ok: boolean } | null;
  revealAll: boolean;
  /** Game time in fractional minutes, and whether the clock is running (soldiers walk only then). */
  time?: number;
  live?: boolean;
  /** Area fire being aimed: the red circle or line under the pointer. */
  aim?: { x: number; y: number; shape: "circle" | "line"; ids: number[] } | null;
}

export type Hit = { kind: "formation"; id: number } | { kind: "settlement"; id: number } | { kind: "fleet"; id: number } | { kind: "ghost"; id: number } | { kind: "battle"; id: number };

interface Marker { kind: "formation" | "ghost"; ids: number[]; owner: string; x: number; y: number; men: number; role: string; sx: number; sy: number; age: number; routing: boolean }

/** People living inside the town itself (the rest of the region's population is rural). */

const distSeg = (x: number, y: number, w: { x: number; y: number; x2: number; y2: number }): number => {
  const dx = w.x2 - w.x, dy = w.y2 - w.y, l2 = dx * dx + dy * dy || 1e-12;
  const u = Math.max(0, Math.min(1, ((x - w.x) * dx + (y - w.y) * dy) / l2));
  return Math.hypot(w.x + u * dx - x, w.y + u * dy - y);
};

const hexRgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export class MapView {
  readonly cam = new Camera();
  readonly terrain: TerrainRenderer;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  mode: MapMode = "political";
  private overlay: HTMLCanvasElement;
  private overlaySig = "";
  /** Border paths split into square chunks so only the visible ones are stroked. */
  private borders: Map<number, { realm: Path2D; province: Path2D; x: number; y: number }> | null = null;
  private bordersSig = "";
  private fog: HTMLCanvasElement;
  private fogAt = -2;
  private markers: Marker[] = [];
  private flagCache = new Map<string, HTMLImageElement>();
  readonly soldiers = new SoldierLayer();
  dirty = true;

  constructor(readonly canvas: HTMLCanvasElement, readonly world: World) {
    this.ctx = canvas.getContext("2d")!;
    this.terrain = new TerrainRenderer(world);
    this.cam.worldW = world.widthKm;
    this.cam.worldH = world.heightKm;
    this.overlay = document.createElement("canvas");
    this.overlay.width = world.W; this.overlay.height = world.H;
    this.fog = document.createElement("canvas");
    this.fog.width = Math.ceil(world.W / 2); this.fog.height = Math.ceil(world.H / 2);
  }

  resize(w: number, h: number): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.cam.w = w; this.cam.h = h;
    this.cam.clamp();
    this.dirty = true;
  }

  // ---------------------------------------------------------------- overlays
  private regionColor(st: GameState, s: Settlement | undefined): [number, number, number, number] {
    if (!s) return [0, 0, 0, 0];
    const me = st.player;
    const k = st.kingdoms[s.controller];
    switch (this.mode) {
      case "political": {
        const o = st.kingdoms[s.owner];
        if (!o) return [0, 0, 0, 0];
        const [r, g, b] = hexRgb(o.color);
        return [r, g, b, 78];
      }
      case "terrain": return [0, 0, 0, 0];
      case "resources": {
        const rs = this.world.regionStats[s.id];
        if (!rs || !rs.cells) return [0, 0, 0, 0];
        const f = rs.fertile / rs.cells, fo = rs.forest / rs.cells, mi = (rs.hills + rs.mountains) / rs.cells, stp = rs.steppe / rs.cells;
        const best = Math.max(f, fo, mi, stp);
        if (best === mi) return [120, 120, 130, 80 + mi * 120];
        if (best === fo) return [40, 110, 40, 80 + fo * 120];
        if (best === stp) return [190, 140, 60, 80 + stp * 120];
        return [220, 180, 40, 60 + f * 120];
      }
      case "population": {
        const rs = this.world.regionStats[s.id];
        const dens = popOf(s) / Math.max(1, (rs?.cells ?? 1) * CELL_KM * CELL_KM);
        const t = clamp(Math.log10(dens + 1) / 2.1, 0, 1);
        return [Math.round(250 - t * 90), Math.round(230 - t * 180), Math.round(170 - t * 130), 70 + t * 120];
      }
      case "trade": {
        if (s.owner === me) return [60, 110, 170, 120];
        const partner = st.treaties.some((t) => t.type === "trade" && ((t.a === me && t.b === s.owner) || (t.b === me && t.a === s.owner)));
        if (partner) return [70, 160, 110, 120];
        if (atWar(st, me, s.owner)) return [160, 60, 50, 90];
        return [120, 110, 100, 60];
      }
      case "intelligence": {
        if (s.controller === me) return [60, 110, 170, 90];
        if (allied(st, me, s.controller)) return [70, 150, 100, 90];
        if (atWar(st, me, s.controller)) return [170, 60, 50, 110];
        return [110, 100, 90, 50];
      }
      case "supply": {
        if (s.controller === me) return [70, 150, 80, 110];
        if (allied(st, me, s.controller)) return [130, 170, 80, 100];
        if (atWar(st, me, s.controller)) return [180, 60, 50, 110];
        return [200, 160, 60, 90];
      }
      case "control": {
        if (s.owner === me && s.controller === me) return [70, 130, 180, 110];
        if (s.owner === me) return [190, 50, 40, 150];
        if (s.controller === me) return [80, 170, 90, 150];
        if (s.owner !== s.controller) return [200, 140, 50, 120];
        if (s.siegeBy) return [210, 120, 40, 110];
        return k ? [...hexRgb(k.color), 40] as [number, number, number, number] : [0, 0, 0, 0];
      }
    }
  }

  private updateOverlay(st: GameState): void {
    const sig = this.mode + "|" + st.settlements.map((s) => s.owner + s.controller + (s.siegeBy ? 1 : 0)).join(",") + "|" + Math.floor(st.minute / 1440 / (this.mode === "population" ? 30 : 1e6)) + "|" + st.treaties.length + "|" + st.wars.length;
    if (sig === this.overlaySig) return;
    this.overlaySig = sig;
    const w = this.world;
    const pal = st.settlements.map((s) => this.regionColor(st, s));
    const ctx = this.overlay.getContext("2d")!;
    const img = ctx.createImageData(w.W, w.H);
    const d = img.data;
    for (let i = 0; i < w.W * w.H; i++) {
      const r = w.region[i];
      if (r < 0 || w.terrain[i] <= T.Lake) continue;
      const c = pal[r];
      if (!c) continue;
      // occupied land shows diagonal hatching in the occupier's colour
      const s = st.settlements[r];
      let cc = c;
      if (this.mode === "political" && s.owner !== s.controller) {
        const x = i % w.W, y = (i / w.W) | 0;
        if ((x + y) % 4 < 2) { const k = st.kingdoms[s.controller]; if (k) cc = [...hexRgb(k.color), 130]; }
      }
      d[i * 4] = cc[0]; d[i * 4 + 1] = cc[1]; d[i * 4 + 2] = cc[2]; d[i * 4 + 3] = cc[3];
    }
    ctx.putImageData(img, 0, 0);
    this.dirty = true;
  }

  private updateBorders(st: GameState): void {
    const sig = st.settlements.map((s) => s.owner).join(",");
    if (sig === this.bordersSig && this.borders) return;
    this.bordersSig = sig;
    const w = this.world;
    const chunks = new Map<number, { realm: Path2D; province: Path2D; x: number; y: number }>();
    const CH = 100; // km per chunk side
    const seg = (kind: number, ax: number, ay: number, bx: number, by: number): void => {
      // long runs are cut at chunk edges so each piece lands in one chunk
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / CH));
      for (let i = 0; i < steps; i++) {
        const x0 = ax + ((bx - ax) * i) / steps, y0 = ay + ((by - ay) * i) / steps;
        const x1 = ax + ((bx - ax) * (i + 1)) / steps, y1 = ay + ((by - ay) * (i + 1)) / steps;
        const cx = Math.floor((x0 + x1) / 2 / CH), cy = Math.floor((y0 + y1) / 2 / CH);
        const key = cy * 1000 + cx;
        let c = chunks.get(key);
        if (!c) { c = { realm: new Path2D(), province: new Path2D(), x: cx * CH, y: cy * CH }; chunks.set(key, c); }
        const p = kind === 2 ? c.realm : c.province;
        p.moveTo(x0, y0); p.lineTo(x1, y1);
      }
    };
    const ownerOf = (i: number) => { const r = w.region[i]; return r < 0 || w.terrain[i] <= T.Lake ? null : st.settlements[r]?.owner ?? null; };
    const C = CELL_KM;
    // horizontal runs of vertical edges and vertical runs of horizontal edges, merged
    for (let y = 0; y < w.H; y++) {
      let runStart = -1, runKind = 0;
      for (let x = 0; x <= w.W; x++) {
        let kind = 0;
        if (x < w.W && y + 1 < w.H) {
          const a = y * w.W + x, b = a + w.W;
          const oa = ownerOf(a), ob = ownerOf(b);
          if (oa && ob) kind = oa !== ob ? 2 : w.region[a] !== w.region[b] ? 1 : 0;
        }
        if (kind !== runKind) {
          if (runKind) seg(runKind, runStart * C, (y + 1) * C, x * C, (y + 1) * C);
          runStart = x; runKind = kind;
        }
      }
    }
    for (let x = 0; x < w.W; x++) {
      let runStart = -1, runKind = 0;
      for (let y = 0; y <= w.H; y++) {
        let kind = 0;
        if (y < w.H && x + 1 < w.W) {
          const a = y * w.W + x, b = a + 1;
          const oa = ownerOf(a), ob = ownerOf(b);
          if (oa && ob) kind = oa !== ob ? 2 : w.region[a] !== w.region[b] ? 1 : 0;
        }
        if (kind !== runKind) {
          if (runKind) seg(runKind, (x + 1) * C, runStart * C, (x + 1) * C, y * C);
          runStart = y; runKind = kind;
        }
      }
    }
    this.borders = chunks;
  }

  /** Areas the player has not seen recently are veiled. */
  private updateFog(st: GameState): void {
    if (visibility.at === this.fogAt) return;
    this.fogAt = visibility.at;
    const c = this.fog, ctx = c.getContext("2d")!;
    const k = 2 * CELL_KM; // km per fog pixel
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "rgba(232,220,190,0.5)";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    for (const o of visibility.observers) {
      if (o.owner !== st.player && !allied(st, st.player, o.owner)) continue;
      ctx.beginPath();
      ctx.arc(o.x / k, o.y / k, o.range / k, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    this.dirty = true;
  }

  // ---------------------------------------------------------------- draw
  render(st: GameState, v: ViewState, now: number): void {
    const animating = this.cam.update(now);
    if (animating) this.dirty = true;
    this.updateOverlay(st);
    this.updateBorders(st);
    if (!v.revealAll) this.updateFog(st);
    const ctx = this.ctx, cam = this.cam, dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // dark table around the map, then the sea inside the map's rectangle
    const [mx0, my0] = cam.toScreen(0, 0), [mx1, my1] = cam.toScreen(cam.worldW, cam.worldH);
    const framed = mx0 > -1 || my0 > -1 || mx1 < cam.w + 1 || my1 < cam.h + 1;
    if (framed) { ctx.fillStyle = "#1b1712"; ctx.fillRect(0, 0, cam.w, cam.h); }
    ctx.fillStyle = "#6f9fb8";
    ctx.fillRect(Math.max(0, mx0), Math.max(0, my0), Math.min(cam.w, mx1) - Math.max(0, mx0), Math.min(cam.h, my1) - Math.max(0, my0));
    if (framed) { ctx.save(); ctx.beginPath(); ctx.rect(mx0, my0, mx1 - mx0, my1 - my0); ctx.clip(); } // tiles overhang the edge

    this.drawTerrain();
    // world-space layers
    const wt = (): void => ctx.setTransform(dpr * cam.scale, 0, 0, dpr * cam.scale, dpr * (cam.w / 2 - cam.x * cam.scale), dpr * (cam.h / 2 - cam.y * cam.scale));
    if (this.mode !== "terrain") {
      ctx.globalAlpha = cam.scale > 20 ? 0.35 : 1;
      this.drawWorldImage(this.overlay, CELL_KM, cam.scale * CELL_KM < 40);
      ctx.globalAlpha = 1;
    }
    wt();
    if (this.borders) {
      ctx.lineJoin = "round";
      const [bx0, by0, bx1, by1] = cam.bounds(2);
      const vis = [...this.borders.values()].filter((c) => c.x + 100 >= bx0 && c.x <= bx1 && c.y + 100 >= by0 && c.y <= by1);
      if (cam.scale > 0.6) {
        ctx.strokeStyle = "rgba(70,50,30,0.35)";
        ctx.lineWidth = 1 / cam.scale;
        ctx.setLineDash([3 / cam.scale, 3 / cam.scale]);
        for (const c of vis) ctx.stroke(c.province);
        ctx.setLineDash([]);
      }
      ctx.strokeStyle = "rgba(60,30,20,0.85)";
      ctx.lineWidth = clamp(2.2 / cam.scale, 0.03, 50);
      for (const c of vis) ctx.stroke(c.realm);
    }
    this.drawStructures(st, v);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!v.revealAll) this.drawWorldImage(this.fog, 2 * CELL_KM, true);
    this.drawSettlements(st, v);
    this.drawSupplyLinks(st);
    this.drawFleets(st, v);
    this.soldiers.drawBodies(ctx, cam, v.time ?? st.minute);
    this.drawBarrages(st, v);
    this.drawFormations(st, v);
    this.soldiers.drawShots(ctx, cam, now);
    this.drawBattles(st);
    this.drawPreviews(v);
    if (framed) { ctx.restore(); this.drawFrame(mx0, my0, mx1, my1); }
    this.dirty = animating; // a camera flight keeps drawing until it lands
  }

  /** Brass frame around the map when it is zoomed out far enough to see an edge. */
  private drawFrame(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineJoin = "miter";
    ctx.strokeStyle = "#0d0b08"; ctx.lineWidth = 9;
    ctx.strokeRect(x0 - 5.5, y0 - 5.5, x1 - x0 + 11, y1 - y0 + 11);
    ctx.strokeStyle = "#a8834a"; ctx.lineWidth = 3;
    ctx.strokeRect(x0 - 4.5, y0 - 4.5, x1 - x0 + 9, y1 - y0 + 9);
    ctx.strokeStyle = "rgba(168,131,74,0.45)"; ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 9.5, y0 - 9.5, x1 - x0 + 19, y1 - y0 + 19);
    ctx.fillStyle = "#a8834a";
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      ctx.beginPath(); ctx.arc(cx + (cx === x0 ? -4.5 : 4.5), cy + (cy === y0 ? -4.5 : 4.5), 5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /**
   * Draws a world-covering image (1 source px = kmPerPx km) but only the part on
   * screen, in screen space. Scaling the whole image and letting the canvas clip
   * it costs a lot of raster work at high zoom.
   */
  private drawWorldImage(img: CanvasImageSource & { width: number; height: number }, kmPerPx: number, smooth: boolean): void {
    const ctx = this.ctx, cam = this.cam;
    const [x0, y0, x1, y1] = cam.bounds();
    const sx0 = Math.max(0, Math.floor(x0 / kmPerPx) - 1), sy0 = Math.max(0, Math.floor(y0 / kmPerPx) - 1);
    const sx1 = Math.min(img.width, Math.ceil(x1 / kmPerPx) + 1), sy1 = Math.min(img.height, Math.ceil(y1 / kmPerPx) + 1);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    const [dx, dy] = cam.toScreen(sx0 * kmPerPx, sy0 * kmPerPx);
    const k = kmPerPx * cam.scale;
    ctx.imageSmoothingEnabled = smooth;
    ctx.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, dx, dy, (sx1 - sx0) * k, (sy1 - sy0) * k);
  }

  private drawTerrain(): void {
    const cam = this.cam, ctx = this.ctx;
    const maxLevel = 16;
    const level = clamp(Math.round(Math.log2(cam.scale / 0.125) + 0.3), 0, maxLevel);
    const scale = TerrainRenderer.scale(level);
    const km = TILE / scale;
    const [x0, y0, x1, y1] = cam.bounds();
    const keep = new Set<string>();
    const tx0 = Math.max(0, Math.floor(x0 / km)), ty0 = Math.max(0, Math.floor(y0 / km));
    const tx1 = Math.min(Math.ceil(this.world.widthKm / km) - 1, Math.floor(x1 / km)), ty1 = Math.min(Math.ceil(this.world.heightKm / km) - 1, Math.floor(y1 / km));
    // fallback overview under everything
    this.drawWorldImage(this.terrain.overview, CELL_KM, true);
    const sz = km * cam.scale;
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        keep.add(`${level}/${tx}/${ty}`);
        let tile = this.terrain.get(level, tx, ty);
        const [sx, sy] = cam.toScreen(tx * km, ty * km);
        if (tile) { ctx.drawImage(tile, Math.floor(sx), Math.floor(sy), Math.ceil(sz + 0.5), Math.ceil(sz + 0.5)); continue; }
        // try a coarser cached tile as stand-in
        for (let l = level - 1; l >= Math.max(0, level - 4); l--) {
          const f = Math.pow(2, level - l);
          const ptx = Math.floor(tx / f), pty = Math.floor(ty / f);
          const key = `${l}/${ptx}/${pty}`;
          tile = this.terrain.peek(key);
          if (tile) {
            const sub = TILE / f;
            ctx.drawImage(tile, (tx - ptx * f) * sub, (ty - pty * f) * sub, sub, sub, Math.floor(sx), Math.floor(sy), Math.ceil(sz + 0.5), Math.ceil(sz + 0.5));
            break;
          }
        }
      }
    this.keep = keep;
  }
  keep = new Set<string>();

  /** Renders pending tiles. Returns true if new tiles are ready. */
  work(budgetMs: number): boolean {
    const did = this.terrain.work(budgetMs, this.keep);
    if (did) this.dirty = true;
    return did;
  }

  private flag(st: GameState, kid: string): HTMLImageElement | null {
    const k = st.kingdoms[kid];
    if (!k) return null;
    let img = this.flagCache.get(kid + JSON.stringify(k.flag));
    if (!img) { img = flagImage(k.flag); this.flagCache.set(kid + JSON.stringify(k.flag), img); }
    return img.complete && img.naturalWidth ? img : null;
  }

  private drawSettlements(st: GameState, v: ViewState): void {
    const ctx = this.ctx, cam = this.cam;
    const [x0, y0, x1, y1] = cam.bounds(5);
    const s0 = cam.scale;
    const labels: [number, number, number, number][] = [];
    // larger settlements first so labels win
    const vis = st.settlements.filter((s) => s.x > x0 && s.x < x1 && s.y > y0 && s.y < y1);
    townFrameStart();
    vis.sort((a, b) => popOf(b) - popOf(a));
    for (const s of vis) {
      const [sx, sy] = cam.toScreen(s.x, s.y);
      const k = st.kingdoms[s.controller];
      const capital = Object.values(st.kingdoms).some((q) => q.capital === s.id && q.alive);
      const pop = popOf(s);
      const tpx = baseRadius(s) * s0; // town radius on screen
      const town = tpx > 8;
      const ext = town ? townGeo(this.world, s, capital).ext * s0 : 0;
      if (town) this.drawTown(st, s, sx, sy, capital);
      const minScale = capital ? 0 : s.kind === "city" ? 0.22 : s.kind === "town" ? 0.45 : 0.8;
      if (s0 < minScale) continue;
      const r = tpx > 45 ? 0 : (town ? 0.7 : 1) * clamp((s.kind === "city" ? 5 : s.kind === "town" ? 3.8 : 3.4) + Math.log10(pop / 10000 + 1) * 2 + (capital ? 1.5 : 0), 3, 9);
      if (r > 0) {
        ctx.fillStyle = k?.color ?? "#777";
        ctx.strokeStyle = "#2b2116";
        ctx.lineWidth = 1.4;
        if (s.kind === "castle") {
          ctx.beginPath(); ctx.rect(sx - r, sy - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#2b2116"; ctx.fillRect(sx - r, sy - r - 2, r * 0.6, 2); ctx.fillRect(sx + r * 0.4, sy - r - 2, r * 0.6, 2);
        } else {
          ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          if (s.fort >= 2) { ctx.beginPath(); ctx.arc(sx, sy, r + 2.5, 0, Math.PI * 2); ctx.lineWidth = 1; ctx.stroke(); }
        }
        if (capital) {
          ctx.fillStyle = "#e8c66a";
          ctx.beginPath();
          for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.35 : r * 0.8; ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
          ctx.closePath(); ctx.fill();
        }
        if (s.owner !== s.controller) { ctx.strokeStyle = "#b8322a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, r + 4, 0, Math.PI * 2); ctx.stroke(); }
      }
      if (s.siegeBy) this.drawSiegeRing(sx, sy, Math.max(r + 6, ext * 1.2), st.minute);
      if (v.settlement === s.id) { ctx.strokeStyle = "#f3d27a"; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(sx, sy, Math.max(r + 7, 12), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      // label
      const showLabel = capital ? s0 > 0.13 : s0 > minScale * 1.5;
      if (!showLabel) continue;
      const size = capital ? 14 : s.kind === "city" ? 13 : 11.5;
      ctx.font = `${capital ? 700 : 600} ${size}px Cinzel, Georgia, serif`;
      const tw = ctx.measureText(s.name).width;
      const ly = sy + Math.max(r, ext * 1.1) + size + 2;
      const box: [number, number, number, number] = [sx - tw / 2 - 2, ly - size, sx + tw / 2 + 2, ly + 3];
      if (labels.some((b) => !(b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3]))) continue;
      labels.push(box);
      const fl = s0 > 0.5 && capital ? this.flag(st, s.controller) : null;
      if (fl) ctx.drawImage(fl, box[0] - 14, ly - size + 1, 12, 11.4);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = "rgba(246,236,210,0.9)";
      ctx.fillStyle = "#2b1d10";
      ctx.textAlign = "center";
      ctx.strokeText(s.name, sx, ly);
      ctx.fillText(s.name, sx, ly);
    }
    ctx.textAlign = "left";
    if (townPending()) requestAnimationFrame(() => { this.dirty = true; });
  }

  private drawSiegeRing(x: number, y: number, r: number, minute: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = "rgba(180,40,30,0.9)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -(minute / 10) % 9;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]); ctx.lineDashOffset = 0;
  }

  /** Real-size town plan (see town.ts); returns the furthest wall point in km. */
  private drawTown(st: GameState, s: Settlement, sx: number, sy: number, capital: boolean): void {
    const g = townGeo(this.world, s, capital);
    const m = g.ext * 2.2 * this.cam.scale;
    if (sx < -m || sy < -m || sx > this.cam.w + m || sy > this.cam.h + m) return;
    drawTownGeo(this.ctx, g, s, sx, sy, this.cam.scale, s.wallMax ? s.wallHp / s.wallMax : 1);
    if (s.burnedAt != null && st.minute - s.burnedAt < 1440 * 730) {
      // charred ruins, fading as the town is rebuilt over two years
      const ctx = this.ctx, r = g.ext * this.cam.scale * 1.05;
      const a = 0.62 * (1 - (st.minute - s.burnedAt) / (1440 * 730));
      ctx.save();
      ctx.fillStyle = `rgba(28,22,18,${a.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(150,60,20,${(a * 0.35).toFixed(3)})`;
      for (let i = 0; i < 7; i++) { const t = i * 2.4, d = r * (0.2 + (i % 3) * 0.22); ctx.beginPath(); ctx.arc(sx + Math.cos(t) * d, sy + Math.sin(t) * d, r * 0.09, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
  }

  private drawStructures(st: GameState, _v: ViewState): void {
    const ctx = this.ctx, sc = this.cam.scale;
    if (sc < 1.5) return;
    const [x0, y0, x1, y1] = this.cam.bounds(5);
    for (const b of st.structures) {
      if (Math.max(b.x, b.x2) < x0 || Math.min(b.x, b.x2) > x1 || Math.max(b.y, b.y2) < y0 || Math.min(b.y, b.y2) > y1) continue;
      const def = STRUCTS[b.type];
      const done = b.progress >= 1;
      ctx.globalAlpha = done ? 1 : 0.55;
      const k = st.kingdoms[b.owner];
      if (def.line) {
        ctx.strokeStyle = b.type === "stoneWall" ? "#7d776c" : b.type === "trench" ? "#6b5235" : "#8a6638";
        ctx.lineWidth = Math.max(2 / sc, b.type === "stoneWall" ? 0.004 : 0.0025);
        if (!done) ctx.setLineDash([0.02, 0.015]);
        // gaps where the wall has been broken through or where a gate stands
        const len = Math.hypot(b.x2 - b.x, b.y2 - b.y) || 1;
        const cuts: [number, number][] = [];
        for (const [t, dmg] of b.holes ?? []) if (dmg >= 1) cuts.push([t - 0.011 / len, t + 0.011 / len]);
        const gates = done ? st.structures.filter((q) => q.type === "gate" && Math.abs(q.x - b.x) < len + 0.1 && Math.abs(q.y - b.y) < len + 0.1 && distSeg(q.x, q.y, b) < 0.01) : [];
        for (const q of gates) { const t = ((q.x - b.x) * (b.x2 - b.x) + (q.y - b.y) * (b.y2 - b.y)) / (len * len); cuts.push([t - 0.012 / len, t + 0.012 / len]); }
        cuts.sort((p, q) => p[0] - q[0]);
        ctx.beginPath();
        let t0 = 0;
        for (const [a0, a1] of cuts) { if (a0 > t0) { ctx.moveTo(b.x + (b.x2 - b.x) * t0, b.y + (b.y2 - b.y) * t0); ctx.lineTo(b.x + (b.x2 - b.x) * a0, b.y + (b.y2 - b.y) * a0); } t0 = Math.max(t0, a1); }
        if (t0 < 1) { ctx.moveTo(b.x + (b.x2 - b.x) * t0, b.y + (b.y2 - b.y) * t0); ctx.lineTo(b.x2, b.y2); }
        ctx.stroke();
        ctx.setLineDash([]);
        // battered spots and rubble
        for (const [t, dmg] of b.holes ?? []) {
          const x = b.x + (b.x2 - b.x) * t, y = b.y + (b.y2 - b.y) * t;
          ctx.fillStyle = dmg >= 1 ? (b.type === "stoneWall" ? "#8d877b" : "#6b4c2c") : "rgba(40,32,24,0.5)";
          ctx.beginPath(); ctx.arc(x, y, Math.max(1.5 / sc, dmg >= 1 ? 0.006 : 0.003), 0, Math.PI * 2); ctx.fill();
        }
      } else if (b.type === "gate" && done) {
        // a gatehouse: two towers either side of the opening, along the wall
        const w = st.structures.find((q) => (q.type === "palisade" || q.type === "stoneWall") && distSeg(b.x, b.y, q) < 0.01);
        const ang = w ? Math.atan2(w.y2 - w.y, w.x2 - w.x) : 0;
        const r = Math.max(2.5 / sc, 0.004);
        ctx.fillStyle = "#8d8677"; ctx.strokeStyle = k?.color ?? "#333"; ctx.lineWidth = 1.5 / sc;
        for (const sgn of [-1, 1]) {
          const x = b.x + Math.cos(ang) * 0.015 * sgn, y = b.y + Math.sin(ang) * 0.015 * sgn;
          ctx.beginPath(); ctx.rect(x - r, y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
        }
      } else {
        const r = Math.max(4 / sc, b.type === "castle" ? 0.12 : b.type === "fort" ? 0.08 : 0.03);
        ctx.fillStyle = b.type === "bridge" ? "#9a7a4c" : b.type === "castle" || b.type === "fort" || b.type === "tower" || b.type === "watchtower" ? "#8d8677" : "#a98a5c";
        ctx.strokeStyle = k?.color ?? "#333";
        ctx.lineWidth = 2 / sc;
        ctx.fillRect(b.x - r, b.y - r, r * 2, r * 2);
        ctx.strokeRect(b.x - r, b.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawSupplyLinks(_st: GameState): void { /* supply lines are drawn per selected formation in drawFormations */ }

  private drawFleets(st: GameState, v: ViewState): void {
    const ctx = this.ctx, cam = this.cam;
    const ship = iconPath("ship");
    for (const fl of st.fleets) {
      if (fl.owner !== st.player && !v.revealAll && !this.fleetVisible(st, fl)) continue;
      const [sx, sy] = cam.toScreen(fl.x, fl.y);
      if (sx < -30 || sy < -30 || sx > cam.w + 30 || sy > cam.h + 30) continue;
      const k = st.kingdoms[fl.owner];
      if (fl.path && fl.owner === st.player) {
        ctx.strokeStyle = "rgba(30,60,90,0.7)"; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(sx, sy);
        for (const [x, y] of fl.path) { const [px, py] = cam.toScreen(x, y); ctx.lineTo(px, py); }
        ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.fillStyle = "#f2e6c8"; ctx.strokeStyle = k?.color ?? "#333"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.rect(sx - 13, sy - 11, 26, 22); ctx.fill(); ctx.stroke();
      ctx.save(); ctx.translate(sx - 9, sy - 9); ctx.scale(0.75, 0.75); ctx.strokeStyle = "#2b2116"; ctx.lineWidth = 2; ctx.stroke(ship); ctx.restore();
      ctx.font = "600 10px 'Alegreya Sans', sans-serif"; ctx.fillStyle = "#2b2116"; ctx.textAlign = "center";
      ctx.fillText(`${fl.ships.length}`, sx + 16, sy - 8);
      ctx.textAlign = "left";
      if (v.fleet === fl.id) { ctx.strokeStyle = "#f3d27a"; ctx.lineWidth = 2; ctx.strokeRect(sx - 16, sy - 14, 32, 28); }
    }
  }

  private fleetVisible(st: GameState, fl: Fleet): boolean {
    for (const o of visibility.observers) if ((o.owner === st.player) && Math.hypot(o.x - fl.x, o.y - fl.y) < o.range) return true;
    return false;
  }

  private drawFormations(st: GameState, v: ViewState): void {
    const ctx = this.ctx, cam = this.cam, sc = cam.scale;
    const [x0, y0, x1, y1] = cam.bounds(3);
    const me = st.player;
    const known = st.kingdoms[me]?.intel ?? {};
    const shown: Formation[] = [];
    for (const f of st.formations) {
      if (f.embarked != null) continue;
      if (f.x < x0 || f.x > x1 || f.y < y0 || f.y > y1) continue;
      if (f.owner !== me && !v.revealAll && !canSee(me, f)) continue;
      shown.push(f);
    }
    // orders and paths of selected formations
    for (const f of shown) {
      if (!v.selected.has(f.id)) continue;
      const [sx, sy] = cam.toScreen(f.x, f.y);
      if (f.path?.length) {
        ctx.strokeStyle = f.order.type === "attack" || f.order.type === "charge" ? "rgba(170,40,30,0.85)" : "rgba(40,30,15,0.75)";
        ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(sx, sy);
        for (const [x, y] of f.path) { const [px, py] = cam.toScreen(x, y); ctx.lineTo(px, py); }
        ctx.stroke(); ctx.setLineDash([]);
        const [ex, ey] = cam.toScreen(f.path[f.path.length - 1][0], f.path[f.path.length - 1][1]);
        ctx.fillStyle = "rgba(40,30,15,0.85)"; ctx.beginPath(); ctx.arc(ex, ey, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      if (f.order.target != null && (f.order.type === "attack" || f.order.type === "charge" || f.order.type === "pursue")) {
        const t = st.formations.find((q) => q.id === f.order.target);
        if (t && (canSee(me, t) || v.revealAll)) {
          const [tx, ty] = cam.toScreen(t.x, t.y);
          ctx.strokeStyle = "rgba(170,40,30,0.9)"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(tx, ty); ctx.stroke();
        }
      }
    }
    const blockMode = sc >= 25;
    this.markers = [];
    const time = v.time ?? st.minute;
    const busy = this.soldiers.update(st, this.world, time, v.live ?? false, blockMode ? shown : [], (f) => this.dotPx(f), (f) => st.kingdoms[f.owner]?.color ?? "#777", performance.now());
    if (busy && (v.live || this.soldiers.busy())) this.dirty = true;
    if (blockMode) {
      for (const f of shown) this.drawBlock(st, f, v.selected.has(f.id), v.hover?.kind === "formation" && v.hover.id === f.id);
    }
    // markers far out (and as labels up close for small blocks)
    const cluster = sc < 2.5 ? 26 : sc < 8 ? 14 : 0;
    const list: Marker[] = [];
    for (const f of shown) {
      const [sx, sy] = cam.toScreen(f.x, f.y);
      if (blockMode) {
        const [w] = footprint(f);
        if (w * sc > 24) continue;
      }
      list.push({ kind: "formation", ids: [f.id], owner: f.owner, x: f.x, y: f.y, men: f.men, role: f.role, sx, sy, age: 0, routing: f.routing });
    }
    // intelligence ghosts: last known positions
    if (!v.revealAll) {
      for (const e of Object.values(known)) {
        if (e.visible) continue;
        if (e.x < x0 || e.x > x1 || e.y < y0 || e.y > y1) continue;
        const [sx, sy] = cam.toScreen(e.x, e.y);
        list.push({ kind: "ghost", ids: [e.id], owner: e.owner, x: e.x, y: e.y, men: e.est, role: e.role, sx, sy, age: st.minute - e.seen, routing: false });
      }
    }
    if (cluster) {
      const merged: Marker[] = [];
      for (const m of list) {
        const sel = m.ids.some((id) => v.selected.has(id));
        const near = sel ? undefined : merged.find((q) => q.kind === m.kind && q.owner === m.owner && !q.ids.some((id) => v.selected.has(id)) && Math.abs(q.sx - m.sx) < cluster && Math.abs(q.sy - m.sy) < cluster);
        if (near) {
          const n = near.ids.length;
          near.sx = (near.sx * n + m.sx) / (n + 1); near.sy = (near.sy * n + m.sy) / (n + 1);
          near.x = (near.x * n + m.x) / (n + 1); near.y = (near.y * n + m.y) / (n + 1);
          near.ids.push(...m.ids); near.men += m.men; near.age = Math.max(near.age, m.age);
        } else merged.push({ ...m, ids: [...m.ids] });
      }
      this.markers = merged;
    } else this.markers = list;
    for (const m of this.markers) this.drawMarker(st, m, m.ids.some((id) => v.selected.has(id)), v.hover?.id != null && m.ids.includes(v.hover.id));
  }

  private drawMarker(st: GameState, m: Marker, selected: boolean, hover: boolean): void {
    const ctx = this.ctx;
    const k = st.kingdoms[m.owner];
    const W = 30, H = 22;
    const x = Math.round(m.sx - W / 2), y = Math.round(m.sy - H / 2);
    const ghost = m.kind === "ghost";
    ctx.globalAlpha = ghost ? clamp(0.85 - m.age / (1440 * 30), 0.3, 0.85) : 1;
    ctx.fillStyle = ghost ? "rgba(242,230,200,0.6)" : "#f2e6c8";
    ctx.fillRect(x, y, W, H);
    ctx.fillStyle = k?.color ?? "#555";
    ctx.fillRect(x, y, 6, H);
    ctx.strokeStyle = selected ? "#f3d27a" : hover ? "#fff6dc" : m.owner === st.player ? "#2b2116" : atWar(st, st.player, m.owner) ? "#a5281f" : "#2b2116";
    ctx.lineWidth = selected ? 3 : 1.5;
    if (ghost) ctx.setLineDash([3, 2]);
    ctx.strokeRect(x + 0.5, y + 0.5, W - 1, H - 1);
    ctx.setLineDash([]);
    const ico = m.ids.length > 1 ? "soldiers" : ROLE_INFO[m.role as keyof typeof ROLE_INFO]?.icon ?? "soldiers";
    ctx.save(); ctx.translate(x + 9, y + 3); ctx.scale(0.66, 0.66); ctx.strokeStyle = "#2b2116"; ctx.lineWidth = 2.2; ctx.stroke(iconPath(ico)); ctx.restore();
    // strength tab
    const label = (ghost ? "~" : "") + fmt(m.men);
    ctx.font = "700 10px 'Alegreya Sans', sans-serif";
    const tw = ctx.measureText(label).width + 6;
    ctx.fillStyle = m.routing ? "#a5281f" : "#2b2116";
    ctx.fillRect(Math.round(m.sx - tw / 2), y + H, Math.round(tw), 12);
    ctx.fillStyle = "#f2e6c8"; ctx.textAlign = "center";
    ctx.fillText(label, m.sx, y + H + 9.5);
    if (m.ids.length > 1) { ctx.fillStyle = "#2b2116"; ctx.font = "700 9px 'Alegreya Sans', sans-serif"; ctx.fillText(`×${m.ids.length}`, x + W + 7, y + 8); }
    ctx.textAlign = "left";
    ctx.globalAlpha = 1;
  }

  /** Close-up formation: oriented block of soldiers. */
  private drawBlock(st: GameState, f: Formation, selected: boolean, hover: boolean): void {
    const ctx = this.ctx, cam = this.cam, sc = cam.scale;
    const [w, d] = footprint(f);
    const [sx, sy] = cam.toScreen(f.x, f.y);
    const k = st.kingdoms[f.owner];
    const col = k?.color ?? "#777";
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(f.facing);
    // local frame: +x forward, +y right. Front edge at x = +d/2.
    const W = Math.max(3, w * sc), D = Math.max(4, d * sc);
    if (f.routing) ctx.globalAlpha = 0.6;
    if (!(this.dotPx(f) > 0 && this.soldiers.has(f.id)) || selected) {
      ctx.fillStyle = selected ? "rgba(243,210,122,0.25)" : "rgba(40,30,20,0.12)";
      ctx.fillRect(-D / 2 - 2, -W / 2 - 2, D + 4, W + 4);
    }
    const cav = isCavalry(f.role);
    if (f.guns > 0) {
      for (let i = 0; i < f.guns; i++) {
        const gy = -W / 2 + ((i + 0.5) / f.guns) * W;
        ctx.fillStyle = "#4a3a28"; ctx.fillRect(-0.004 * sc, gy - 0.002 * sc, 0.008 * sc, 0.004 * sc);
        ctx.fillStyle = "#2a2a2a"; ctx.fillRect(0, gy - 0.0012 * sc, 0.009 * sc, 0.0024 * sc);
      }
    }
    const depth = f.guns > 0 ? 2 : Math.max(1, Math.round(d / ((cav ? 3.2 : 1.6) / 1000) / (f.shape === "loose" || f.shape === "skirmish" ? 2 : 1)));
    const files = Math.max(1, Math.ceil(f.men / depth));
    const pxPerMan = W / files;
    if (this.dotPx(f) > 0 && this.soldiers.has(f.id)) {
      // every man a dot that walks to his place (drawn in screen space)
      ctx.restore();
      this.soldiers.draw(ctx, cam, f, col);
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(f.facing);
      if (f.routing) ctx.globalAlpha = 0.6;
      if (f.guns > 0) {
        for (let i = 0; i < f.guns; i++) {
          const gy = -W / 2 + ((i + 0.5) / f.guns) * W;
          ctx.fillStyle = "#4a3a28"; ctx.fillRect(-0.004 * sc, gy - 0.002 * sc, 0.008 * sc, 0.004 * sc);
          ctx.fillStyle = "#2a2a2a"; ctx.fillRect(0, gy - 0.0012 * sc, 0.009 * sc, 0.0024 * sc);
        }
      }
    } else if (pxPerMan >= 1.1 && f.men <= 8000) {
      ctx.fillStyle = col;
      const r = Math.max(0.5, Math.min(pxPerMan, D / depth) * (cav ? 0.42 : 0.38));
      for (let i = 0; i < f.men; i++) {
        const row = Math.floor(i / files), file = i % files;
        const x = D / 2 - ((row + 0.5) / depth) * D + (hash2(f.id, i, 1) - 0.5) * r * 0.6;
        const y = -W / 2 + ((file + 0.5) / files) * W + (hash2(f.id, i, 2) - 0.5) * r * 0.6;
        if (cav) ctx.fillRect(x - r * 1.4, y - r * 0.6, r * 2.8, r * 1.2);
        else ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      if (r > 1.5) {
        // front rank highlight in a darker tone
        ctx.fillStyle = "rgba(20,15,10,0.35)";
        ctx.fillRect(D / 2 - D / depth, -W / 2, D / depth, W);
      }
    } else {
      ctx.fillStyle = col;
      ctx.fillRect(-D / 2, -W / 2, D, W);
      ctx.fillStyle = "rgba(20,15,10,0.3)";
      ctx.fillRect(D / 2 - Math.max(1.5, D * 0.2), -W / 2, Math.max(1.5, D * 0.2), W);
    }
    const dots = this.dotPx(f) > 0 && this.soldiers.has(f.id);
    ctx.strokeStyle = selected ? "#f3d27a" : hover ? "#fff6dc" : dots ? "rgba(30,20,10,0.25)" : "rgba(30,20,10,0.8)";
    ctx.lineWidth = selected ? 2.5 : 1;
    if (dots && !selected && !hover) ctx.setLineDash([3, 3]);
    ctx.strokeRect(-D / 2 - 1, -W / 2 - 1, D + 2, W + 2);
    ctx.setLineDash([]);
    // facing arrow
    ctx.fillStyle = selected ? "#f3d27a" : "rgba(30,20,10,0.8)";
    ctx.beginPath(); ctx.moveTo(D / 2 + 9, 0); ctx.lineTo(D / 2 + 3, -4); ctx.lineTo(D / 2 + 3, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
    // banner label
    if (W > 20 || selected) {
      ctx.font = "600 11px 'Alegreya Sans', sans-serif";
      ctx.textAlign = "center";
      const label = `${f.name} · ${fmt(f.men)}`;
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(246,236,210,0.85)"; ctx.fillStyle = "#2b1d10";
      const ly = sy - Math.max(W, D) / 2 - 8;
      ctx.strokeText(label, sx, ly); ctx.fillText(label, sx, ly);
      // morale bar
      const bw = 36;
      ctx.fillStyle = "rgba(30,20,10,0.6)"; ctx.fillRect(sx - bw / 2, ly + 3, bw, 3);
      ctx.fillStyle = f.morale > 50 ? "#5c8a3c" : f.morale > 25 ? "#c49a2c" : "#a5281f";
      ctx.fillRect(sx - bw / 2, ly + 3, (bw * f.morale) / 100, 3);
      ctx.textAlign = "left";
    }
  }

  /** On-screen size of one soldier dot, or 0 when the formation is drawn as a solid block. */
  private dotPx(f: Formation): number {
    const sc = this.cam.scale;
    if (sc < 25) return 0;
    const [w, d] = footprint(f);
    const cav = isCavalry(f.role);
    const n = Math.min(f.men, 2400);
    const depth = f.guns > 0 ? 2 : Math.max(1, Math.round(d / ((cav ? 3.2 : 1.6) / 1000) / (f.shape === "loose" || f.shape === "skirmish" ? 2 : 1)));
    const px = (w * sc) / Math.max(1, Math.ceil(n / depth));
    return px >= 1.1 ? px : 0;
  }

  /** Beaten zones of area fire: own ones always, the one being aimed under the pointer in bright red. */
  private drawBarrages(st: GameState, v: ViewState): void {
    const ctx = this.ctx, cam = this.cam, sc = cam.scale;
    const shape = (f: Formation, b: { x: number; y: number; shape: "circle" | "line"; ang: number }, strong: boolean) => {
      const sz = barrageSize(f);
      const [x, y] = cam.toScreen(b.x, b.y);
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = strong ? "rgba(200,40,30,0.22)" : "rgba(200,40,30,0.1)";
      ctx.strokeStyle = strong ? "rgba(200,40,30,0.95)" : "rgba(200,40,30,0.55)";
      ctx.lineWidth = strong ? 2 : 1.2;
      ctx.setLineDash(strong ? [] : [5, 4]);
      ctx.beginPath();
      if (b.shape === "circle") ctx.arc(0, 0, Math.max(5, sz.r * sc), 0, Math.PI * 2);
      else { ctx.rotate(b.ang); const L = Math.max(10, sz.len * sc), W = Math.max(4, sz.w * sc); ctx.rect(-L / 2, -W / 2, L, W); }
      ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };
    for (const f of st.formations) {
      if (!f.barrage || f.owner !== st.player) continue;
      const sel = v.selected.has(f.id);
      if (sel) {
        const [ax, ay] = cam.toScreen(f.x, f.y), [bx, by] = cam.toScreen(f.barrage.x, f.barrage.y);
        ctx.strokeStyle = "rgba(200,40,30,0.6)"; ctx.lineWidth = 1.2; ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      }
      shape(f, f.barrage, sel);
    }
    const a = v.aim;
    if (a) {
      const fs = st.formations.filter((f) => a.ids.includes(f.id));
      for (const f of fs) shape(f, { x: a.x, y: a.y, shape: a.shape, ang: Math.atan2(a.y - f.y, a.x - f.x) + Math.PI / 2 }, true);
      // range rings of the shooters
      ctx.strokeStyle = "rgba(200,40,30,0.35)"; ctx.lineWidth = 1; ctx.setLineDash([6, 5]);
      for (const f of fs) {
        const [x, y] = cam.toScreen(f.x, f.y);
        const r = (f.guns > 0 && f.gunType ? ({ cannon: 1, catapult: 0.3, trebuchet: 0.4 } as const)[f.gunType] : ({ bow: 0.23, crossbow: 0.26, handgun: 0.12 } as Record<string, number>)[f.kit.weapon] ?? 0.2) * sc;
        if (r > 8) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); }
      }
      ctx.setLineDash([]);
    }
  }

  private drawBattles(st: GameState): void {
    const ctx = this.ctx, cam = this.cam;
    const sw = iconPath("swords");
    for (const b of st.battles) {
      if (b.end != null) continue;
      if (!b.sides.some((s) => s.kingdom === st.player) && !b.playerSeen) continue;
      const [sx, sy] = cam.toScreen(b.x, b.y);
      if (sx < -30 || sy < -30 || sx > cam.w + 30 || sy > cam.h + 30) continue;
      const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 250);
      ctx.fillStyle = `rgba(165,40,31,${0.85 * pulse})`;
      ctx.beginPath(); ctx.arc(sx, sy - 26, 13, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.translate(sx - 9, sy - 35); ctx.scale(0.75, 0.75); ctx.strokeStyle = "#f6ecd2"; ctx.lineWidth = 2.4; ctx.stroke(sw); ctx.restore();
      this.dirty = true;
    }
  }

  private drawPreviews(v: ViewState): void {
    const ctx = this.ctx, cam = this.cam;
    if (v.box) {
      const [a, b, c, d] = v.box;
      ctx.fillStyle = "rgba(243,210,122,0.15)"; ctx.strokeStyle = "#f3d27a"; ctx.lineWidth = 1.5;
      ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
      ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    }
    if (v.line) {
      const [ax, ay] = cam.toScreen(v.line.x0, v.line.y0), [bx, by] = cam.toScreen(v.line.x1, v.line.y1);
      ctx.strokeStyle = "#f3d27a"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
      // facing arrow perpendicular to the line
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const ang = Math.atan2(by - ay, bx - ax) - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx + Math.cos(ang) * 22, my + Math.sin(ang) * 22); ctx.stroke();
      ctx.fillStyle = "#f3d27a";
      ctx.beginPath(); ctx.arc(mx + Math.cos(ang) * 22, my + Math.sin(ang) * 22, 4, 0, Math.PI * 2); ctx.fill();
    }
    if (v.placement) {
      const p = v.placement;
      const [ax, ay] = cam.toScreen(p.x, p.y), [bx, by] = cam.toScreen(p.x2, p.y2);
      ctx.strokeStyle = p.ok ? "rgba(60,130,60,0.95)" : "rgba(170,40,30,0.95)";
      ctx.fillStyle = p.ok ? "rgba(60,130,60,0.3)" : "rgba(170,40,30,0.3)";
      ctx.lineWidth = 4;
      if (ax !== bx || ay !== by) { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(ax, ay, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- picking
  hitTest(st: GameState, sx: number, sy: number, revealAll: boolean): Hit | null {
    const cam = this.cam;
    // markers first (they are drawn on top)
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i];
      if (Math.abs(sx - m.sx) < 17 && sy > m.sy - 13 && sy < m.sy + 24) return m.kind === "ghost" ? { kind: "ghost", id: m.ids[0] } : { kind: "formation", id: this.pickInCluster(st, m) };
    }
    if (cam.scale >= 25) {
      const [wx, wy] = cam.toWorld(sx, sy);
      let best: Formation | null = null, bd = 1e9;
      for (const f of st.formations) {
        if (f.embarked != null) continue;
        if (f.owner !== st.player && !revealAll && !canSee(st.player, f)) continue;
        const [w, d] = footprint(f);
        const c = Math.cos(-f.facing), s = Math.sin(-f.facing);
        const dx = wx - f.x, dy = wy - f.y;
        const lx = dx * c - dy * s, ly = dx * s + dy * c;
        const pad = 6 / cam.scale;
        if (Math.abs(lx) < d / 2 + pad && Math.abs(ly) < w / 2 + pad) { const dd = Math.hypot(dx, dy); if (dd < bd) { bd = dd; best = f; } }
      }
      if (best) return { kind: "formation", id: best.id };
    }
    for (const fl of st.fleets) {
      if (fl.owner !== st.player && !revealAll && !this.fleetVisible(st, fl)) continue;
      const [px, py] = cam.toScreen(fl.x, fl.y);
      if (Math.abs(px - sx) < 15 && Math.abs(py - sy) < 13) return { kind: "fleet", id: fl.id };
    }
    for (const b of st.battles) {
      if (b.end != null) continue;
      const [px, py] = cam.toScreen(b.x, b.y);
      if (Math.hypot(px - sx, py - 26 - sy) < 14) return { kind: "battle", id: b.id };
    }
    let bs: Settlement | null = null, bd = 1e9;
    for (const s of st.settlements) {
      const [px, py] = cam.toScreen(s.x, s.y);
      const r = Math.max(12, baseRadius(s) * cam.scale > 8 ? townGeo(this.world, s, Object.values(st.kingdoms).some((q) => q.capital === s.id && q.alive)).ext * cam.scale : 0);
      const d = Math.hypot(px - sx, py - sy);
      if (d < r && d < bd) { bd = d; bs = s; }
    }
    if (bs) return { kind: "settlement", id: bs.id };
    return null;
  }

  private pickInCluster(st: GameState, m: Marker): number {
    if (m.ids.length === 1) return m.ids[0];
    return m.ids.map((id) => st.formations.find((f) => f.id === id)!).filter(Boolean).sort((a, b) => b.men - a.men)[0]?.id ?? m.ids[0];
  }

  /** Formation ids under a cluster marker (to select a whole stack). */
  clusterAt(sx: number, sy: number): number[] {
    for (let i = this.markers.length - 1; i >= 0; i--) {
      const m = this.markers[i];
      if (m.kind === "formation" && Math.abs(sx - m.sx) < 17 && sy > m.sy - 13 && sy < m.sy + 24) return m.ids;
    }
    return [];
  }

  /** Own formations inside a screen rectangle. */
  boxSelect(st: GameState, a: number, b: number, c: number, d: number): number[] {
    const x0 = Math.min(a, c), x1 = Math.max(a, c), y0 = Math.min(b, d), y1 = Math.max(b, d);
    return st.formations.filter((f) => {
      if (f.owner !== st.player || f.embarked != null) return false;
      const [sx, sy] = this.cam.toScreen(f.x, f.y);
      return sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1;
    }).map((f) => f.id);
  }
}
