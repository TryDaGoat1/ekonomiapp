// Game screen shell: top bar, navigation, section panel, context panel, map modes, notifications.

import { fmtDate, seasonOf } from "../core/calendar";
import { fmt, signed } from "../core/format";
import type { Game } from "../game/game";
import { MAP_MODES } from "../render/map";
import { flagSvg } from "../render/flags";
import { icon } from "../render/icons";
import { avgHappiness, debtLimit, foodNeedPerDay, kingdomPop, soldiersOf } from "../sim/economy";
import { isTactical } from "../sim/tick";
import type { Note } from "../sim/types";
import { WEATHER_INFO, weatherAt } from "../sim/weather";
import { renderContext, contextActions } from "./context";
import { $, $$, el, esc, isMobile, setHtml } from "./dom";
import { Input } from "./input";
import { SECTIONS, renderSection, secPic, sectionActions, type SectionId } from "./panels";
import { Tutorial } from "./tutorial";

export type Action = (g: Game, arg: string, el: HTMLElement) => void;

export class UI {
  section: SectionId | null = null;
  tab: Record<string, string> = {};
  dirtyPanel = true;
  contextDirty = true;
  panelState: "half" | "full" | "mini" = "half";
  contextMini = false;
  form: Record<string, string> = {}; // persistent form values in panels
  private top: HTMLElement;
  private panel: HTMLElement;
  private panelBody: HTMLElement;
  private context: HTMLElement;
  private toasts: HTMLElement;
  private modes: HTMLElement;
  private weather: HTMLElement;
  private nav: HTMLElement;
  private bnav: HTMLElement;
  readonly input: Input;
  readonly tutorial: Tutorial;
  private actions: Record<string, Action>;
  topExpanded = false;
  private zoombar: HTMLElement;
  private zoomKey = "";
  private holding = false;

