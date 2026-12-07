// Game session: owns the state, runs the clock, and connects simulation, map and interface.

import { dayOf } from "../core/calendar";
import { MapView, type ViewState } from "../render/map";
import { AUTOSAVE, getPrefs, saveGame, updateStats } from "../save/save";
import { applyStructure } from "../sim/construction";
import { resolveEvent } from "../sim/events";
import { advance, isTactical } from "../sim/tick";
import type { Formation, GameState, Note } from "../sim/types";
import { updateVisibility, visibility } from "../sim/vision";
import type { World } from "../world/world";
import { modal } from "../ui/dom";
import { UI } from "../ui/ui";

export type Speed = 0 | 1 | 2 | 3;
const STRATEGIC_RATE = [0, 60, 360, 1440]; // game minutes per real second
const TACTICAL_RATE = [0, 1, 4, 12];

export type Armed =
  | { kind: "order"; type: "move" | "attack" | "charge" | "follow" | "guard" | "escort" | "pursue" | "siege" | "garrison" | "defend" | "face" | "split" | "merge" | "embark" | "fleetMove" | "blockade" }
  | { kind: "patrol"; pts: [number, number][] }
  | { kind: "build"; type: string; x?: number; y?: number }
  | { kind: "shoot"; shape: "circle" | "line" }
  | null;

export class Game {
  readonly map: MapView;
  readonly ui: UI;
  readonly view: ViewState = { selected: new Set(), settlement: null, fleet: null, hover: null, box: null, line: null, placement: null, revealAll: false };
  speed: Speed = 0;
  private lastSaveErr: string | null = null;
  lastSpeed: Speed = 1;
  armed: Armed = null;
  private acc = 0;
  private lastT = 0;
  private lastNote = 0;
  private seenBattles = new Set<number>();
  private lastAutosave: number;
  private eventOpen = false;
  private running = true;
  private uiTimer = 0;
  private over = false;
  simMsPerDay = 0;

  constructor(public st: GameState, readonly world: World, readonly root: HTMLElement, readonly exitToMenu: () => void) {
    for (const s of st.structures) applyStructure(st, world, s);
    visibility.at = -1;
    updateVisibility(world, st);
    const canvas = root.querySelector("#map") as HTMLCanvasElement;
    this.map = new MapView(canvas, world);
    this.view.revealAll = getPrefs().revealMap;
    this.lastNote = st.notes.reduce((a, n) => Math.max(a, n.id), 0);
    for (const b of st.battles) this.seenBattles.add(b.id);
    this.lastAutosave = dayOf(st.minute);
    this.ui = new UI(this);
    const k = st.kingdoms[st.player];
    const cap = st.settlements[k?.capital ?? 0];
    this.map.cam.x = cap?.x ?? 1800; this.map.cam.y = cap?.y ?? 1700; this.map.cam.scale = 0.9;
    this.onResize();
    window.addEventListener("resize", this.onResize);
    this.lastT = performance.now();
    requestAnimationFrame(this.frame);
  }

  get me() { return this.st.kingdoms[this.st.player]; }

  onResize = (): void => {
    const r = this.root.getBoundingClientRect();
    this.map.resize(r.width, r.height);
  };

  destroy(): void {
    this.running = false;
    window.removeEventListener("resize", this.onResize);
    this.ui.destroy();
  }

  setSpeed(s: Speed): void {
    if (s > 0) this.lastSpeed = s;
    this.speed = s;
    this.acc = 0;
    this.ui.refreshTop();
  }
  togglePause(): void { this.setSpeed(this.speed ? 0 : this.lastSpeed); }

