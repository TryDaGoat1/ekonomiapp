// The map on its table: dark wood outside the map, the terrain clipped to the map,
// and a brass frame with degree marks along its edges.

import { BOUNDS } from "../data/geography";
import { CELL_KM, type World } from "../world/world";
import { Camera } from "./camera";
import { TILE, TerrainRenderer } from "./terrain";

const SEA = "#6f9fb8";
const BRASS = "#a8834a";
const BRASS_HI = "#d9b765";

export class MapView {
  readonly cam = new Camera();
  readonly terrain: TerrainRenderer;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private table: CanvasPattern | null = null;
  private keep = new Set<string>();
  dirty = true;

  constructor(readonly canvas: HTMLCanvasElement, readonly world: World) {
    this.ctx = canvas.getContext("2d")!;
    this.terrain = new TerrainRenderer(world);
    this.cam.worldW = world.widthKm;
    this.cam.worldH = world.heightKm;
    this.table = this.ctx.createPattern(woodGrain(), "repeat");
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

  /** Paints tiles that are waiting. Returns true if new ones arrived. */
  work(budgetMs: number): boolean {
    const did = this.terrain.work(budgetMs, this.keep);
    if (did) this.dirty = true;
    return did;
  }

  render(now: number): void {
    if (this.cam.update(now)) this.dirty = true;
    if (!this.dirty) return;
    this.dirty = false;
    const ctx = this.ctx, cam = this.cam;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const [x0, y0] = cam.toScreen(0, 0), [x1, y1] = cam.toScreen(cam.worldW, cam.worldH);
    const edgeVisible = x0 > -24 || y0 > -24 || x1 < cam.w + 24 || y1 < cam.h + 24;
    if (edgeVisible) {
      ctx.fillStyle = "#1d1711";
      ctx.fillRect(0, 0, cam.w, cam.h);
      if (this.table) {
        // the grain moves with the map so panning feels like sliding over a table
        ctx.save();
        ctx.translate(x0 % 512, y0 % 512);
        ctx.fillStyle = this.table;
        ctx.fillRect(-512, -512, cam.w + 1024, cam.h + 1024);
        ctx.restore();
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, x1 - x0, y1 - y0);
    ctx.clip();
    ctx.fillStyle = SEA;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    this.drawTerrain();
    ctx.restore();
    if (edgeVisible) this.drawFrame(x0, y0, x1, y1);
  }

  /** Overview under everything, then tiles at the level matching the zoom (coarser ones stand in while painting). */
  private drawTerrain(): void {
    const cam = this.cam, ctx = this.ctx;
    const level = Math.max(0, Math.min(16, Math.round(Math.log2(cam.scale / 0.125) + 0.3)));
    const km = TILE / TerrainRenderer.scale(level);
    const [bx0, by0, bx1, by1] = cam.bounds();
    this.drawOverview();
    const tx0 = Math.max(0, Math.floor(bx0 / km)), ty0 = Math.max(0, Math.floor(by0 / km));
    const tx1 = Math.min(Math.ceil(this.world.widthKm / km) - 1, Math.floor(bx1 / km));
    const ty1 = Math.min(Math.ceil(this.world.heightKm / km) - 1, Math.floor(by1 / km));
    const keep = new Set<string>();
    const sz = km * cam.scale;
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        keep.add(`${level}/${tx}/${ty}`);
        const [sx, sy] = cam.toScreen(tx * km, ty * km);
        let tile = this.terrain.get(level, tx, ty);
        if (tile) { ctx.drawImage(tile, Math.floor(sx), Math.floor(sy), Math.ceil(sz + 0.5), Math.ceil(sz + 0.5)); continue; }
        for (let l = level - 1; l >= Math.max(0, level - 5); l--) {
          const f = 2 ** (level - l), ptx = Math.floor(tx / f), pty = Math.floor(ty / f);
          tile = this.terrain.peek(`${l}/${ptx}/${pty}`);
          if (tile) {
            const sub = TILE / f;
            ctx.drawImage(tile, (tx - ptx * f) * sub, (ty - pty * f) * sub, sub, sub, Math.floor(sx), Math.floor(sy), Math.ceil(sz + 0.5), Math.ceil(sz + 0.5));
            break;
          }
        }
      }
    this.keep = keep;
    if (this.terrain.pending()) this.dirty = true;
  }

  /** The one-pixel-per-cell overview, only the part on screen. */
  private drawOverview(): void {
    const ctx = this.ctx, cam = this.cam, img = this.terrain.overview;
    const [x0, y0, x1, y1] = cam.bounds();
    const sx0 = Math.max(0, Math.floor(x0 / CELL_KM) - 1), sy0 = Math.max(0, Math.floor(y0 / CELL_KM) - 1);
    const sx1 = Math.min(img.width, Math.ceil(x1 / CELL_KM) + 1), sy1 = Math.min(img.height, Math.ceil(y1 / CELL_KM) + 1);
    if (sx1 <= sx0 || sy1 <= sy0) return;
    const [dx, dy] = cam.toScreen(sx0 * CELL_KM, sy0 * CELL_KM);
    const k = CELL_KM * cam.scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, dx, dy, (sx1 - sx0) * k, (sy1 - sy0) * k);
  }

