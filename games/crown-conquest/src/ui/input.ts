// Map input for mouse and touch: pan, zoom, selection, orders, structure placement.

import type { Hit } from "../render/map";
import { showBattleReport } from "./reports";
import { STRUCTS, placeStructure, validatePlacement } from "../sim/construction";
import { allied } from "../sim/control";
import { atWar } from "../sim/economy";
import { moveFleet, nearestWater } from "../sim/naval";
import type { Formation, StructureType } from "../sim/types";
import { canSee } from "../sim/vision";
import type { Game } from "../game/game";
import { barrageOrder, groupOrder, lineOrder, targetOrder, faceOrder } from "../game/orders";
import { isRanged } from "../data/units";
import { el, esc } from "./dom";
import { icon } from "../render/icons";

interface Ptr { id: number; x: number; y: number; sx: number; sy: number; button: number; type: string; t: number }

export class Input {
  boxMode = false;
  ghost: number | null = null;
  private ptrs = new Map<number, Ptr>();
  private mode: "none" | "pan" | "box" | "line" | "pinch" = "none";
  private moved = false;
  private pinch: { d: number; cx: number; cy: number } | null = null;
  /** Two fingers down: when and where, to tell a two-finger tap (zoom out) from a pinch. */
  private pinch0: { t: number; d: number; cx: number; cy: number } | null = null;
  /** Last plain click or tap on empty map, for double-click / double-tap zoom. */
  private lastClick: { x: number; y: number; t: number } | null = null;
  private longTimer = 0;
  private menu: HTMLElement | null = null;
  private lastHover = 0;

  constructor(readonly g: Game, readonly canvas: HTMLCanvasElement) {
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.up);
    canvas.addEventListener("pointercancel", this.cancel);
    canvas.addEventListener("wheel", this.wheel, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    // Keep two-finger gestures for the map: without this, mobile browsers (and the app's
    // embedded view) may take the pinch for page zoom and cancel our pointers.
    const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    canvas.addEventListener("touchstart", (e) => { if (e.touches.length > 1) stop(e); }, { passive: false });
    canvas.addEventListener("touchmove", stop, { passive: false });
    for (const t of ["gesturestart", "gesturechange", "gestureend"]) canvas.addEventListener(t, stop, { passive: false });
  }

  destroy(): void { this.closeMenu(); }

  private local(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private down = (e: PointerEvent): void => {
    this.closeMenu();
    const [x, y] = this.local(e);
    this.canvas.setPointerCapture(e.pointerId);
    this.ptrs.set(e.pointerId, { id: e.pointerId, x, y, sx: x, sy: y, button: e.button, type: e.pointerType, t: performance.now() });
    this.moved = false;
    if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      this.mode = "pinch";
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      this.pinch0 = { t: performance.now(), ...this.pinch };
      clearTimeout(this.longTimer);
      return;
    }
    this.mode = "none";
    if (e.pointerType === "touch") {
      this.longTimer = window.setTimeout(() => { if (!this.moved && this.ptrs.size === 1) { this.mode = "none"; this.ptrs.clear(); this.openMenu(x, y); } }, 520);
    }
  };