  private frame = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min(250, now - this.lastT);
    this.lastT = now;
    if (this.speed > 0 && !this.eventOpen && !this.over) {
      const tactical = isTactical(this.st);
      const rate = (tactical ? TACTICAL_RATE : STRATEGIC_RATE)[this.speed];
      const stepMin = tactical ? 1 : 10;
      this.acc += (rate * dt) / 1000;
      this.acc = Math.min(this.acc, Math.max(rate * 0.5, stepMin * 2));
      if (this.acc >= stepMin) {
        const t0 = performance.now();
        const done = advance(this.st, this.world, Math.floor(this.acc / stepMin) * stepMin, 14, (r) => this.onDay(r.newMonth));
        const used = performance.now() - t0;
        if (done > 0) this.simMsPerDay = this.simMsPerDay * 0.9 + ((used * 1440) / done) * 0.1;
        this.acc = Math.max(0, this.acc - done);
        if (done < Math.floor(this.acc / stepMin) * stepMin) this.acc = Math.min(this.acc, stepMin * 4); // cannot keep up: slow down rather than lag
        this.map.dirty = true;
        this.afterSim();
      }
    }
    this.view.time = this.st.minute + (this.speed > 0 ? Math.min(this.acc, 10) : 0);
    this.view.live = this.speed > 0 && !this.eventOpen && !this.over;
    if (this.view.live && this.map.soldiers.busy()) this.map.dirty = true;
    this.map.work(this.map.dirty ? 6 : 12);
    if (this.map.dirty) { this.map.render(this.st, this.view, now); this.ui.updateZoombar(); }
    this.uiTimer += dt;
    if (this.uiTimer > 250) { this.uiTimer = 0; this.ui.tick(); }
    requestAnimationFrame(this.frame);
  };

  private onDay(newMonth: boolean): void {
    const d = dayOf(this.st.minute);
    if (d - this.lastAutosave >= this.st.settings.autosaveDays) {
      this.lastAutosave = d;
      const err = saveGame(this.st, AUTOSAVE);
      if (err && err !== this.lastSaveErr) this.ui.toast({ id: -1, t: this.st.minute, pri: 2, cat: "event", text: err, read: false });
      this.lastSaveErr = err;
    }
    updateStats((s) => { s.daysPlayed++; });
    if (newMonth) this.ui.dirtyPanel = true;
  }

  /** Reacts to things the simulation produced: notes, battles, events, defeat. */
  private afterSim(): void {
    const st = this.st;
    // remove selections of destroyed formations
    if (this.view.selected.size) {
      const alive = new Set(st.formations.map((f) => f.id));
      for (const id of [...this.view.selected]) if (!alive.has(id)) this.view.selected.delete(id);
    }
    for (const n of st.notes) {
      if (n.id <= this.lastNote) continue;
      this.lastNote = n.id;
      if (st.settings.notify[n.cat] !== false || n.pri === 3) this.ui.toast(n);
    }
    if (st.notes.length > 400) st.notes = st.notes.slice(-300);
    for (const b of st.battles) {
      if (this.seenBattles.has(b.id)) continue;
      this.seenBattles.add(b.id);
      if (b.sides.some((s) => s.kingdom === st.player)) {
        b.playerSeen = true;
        if (st.settings.pauseOnBattle) {
          this.setSpeed(0);
          this.ui.toast({ id: -2, t: st.minute, pri: 3, cat: "war", text: `Battle joined: ${b.name}. The game is paused. Command your formations, then resume.`, x: b.x, y: b.y, read: false });
        }
      }
    }
    if (st.battles.length > 60) st.battles = st.battles.filter((b) => b.end == null || st.minute - b.end < 1440 * 365).slice(-60);
    const ev = st.events.find((e) => e.kingdom === st.player);
    if (ev && !this.eventOpen) this.showEvent(ev.id);
    const k = this.me;
    if (k && !k.alive && !this.over) {
      this.over = true;
      this.setSpeed(0);
      updateStats((s) => { s.lost++; });
      modal("The Realm Has Fallen", `<p>${k.name} has lost its last stronghold. ${this.ui.dateText()}.</p><p>Battles won: ${k.stats.battlesWon}. Battles lost: ${k.stats.battlesLost}. Greatest extent: ${k.stats.peakLand} settlements.</p><p>The chronicle of your reign remains in the Reports section.</p>`, [
        { label: "Keep watching", act: () => { this.over = false; } },
        { label: "Main menu", cls: "primary", act: () => this.exitToMenu() },
      ], { dismiss: false });
    }
  }

  showEvent(id: number): void {
    const e = this.st.events.find((x) => x.id === id);
    if (!e) return;
    this.eventOpen = true;
    const body = `<p>${e.text}</p>${e.options.map((o, i) => `<button class="btn ${i === 0 ? "primary" : ""} event-opt" data-i="${i}"><b>${o.label}</b><small>${o.tip}</small></button>`).join("")}`;
    const m = modal(e.title, body, [], { dismiss: false });
    m.root.querySelector("footer")!.remove();
    m.root.querySelectorAll<HTMLButtonElement>(".event-opt").forEach((b) => {
      b.onclick = () => {
        const msg = resolveEvent(this.st, this.world, e, Number(b.dataset.i));
        m.close();
        this.eventOpen = false;
        if (msg.startsWith("treaty:")) {
          // open the peace treaty with the defeated realm
          this.ui.form["dip.sel"] = msg.slice(7); this.ui.form["dip.kind"] = "peace";
          this.ui.openSection("diplomacy");
        } else if (msg) this.ui.toast({ id: -3, t: this.st.minute, pri: 1, cat: "event", text: msg, read: false });
        this.ui.dirtyPanel = true;
        this.ui.refreshTop();
      };
    });
  }

  selectedFormations(): Formation[] {
    return this.st.formations.filter((f) => this.view.selected.has(f.id) && f.owner === this.st.player);
  }

  select(ids: number[], add = false): void {
    if (!add) this.view.selected.clear();
    for (const id of ids) this.view.selected.add(id);
    if (ids.length) { this.view.settlement = null; this.view.fleet = null; }
    this.armed = null;
    this.view.aim = null;
    this.map.dirty = true;
    this.ui.contextDirty = true;
  }

  focus(x: number, y: number, scale?: number): void {
    this.map.cam.flyTo(x, y, scale ?? Math.max(this.map.cam.scale, 2));
    this.map.dirty = true;
  }

  note(text: string, pri: Note["pri"] = 1): void {
    this.ui.toast({ id: -4, t: this.st.minute, pri, cat: "event", text, read: false });
  }
}
