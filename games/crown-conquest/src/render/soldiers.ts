// Soldiers up close: every man (or a group of men in very large formations) is a dot that walks
// to its place in the formation instead of jumping there. Changing shape, wheeling, closing up
// after losses, squeezing through a gate or a breach, curling around an enemy's flank and the
// push and shove of the front rank are all drawn from these dots. The fallen stay on the field
// for a while. Missiles are drawn as volleys that fly in arcs from the shooters to where they land.
//
// Everything here is drawing only: the simulation decides where formations are and who dies.

import { isCavalry, SHAPES } from "../data/units";
import { enveloping, squeezing } from "../sim/battle";
import { settlementGrid } from "../sim/control";
import { fx, type Fx } from "../sim/fx";
import { footprint, speedKmh } from "../sim/military";
import type { Formation, GameState } from "../sim/types";
import { barriersNear, firstBlock, type Barrier } from "../sim/walls";
import type { World } from "../world/world";
import type { Camera } from "./camera";

const MAX_DOTS = 2400;

interface Cloud {
  n: number; // dots
  per: number; // men per dot
  x: Float32Array;
  y: Float32Array;
  seen: number; // frame stamp
  men: number;
}

/** Slot of dot i in the formation's own frame: forward (+x) and right (+y), km. */
function layout(f: Formation, n: number): { depth: number; files: number; w: number; d: number } {
  const [w, d] = footprint(f);
  const cav = isCavalry(f.role);
  const depth = f.guns > 0 ? 2 : f.shape === "square" ? Math.max(1, Math.round(Math.sqrt(n))) : Math.max(1, Math.min(n, Math.round(d / ((cav ? 3.2 : 1.6) / 1000) / (f.shape === "loose" || f.shape === "skirmish" ? 2 : 1))));
  const files = Math.max(1, Math.ceil(n / depth));
  return { depth, files, w, d };
}