  private move = (e: PointerEvent): void => {
    const [x, y] = this.local(e);
    const p = this.ptrs.get(e.pointerId);
    const g = this.g;
    if (!p) { this.hover(x, y); return; }
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    if (this.mode === "pinch" && this.ptrs.size === 2 && this.pinch) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      g.map.cam.stopAnim();
      g.map.cam.pan(cx - this.pinch.cx, cy - this.pinch.cy);
      if (this.pinch.d > 0) g.map.cam.zoomAt(cx, cy, d / this.pinch.d);
      this.pinch = { d, cx, cy };
      g.map.dirty = true;
      return;
    }
    if (!this.moved && Math.hypot(x - p.sx, y - p.sy) > (p.type === "touch" ? 9 : 4)) {
      this.moved = true;
      clearTimeout(this.longTimer);
      if (p.button === 2) this.mode = g.selectedFormations().length ? "line" : "pan";
      else if (p.button === 0 && (e.shiftKey || e.ctrlKey || e.metaKey || this.boxMode)) this.mode = "box";
      else this.mode = "pan";
      if (this.mode === "pan") this.canvas.classList.add("grab");
    }
    if (this.mode === "pan") { g.map.cam.stopAnim(); g.map.cam.pan(dx, dy); g.map.dirty = true; }
    else if (this.mode === "box") { g.view.box = [p.sx, p.sy, x, y]; g.map.dirty = true; }
    else if (this.mode === "line") {
      const [ax, ay] = g.map.cam.toWorld(p.sx, p.sy), [bx, by] = g.map.cam.toWorld(x, y);
      g.view.line = { x0: ax, y0: ay, x1: bx, y1: by };
      g.map.dirty = true;
    }
  };

  private up = (e: PointerEvent): void => {
    const [x, y] = this.local(e);
    const p = this.ptrs.get(e.pointerId);
    this.ptrs.delete(e.pointerId);
    clearTimeout(this.longTimer);
    this.canvas.classList.remove("grab");
    const g = this.g;
    if (!p) return;
    if (this.mode === "pinch") {
      // a quick two-finger tap that hardly moved zooms out
      const p0 = this.pinch0, pn = this.pinch;
      if (p0 && pn && performance.now() - p0.t < 280 && Math.abs(pn.d - p0.d) < 14 && Math.hypot(pn.cx - p0.cx, pn.cy - p0.cy) < 14) {
        g.map.cam.flyZoomAt(p0.cx, p0.cy, 0.5);
        g.map.dirty = true;
      }
      this.pinch0 = null;
      if (this.ptrs.size === 0) this.mode = "none";
      else { this.mode = "pan"; this.moved = true; this.pinch = null; }
      return;
    }
    if (this.mode === "box" && g.view.box) {
      const [a, b, c, d] = g.view.box;
      g.select(g.map.boxSelect(g.st, a, b, c, d), e.shiftKey);
      g.view.box = null;
    } else if (this.mode === "line" && g.view.line) {
      const l = g.view.line;
      g.view.line = null;
      const r = lineOrder(g.st, g.world, g.selectedFormations(), l.x0, l.y0, l.x1, l.y1, "move");
      if (r) g.note(r, 2);
      g.armed = null;
    } else if (!this.moved) {
      if (p.button === 2) this.rightClick(x, y);
      else if (p.type === "touch") this.tap(x, y);
      else this.leftClick(x, y, e.shiftKey || e.ctrlKey || e.metaKey);
    }
    this.mode = "none";
    g.map.dirty = true;
    g.ui.contextDirty = true;
    g.ui.tick();
  };

  private cancel = (e: PointerEvent): void => {
    this.ptrs.delete(e.pointerId);
    clearTimeout(this.longTimer);
    this.mode = "none";
    this.g.view.box = null; this.g.view.line = null;
  };

  private wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const [x, y] = this.local(e);
    const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018));
    this.g.map.cam.stopAnim();
    this.g.map.cam.zoomAt(x, y, f);
    this.g.map.dirty = true;
  };

  private hover(x: number, y: number): void {
    const g = this.g;
    if (g.armed?.kind === "build") { this.updatePlacement(x, y); return; }
    if (g.armed?.kind === "shoot") {
      const [wx, wy] = g.map.cam.toWorld(x, y);
      g.view.aim = { x: wx, y: wy, shape: g.armed.shape, ids: g.selectedFormations().filter((f) => isRanged(f.role)).map((f) => f.id) };
      g.map.dirty = true;
      this.canvas.style.cursor = "crosshair";
      return;
    }
    const now = performance.now();
    if (now - this.lastHover < 60) return;
    this.lastHover = now;
    const h = g.map.hitTest(g.st, x, y, g.view.revealAll);
    const hv = h && (h.kind === "formation" || h.kind === "settlement" || h.kind === "fleet") ? { kind: h.kind, id: h.id } : null;
    if (JSON.stringify(hv) !== JSON.stringify(g.view.hover)) { g.view.hover = hv; g.map.dirty = true; }
    this.canvas.style.cursor = g.armed ? "crosshair" : hv ? "pointer" : "";
  }

  // ------------------------------------------------------------ clicks
  private leftClick(x: number, y: number, add: boolean): void {
    const g = this.g;
    if (g.armed) { this.useArmed(x, y); return; }
    const h = g.map.hitTest(g.st, x, y, g.view.revealAll);
    this.ghost = null;
    // double-click on open map zooms in (with Shift: out)
    if (!h && this.double(x, y)) { g.map.cam.flyZoomAt(x, y, add ? 0.5 : 2); return; }
    if (!h) { if (!add) { g.select([]); g.view.settlement = null; g.view.fleet = null; } return; }
    this.selectHit(h, add, x, y);
  }

  /** True when this click follows the last one on open map closely in time and place. */
  private double(x: number, y: number): boolean {
    const now = performance.now(), l = this.lastClick;
    if (l && now - l.t < 330 && Math.hypot(x - l.x, y - l.y) < 24) { this.lastClick = null; return true; }
    this.lastClick = { x, y, t: now };
    return false;
  }

  private selectHit(h: Hit, add: boolean, sx: number, sy: number): void {
    const g = this.g;
    if (h.kind === "formation") {
      const f = g.st.formations.find((q) => q.id === h.id);
      if (!f) return;
      // clicking a stack of own formations far out selects the whole stack
      const stack = g.map.clusterAt(sx, sy).filter((id) => g.st.formations.find((q) => q.id === id)?.owner === g.st.player);
      if (f.owner === g.st.player) g.select(stack.length > 1 && !add ? stack : [f.id], add);
      else { g.select([f.id]); }
    } else if (h.kind === "settlement") { g.select([]); g.view.settlement = h.id; }
    else if (h.kind === "fleet") { g.select([]); g.view.fleet = h.id; }
    else if (h.kind === "ghost") { g.select([]); g.view.settlement = null; this.ghost = h.id; }
    else if (h.kind === "battle") showBattleReport(g, h.id);
  }

  /** Context-sensitive order: attack, siege, garrison, follow, move. */
  private rightClick(x: number, y: number): void {
    const g = this.g;
    if (g.armed) { g.armed = null; g.view.placement = null; g.view.aim = null; return; }
    const [wx, wy] = g.map.cam.toWorld(x, y);
    const fl = g.view.fleet != null ? g.st.fleets.find((f) => f.id === g.view.fleet && f.owner === g.st.player) : undefined;
    if (fl) {
      const h = g.map.hitTest(g.st, x, y, g.view.revealAll);
      if (h?.kind === "settlement" && atWar(g.st, g.st.player, g.st.settlements[h.id].controller) && g.st.settlements[h.id].port) { this.blockade(fl, h.id); return; }
      const [tx, ty] = nearestWater(g.world, wx, wy);
      const e = moveFleet(g.world, fl, tx, ty);
      fl.order = "move"; fl.target = null;
      if (e) g.note(e, 2);
      return;
    }
    const fs = g.selectedFormations();
    if (!fs.length) return;
    const h = g.map.hitTest(g.st, x, y, g.view.revealAll);
    this.smartOrder(fs, h, wx, wy);
  }

  private smartOrder(fs: Formation[], h: Hit | null, wx: number, wy: number): void {
    const g = this.g, st = g.st;
    let msg: string | null = null;
    if (h?.kind === "formation") {
      const t = st.formations.find((f) => f.id === h.id);
      if (t && t.owner !== st.player && atWar(st, st.player, t.owner)) { targetOrder(fs, "attack", t); return; }
      if (t && t.owner === st.player && !fs.includes(t)) { targetOrder(fs, "follow", t); g.note(`Following ${t.name}.`); return; }
    }
    if (h?.kind === "ghost") { msg = groupOrder(st, g.world, fs, wx, wy, "move"); if (msg) g.note(msg, 2); return; }
    if (h?.kind === "settlement") {
      const s = st.settlements[h.id];
      if (atWar(st, st.player, s.controller)) { msg = groupOrder(st, g.world, fs, s.x, s.y, "siege", s.id); if (!msg) g.note(`Marching to besiege ${s.name}.`); }
      else if (s.controller === st.player || allied(st, st.player, s.controller)) { msg = groupOrder(st, g.world, fs, s.x, s.y, s.controller === st.player ? "garrison" : "move", s.id); }
      else msg = groupOrder(st, g.world, fs, wx, wy, "move");
      if (msg) g.note(msg, 2);
      return;
    }
    msg = groupOrder(st, g.world, fs, wx, wy, "move");
    if (msg) g.note(msg, 2);
  }

  private tap(x: number, y: number): void {
    const g = this.g;
    if (g.armed) { this.useArmed(x, y); return; }
    const h = g.map.hitTest(g.st, x, y, g.view.revealAll);
    // double-tap on open map zooms in
    if (!h && this.double(x, y)) { this.closeMenu(); g.map.cam.flyZoomAt(x, y, 2); return; }
    const fs = g.selectedFormations();
    const fl = g.view.fleet != null ? g.st.fleets.find((f) => f.id === g.view.fleet && f.owner === g.st.player) : undefined;
    // with own troops selected, a tap elsewhere offers orders instead of deselecting
    if ((fs.length || fl) && !(h?.kind === "formation" && g.st.formations.find((f) => f.id === h.id)?.owner === g.st.player)) { this.openMenu(x, y); return; }
    this.ghost = null;
    if (!h) { g.select([]); g.view.settlement = null; g.view.fleet = null; return; }
    this.selectHit(h, fs.length > 0 && h.kind === "formation", x, y);
  }

  private useArmed(x: number, y: number): void {
    const g = this.g, st = g.st, a = g.armed!;
    const [wx, wy] = g.map.cam.toWorld(x, y);
    const fs = g.selectedFormations();
    const h = g.map.hitTest(st, x, y, g.view.revealAll);
    if (a.kind === "patrol") { a.pts.push([wx, wy]); g.ui.contextDirty = true; return; }
    if (a.kind === "build") { this.placeClick(wx, wy); return; }
    if (a.kind === "shoot") {
      const n = barrageOrder(fs, wx, wy, a.shape);
      g.note(n ? `${n} formation${n > 1 ? "s" : ""} will shoot ${a.shape === "circle" ? "into the circle" : "along the line"}. Anyone standing there is hit, your own men too.` : "None of the selected formations can shoot (or they have no ammunition).", n ? 1 : 2);
      g.armed = null; g.view.aim = null; g.map.dirty = true; g.ui.contextDirty = true;
      return;
    }
    const target = h?.kind === "formation" ? st.formations.find((f) => f.id === h.id) : undefined;
    let msg: string | null = null;
    switch (a.type) {
      case "move": case "defend": msg = groupOrder(st, g.world, fs, wx, wy, a.type); break;
      case "attack": case "charge": case "pursue":
        if (target && target.owner !== st.player && (canSee(st.player, target) || g.view.revealAll)) targetOrder(fs, a.type, target);
        else { g.note("Choose a visible enemy formation.", 2); return; }
        break;
      case "follow": case "guard": case "escort":
        if (target && target.owner === st.player) targetOrder(fs, a.type, target);
        else { g.note("Choose one of your own formations.", 2); return; }
        break;
      case "siege": case "garrison": {
        if (h?.kind !== "settlement") { g.note("Choose a settlement.", 2); return; }
        const s = st.settlements[h.id];
        if (a.type === "siege" && !atWar(st, st.player, s.controller)) { g.note("You can only besiege settlements of realms you are at war with.", 2); return; }
        if (a.type === "garrison" && s.controller !== st.player) { g.note("You can only garrison your own settlements.", 2); return; }
        msg = groupOrder(st, g.world, fs, s.x, s.y, a.type, s.id);
        break;
      }
      case "face": faceOrder(fs, 0); for (const f of fs) { const ang = Math.atan2(wy - f.y, wx - f.x); f.facing = ang; f.order.facing = ang; } break;
      case "fleetMove": case "blockade": {
        const fl = st.fleets.find((f) => f.id === g.view.fleet);
        if (!fl) break;
        if (a.type === "blockade") {
          if (h?.kind !== "settlement" || !st.settlements[h.id].port) { g.note("Choose an enemy port.", 2); return; }
          this.blockade(fl, h.id);
        } else { const [tx, ty] = nearestWater(g.world, wx, wy); msg = moveFleet(g.world, fl, tx, ty); fl.order = "move"; }
        break;
      }
      default: break;
    }
    if (msg) g.note(msg, 2);
    g.armed = null;
  }

  private blockade(fl: import("../sim/types").Fleet, sid: number): void {
    const g = this.g;
    const s = g.st.settlements[sid];
    const [tx, ty] = nearestWater(g.world, s.x, s.y);
    const e = moveFleet(g.world, fl, tx, ty);
    if (e) { g.note(e, 2); return; }
    fl.order = "blockade"; fl.target = sid;
    g.note(`${fl.name} sails to blockade ${s.name}.`);
  }

  // ------------------------------------------------------------ construction placement
  private updatePlacement(x: number, y: number): void {
    const g = this.g, a = g.armed;
    if (a?.kind !== "build") return;
    const [wx, wy] = g.map.cam.toWorld(x, y);
    const type = a.type as StructureType;
    const line = STRUCTS[type].line;
    const x0 = line && a.x != null ? a.x : wx, y0 = line && a.y != null ? a.y : wy;
    const errs = validatePlacement(g.st, g.world, g.me, type, x0, y0, wx, wy);
    g.view.placement = { type, x: x0, y: y0, x2: wx, y2: wy, ok: errs.length === 0 };
    g.map.dirty = true;
  }

  private placeClick(wx: number, wy: number): void {
    const g = this.g, a = g.armed;
    if (a?.kind !== "build") return;
    const type = a.type as StructureType;
    if (STRUCTS[type].line && a.x == null) { a.x = wx; a.y = wy; g.note("Now click where the line should end."); return; }
    const x0 = STRUCTS[type].line ? a.x! : wx, y0 = STRUCTS[type].line ? a.y! : wy;
    const r = placeStructure(g.st, g.world, g.me, type, x0, y0, wx, wy);
    if (Array.isArray(r)) { g.note(r.join(" "), 2); if (STRUCTS[type].line) { a.x = undefined; a.y = undefined; } return; }
    g.note(`${STRUCTS[type].name} placed. Builders are on their way.`);
    if (STRUCTS[type].line) { a.x = wx; a.y = wy; } // chain wall sections
    else { g.armed = null; g.view.placement = null; }
  }

  // ------------------------------------------------------------ touch order menu
  private openMenu(x: number, y: number): void {
    const g = this.g, st = g.st;
    this.closeMenu();
    const [wx, wy] = g.map.cam.toWorld(x, y);
    const h = g.map.hitTest(st, x, y, g.view.revealAll);
    const fs = g.selectedFormations();
    const fl = g.view.fleet != null ? st.fleets.find((f) => f.id === g.view.fleet && f.owner === st.player) : undefined;
    const items: { label: string; ico: string; fn: () => void }[] = [];
    const target = h?.kind === "formation" ? st.formations.find((f) => f.id === h.id) : undefined;
    const sett = h?.kind === "settlement" ? st.settlements[h.id] : undefined;
    if (fs.length) {
      if (target && target.owner !== st.player && atWar(st, st.player, target.owner)) {
        items.push({ label: `Attack ${esc(target.name)}`, ico: "sword", fn: () => targetOrder(fs, "attack", target) });
        items.push({ label: "Charge", ico: "charge", fn: () => targetOrder(fs, "charge", target) });
      }
      if (sett && atWar(st, st.player, sett.controller)) items.push({ label: `Besiege ${esc(sett.name)}`, ico: "castle", fn: () => { const m = groupOrder(st, g.world, fs, sett.x, sett.y, "siege", sett.id); if (m) g.note(m, 2); } });
      if (sett && sett.controller === st.player) items.push({ label: `Garrison ${esc(sett.name)}`, ico: "tower", fn: () => { const m = groupOrder(st, g.world, fs, sett.x, sett.y, "garrison", sett.id); if (m) g.note(m, 2); } });
      if (fs.some((f) => isRanged(f.role) && f.ammo > 0)) {
        items.push({ label: "Shoot here (circle)", ico: "target", fn: () => { barrageOrder(fs, wx, wy, "circle"); } });
        items.push({ label: "Shoot here (line)", ico: "target", fn: () => { barrageOrder(fs, wx, wy, "line"); } });
      }
      items.push({ label: "Move here", ico: "move", fn: () => { const m = groupOrder(st, g.world, fs, wx, wy, "move"); if (m) g.note(m, 2); } });
      items.push({ label: "Defend here", ico: "shield", fn: () => { const m = groupOrder(st, g.world, fs, wx, wy, "defend"); if (m) g.note(m, 2); } });
      items.push({ label: "Face this way", ico: "up", fn: () => { for (const f of fs) { const ang = Math.atan2(wy - f.y, wx - f.x); f.facing = ang; f.order.facing = ang; } } });
    }
    if (fl) items.push({ label: "Sail here", ico: "ship", fn: () => { const [tx, ty] = nearestWater(g.world, wx, wy); const e = moveFleet(g.world, fl, tx, ty); fl.order = "move"; if (e) g.note(e, 2); } });
    if (h) items.push({ label: "Inspect", ico: "info", fn: () => this.selectHit(h, false, x, y) });
    items.push({ label: "Deselect", ico: "close", fn: () => { g.select([]); g.view.fleet = null; g.view.settlement = null; } });
    const m = el("div", "ctxmenu parch");
    m.innerHTML = `<div class="h">${fs.length ? `${fs.length} formation${fs.length > 1 ? "s" : ""}` : fl ? esc(fl.name) : "Map"}</div>` + items.map((it, i) => `<button data-i="${i}">${icon(it.ico, 16)} ${it.label}</button>`).join("");
    const r = this.canvas.getBoundingClientRect();
    document.body.appendChild(m);
    const mw = m.offsetWidth, mh = m.offsetHeight;
    m.style.left = `${Math.min(r.left + x, innerWidth - mw - 6)}px`;
    m.style.top = `${Math.max(6, Math.min(r.top + y, innerHeight - mh - 66))}px`;
    m.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.onclick = () => { items[Number(b.dataset.i)].fn(); this.closeMenu(); g.map.dirty = true; g.ui.contextDirty = true; g.ui.tick(); }; });
    this.menu = m;
    setTimeout(() => document.addEventListener("pointerdown", this.outside, { once: true }), 0);
  }

  private outside = (e: PointerEvent): void => {
    if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu();
    else if (this.menu) document.addEventListener("pointerdown", this.outside, { once: true });
  };

  private closeMenu(): void { this.menu?.remove(); this.menu = null; }
}