  constructor(readonly g: Game) {
    const root = g.root;
    this.top = el("div", "topbar");
    this.nav = el("nav", "sidenav");
    this.panel = el("section", "panel parch hidden");
    this.panel.innerHTML = `<div class="grip"></div><header><span class="hem"></span><h2></h2><button class="btn icon small mobile-only" data-act="panelSize" aria-label="Resize panel">${icon("up", 16)}</button><button class="btn icon small" data-act="closePanel" aria-label="Close panel">${icon("close", 16)}</button></header><div class="body"></div>`;
    this.panelBody = this.panel.querySelector(".body")!;
    this.context = el("section", "context parch hidden");
    this.toasts = el("div", "toasts");
    this.modes = el("div", "modes");
    this.weather = el("div", "weather-chip");
    this.bnav = el("nav", "bottomnav");
    const zoom = el("div", "zoom", `<button class="btn icon" data-act="zoomOut" aria-label="Zoom out" data-tip="Zoom out (−)">${icon("minus")}</button>`
      + `<div class="ztrack" aria-label="Zoom level"><div class="zrail"></div>${g.map.cam.stops().map((z, i) => `<button class="zstop" data-act="zoomStop" data-arg="${i}" aria-label="${z.name}"><i></i><span>${z.name}</span></button>`).join("")}<div class="zthumb"></div></div>`
      + `<button class="btn icon" data-act="zoomIn" aria-label="Zoom in" data-tip="Zoom in (+)">${icon("plus")}</button>`);
    this.zoombar = zoom;
    // drag along the bar to zoom continuously
    const track = $(".ztrack", zoom);
    const fromTrack = (e: PointerEvent) => {
      const r = track.getBoundingClientRect(), c = g.map.cam;
      c.stopAnim();
      c.zoomAt(c.w / 2, c.h / 2, c.scaleAtT((e.clientX - r.left) / r.width) / c.scale);
      g.map.dirty = true;
    };
    track.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".zstop")) return; // a level: fly there on click
      track.setPointerCapture(e.pointerId);
      fromTrack(e);
      const mv = (ev: PointerEvent) => fromTrack(ev);
      const upf = () => { track.removeEventListener("pointermove", mv); track.removeEventListener("pointerup", upf); };
      track.addEventListener("pointermove", mv);
      track.addEventListener("pointerup", upf);
    });
    const fab = el("div", "fab mobile-only", `<button class="btn icon" data-act="boxMode" aria-label="Box select" data-tip="Box select">${icon("select")}</button><button class="btn icon" data-act="zoomIn" aria-label="Zoom in">${icon("plus")}</button><button class="btn icon" data-act="zoomOut" aria-label="Zoom out">${icon("minus")}</button>`);
    root.append(this.top, this.nav, this.panel, this.context, this.modes, zoom, fab, this.weather, this.toasts, this.bnav);
    this.actions = { ...sectionActions, ...contextActions, ...this.shellActions() };
    this.buildNav();
    this.buildModes();
    root.addEventListener("click", this.onClick);
    root.addEventListener("pointerdown", (e) => { if ((e.target as HTMLElement).closest(".panel, .context, .topbar")) this.holding = true; });
    window.addEventListener("pointerup", () => setTimeout(() => { this.holding = false; }, 0));
    root.addEventListener("change", this.onChange);
    root.addEventListener("input", this.onInput);
    this.input = new Input(g, root.querySelector("#map") as HTMLCanvasElement);
    this.tutorial = new Tutorial(g, root);
    this.refreshTop();
    window.addEventListener("keydown", this.onKey);
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onKey);
    this.input.destroy();
  }

  dateText(): string { return fmtDate(this.g.st.minute); }

  // ------------------------------------------------------------ actions
  private shellActions(): Record<string, Action> {
    return {
      section: (g, a) => this.openSection(a as SectionId),
      closePanel: () => this.openSection(null),
      panelSize: () => { this.panelState = this.panelState === "half" ? "full" : this.panelState === "full" ? "mini" : "half"; this.applyPanelState(); },
      tab: (_g, a) => { const [sec, t] = a.split(":"); this.tab[sec] = t; this.dirtyPanel = true; this.tick(); },
      speed: (g, a) => g.setSpeed(Number(a) as 0 | 1 | 2 | 3),
      pause: (g) => g.togglePause(),
      mode: (g, a) => { g.map.mode = a as typeof g.map.mode; g.map.dirty = true; this.buildModes(); },
      zoomIn: (g) => { g.map.cam.flyZoomAt(g.map.cam.w / 2, g.map.cam.h / 2, 2); g.map.dirty = true; },
      zoomOut: (g) => { g.map.cam.flyZoomAt(g.map.cam.w / 2, g.map.cam.h / 2, 0.5); g.map.dirty = true; },
      zoomStop: (g, arg) => { const c = g.map.cam, z = c.stops()[Number(arg)]; if (z) c.flyTo(Number(arg) === 0 ? c.worldW / 2 : c.x, Number(arg) === 0 ? c.worldH / 2 : c.y, z.scale, 500); g.map.dirty = true; },
      boxMode: (_g, _a, e) => { this.input.boxMode = !this.input.boxMode; e.classList.toggle("on", this.input.boxMode); },
      topExpand: () => { this.topExpanded = !this.topExpanded; this.top.classList.toggle("expanded", this.topExpanded); },
      more: () => this.openSection("more" as SectionId),
      gotoNote: (g, a) => { const n = g.st.notes.find((x) => x.id === Number(a)); if (n?.x != null && n.y != null) g.focus(n.x, n.y, Math.max(g.map.cam.scale, 3)); },
      fly: (g, a) => { const [x, y, s] = a.split(",").map(Number); g.focus(x, y, s || undefined); },
    };
  }

  private onClick = (e: MouseEvent): void => {
    const t = (e.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
    if (!t || t.tagName === "SELECT" || (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "button" && (t as HTMLInputElement).type !== "checkbox")) return;
    if (t.tagName === "INPUT" && (t as HTMLInputElement).type === "checkbox") return; // handled by change
    const a = this.actions[t.dataset.act!];
    if (!a) return;
    e.preventDefault();
    a(this.g, t.dataset.arg ?? "", t);
    this.holding = false;
    this.dirtyPanel = true;
    this.contextDirty = true;
    this.refreshTop();
    this.tick();
  };

  private onChange = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.k) this.form[t.dataset.k] = t.type === "checkbox" ? (t.checked ? "1" : "") : t.value;
    const act = t.dataset.change ?? (t.type === "checkbox" ? t.dataset.act : undefined);
    if (act && this.actions[act]) {
      this.actions[act](this.g, t.type === "checkbox" ? (t.checked ? "1" : "") : t.value, t);
      this.refreshTop();
    }
    this.holding = false;
    this.dirtyPanel = true;
    this.contextDirty = true;
    this.tick();
  };

  private onInput = (e: Event): void => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.k) {
      this.form[t.dataset.k] = t.value;
      if (t.type === "range") { this.dirtyPanel = true; this.tick(); }
    }
  };

  private onKey = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (document.querySelector(".modal-back")) { if (e.key === "Escape") (document.querySelector(".modal-back") as HTMLElement).remove(); return; }
    const g = this.g;
    const k = e.key;
    if (k === " ") { e.preventDefault(); g.togglePause(); }
    else if (k === "1" && e.shiftKey) g.setSpeed(1);
    else if (["1", "2", "3", "4", "5", "6", "7", "8"].includes(k)) { g.map.mode = MAP_MODES[Number(k) - 1].id; g.map.dirty = true; this.buildModes(); }
    else if (k === "+" || k === "=") { g.map.cam.flyZoomAt(g.map.cam.w / 2, g.map.cam.h / 2, 2); g.map.dirty = true; }
    else if (k === "-") { g.map.cam.flyZoomAt(g.map.cam.w / 2, g.map.cam.h / 2, 0.5); g.map.dirty = true; }
    else if (k === "Escape") { if (g.armed) { g.armed = null; g.view.placement = null; g.view.aim = null; } else if (g.view.selected.size || g.view.settlement != null || g.view.fleet != null) { g.select([]); g.view.settlement = null; g.view.fleet = null; } else this.openSection(null); this.contextDirty = true; g.map.dirty = true; }
    else if (k === "F1") { e.preventDefault(); this.openSection("reports"); }
    else if (k === ">" || k === ".") g.setSpeed(Math.min(3, g.speed + 1) as 0 | 1 | 2 | 3);
    else if (k === "<" || k === ",") g.setSpeed(Math.max(0, g.speed - 1) as 0 | 1 | 2 | 3);
    else if (g.view.selected.size) {
      const map: Record<string, string> = { m: "move", a: "attack", c: "charge", d: "defend", h: "hold", r: "retreat", f: "fortify", p: "patrol", g: "regroup" };
      const o = map[k.toLowerCase()];
      if (o) { this.actions.order(g, o, document.body); this.contextDirty = true; this.tick(); }
    } else {
      const secKeys: Record<string, SectionId> = { k: "kingdom", m: "military", p: "production", e: "economy", t: "trade", d: "diplomacy", b: "construction", r: "research", i: "intelligence", n: "reports" };
      if (secKeys[k]) this.openSection(this.section === secKeys[k] ? null : secKeys[k]);
    }
  };

  // ------------------------------------------------------------ layout
  private buildNav(): void {
    const groups = [...new Set(SECTIONS.map((s) => s.group))];
    this.nav.innerHTML = groups.map((gr) => `<div class="ng">${gr}</div>` + SECTIONS.filter((s) => s.group === gr).map((s) => `<button data-act="section" data-arg="${s.id}" data-sec="${s.id}">${secPic(s, 26)}<span>${s.name}</span><span class="badge hidden"></span></button>`).join("")).join("") +
      `<div class="spacer"></div><button data-act="section" data-arg="game" data-sec="game">${secPic({ icon: "settings" }, 26)}<span>Game Menu</span></button>`;
    const mob: { id: string; name: string; icon: string; em?: string }[] = [
      { id: "military", name: "Military", icon: "swords", em: "shieldInfantry" },
      { id: "production", name: "Production", icon: "anvil", em: "anvil" },
      { id: "research", name: "Research", icon: "book", em: "book" },
      { id: "kingdom", name: "Kingdom", icon: "crown", em: "castle" },
      { id: "more", name: "More", icon: "menu" },
    ];
    this.bnav.innerHTML = mob.map((s) => `<button data-act="section" data-arg="${s.id}" data-sec="${s.id}">${s.em ? secPic(s, 26) : icon(s.icon, 24)}<span>${s.name}</span><span class="badge hidden"></span></button>`).join("");
  }

  private buildModes(): void {
    this.modes.innerHTML = MAP_MODES.map((m) => `<button class="${this.g.map.mode === m.id ? "on" : ""}" data-act="mode" data-arg="${m.id}" data-tip="${m.name} map (${m.key})">${m.name}</button>`).join("");
  }

  openSection(id: SectionId | null): void {
    this.section = this.section === id && id !== null && !isMobile() ? id : id;
    this.panel.classList.toggle("hidden", !id);
    this.panel.classList.toggle("wide", id === "research");
    $$("[data-sec]", this.g.root).forEach((b) => b.classList.toggle("on", b.dataset.sec === id));
    if (id) { if (isMobile()) this.panelState = id === "research" ? "full" : "half"; this.applyPanelState(); }
    this.dirtyPanel = true;
    this.tick();
    this.tutorial.onSection(id);
  }

  private applyPanelState(): void {
    this.panel.classList.toggle("full", this.panelState === "full");
    this.panel.classList.toggle("mini", this.panelState === "mini");
  }

  // ------------------------------------------------------------ refresh
  /** Keeps the zoom bar's marker and level names in step with the camera; called every frame. */
  updateZoombar(): void {
    const c = this.g.map.cam, key = `${c.scale.toFixed(4)}|${c.minScale.toFixed(5)}`;
    if (key === this.zoomKey) return;
    this.zoomKey = key;
    const stops = c.stops(), name = c.levelName();
    $$(".zstop", this.zoombar).forEach((b, i) => { b.style.left = `${c.zoomT(stops[i].scale) * 100}%`; b.classList.toggle("on", stops[i].name === name); });
    $(".zthumb", this.zoombar).style.left = `${c.zoomT() * 100}%`;
  }

  tick(): void {
    if (this.holding) return;
    this.refreshTop();
    if (this.section) {
      const meta = SECTIONS.find((s) => s.id === this.section) ?? { name: this.section === "more" ? "All Sections" : "Game Menu" };
      $("h2", this.panel).textContent = meta.name;
      setHtml($(".hem", this.panel), "icon" in meta ? secPic(meta as { icon: string; em?: string }, 28) : secPic({ icon: this.section === "more" ? "menu" : "settings" }, 28));
      setHtml(this.panelBody, renderSection(this.g, this.section));
    }
    this.refreshContext();
    this.refreshBadges();
    this.tutorial.tick();
  }

  refreshContext(): void {
    const html = renderContext(this.g);
    if (!html) { this.context.classList.add("hidden"); return; }
    this.context.classList.remove("hidden");
    this.context.classList.toggle("mini", this.contextMini);
    setHtml(this.context, html);
  }

  private refreshBadges(): void {
    const st = this.g.st;
    const unread = st.notes.filter((n) => !n.read && n.pri >= 2 && st.settings.notify[n.cat] !== false).length;
    $$(`[data-sec="reports"] .badge, [data-sec="more"] .badge`, this.g.root).forEach((b) => { b.textContent = String(unread); b.classList.toggle("hidden", !unread); });
    const events = st.events.filter((e) => e.kingdom === st.player).length;
    $$(`[data-sec="kingdom"] .badge`, this.g.root).forEach((b) => { b.textContent = String(events); b.classList.toggle("hidden", !events); });
  }

  refreshTop(): void {
    const g = this.g, st = g.st, k = g.me;
    if (!k) return;
    const led = Object.keys(k.ledgerLast.income).length ? k.ledgerLast : k.ledgerNow;
    const income = Object.values(led.income).reduce((a, b) => a + b, 0);
    const expense = Object.values(led.expense).reduce((a, b) => a + b, 0);
    const foodDays = k.stock.food / Math.max(0.001, foodNeedPerDay(st, k));
    const mil = soldiersOf(st, k.id);
    const tac = isTactical(st);
    const r = (label: string, ico: string, v: string, tip: string, cls = "") => `<div class="r ${cls}" data-tip="${esc(tip)}"><span class="l">${icon(ico, 11)}<em>${label}</em></span><span class="v">${v}</span></div>`;
    const lim = debtLimit(k);
    if (!this.top.firstChild) {
      this.top.innerHTML = `
      <button class="crest-btn" data-act="section" data-arg="kingdom" aria-label="Kingdom overview"></button>
      <div class="res" data-act="topExpand"></div>
      <div class="clock">
        <div class="date"></div>
        <button class="btn icon" data-act="pause" data-sp="p" aria-label="Pause or resume" data-tip="Pause / resume (Space)"></button>
        <button class="btn icon" data-act="speed" data-arg="1" data-sp="1" aria-label="Normal speed" data-tip="Normal speed">${icon("play", 14)}</button>
        <button class="btn icon" data-act="speed" data-arg="2" data-sp="2" aria-label="Fast" data-tip="Fast">${icon("fast", 16)}</button>
        <button class="btn icon speed-extra" data-act="speed" data-arg="3" data-sp="3" aria-label="Very fast" data-tip="Very fast">${icon("vfast", 16)}</button>
      </div>`;
    }
    setHtml($(".crest-btn", this.top), `${flagSvg(k.flag, 26, 25, "shield")}<b>${esc(k.name)}</b>`);
    setHtml($(".res", this.top), `
        ${r("Gold", "coin", `${fmt(k.gold)}${k.debt > 0 ? `<small class="bad">−${fmt(k.debt)}</small>` : ""}`, `Treasury ${fmt(k.gold)}. Debt ${fmt(k.debt)} of ${fmt(lim)} credit. When the treasury is empty, the crown borrows automatically up to the limit.`, k.gold < 100 ? "alert" : "")}
        ${r("Income", "up", `<span class="good">+${fmt(income)}</span>`, "Income last month. See Economy for the breakdown.", "minor")}
        ${r("Expenses", "down", `<span class="bad">−${fmt(expense)}</span>`, "Expenses last month.", "minor")}
        ${r("Population", "people", fmt(kingdomPop(st, k.id)), "All subjects in settlements you control.", "minor")}
        ${r("Happiness", "happy", `${Math.round(avgHappiness(st, k.id))}`, "Average happiness (0–100). Low happiness causes unrest and rebellion.", "minor")}
        ${r("Manpower", "manpower", `${fmt(k.manpower)}${k.recruits ? `<small>+${fmt(k.recruits)} rec.</small>` : ""}`, `Available for recruitment: ${fmt(k.manpower)}. Recruits waiting for equipment: ${fmt(k.recruits)}.`)}
        ${r("Army", "soldiers", fmt(mil), "Soldiers in formations.")}
        ${r("Food", "food", `${fmt(k.stock.food)}<small class="${foodDays < 30 ? "bad" : ""}">${foodDays > 999 ? "999+" : Math.floor(foodDays)}d</small>`, `Food in granaries: ${fmt(k.stock.food)} t, enough for ${Math.floor(foodDays)} days at current consumption.`, foodDays < 30 ? "alert" : "")}
        ${r("Wood", "wood", fmt(k.stock.wood), "Wood in storage.", "minor")}
        ${r("Iron", "iron", fmt(k.stock.iron), "Iron in storage.", "minor")}
        ${r("Stone", "stone", fmt(k.stock.stone), "Stone in storage.", "minor")}
        ${r("Stability", "stability", `${Math.round(k.stability)}`, "Stability (0–100). Affects taxes, unrest and the risk of rebellion.", k.stability < 30 ? "alert minor" : "minor")}`);
    setHtml($(".date", this.top), `${fmtDate(st.minute, tac || g.speed <= 1).split(", ").map((x) => `<span>${x}</span>`).join(" ")}<small>${seasonOf(st.minute)}${tac ? ` · <span class="tac">Battle time</span>` : ""}</small>`);
    $$("[data-sp]", this.top).forEach((b) => {
      const sp = b.dataset.sp!;
      if (sp === "p") { setHtml(b, icon(g.speed === 0 ? "play" : "pause", 16)); b.classList.toggle("on", g.speed === 0); }
      else b.classList.toggle("on", g.speed === Number(sp));
    });
    const c = g.map.cam;
    const w = weatherAt(st.weatherSeed, c.x, c.y, st.minute);
    const wi = WEATHER_INFO[w];
    setHtml(this.weather, `${icon(w === "clear" ? "sun" : w === "cloudy" ? "cloud" : w, 14)}<span>${wi.name}</span>`);
  }

  toast(n: Note): void {
    const t = el("div", `toast parch p${n.pri}`);
    t.innerHTML = `${icon(n.pri === 3 ? "warning" : n.cat === "war" ? "swords" : n.cat === "economy" ? "coin" : n.cat === "production" ? "anvil" : n.cat === "diplomacy" ? "dove" : n.cat === "construction" ? "hammer" : "scroll", 16)}<span>${esc(n.text)}</span>`;
    if (n.x != null && n.y != null) t.onclick = () => { this.g.focus(n.x!, n.y!, Math.max(this.g.map.cam.scale, 3)); t.remove(); };
    else t.onclick = () => t.remove();
    this.toasts.prepend(t);
    while (this.toasts.children.length > (isMobile() ? 2 : 5)) this.toasts.lastElementChild!.remove();
    setTimeout(() => t.remove(), n.pri === 3 ? 12000 : 6500);
  }

  signedGold(n: number): string { return signed(n); }
}
