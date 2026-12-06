// Main menu, new campaign (kingdom selection and custom realm designer), load, settings,
// statistics, tutorial and about screens.

import { fmt } from "../core/format";
import { KINGDOMS, PERSONALITY_LABEL, TINCTURES, type Charge, type Division, type FlagDesign, type Tincture } from "../data/kingdoms";
import { flagSvg } from "../render/flags";
import { icon } from "../render/icons";
import { AUTOSAVE, deleteSave, getPrefs, getStats, latestSave, listSaves, setPrefs } from "../save/save";
import type { CustomKingdom } from "../sim/create";
import type { Difficulty } from "../sim/types";
import type { World } from "../world/world";
import { $, confirmBox, el, esc } from "./dom";

export interface MenuHost {
  world: World;
  newGame(opt: { player: string | null; custom: CustomKingdom | null; difficulty: Difficulty; campaignName: string; tutorial: boolean }): void;
  load(slot: string): void;
}

const DIVS: Division[] = ["plain", "pale", "fess", "quarterly", "bend", "cross", "saltire", "chevron", "bordure"];
const CHARGES: Charge[] = ["none", "lion", "eagle", "cross", "star", "crown", "tower", "fleur", "sword", "key", "crescent", "roundel"];
const TINCT = Object.keys(TINCTURES) as Tincture[];

export class Menu {
  private root: HTMLElement;
  constructor(readonly host: MenuHost) {
    this.root = el("div", "screen menu-bg");
    document.body.appendChild(this.root);
    this.main();
  }
  close(): void { this.root.remove(); }

  main(): void {
    const last = latestSave();
    this.root.innerHTML = `<div class="menu">
      <div class="title">Crown &amp; Conquest<small>EUROPE · ANNO DOMINI 1450</small></div>
      <div class="crest">${icon("crown", 56)}</div>
      <div class="items">
        <button class="btn primary" data-m="continue" ${last ? "" : "disabled"}>Continue${last ? `<span class="muted" style="font-family:var(--body);font-size:12px;margin-left:6px">${esc(last.kingdom)}, ${esc(last.date)}</span>` : ""}</button>
        <button class="btn" data-m="new">New Campaign</button>
        <button class="btn" data-m="load">Load Campaign</button>
        <button class="btn" data-m="tutorial">Tutorial</button>
        <button class="btn" data-m="settings">Settings</button>
        <button class="btn" data-m="stats">Campaign Statistics</button>
        <button class="btn" data-m="about">About</button>
      </div>
      <div class="foot">Your progress is saved in this browser.</div></div>`;
    this.bind({
      continue: () => last && this.host.load(last.id),
      new: () => this.newCampaign(false),
      load: () => this.loadScreen(),
      tutorial: () => this.newCampaign(true),
      settings: () => this.settings(),
      stats: () => this.stats(),
      about: () => this.about(),
    });
  }

  private bind(map: Record<string, () => void>): void {
    this.root.querySelectorAll<HTMLElement>("[data-m]").forEach((b) => { b.onclick = () => map[b.dataset.m!]?.(); });
  }

  private page(title: string, body: string, footer = ""): void {
    this.root.innerHTML = `<div class="page parch"><header><button class="btn icon" data-m="back" aria-label="Back">${icon("retreat", 18)}</button><h2>${title}</h2></header><div class="body">${body}</div>${footer ? `<footer>${footer}</footer>` : ""}</div>`;
  }

