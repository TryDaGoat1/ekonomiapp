// View transform between world kilometres and screen pixels (CSS px).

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

  // smooth fly-to
  private anim: { x: number; y: number; s: number; t0: number; fx: number; fy: number; fs: number } | null = null;
  flyTo(x: number, y: number, scale = this.scale): void {
    this.anim = { x, y, s: scale, t0: performance.now(), fx: this.x, fy: this.y, fs: this.scale };
  }
  /** Returns true while animating. */
  update(now: number): boolean {
    const a = this.anim;
    if (!a) return false;
    const t = Math.min(1, (now - a.t0) / 450);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    this.x = a.fx + (a.x - a.fx) * e;
    this.y = a.fy + (a.y - a.fy) * e;
    this.scale = Math.exp(Math.log(a.fs) + (Math.log(a.s) - Math.log(a.fs)) * e);
    this.clamp();
    if (t >= 1) this.anim = null;
    return true;
  }
  stopAnim(): void { this.anim = null; }
}
