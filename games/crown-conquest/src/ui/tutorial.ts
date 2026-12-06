// Interactive tutorial: each step completes when the player has actually done it.

import type { Game } from "../game/game";
import { icon } from "../render/icons";
import { getPrefs } from "../save/save";
import { el, isMobile, setHtml } from "./dom";

interface Step { title: string; text: () => string; done: (g: Game, b: Baseline) => boolean; manual?: boolean }
interface Baseline { mustering: number; recruits: number; orders: number; formations: number; mode: string }

const STEPS: Step[] = [
  { title: "Your realm", manual: true, done: () => false, text: () => isMobile()
    ? "Drag with one finger to pan the map and pinch to zoom. The bar on top shows your treasury, food, manpower and army. The bottom bar opens the sections of government."
    : "Drag the map to pan and use the wheel to zoom. The bar on top shows treasury, income, food, manpower and army; hover over a value for details. The sections of government are on the left." },
  { title: "Raise recruits", done: (g, b) => g.me.mustering.length > b.mustering || g.me.recruits > b.recruits, text: () => "Open Military → Recruitment and recruit some men. They muster for 7 days, then wait for equipment." },
  { title: "Forge equipment", done: (g, b) => g.me.production.length > b.orders, text: () => "Open Production and queue equipment, for example 200 spears. Workshops need gold, materials and craftsmen; a waiting order always says what it lacks." },
  { title: "Form a company", done: (g, b) => g.st.formations.filter((f) => f.owner === g.st.player).length > b.formations, text: () => "Open Military → Create formation. Pick a template, set the number of men and press Create. You start with spare recruits and equipment, so this works straight away." },
  { title: "Take command", done: (g) => g.selectedFormations().length > 0, text: () => isMobile() ? "Tap one of your formations on the map (the boxes with your colour) to select it." : "Click one of your formations on the map to select it. Shift-drag draws a box around several." },
  { title: "March", done: (g) => g.st.formations.some((f) => f.owner === g.st.player && f.path && f.path.length > 0), text: () => isMobile() ? "With a formation selected, tap the map where it should go and choose Move here. Then press play at the top." : "Right-click the map to march there. Right-drag sets a battle line and facing. Then press Space to start time." },
  { title: "Read the map", done: (g, b) => g.map.mode !== b.mode, text: () => "Switch map mode at the bottom (or keys 1–8): terrain, resources, supply, control and more. Fog hides what your troops and towns cannot see." },
  { title: "You are ready", manual: true, done: () => false, text: () => "Zoom in on an army to see each soldier. Keep an eye on food and pay: unpaid soldiers desert. Reports explain every battle. Good fortune, Your Majesty." },
];

export class Tutorial {
  private box: HTMLElement;
  private base: Baseline;
  constructor(readonly g: Game, root: HTMLElement) {
    this.box = el("div", "tutorial-box parch hidden");
    root.appendChild(this.box);
    this.base = this.baseline();
    this.box.addEventListener("click", (e) => {
      const t = (e.target as HTMLElement).closest("[data-tut]") as HTMLElement | null;
      if (!t) return;
      if (t.dataset.tut === "next") this.advance();
      else if (t.dataset.tut === "skip") { g.st.tutorial.done = true; this.tick(); }
    });
  }

  private baseline(): Baseline {
    const g = this.g, k = g.me;
    return { mustering: k?.mustering.length ?? 0, recruits: k?.recruits ?? 0, orders: k?.production.length ?? 0, formations: g.st.formations.filter((f) => f.owner === g.st.player).length, mode: g.map.mode };
  }

  private advance(): void {
    const t = this.g.st.tutorial;
    t.step++;
    if (t.step >= STEPS.length) t.done = true;
    this.base = this.baseline();
    this.tick();
  }

  onSection(_id: string | null): void { /* steps check state, not navigation */ }

  tick(): void {
    const t = this.g.st.tutorial;
    if (t.done || !getPrefs().showTutorialHints) { this.box.classList.add("hidden"); return; }
    const s = STEPS[t.step];
    if (!s) { t.done = true; this.box.classList.add("hidden"); return; }
    if (!s.manual && s.done(this.g, this.base)) { this.advance(); return; }
    this.box.classList.remove("hidden");
    setHtml(this.box, `<div class="row"><h4 class="grow">${icon("book", 15)} ${s.title}</h4><span class="note">${t.step + 1}/${STEPS.length}</span></div><p>${s.text()}</p><div class="row"><button class="btn small" data-tut="skip">End tutorial</button><span class="grow"></span>${s.manual ? `<button class="btn small primary" data-tut="next">${t.step === STEPS.length - 1 ? "Finish" : "Next"}</button>` : `<button class="btn small" data-tut="next">Skip step</button>`}</div>`);
  }
}
