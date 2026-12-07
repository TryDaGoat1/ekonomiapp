// View transform between map kilometres and screen pixels (CSS px), with the rules for
// how far you may zoom and pan, smooth fly-to and the glide after a flick.
//
// Rules:
// - Zoomed fully out, the whole map is visible with room around its frame.
// - Zoomed in, you may pan past the frame, but the screen centre always stays on the map,
//   so part of the map is always in view.

export interface ZoomStop { name: string; scale: number }

/** Named zoom levels shown on the zoom bar (px per km). The first is replaced by "whole map". */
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
  maxScale = 8000;
  worldW = 3700;
  worldH = 3300;
  /** Empty screen kept around the map when it is fitted (fraction of the screen). */
  fitMargin = 0.08;
  /** Insets (CSS px) covered by interface, so "fit" centres the map in the free area. */
  inset = { top: 0, right: 0, bottom: 0, left: 0 };

  /** Scale at which the whole map fits the free area with a margin. */
  fitScale(): number {
    const w = Math.max(80, this.w - this.inset.left - this.inset.right), h = Math.max(80, this.h - this.inset.top - this.inset.bottom);
    return Math.min(w / this.worldW, h / this.worldH) * (1 - this.fitMargin * 2);
  }

  /** Lowest zoom: a little below the fit, so the frame and the table around it show. */
  get minScale(): number { return this.fitScale() * 0.85; }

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

  /** Zoom by a factor, keeping the map point under (sx, sy) where it is. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    this.x = wx - (sx - this.w / 2) / this.scale;
    this.y = wy - (sy - this.h / 2) / this.scale;
    this.clamp();
  }

  clamp(): void {
    this.scale = Math.min(this.maxScale, Math.max(this.minScale, this.scale));
    this.x = Math.max(0, Math.min(this.worldW, this.x));
    this.y = Math.max(0, Math.min(this.worldH, this.y));
  }

  /** Camera position that shows the whole map centred in the free area. */
  fitView(): { x: number; y: number; scale: number } {
    const s = this.fitScale();
    const ox = (this.inset.left - this.inset.right) / 2, oy = (this.inset.top - this.inset.bottom) / 2;
    return { x: this.worldW / 2 - ox / s, y: this.worldH / 2 - oy / s, scale: s };
  }

  // ---- position on the zoom bar: 0 = fully out, 1 = fully in (logarithmic) ----
  zoomT(scale = this.scale): number {
    return (Math.log(scale) - Math.log(this.minScale)) / (Math.log(this.maxScale) - Math.log(this.minScale));
  }
  scaleAtT(t: number): number {
    return Math.exp(Math.log(this.minScale) + Math.max(0, Math.min(1, t)) * (Math.log(this.maxScale) - Math.log(this.minScale)));
  }
  stops(): ZoomStop[] {
    return ZOOM_STOPS.map((s, i) => (i === 0 ? { name: s.name, scale: this.fitScale() } : s));
  }
  /** Name of the nearest zoom level. */
  levelName(): string {
    let best = ZOOM_STOPS[0].name, bd = Infinity;
    for (const s of this.stops()) { const d = Math.abs(Math.log(s.scale / this.scale)); if (d < bd) { bd = d; best = s.name; } }
    return best;
  }

  // ---- animation: fly-to and glide ----
  private anim: { x: number; y: number; s: number; t0: number; ms: number; fx: number; fy: number; fs: number } | null = null;
  private glide: { vx: number; vy: number; t: number } | null = null;

  flyTo(x: number, y: number, scale = this.scale, ms = 380): void {
    this.glide = null;
    this.anim = { x, y, s: Math.min(this.maxScale, Math.max(this.minScale, scale)), t0: performance.now(), ms, fx: this.x, fy: this.y, fs: this.scale };
  }

  /** Zoom by a factor around a screen point, animated. */
  flyZoomAt(sx: number, sy: number, factor: number, ms = 260): void {
    const s = Math.min(this.maxScale, Math.max(this.minScale, this.scale * factor));
    const [wx, wy] = this.toWorld(sx, sy);
    this.flyTo(wx - (sx - this.w / 2) / s, wy - (sy - this.h / 2) / s, s, ms);
  }

  /** Keeps moving after a flick; velocity in px per ms. */
  startGlide(vx: number, vy: number): void {
    if (Math.hypot(vx, vy) < 0.15) return;
    this.anim = null;
    this.glide = { vx, vy, t: performance.now() };
  }

  /** Advances animations. Returns true while something moved. */
  update(now: number): boolean {
    const a = this.anim;
    if (a) {
      const t = Math.min(1, (now - a.t0) / a.ms);
      const e = 1 - Math.pow(1 - t, 3);
      // interpolate zoom in log space and position so the motion looks even
      this.scale = Math.exp(Math.log(a.fs) + (Math.log(a.s) - Math.log(a.fs)) * e);
      this.x = a.fx + (a.x - a.fx) * e;
      this.y = a.fy + (a.y - a.fy) * e;
      this.clamp();
      if (t >= 1) this.anim = null;
      return true;
    }
    const g = this.glide;
    if (g) {
      const dt = Math.min(50, now - g.t);
      g.t = now;
      this.pan(g.vx * dt, g.vy * dt);
      const decay = Math.pow(0.994, dt);
      g.vx *= decay; g.vy *= decay;
      if (Math.hypot(g.vx, g.vy) < 0.02) this.glide = null;
      return true;
    }
    return false;
  }

  stop(): void { this.anim = null; this.glide = null; }
  get moving(): boolean { return !!this.anim || !!this.glide; }
}

/** A round length for a scale bar about `px` pixels long: [km, label]. */
export function scaleBar(scale: number, px = 110): [number, string] {
  const km = px / scale;
  const p = Math.pow(10, Math.floor(Math.log10(km)));
  const n = km / p >= 5 ? 5 : km / p >= 2 ? 2 : 1;
  const v = n * p;
  return [v, v >= 1 ? `${v} km` : `${Math.round(v * 1000)} m`];
}
