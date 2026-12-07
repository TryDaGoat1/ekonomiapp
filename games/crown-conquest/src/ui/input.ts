// Map navigation with mouse, keyboard and touch.
//
// Mouse:     drag to pan (it glides on when flicked), wheel or trackpad pinch to zoom at the
//            pointer, double-click to zoom in, Shift + double-click to zoom out.
// Keyboard:  arrows or WASD pan, + and − zoom, 0 or Home shows the whole map.
// Touch:     one finger pans and glides, two fingers pinch to zoom, double-tap zooms in,
//            a two-finger tap zooms out, and double-tap-then-drag zooms with one finger
//            (drag up to zoom in, down to zoom out).

import type { MapView } from "../render/mapView";

interface Ptr { x: number; y: number; sx: number; sy: number; t: number; type: string }

export class MapInput {
  private ptrs = new Map<number, Ptr>();
  private mode: "none" | "pan" | "pinch" | "dragZoom" = "none";
  private pinch: { d: number; cx: number; cy: number; t: number; moved: boolean } | null = null;
  private trail: { t: number; x: number; y: number }[] = [];
  private lastTap: { t: number; x: number; y: number } | null = null;
  private dragZoom: { y: number; ax: number; ay: number } | null = null;
  private keys = new Set<string>();

  constructor(readonly view: MapView, readonly el: HTMLElement, readonly onChange: () => void) {
    el.addEventListener("pointerdown", this.down);
    el.addEventListener("pointermove", this.move);
    el.addEventListener("pointerup", this.up);
    el.addEventListener("pointercancel", this.cancel);
    el.addEventListener("wheel", this.wheel, { passive: false });
    el.addEventListener("dblclick", this.dbl);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    // keep two-finger gestures for the map, not for page zoom
    const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    el.addEventListener("touchstart", (e) => { if ((e as TouchEvent).touches.length > 1) stop(e); }, { passive: false });
    el.addEventListener("touchmove", stop, { passive: false });
    for (const t of ["gesturestart", "gesturechange", "gestureend"]) el.addEventListener(t, stop, { passive: false });
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.keys.clear());
  }

  private get cam() { return this.view.cam; }
  private changed(): void { this.view.dirty = true; this.onChange(); }

  private local(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private down = (e: PointerEvent): void => {
    const [x, y] = this.local(e);
    this.el.setPointerCapture(e.pointerId);
    this.ptrs.set(e.pointerId, { x, y, sx: x, sy: y, t: performance.now(), type: e.pointerType });
    this.cam.stop();
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      this.mode = "pinch";
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, t: performance.now(), moved: false };
      this.lastTap = null;
      return;
    }
    if (this.ptrs.size > 2) return;
    // second tap of a double-tap: hold and drag to zoom with one finger
    const now = performance.now();
    if (e.pointerType === "touch" && this.lastTap && now - this.lastTap.t < 300 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 30) {
      this.mode = "dragZoom";
      this.dragZoom = { y, ax: x, ay: y };
      return;
    }
    this.mode = "pan";
    this.trail = [{ t: now, x, y }];
  };

  private move = (e: PointerEvent): void => {
    const p = this.ptrs.get(e.pointerId);
    if (!p) return;
    const [x, y] = this.local(e);
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    if (this.mode === "pinch" && this.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      this.cam.pan(cx - this.pinch.cx, cy - this.pinch.cy);
      if (this.pinch.d > 0) this.cam.zoomAt(cx, cy, d / this.pinch.d);
      if (Math.abs(d - this.pinch.d) > 1 || Math.hypot(cx - this.pinch.cx, cy - this.pinch.cy) > 1) this.pinch.moved = true;
      this.pinch = { ...this.pinch, d, cx, cy };
      this.changed();
      return;
    }
    if (this.mode === "dragZoom" && this.dragZoom) {
      this.cam.zoomAt(this.dragZoom.ax, this.dragZoom.ay, Math.exp(-(y - this.dragZoom.y) * 0.01));
      this.dragZoom.y = y;
      this.changed();
      return;
    }
    if (this.mode === "pan") {
      if (Math.hypot(x - p.sx, y - p.sy) > 3) this.el.classList.add("grabbing");
      this.cam.pan(dx, dy);
      const now = performance.now();
      this.trail.push({ t: now, x, y });
      while (this.trail.length > 2 && now - this.trail[0].t > 90) this.trail.shift();
      this.changed();
    }
  };

  private up = (e: PointerEvent): void => {
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    this.el.classList.remove("grabbing");
    if (!p) return;
    const now = performance.now();
    if (this.mode === "pinch") {
      // a quick two-finger tap that did not move zooms out
      if (this.pinch && !this.pinch.moved && now - this.pinch.t < 250 && this.ptrs.size === 1) {
        this.cam.flyZoomAt(this.pinch.cx, this.pinch.cy, 0.5);
        this.pinch = { ...this.pinch, moved: true };
        this.changed();
      }
      if (this.ptrs.size === 1) {
        // continue as a pan with the finger that is still down
        const rest = [...this.ptrs.values()][0];
        this.mode = "pan"; this.trail = [{ t: now, x: rest.x, y: rest.y }];
      } else if (this.ptrs.size === 0) { this.mode = "none"; this.pinch = null; }
      return;
    }
    if (this.mode === "dragZoom") {
      const moved = this.dragZoom && Math.abs(this.dragZoom.y - this.dragZoom.ay) > 8;
      if (!moved) this.cam.flyZoomAt(p.sx, p.sy, 2); // plain double-tap
      this.mode = "none"; this.dragZoom = null; this.lastTap = null;
      this.changed();
      return;
    }
    if (this.mode === "pan") {
      const tap = Math.hypot(p.x - p.sx, p.y - p.sy) < 8 && now - p.t < 300;
      if (tap) this.lastTap = p.type === "touch" ? { t: now, x: p.x, y: p.y } : null;
      else {
        const a = this.trail[0], b = this.trail[this.trail.length - 1];
        if (b && a && b.t - a.t > 8 && now - b.t < 60) this.cam.startGlide((b.x - a.x) / (b.t - a.t), (b.y - a.y) / (b.t - a.t));
      }
    }
    this.mode = "none";
    this.changed();
  };

  private cancel = (e: PointerEvent): void => {
    this.ptrs.delete(e.pointerId);
    this.el.classList.remove("grabbing");
    if (!this.ptrs.size) { this.mode = "none"; this.pinch = null; this.dragZoom = null; }
  };

  private dbl = (e: MouseEvent): void => {
    if ((e as PointerEvent).pointerType === "touch") return; // touch double-tap is handled above
    const [x, y] = this.local(e);
    this.cam.flyZoomAt(x, y, e.shiftKey ? 0.5 : 2);
    this.changed();
  };

  /** Mouse wheels zoom in steps of about 1.25×; trackpads and pinch (ctrl + wheel) zoom smoothly. */
  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const [x, y] = this.local(e);
    let dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    if (e.ctrlKey) dy *= 4; // pinch on a trackpad arrives as small ctrl + wheel deltas
    this.cam.stop();
    this.cam.zoomAt(x, y, Math.exp(-dy * 0.0022));
    this.changed();
  };

  private keyDown = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    const k = e.key.toLowerCase();
    const c = this.cam;
    if (k === "+" || k === "=") { c.flyZoomAt(c.w / 2, c.h / 2, 2); this.changed(); return; }
    if (k === "-" || k === "_") { c.flyZoomAt(c.w / 2, c.h / 2, 0.5); this.changed(); return; }
    if (k === "0" || k === "home") { const f = c.fitView(); c.flyTo(f.x, f.y, f.scale, 450); this.changed(); return; }
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d"].includes(k)) { this.keys.add(k); e.preventDefault(); }
  };

  /** Called every frame: smooth panning while arrow keys are held. */
  tick(dtMs: number): void {
    if (!this.keys.size) return;
    const v = 0.9 * dtMs; // px per frame
    let dx = 0, dy = 0;
    if (this.keys.has("arrowleft") || this.keys.has("a")) dx += v;
    if (this.keys.has("arrowright") || this.keys.has("d")) dx -= v;
    if (this.keys.has("arrowup") || this.keys.has("w")) dy += v;
    if (this.keys.has("arrowdown") || this.keys.has("s")) dy -= v;
    if (dx || dy) { this.cam.stop(); this.cam.pan(dx, dy); this.changed(); }
  }
}