const rnd = (a: number, b: number) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class SoldierLayer {
  private clouds = new Map<number, Cloud>();
  private frame = 0;
  private lastTime = -1;
  // the fallen: position, game minute, colour index
  private bx: number[] = [];
  private by: number[] = [];
  private bt: number[] = [];
  private bc: string[] = [];
  private shots: Shot[] = [];
  private lastVolley = new Map<number, number>();

  /** Advances the dots and the missiles. `time` is fractional game minutes; `live` is false while paused. */
  update(st: GameState, world: World, time: number, live: boolean, visible: Formation[], perMan: (f: Formation) => number, color: (f: Formation) => string, now: number): boolean {
    this.frame++;
    const dt = this.lastTime < 0 ? 0 : Math.max(0, Math.min(30, time - this.lastTime));
    this.lastTime = time;
    let moving = false;
    const grid = settlementGrid(st);
    for (const f of visible) {
      const ppm = perMan(f);
      if (ppm <= 0) continue;
      const per = Math.max(1, Math.ceil(f.men / MAX_DOTS));
      const want = Math.max(1, Math.ceil(f.men / per));
      let c = this.clouds.get(f.id);
      if (!c || c.per !== per) {
        c = { n: want, per, x: new Float32Array(want), y: new Float32Array(want), seen: this.frame, men: f.men };
        this.slots(f, c, (i, x, y) => { c!.x[i] = x; c!.y[i] = y; });
        this.clouds.set(f.id, c);
      }
      c.seen = this.frame;
      if (want < c.n) {
        // losses: the dead fall in the front rank, the rear ranks step up
        const lost = c.n - want, { files } = layout(f, c.n);
        const col = color(f);
        for (let k = 0; k < lost; k++) {
          const i = Math.floor(rnd(f.id + k, Math.floor(time)) * Math.min(files, c.n));
          this.addBody(c.x[i] + (rnd(i, k) - 0.5) * 0.002, c.y[i] + (rnd(k, i) - 0.5) * 0.002, time, col);
        }
        c.n = want;
      } else if (want > c.n) {
        // reinforcements appear at the back
        const nx = new Float32Array(want), ny = new Float32Array(want);
        nx.set(c.x.subarray(0, c.n)); ny.set(c.y.subarray(0, c.n));
        const back = c.n > 0 ? c.n - 1 : 0;
        for (let i = c.n; i < want; i++) { nx[i] = c.n ? c.x[back] : f.x; ny[i] = c.n ? c.y[back] : f.y; }
        c.x = nx; c.y = ny; c.n = want;
      }
      c.men = f.men;
      if (dt <= 0) continue;
      if (this.moveDots(st, world, f, c, dt, time, grid)) moving = true;
    }
    for (const [id, c] of this.clouds) if (this.frame - c.seen > 120) this.clouds.delete(id);
    // the fallen fade after half a day
    if (this.bt.length && time - this.bt[0] > 720) {
      let k = 0;
      while (k < this.bt.length && time - this.bt[k] > 720) k++;
      this.bx.splice(0, k); this.by.splice(0, k); this.bt.splice(0, k); this.bc.splice(0, k);
    }
    if (live) this.takeFx(st, now);
    else fx.length = 0;
    this.shots = this.shots.filter((s) => now - s.t0 < s.dur + s.after);
    return moving || this.shots.length > 0;
  }

  private addBody(x: number, y: number, t: number, col: string): void {
    this.bx.push(x); this.by.push(y); this.bt.push(t); this.bc.push(col);
    if (this.bx.length > 9000) { this.bx.splice(0, 500); this.by.splice(0, 500); this.bt.splice(0, 500); this.bc.splice(0, 500); }
  }

  /** Calls `out(i, x, y)` with the world position of every slot. */
  private slots(f: Formation, c: Cloud, out: (i: number, x: number, y: number) => void, wrap?: { lo: number; hi: number; deep: number }, fight = 0, now = 0): void {
    const n = c.n, { depth, files, w, d } = layout(f, n);
    const cs = Math.cos(f.facing), sn = Math.sin(f.facing);
    const jit = Math.min(w / files, d / depth) * 0.3;
    for (let i = 0; i < n; i++) {
      let row: number, file: number;
      if (f.shape === "square") { row = Math.floor(i / files); file = i % files; }
      else { row = Math.floor(i / files); file = i % files; }
      let lx = d / 2 - ((row + 0.5) / depth) * d + (rnd(f.id, i) - 0.5) * jit;
      let ly = -w / 2 + ((file + 0.5) / files) * w + (rnd(i, f.id) - 0.5) * jit;
      if (f.shape === "wedge") lx -= Math.abs(ly) * 0.6;
      if (wrap && (ly < wrap.lo || ly > wrap.hi)) {
        // the wings curl forward around the enemy's ends
        const ex = ly < wrap.lo ? wrap.lo - ly : ly - wrap.hi;
        const fwd = Math.min(ex * 0.9, wrap.deep);
        lx += fwd;
        ly += (ly < wrap.lo ? 1 : -1) * Math.min(ex, fwd) * 0.35;
      }
      if (fight && row < 2) lx += Math.sin(now * 0.011 + i * 1.7) * 0.0007 * fight;
      out(i, f.x + lx * cs - ly * sn, f.y + lx * sn + ly * cs);
    }
  }

  private moveDots(st: GameState, world: World, f: Formation, c: Cloud, dt: number, time: number, grid: Map<number, number[]>): boolean {
    const cav = isCavalry(f.role);
    // a little faster than the formation itself so the men keep up with their banner (km per game minute)
    const k = st.kingdoms[f.owner];
    const v = Math.max((cav ? 0.16 : 0.065) * SHAPES[f.shape].speed ** 0.3, k ? (speedKmh(f, true, k) / 60) * 1.6 : 0) * (f.routing ? 1.4 : 1);
    const [w, d] = footprint(f);
    const reach = Math.max(w, d) / 2 + 0.12;
    const bars: Barrier[] = barriersNear(st, world, f.owner, f.x, f.y, reach, grid);
    const sq = squeezing.get(f.id);
    const climbing = !!sq && sq.climb && st.minute - sq.t <= 1;
    // the enemy this formation is wrapping around, in its own frame
    let wrap: { lo: number; hi: number; deep: number } | undefined;
    const env = enveloping.get(f.id);
    if (env && st.minute - env.t <= 1) {
      const e = st.formations.find((q) => q.id === env.target);
      if (e) {
        const [ew, ed] = footprint(e);
        const cs = Math.cos(f.facing), sn = Math.sin(f.facing);
        const ly = -(e.x - f.x) * sn + (e.y - f.y) * cs;
        const span = Math.abs(Math.cos(e.facing - f.facing)) * ew / 2 + Math.abs(Math.sin(e.facing - f.facing)) * ed / 2;
        wrap = { lo: ly - span, hi: ly + span, deep: ed * 1.1 + 0.004 };
      }
    }
    const fight = st.minute - f.lastCombat <= 1 && !f.routing ? 1 : 0;
    let moving = false;
    const step = v * dt;
    this.slots(f, c, (i, tx, ty) => {
      let x = c.x[i], y = c.y[i];
      let dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
      if (dist > 0.6) { c.x[i] = tx; c.y[i] = ty; return; } // far behind (a fast march or a jump): rejoin
      if (dist < 1e-5) return;
      let sp = step * (dist > 0.01 ? 1 : 0.6);
      if (bars.length && !climbing) {
        const b = firstBlock(bars, x, y, tx, ty);
        if (b) {
          // walk to the nearest open passage of that wall, or wait at the wall
          let best: { x: number; y: number } | null = null, bc = Infinity;
          for (const p of b.b.passages) {
            const k = Math.hypot(p.x - x, p.y - y) + Math.hypot(tx - p.x, ty - p.y);
            if (k < bc) { bc = k; best = p; }
          }
          if (best && bc - dist < 0.3) {
            tx = best.x + (rnd(i, 3) - 0.5) * 0.004; ty = best.y + (rnd(3, i) - 0.5) * 0.004;
            if (Math.hypot(best.x - x, best.y - y) < 0.03) sp *= 0.45; // crowding at the gap
          } else {
            const t = Math.max(0, Math.hypot(b.x - x, b.y - y) - 0.0015);
            tx = x + (dx / dist) * t; ty = y + (dy / dist) * t;
          }
          dx = tx - x; dy = ty - y; dist = Math.hypot(dx, dy);
          if (dist < 1e-5) return;
        }
      }
      if (climbing) sp *= 0.5;
      const m = Math.min(dist, sp);
      x += (dx / dist) * m; y += (dy / dist) * m;
      c.x[i] = x; c.y[i] = y;
      if (dist > 0.0008) moving = true;
    }, wrap, fight, time * 60);
    return moving || fight > 0;
  }

  /** Draws one formation's dots (screen space). Returns false if it has no dots yet. */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, f: Formation, col: string): boolean {
    const c = this.clouds.get(f.id);
    if (!c) return false;
    const sc = cam.scale, ox = cam.w / 2 - cam.x * sc, oy = cam.h / 2 - cam.y * sc;
    const cav = isCavalry(f.role);
    const { depth, files, w, d } = layout(f, c.n);
    const px = Math.min((w / files) * sc, (d / depth) * sc);
    const r = Math.max(0.6, Math.min(6, px * (cav ? 0.42 : 0.38) * Math.sqrt(c.per)));
    ctx.fillStyle = col;
    if (cav) {
      const cs = Math.cos(f.facing), sn = Math.sin(f.facing);
      ctx.beginPath();
      for (let i = 0; i < c.n; i++) {
        const sx = c.x[i] * sc + ox, sy = c.y[i] * sc + oy;
        // a horse is longer than it is wide, along the facing
        ctx.moveTo(sx + cs * r * 1.5 - sn * r * 0.55, sy + sn * r * 1.5 + cs * r * 0.55);
        ctx.lineTo(sx + cs * r * 1.5 + sn * r * 0.55, sy + sn * r * 1.5 - cs * r * 0.55);
        ctx.lineTo(sx - cs * r * 1.5 + sn * r * 0.55, sy - sn * r * 1.5 - cs * r * 0.55);
        ctx.lineTo(sx - cs * r * 1.5 - sn * r * 0.55, sy - sn * r * 1.5 + cs * r * 0.55);
      }
      ctx.fill();
    } else {
      for (let i = 0; i < c.n; i++) ctx.fillRect(c.x[i] * sc + ox - r, c.y[i] * sc + oy - r, r * 2, r * 2);
    }
    if (r > 1.6) {
      // the front rank in a darker tone shows which way they face
      ctx.fillStyle = "rgba(20,15,10,0.35)";
      for (let i = 0; i < Math.min(files, c.n); i++) ctx.fillRect(c.x[i] * sc + ox - r, c.y[i] * sc + oy - r, r * 2, r * 2);
    }
    return true;
  }

  /** Where the dots of a formation are, for hit-testing and labels: centre of the cloud. */
  has(id: number): boolean { return this.clouds.has(id); }

  drawBodies(ctx: CanvasRenderingContext2D, cam: Camera, time: number): void {
    const sc = cam.scale;
    if (sc < 150 || !this.bx.length) return;
    const ox = cam.w / 2 - cam.x * sc, oy = cam.h / 2 - cam.y * sc;
    const r = Math.max(0.6, Math.min(3, 0.0006 * sc));
    for (let i = 0; i < this.bx.length; i++) {
      const sx = this.bx[i] * sc + ox, sy = this.by[i] * sc + oy;
      if (sx < -5 || sy < -5 || sx > cam.w + 5 || sy > cam.h + 5) continue;
      const age = time - this.bt[i];
      ctx.globalAlpha = Math.max(0.15, 0.75 - age / 900);
      ctx.fillStyle = "#3b2a22";
      ctx.fillRect(sx - r * 1.3, sy - r * 0.55, r * 2.6, r * 1.1);
      ctx.fillStyle = this.bc[i];
      ctx.fillRect(sx - r * 0.5, sy - r * 0.45, r, r * 0.9);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- missiles
  private takeFx(st: GameState, now: number): void {
    for (const e of fx) {
      if (e.src != null && (e.kind === "arrows" || e.kind === "bolts" || e.kind === "bullets")) {
        const last = this.lastVolley.get(e.src) ?? -1e9;
        if (now - last < 650) continue; // at high speed: one volley drawn per beat
        this.lastVolley.set(e.src, now);
      }
      this.spawn(st, e, now);
    }
    fx.length = 0;
    if (this.shots.length > 1500) this.shots.splice(0, this.shots.length - 1500);
  }

  private spawn(st: GameState, e: Fx, now: number): void {
    void st;
    const land = (k: number): [number, number] => {
      if (e.ang != null) {
        const u = (rnd(k, 11) * 2 - 1) * e.r, v = (rnd(11, k) - 0.5) * 0.012;
        return [e.x1 + Math.cos(e.ang) * u - Math.sin(e.ang) * v, e.y1 + Math.sin(e.ang) * u + Math.cos(e.ang) * v];
      }
      const a = rnd(k, 7) * Math.PI * 2, d = Math.sqrt(rnd(7, k)) * e.r;
      return [e.x1 + Math.cos(a) * d, e.y1 + Math.sin(a) * d];
    };
    const from = (k: number): [number, number] => {
      const c = e.src != null ? this.clouds.get(e.src) : undefined;
      if (c && c.n) { const i = Math.floor(rnd(k, 5) * c.n); return [c.x[i], c.y[i]]; }
      return [e.x0 + (rnd(k, 3) - 0.5) * 0.02, e.y0 + (rnd(3, k) - 0.5) * 0.02];
    };
    const seed = Math.floor(now) % 100000;
    if (e.kind === "arrows" || e.kind === "bolts") {
      for (let k = 0; k < e.n; k++) {
        const [x0, y0] = from(seed + k), [x1, y1] = land(seed + k * 3);
        this.shots.push({ kind: e.kind, x0, y0, x1, y1, t0: now + rnd(k, seed) * 450, dur: 900 + rnd(seed, k) * 400, after: 900, hit: true });
      }
    } else if (e.kind === "bullets") {
      for (let k = 0; k < e.n; k++) {
        const [x0, y0] = from(seed + k), [x1, y1] = land(seed + k * 3);
        this.shots.push({ kind: "bullets", x0, y0, x1, y1, t0: now + rnd(k, seed) * 250, dur: 140, after: 1100, hit: true });
      }
    } else if (e.kind === "ball" || e.kind === "stone") {
      const thrown = e.x0 === e.x1 && e.y0 === e.y1; // stones dropped from the walls
      for (let k = 0; k < e.n; k++) {
        const [x0, y0] = thrown ? [e.x0 + (rnd(k, 1) - 0.5) * 0.01, e.y0 + (rnd(1, k) - 0.5) * 0.01] : [e.x0, e.y0];
        const [x1, y1] = thrown ? [x0 + (rnd(k, 2) - 0.5) * 0.02, y0 + (rnd(2, k) - 0.5) * 0.02] : [e.x1, e.y1];
        this.shots.push({ kind: e.kind, x0, y0, x1, y1, t0: now + k * 120, dur: thrown ? 500 : e.kind === "ball" ? 650 : 1300, after: 1600, hit: !!e.hit, thrown });
      }
    } else if (e.kind === "breach") {
      this.shots.push({ kind: "breach", x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, t0: now + 650, dur: 0, after: 4000, hit: true });
    }
  }

  drawShots(ctx: CanvasRenderingContext2D, cam: Camera, now: number): void {
    if (!this.shots.length) return;
    const sc = cam.scale, ox = cam.w / 2 - cam.x * sc, oy = cam.h / 2 - cam.y * sc;
    if (sc < 6) return;
    ctx.lineCap = "round";
    for (const s of this.shots) {
      const t = (now - s.t0) / Math.max(1, s.dur);
      if (t < 0) continue;
      const ax = s.x0 * sc + ox, ay = s.y0 * sc + oy, bx = s.x1 * sc + ox, by = s.y1 * sc + oy;
      if (Math.max(ax, bx) < -50 || Math.min(ax, bx) > cam.w + 50 || Math.max(ay, by) < -80 || Math.min(ay, by) > cam.h + 50) continue;
      const len = Math.hypot(bx - ax, by - ay);
      if (t <= 1 && s.dur > 0) {
        // in flight: along the arc (height drawn as an upward offset on screen)
        const h = s.kind === "bullets" ? 0 : Math.min(90, len * (s.kind === "ball" ? 0.12 : s.kind === "stone" && !s.thrown ? 0.35 : 0.28));
        const x = ax + (bx - ax) * t, y = ay + (by - ay) * t - Math.sin(Math.PI * t) * h;
        if (s.kind === "arrows" || s.kind === "bolts") {
          const t2 = Math.max(0, t - 0.04);
          const x2 = ax + (bx - ax) * t2, y2 = ay + (by - ay) * t2 - Math.sin(Math.PI * t2) * h;
          const k = Math.max(3, Math.min(12, 0.0009 * sc)) / Math.max(1e-3, Math.hypot(x - x2, y - y2));
          ctx.strokeStyle = s.kind === "bolts" ? "#2a2018" : "#3a2b1c";
          ctx.lineWidth = Math.max(0.8, Math.min(1.6, 0.00012 * sc));
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - (x - x2) * k, y - (y - y2) * k); ctx.stroke();
        } else if (s.kind === "bullets") {
          ctx.fillStyle = "rgba(40,35,30,0.9)";
          ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
        } else {
          const r = Math.max(1.6, Math.min(5, (s.kind === "ball" ? 0.0011 : 0.0016) * sc));
          ctx.fillStyle = s.kind === "ball" ? "#1d1b19" : "#6e6252";
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
        // muzzle smoke at the guns and handguns
        if ((s.kind === "ball" || s.kind === "bullets") && !s.thrown) this.smoke(ctx, ax, ay, (now - s.t0) / 1000, s.kind === "ball" ? 1 : 0.4, sc);
      } else {
        const a = (now - s.t0 - s.dur) / s.after; // after landing
        if (a < 0 || a > 1) continue;
        if (s.kind === "ball" || s.kind === "stone") {
          if (!s.thrown) this.smoke(ctx, ax, ay, (now - s.t0) / 1000, s.kind === "ball" ? 1 : 0.4, sc);
          // dust where it struck
          const r = Math.max(3, Math.min(30, (s.hit ? 0.006 : 0.004) * sc)) * (0.4 + a);
          ctx.fillStyle = s.hit ? `rgba(140,120,96,${(0.55 * (1 - a)).toFixed(3)})` : `rgba(110,90,60,${(0.4 * (1 - a)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
          if (s.hit) {
            ctx.fillStyle = `rgba(80,72,62,${(0.9 * (1 - a)).toFixed(3)})`;
            for (let k = 0; k < 5; k++) { const ang = k * 1.3 + s.t0, d = r * (0.6 + a); ctx.fillRect(bx + Math.cos(ang) * d - 1, by + Math.sin(ang) * d - 1, 2, 2); }
          }
        } else if (s.kind === "breach") {
          const r = Math.max(6, Math.min(80, 0.018 * sc)) * (0.5 + a);
          ctx.fillStyle = `rgba(150,132,108,${(0.6 * (1 - a)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill();
        } else if (s.kind === "bullets") {
          this.smoke(ctx, ax, ay, (now - s.t0) / 1000, 0.4, sc);
        } else if (sc > 300) {
          // spent arrows sticking in the ground for a moment
          ctx.strokeStyle = `rgba(58,43,28,${(0.7 * (1 - a)).toFixed(3)})`;
          ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 1.5, by - 2.5); ctx.stroke();
        }
      }
    }
  }

  private smoke(ctx: CanvasRenderingContext2D, x: number, y: number, sec: number, size: number, sc: number): void {
    if (sec < 0 || sec > 2.2) return;
    const r = Math.max(2, Math.min(40, 0.008 * sc * size)) * (0.5 + sec);
    ctx.fillStyle = `rgba(210,206,198,${(0.55 * (1 - sec / 2.2)).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(x + sec * r * 0.4, y - sec * r * 0.3, r, 0, Math.PI * 2); ctx.fill();
  }

  /** Something is still moving or flying: keep redrawing. */
  busy(): boolean { return this.shots.length > 0; }
}

interface Shot {
  kind: Fx["kind"];
  x0: number; y0: number; x1: number; y1: number;
  t0: number; dur: number; after: number;
  hit: boolean;
  thrown?: boolean;
}
