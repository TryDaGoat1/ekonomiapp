// View transform between world kilometres and screen pixels (CSS px).

export interface ZoomStop { name: string; scale: number }

/** Named zoom levels on the zoom bar (px per km). "Europe" is the whole map, whatever the screen. */
export const ZOOM_STOPS: ZoomStop[] = [
  { name: "Europe", scale: 0 },
  { name: "Lands", scale: 0.8 },
  { name: "Provinces", scale: 4 },
  { name: "Countryside", scale: 25 },
  { name: "Town", scale: 200 },
  { name: "Streets", scale: 1500 },
  { name: "Ground", scale: 8000 },
];

export class Camera {
  x = 1800; // km at the screen centre
  y = 1700;
  scale = 0.3; // px per km
  w = 800; // viewport in CSS px
  h = 600;
  minScale = 0.12;
  maxScale = 8000;
  worldW = 3700;
  worldH = 3300;

  toScreen(x: number, y: number): [number, number] {
    return [(x - this.x) * this.scale + this.w / 2, (y - this.y) * this.scale + this.h / 2];
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.w / 2) / this.scale + this.x, (sy - this.h / 2) / this.scale + this.y];
  }

  /** Visible rectangle in km: x0, y0, x1, y1. */
  bounds(margin = 0): [number, number, number, number] {
    const hw = this.w / 2 / this.scale + margin, hh = this.h / 2 / this.scale + margin;
    return [this.x - hw, this.y - hh, this.x + hw, this.y + hh];
  }

  pan(dx: number, dy: number): void {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.clamp();
  }

  /** Zoom by factor around a screen point. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    this.x = wx - (sx - this.w / 2) / this.scale;
    this.y = wy - (sy - this.h / 2) / this.scale;
    this.clamp();
  }

  /**
   * Keeps the view on the map. Fully zoomed out the whole map is visible inside a frame;
   * closer in, the map edge is never passed. If the map is narrower than the screen it is centred.
   */
  clamp(): void {
    this.minScale = Math.min(this.w / this.worldW, this.h / this.worldH) * 0.94;
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
    const hw = this.w / 2 / this.scale, hh = this.h / 2 / this.scale;
    this.x = hw * 2 >= this.worldW ? this.worldW / 2 : Math.max(hw, Math.min(this.worldW - hw, this.x));
    this.y = hh * 2 >= this.worldH ? this.worldH / 2 : Math.max(hh, Math.min(this.worldH - hh, this.y));
  }

  /** The zoom levels with "Europe" set to the whole-map zoom of this screen. */
  stops(): ZoomStop[] {
    return ZOOM_STOPS.map((z, i) => ({ name: z.name, scale: i === 0 ? this.minScale : Math.max(this.minScale, z.scale) }));
  }
  /** Position of a zoom on the bar, 0 (whole map) .. 1 (ground), even in log space. */
  zoomT(scale = this.scale): number {
    return Math.log(scale / this.minScale) / Math.log(this.maxScale / this.minScale);
  }
  scaleAtT(t: number): number {
    return this.minScale * Math.pow(this.maxScale / this.minScale, Math.min(1, Math.max(0, t)));
  }
  /** Name of the nearest zoom level. */
  levelName(): string {
    let best = ZOOM_STOPS[0].name, bd = Infinity;
    for (const z of this.stops()) { const d = Math.abs(Math.log(z.scale / this.scale)); if (d < bd) { bd = d; best = z.name; } }
    return best;
  }

  // smooth fly-to
  private anim: { x: number; y: number; s: number; t0: number; ms: number; fx: number; fy: number; fs: number } | null = null;
  flyTo(x: number, y: number, scale = this.scale, ms = 450): void {
    this.anim = { x, y, s: Math.min(this.maxScale, Math.max(this.minScale, scale)), t0: performance.now(), ms, fx: this.x, fy: this.y, fs: this.scale };
    this.anchor = null;
  }
  /** Zoom by a factor around a screen point, animated; the point under it stays put. */
  flyZoomAt(sx: number, sy: number, factor: number, ms = 260): void {
    const base = this.anim ? this.anim.s : this.scale; // repeated presses add up
    const s = Math.min(this.maxScale, Math.max(this.minScale, base * factor));
    const [wx, wy] = this.toWorld(sx, sy);
    this.flyTo(wx - (sx - this.w / 2) / s, wy - (sy - this.h / 2) / s, s, ms);
    this.anchor = { wx, wy, sx, sy };
  }
  private anchor: { wx: number; wy: number; sx: number; sy: number } | null = null;
  /** Returns true while animating. */
  update(now: number): boolean {
    const a = this.anim;
    if (!a) return false;
    const t = Math.min(1, (now - a.t0) / a.ms);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    this.scale = Math.exp(Math.log(a.fs) + (Math.log(a.s) - Math.log(a.fs)) * e);
    if (this.anchor) {
      // zooming at a point: that point stays under the pointer the whole way
      const c = this.anchor;
      this.x = c.wx - (c.sx - this.w / 2) / this.scale;
      this.y = c.wy - (c.sy - this.h / 2) / this.scale;
    } else {
      this.x = a.fx + (a.x - a.fx) * e;
      this.y = a.fy + (a.y - a.fy) * e;
    }
    this.clamp();
    if (t >= 1) { this.anim = null; this.anchor = null; }
    return true;
  }
  stopAnim(): void { this.anim = null; this.anchor = null; }
}