  // ------------------------------------------------------------ new campaign
  private newCampaign(tutorial: boolean): void {
    let sel = "england";
    let custom = false;
    let diff: Difficulty = tutorial ? "easy" : "normal";
    let filter = "";
    const flag: FlagDesign = { div: "pale", t1: "azure", t2: "or", charge: "tower", tc: "argent" };
    const cust = { name: "Kingdom of Aldmark", ruler: "Queen Matilda", color: "#4a6f8a", settlement: this.host.world.sites.findIndex((s) => s.name === "Bruges") };
    if (cust.settlement < 0) cust.settlement = 0;
    const draw = () => {
      const def = KINGDOMS.find((k) => k.id === sel)!;
      const list = KINGDOMS.filter((k) => !filter || k.name.toLowerCase().includes(filter.toLowerCase()));
      const sites = this.host.world.sites;
      const left = custom ? `
        <h3>Your realm</h3>
        <div class="row"><label class="grow">Name<br><input type="text" id="cName" maxlength="40" value="${esc(cust.name)}" style="width:100%"></label></div>
        <div class="row" style="margin-top:6px"><label class="grow">Ruler<br><input type="text" id="cRuler" maxlength="40" value="${esc(cust.ruler)}" style="width:100%"></label><label>Map colour<br><input type="color" id="cColor" value="${cust.color}"></label></div>
        <h3>Coat of arms</h3>
        <div class="row">
          <label>Division<br><select id="fDiv">${DIVS.map((d) => `<option ${d === flag.div ? "selected" : ""}>${d}</option>`).join("")}</select></label>
          <label>Field<br><select id="fT1">${TINCT.map((t) => `<option ${t === flag.t1 ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          <label>Second<br><select id="fT2">${TINCT.map((t) => `<option ${t === flag.t2 ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          <label>Charge<br><select id="fCh">${CHARGES.map((t) => `<option ${t === flag.charge ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          <label>Charge colour<br><select id="fTc">${TINCT.map((t) => `<option ${t === flag.tc ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        </div>
        <h3>Starting settlement</h3>
        <select id="cSet" style="width:100%">${sites.map((s, i) => ({ s, i })).sort((a, b) => a.s.name.localeCompare(b.s.name)).map(({ s, i }) => `<option value="${i}" ${i === cust.settlement ? "selected" : ""}>${esc(s.name)} (${esc(KINGDOMS.find((k) => k.id === s.kingdom)?.name ?? "")})</option>`).join("")}</select>
        <p class="note">You take this settlement and its nearest neighbour from their former realm, which will not take it kindly. Historical wars are not started in a custom campaign.</p>`
        : `<div class="row"><input type="text" id="kFilter" placeholder="Search realms" value="${esc(filter)}" class="grow" aria-label="Search realms"></div>
        <div class="kgrid" style="margin-top:8px">${list.map((k) => `<button class="k ${k.id === sel ? "sel" : ""}" data-k="${k.id}">${flagSvg(k.flag, 30, 29, "shield")}<div><b>${esc(k.name)}</b><span>${k.settlements.length} settlements · ${PERSONALITY_LABEL[k.personality]}</span></div></button>`).join("")}</div>`;
      const right = custom
        ? `<div class="card" style="text-align:center">${flagSvg(flag, 120, 114, "shield")}<h2 style="margin-top:8px">${esc(cust.name)}</h2><div class="note">${esc(cust.ruler)}</div></div>`
        : `<div class="card"><div class="row">${flagSvg(def.flag, 64, 61, "shield")}<div class="grow"><h2>${esc(def.name)}</h2><div class="note">${esc(def.ruler)}</div></div></div>
          <div class="kv" style="margin-top:8px"><span>Capital</span><span>${esc(def.settlements[0][0])}</span><span>Settlements</span><span>${def.settlements.length}</span><span>Character</span><span>${PERSONALITY_LABEL[def.personality]}</span><span>Wealth</span><span>${def.wealth >= 1.2 ? "Rich" : def.wealth >= 0.9 ? "Moderate" : "Poor"}</span><span>Population density</span><span>${def.density >= 1.1 ? "High" : def.density >= 0.8 ? "Moderate" : "Low"}</span></div>
          <div class="note" style="margin-top:6px">${def.settlements.map((s) => esc(s[0])).join(", ")}</div></div>
          ${difficultyNote(def.id)}`;
      this.page(tutorial ? "Tutorial Campaign" : "New Campaign", `
        <div class="tabs"><button class="${!custom ? "on" : ""}" data-m="hist">Historical realm</button><button class="${custom ? "on" : ""}" data-m="cust">Custom realm</button></div>
        <div class="newgame"><div>${left}</div><div>${right}
          <h3>Difficulty</h3><div class="row">${(["easy", "normal", "hard"] as Difficulty[]).map((d) => `<button class="btn small ${diff === d ? "on" : ""}" data-d="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join("")}</div>
          <p class="note">${diff === "easy" ? "More gold and manpower; rivals are slower to attack." : diff === "hard" ? "Less gold; rivals are bolder." : "The intended experience."}</p>
          <h3>Campaign name</h3><input type="text" id="campName" maxlength="40" value="${esc(custom ? cust.name : def.name.replace(/^(Kingdom|Duchy|Grand Duchy|Republic|County|Archbishopric|Electorate|Principality|Margraviate|Despotate|Empire|Sultanate|Emirate|Khanate|Old Swiss) of /, ""))} 1450" style="width:100%">
          ${tutorial ? `<p class="note">The tutorial guides you step by step through recruitment, production, forming a company and marching.</p>` : ""}
        </div></div>`, `<button class="btn" data-m="back">Back</button><button class="btn primary" data-m="start">${icon("crown", 16)} Begin the reign</button>`);
      this.bind({
        back: () => this.main(),
        hist: () => { custom = false; draw(); },
        cust: () => { custom = true; draw(); },
        start: () => {
          const name = ($("#campName", this.root) as HTMLInputElement).value.trim() || "Campaign";
          if (custom) this.host.newGame({ player: null, custom: { name: cust.name.trim() || "New Realm", ruler: cust.ruler.trim() || "The Sovereign", color: cust.color, flag: { ...flag }, settlement: cust.settlement }, difficulty: diff, campaignName: name, tutorial });
          else this.host.newGame({ player: sel, custom: null, difficulty: diff, campaignName: name, tutorial });
        },
      });
      this.root.querySelectorAll<HTMLElement>("[data-k]").forEach((b) => { b.onclick = () => { sel = b.dataset.k!; draw(); }; });
      this.root.querySelectorAll<HTMLElement>("[data-d]").forEach((b) => { b.onclick = () => { diff = b.dataset.d as Difficulty; draw(); }; });
      const kf = this.root.querySelector("#kFilter") as HTMLInputElement | null;
      if (kf) kf.oninput = () => { filter = kf.value; const pos = kf.selectionStart; draw(); const n = this.root.querySelector("#kFilter") as HTMLInputElement; n.focus(); n.setSelectionRange(pos, pos); };
      const bindIn = (id: string, fn: (v: string) => void) => { const e = this.root.querySelector(id) as HTMLInputElement | null; if (e) e.onchange = () => { fn(e.value); draw(); }; };
      bindIn("#cName", (v) => { cust.name = v; });
      bindIn("#cRuler", (v) => { cust.ruler = v; });
      bindIn("#cColor", (v) => { cust.color = v; });
      bindIn("#cSet", (v) => { cust.settlement = Number(v); });
      bindIn("#fDiv", (v) => { flag.div = v as Division; });
      bindIn("#fT1", (v) => { flag.t1 = v as Tincture; });
      bindIn("#fT2", (v) => { flag.t2 = v as Tincture; });
      bindIn("#fCh", (v) => { flag.charge = v as Charge; });
      bindIn("#fTc", (v) => { flag.tc = v as Tincture; });
    };
    draw();
  }

  // ------------------------------------------------------------ load
  private loadScreen(): void {
    const draw = () => {
      const saves = listSaves();
      this.page("Load Campaign", saves.length ? `<div class="slots">${saves.map((s) => `<div class="slot"><span class="grow"><b>${esc(s.name)}</b>${s.id === AUTOSAVE ? ` <span class="chip">autosave</span>` : ""}<div class="note">${esc(s.kingdom)} · ${esc(s.date)} · saved ${new Date(s.saved).toLocaleString()} · ${fmt(s.bytes / 1024)} KB</div></span><button class="btn primary small" data-load="${s.id}">Load</button><button class="btn small danger" data-del="${s.id}" aria-label="Delete">${icon("trash", 14)}</button></div>`).join("")}</div>` : `<p class="note">No saved campaigns yet.</p>`);
      this.bind({ back: () => this.main() });
      this.root.querySelectorAll<HTMLElement>("[data-load]").forEach((b) => { b.onclick = () => this.host.load(b.dataset.load!); });
      this.root.querySelectorAll<HTMLElement>("[data-del]").forEach((b) => { b.onclick = () => confirmBox("Delete save", "Delete this save permanently?", "Delete", () => { deleteSave(b.dataset.del!); draw(); }, true); });
    };
    draw();
  }

  // ------------------------------------------------------------ settings
  private settings(): void {
    const p = getPrefs();
    this.page("Settings", `
      <label class="chip"><input type="checkbox" id="pReveal" ${p.revealMap ? "checked" : ""}> Reveal the whole map (no fog of war)</label><br><br>
      <label class="chip"><input type="checkbox" id="pTut" ${p.showTutorialHints ? "checked" : ""}> Show tutorial guidance in new campaigns</label>
      <h3>Data</h3><p class="note">Saves, statistics and settings are stored only in this browser.</p>
      <button class="btn danger" data-m="wipe">Delete all saves and statistics</button>`, `<button class="btn primary" data-m="back">Done</button>`);
    const save = () => { p.revealMap = ($("#pReveal", this.root) as HTMLInputElement).checked; p.showTutorialHints = ($("#pTut", this.root) as HTMLInputElement).checked; setPrefs(p); };
    this.bind({
      back: () => { save(); this.main(); },
      wipe: () => confirmBox("Delete everything", "All saves and statistics will be removed. This cannot be undone.", "Delete all", () => { for (const s of listSaves()) deleteSave(s.id); try { localStorage.removeItem("cc.stats"); } catch { /* storage unavailable */ } this.settings(); }, true),
    });
  }

  private stats(): void {
    const s = getStats();
    this.page("Campaign Statistics", `<div class="kv"><span>Campaigns started</span><span>${s.started}</span><span>Realms lost</span><span>${s.lost}</span><span>Days played</span><span>${fmt(s.daysPlayed)}</span><span>Battles won</span><span>${s.battlesWon}</span><span>Battles lost</span><span>${s.battlesLost}</span></div>
      ${s.best.length ? `<h3>Greatest realms</h3>${s.best.slice(0, 10).map((b) => `<div class="note">${esc(b.kingdom)}: ${b.land} settlements</div>`).join("")}` : ""}`);
    this.bind({ back: () => this.main() });
  }

  private about(): void {
    this.page("About", `
      <p><b>Crown &amp; Conquest</b> is a grand strategy and real-time tactics game set in Europe from 1450. You rule a realm: its people, harvests, workshops, treasury and armies.</p>
      <p>Everything is simulated continuously on one map: soldiers are drawn from the population, equipment is forged from real materials, formations train, march, fight in formation and break. Terrain, weather, supply and what your scouts can see decide battles.</p>
      <p>The map, terrain, coats of arms and icons are generated procedurally in the browser. The game runs entirely offline and uses no external services.</p>
      <h3>Fonts</h3><p class="note">Cinzel by Natanael Gama and Alegreya Sans by Juan Pablo del Peral (Huerta Tipográfica), both under the SIL Open Font License.</p>
      <h3>Historical note</h3><p class="note">Realms, rulers and places are inspired by 1450 but simplified; borders and populations are approximations for play.</p>`);
    this.bind({ back: () => this.main() });
  }
}

function difficultyNote(id: string): string {
  const hard = ["navarre", "brittany", "albania", "bosnia", "wallachia", "moldavia", "cyprus", "teutonic", "granada", "byzantium", "scotland"];
  return hard.includes(id) ? `<p class="note warn">A small or threatened realm: a demanding start.</p>` : "";
}