  /** Brass frame with marks every 5° (every degree when there is room) and labels on the table. */
  private drawFrame(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx, cam = this.cam;
    const band = 14;
    ctx.save();
    // dark band with brass edges
    ctx.fillStyle = "#15110c";
    ctx.fillRect(x0 - band, y0 - band, x1 - x0 + band * 2, band);
    ctx.fillRect(x0 - band, y1, x1 - x0 + band * 2, band);
    ctx.fillRect(x0 - band, y0, band, y1 - y0);
    ctx.fillRect(x1, y0, band, y1 - y0);
    ctx.strokeStyle = BRASS; ctx.lineWidth = 2;
    ctx.strokeRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 - band + 0.75, y0 - band + 0.75, x1 - x0 + band * 2 - 1.5, y1 - y0 + band * 2 - 1.5);
    // degree marks
    const lonSpan = BOUNDS.lonMax - BOUNDS.lonMin, latSpan = BOUNDS.latMax - BOUNDS.latMin;
    const pxPerDeg = ((x1 - x0) / lonSpan);
    const step = pxPerDeg > 140 ? 1 : pxPerDeg > 28 ? 5 : 10;
    ctx.fillStyle = BRASS_HI;
    ctx.strokeStyle = BRASS;
    ctx.font = "600 11px Cinzel, Georgia, serif";
    ctx.textBaseline = "middle";
    for (let lon = Math.ceil(BOUNDS.lonMin / step) * step; lon <= BOUNDS.lonMax; lon += step) {
      const x = x0 + ((lon - BOUNDS.lonMin) / lonSpan) * (x1 - x0);
      if (x < -40 || x > cam.w + 40) continue;
      const major = lon % 5 === 0;
      for (const [ya, yb] of [[y0 - band, y0 - band + (major ? 9 : 5)], [y1 + band - (major ? 9 : 5), y1 + band]]) {
        ctx.beginPath(); ctx.moveTo(x, ya); ctx.lineTo(x, yb); ctx.stroke();
      }
      if (major) {
        ctx.textAlign = "center";
        const label = `${Math.abs(lon)}°${lon < 0 ? "W" : lon > 0 ? "E" : ""}`;
        ctx.fillText(label, x, y0 - band - 10);
        ctx.fillText(label, x, y1 + band + 11);
      }
    }
    for (let lat = Math.ceil(BOUNDS.latMin / step) * step; lat <= BOUNDS.latMax; lat += step) {
      const y = y0 + ((BOUNDS.latMax - lat) / latSpan) * (y1 - y0);
      if (y < -40 || y > cam.h + 40) continue;
      const major = lat % 5 === 0;
      for (const [xa, xb] of [[x0 - band, x0 - band + (major ? 9 : 5)], [x1 + band - (major ? 9 : 5), x1 + band]]) {
        ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke();
      }
      if (major) {
        ctx.textAlign = "right"; ctx.fillText(`${lat}°N`, x0 - band - 6, y);
        ctx.textAlign = "left"; ctx.fillText(`${lat}°N`, x1 + band + 6, y);
      }
    }
    // corner rosettes
    ctx.fillStyle = BRASS;
    for (const [cx, cy] of [[x0 - band / 2, y0 - band / 2], [x1 + band / 2, y0 - band / 2], [x0 - band / 2, y1 + band / 2], [x1 + band / 2, y1 + band / 2]]) {
      ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#15110c"; ctx.beginPath(); ctx.arc(cx, cy, 2, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = BRASS;
    }
    ctx.restore();
  }
}

/** A tileable dark wood texture, drawn once. */
function woodGrain(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1d1711";
  g.fillRect(0, 0, 512, 512);
  let s = 1450;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    const y = rnd() * 512, amp = 2 + rnd() * 6, freq = (1 + Math.floor(rnd() * 3)) * (Math.PI * 2) / 512, ph = rnd() * 6;
    g.strokeStyle = rnd() < 0.5 ? `rgba(60,44,28,${0.25 + rnd() * 0.35})` : `rgba(8,6,4,${0.2 + rnd() * 0.3})`;
    g.lineWidth = 0.6 + rnd() * 1.6;
    g.beginPath();
    for (let x = -4; x <= 516; x += 8) {
      const yy = y + Math.sin(x * freq + ph) * amp;
      if (x < 0) g.moveTo(x, yy); else g.lineTo(x, yy);
    }
    g.stroke();
  }
  return c;
}
