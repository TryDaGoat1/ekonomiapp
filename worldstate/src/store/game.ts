/** Global spelstatus (Zustand). Världen muteras av motorn; `rev` räknas upp för att trigga omritning. */
"use client";
import { create } from "zustand";
import { runDecision } from "@/ai/service";
import { newId, createWorld } from "@/engine/scenario";
import { advanceDay } from "@/engine/simulation";
import type { ChatMessage, NewsItem, WorldState } from "@/engine/types";
import { AUTOSAVE_SLOT, storage } from "@/storage/saves";
import type { MapMode } from "@/map/modes";
import { applyAll } from "@/engine/actions";
import { diffReadout, readout, type Readout } from "@/engine/readout";
import { newsChoices } from "./reactions";
import { placeName } from "@/engine/armies";

export type Screen = "menu" | "select" | "game";
export type Speed = 0.5 | 1 | 2 | 5 | 10;
export type AdvisorTab = "chat" | "talks" | "alliances" | "war" | "agenda";
export type Sheet = null | "country" | "advisor" | "news" | "menu";

interface GameStore {
  screen: Screen;
  world: WorldState | null;
  rev: number;
  paused: boolean;
  speed: Speed;
  /** Kartans projektion (inställning, sparas i webbläsaren). */
  projection: "globe" | "flat";
  selected: string | null;
  focus: string | null;
  mapMode: MapMode;
  perspective: "them" | "us";
  panels: { left: boolean; right: boolean; bottom: boolean };
  sheet: Sheet;
  newsDetail: string | null;
  highlight: string[];
  busy: boolean;
  unread: number;
  menuOpen: boolean;
  lastAutosave: string | null;
  fly: { id: string; n: number } | null;
  /** Stora världsnyheter som visas som extra ruta (kö). */
  breaking: NewsItem[];
  /** Stor världsnyhet som visas som en ruta utan att pausa. */
  headline: NewsItem | null;
  /** Id för beslutssituation som visas som dialog. */
  dilemmaId: string | null;
  /** Aktiv flik i rådgivarpanelen. */
  advisorTab: AdvisorTab;
  setAdvisorTab(t: AdvisorTab): void;
  /** Öppen armé (fönster) och armé som väntar på ett mål på kartan. */
  armyId: string | null;
  moveArmy: string | null;
  showArmy(id: string | null): void;
  startMove(id: string | null): void;
  pickProvince(pid: string): void;
  flyTo(id: string): void;
  dismissBreaking(): void;
  showDilemma(id: string | null): void;

  setScreen(s: Screen): void;
  newGame(countryId: string): void;
  loadGame(slot: string): Promise<boolean>;
  saveGame(name: string, auto?: boolean): Promise<void>;
  exitToMenu(): Promise<void>;
  tick(): void;
  setPaused(p: boolean): void;
  setSpeed(s: Speed): void;
  select(id: string | null): void;
  setFocus(id: string | null): void;
  setMapMode(m: MapMode): void;
  setPerspective(p: "them" | "us"): void;
  togglePanel(p: "left" | "right" | "bottom"): void;
  setSheet(s: Sheet): void;
  openNews(id: string | null): void;
  send(text: string): Promise<void>;
  setMenuOpen(o: boolean): void;
  bump(): void;
  /** Ny kris som väntar på spelarens val. */
  crisisPrompt: string | null;
  /** Statskassans fönster och flik. */
  treasury: "overview" | "budget" | "debt" | null;
  /** Senaste synliga förändringen av nyckeltalen (visas en stund under toppraden). */
  changes: { id: number; label: string; items: import("@/engine/readout").Change[] } | null;
  /** Logg över förändringar från spelarens beslut i denna session (nyast först). */
  changeLog: { id: number; date: string; label: string; items: import("@/engine/readout").Change[] }[];
  /** Handelsfönstret: vald vara (eller null för översikten); null = stängt. */
  tradeView: { good: import("@/engine/trade").TradeGood | null; tab: "market" | "contracts" } | null;
  /** Fredskonferensen är öppen på kartan, och vilket verktyg som används vid klick. */
  peaceOpen: boolean;
  peaceTool: "border" | "dmz";
  /** Välj provins för en allierad operation. */
  coalitionPick: { ally: string; kind: "attack" | "defend"; back?: Sheet } | null;
  /** Kort notis (resultat av en åtgärd). */
  notice: string | null;
  /** Inrikesfönstret (valrörelse, protester, historik). */
  home: "overview" | "military" | "history" | "campaign" | "protests" | null;
  /** Öppet krisrum (kriskartan) för en kris och resurs. */
  crisisRoom: { id: string; resource: import("@/engine/supply").Resource } | null;
  /** Öppen förhandling. */
  talk: { crisis: string; partner: string; resource: import("@/engine/supply").Resource } | null;
  /** Kör motoråtgärder direkt (krisrummet) och rita om. */
  perform(actions: unknown[]): { effects: string[]; errors: string[] };
}

const MAX_TICK_REPORT_MSGS = 3;
let changeSeq = 0;

/** Jämför nyckeltalen med läget före en åtgärd och visa/logga skillnaden. */
function record(before: Readout, label: string) {
  const w = useGame.getState().world;
  if (!w) return;
  const items = diffReadout(before, readout(w));
  if (!items.length) return;
  const id = ++changeSeq;
  const short = label.split(/[.:;](?=\s|$)/)[0].slice(0, 80);
  useGame.setState((s) => ({ changes: { id, label: short, items }, changeLog: [{ id, date: w.date, label: short, items }, ...s.changeLog].slice(0, 40) }));
}

export const useGame = create<GameStore>((set, get) => ({
  screen: "menu", world: null, rev: 0, paused: true, speed: 1, projection: "globe", selected: null, focus: null,
  mapMode: "political", perspective: "them", panels: { left: true, right: true, bottom: true },
  sheet: null, newsDetail: null, highlight: [], busy: false, unread: 0, menuOpen: false, lastAutosave: null, fly: null,
  breaking: [], headline: null, dilemmaId: null, advisorTab: "chat",
  setAdvisorTab: (advisorTab) => set({ advisorTab }),
  armyId: null, moveArmy: null,
  showArmy: (armyId) => set({ armyId, moveArmy: null }),
  startMove: (moveArmy) => set({ moveArmy, armyId: null, sheet: null }),
  pickProvince(pid) {
    const id = get().moveArmy;
    if (!id) return;
    set({ moveArmy: null, armyId: id });
    const a = get().world?.armies.find((x) => x.id === id);
    void get().send(`/act ${JSON.stringify({ label: `Move ${a?.name ?? "army"} to ${placeName(pid)}`, action: { type: "army_move", army: id, to: pid } })}`);
  },
  flyTo: (id) => set({ fly: { id, n: (get().fly?.n ?? 0) + 1 }, selected: id }),
  dismissBreaking: () => set({ breaking: get().breaking.slice(1), highlight: [] }),
  showDilemma: (dilemmaId) => set({ dilemmaId }),

  setScreen: (screen) => set({ screen }),
  newGame(countryId) {
    const w = createWorld(countryId);
    try { w.settings.autoPauseImportance = JSON.parse(localStorage.getItem("worldstate:settings") ?? "{}").autoPause ?? 3; } catch { /* standard */ }
    const c = w.countries[countryId];
    w.chat.push({ id: newId(w, "m"), date: w.date, role: "advisor", text:
      `Welcome to the cabinet room. ${c.name} enters ${w.date.slice(0, 4)} with GDP of about $${Math.round(c.stats.gdp)} bn, ` +
      `stability ${Math.round(c.stats.stability)}/100 and approval ${Math.round(c.stats.approval)}. Time is paused. Ask for a briefing or give your first order.`,
      meta: { speaker: "Chief of Staff", choices: [{ label: "Situation briefing", command: "What is our situation?" }] } });
    set({ crisisPrompt: null, crisisRoom: null, talk: null, treasury: null, changes: null, changeLog: [], tradeView: null, peaceOpen: false, coalitionPick: null, notice: null, home: null, breaking: [], headline: null, dilemmaId: null, armyId: null, moveArmy: null, advisorTab: "chat", world: w, screen: "game", selected: countryId, focus: countryId, paused: true, rev: get().rev + 1, unread: 1, mapMode: "political", fly: { id: countryId, n: 1 } });
    void get().saveGame("Autosave", true);
  },
  async loadGame(slot) {
    const w = await storage.load(slot).catch(() => null);
    if (!w) return false;
    set({ crisisPrompt: null, crisisRoom: null, talk: null, treasury: null, changes: null, changeLog: [], tradeView: null, peaceOpen: false, coalitionPick: null, notice: null, home: null, breaking: [], headline: null, dilemmaId: null, armyId: null, moveArmy: null, advisorTab: "chat", world: w, screen: "game", selected: w.playerId, focus: w.playerId, paused: true, rev: get().rev + 1, menuOpen: false, fly: { id: w.playerId, n: 1 } });
    return true;
  },
  async saveGame(name, auto = false) {
    const w = get().world;
    if (!w) return;
    const slot = auto ? AUTOSAVE_SLOT : `manual_${Date.now().toString(36)}`;
    try {
      await storage.save(slot, name, w, auto);
      if (auto) set({ lastAutosave: w.date });
    } catch (e) {
      console.warn("Save failed", e);
    }
  },
  async exitToMenu() {
    await get().saveGame("Autosave", true);
    set({ screen: "menu", paused: true, menuOpen: false, sheet: null });
  },
  tick() {
    const { world: w, paused } = get();
    if (!w || paused) return;
    const report = advanceDay(w);
    const notes: ChatMessage[] = [];
    for (const n of report.negotiations) {
      if (n.negotiation.proposer !== w.playerId && !n.negotiation.parties.includes(w.playerId)) continue;
      notes.push({ id: newId(w, "m"), date: w.date, role: "advisor", text: `${n.negotiation.title}: ${n.message}`,
        meta: { speaker: "Foreign Ministry", choices: n.needsPlayer ? [
          { label: "Accept terms", command: `/accept-counter ${n.negotiation.id}` },
          { label: "Reject", command: `/reject-counter ${n.negotiation.id}` }] : undefined } });
    }
    const relevant = report.news.filter((n) => n.importance >= 3 || (n.countries.includes(w.playerId) && n.importance >= 2)).slice(0, MAX_TICK_REPORT_MSGS);
    for (const n of relevant) notes.push(newsMessage(w, n));
    for (const d of report.dilemmas) notes.push({ id: newId(w, "m"), date: w.date, role: "advisor", text: `Decision required: ${d.title}. ${d.text}`,
      meta: { speaker: "Cabinet Office", choices: d.options.map((o, i) => ({ label: o.label, command: `/choose ${d.id} ${i}` })) } });
    // Andras omröstningar syns bara i Alliansfliken (märke på fliken) – röstningen är frivillig.
    // Gäller omröstningen oss själva (uteslutning) säger rådgivaren till.
    for (const v of w.votes ?? []) {
      if (v.status !== "open" || v.opened !== w.date || v.target !== w.playerId || v.proposer === w.playerId) continue;
      notes.push({ id: newId(w, "m"), date: w.date, role: "advisor", text: `${v.title}. Proposed by ${w.countries[v.proposer]?.name}. We may not vote on our own case – the result comes ${v.closes}. Improving relations with the members before then can save our seat.`, meta: { speaker: "Alliance Envoy" } });
    }
    if (notes.length) w.chat.push(...notes);
    const pause = report.shouldPause;
    const showBreaking = report.breaking.slice(0, 3);
    set({ rev: get().rev + 1, paused: pause ? true : get().paused, unread: get().unread + notes.length,
      breaking: [...get().breaking, ...showBreaking].slice(0, 5),
      headline: report.headline ?? get().headline,
      crisisPrompt: report.crisis?.id ?? get().crisisPrompt,
      treasury: report.debtCrisis ? "debt" : get().treasury,
      home: report.domestic === "campaign" ? "campaign" : report.domestic === "protest" ? "protests" : get().home,
      dilemmaId: report.dilemmas[0]?.id ?? get().dilemmaId });
    if (w.date.endsWith("-01") || pause) void get().saveGame("Autosave", true);
  },
  setPaused: (paused) => { set({ paused }); if (paused) void get().saveGame("Autosave", true); },
  setSpeed: (speed) => set({ speed }),
  select: (selected) => set({ selected }),
  setFocus: (focus) => set({ focus }),
  setMapMode: (mapMode) => set({ mapMode }),
  setPerspective: (perspective) => set({ perspective }),
  togglePanel: (p) => set({ panels: { ...get().panels, [p]: !get().panels[p] } }),
  setSheet: (sheet) => set({ sheet, unread: sheet === "advisor" ? 0 : get().unread }),
  openNews: (id) => {
    const n = id ? get().world?.news.find((x) => x.id === id) : null;
    set({ newsDetail: id, highlight: n ? n.countries : [] });
  },
  async send(text) {
    const w = get().world;
    if (!w || !text.trim() || get().busy) return;
    set({ busy: true });
    const before = readout(w);
    try {
      const r = await runDecision(w, text);
      record(before, text.replace(/^\/confirm\s*/, ""));
      if (r.open === "alliances") set({ advisorTab: r.open });
      else if (r.open === "treasury" || r.open === "budget") set({ treasury: r.open === "budget" ? "budget" : "overview", paused: true });
      else if (r.open === "peace") set({ peaceOpen: true, paused: true });
      else if (r.open === "trade") set({ tradeView: { good: (r.good as import("@/engine/trade").TradeGood | undefined) ?? null, tab: "market" }, paused: true });
      else if (r.open === "recruit") set({ home: "military", paused: true });
    } finally {
      set({ busy: false, rev: get().rev + 1 });
    }
  },
  setMenuOpen: (menuOpen) => set({ menuOpen, paused: menuOpen ? true : get().paused }),
  bump: () => set({ rev: get().rev + 1 }),
  crisisPrompt: null, crisisRoom: null, talk: null, treasury: null, changes: null, changeLog: [], tradeView: null, peaceOpen: false, peaceTool: "border", coalitionPick: null, notice: null, home: null,
  perform(actions) {
    const w = get().world;
    if (!w) return { effects: [], errors: ["No game"] };
    const before = readout(w);
    const r = applyAll(w, actions);
    record(before, r.effects[0] ?? "");
    set({ rev: get().rev + 1 });
    return r;
  },
}));

function newsMessage(w: WorldState, n: NewsItem): ChatMessage {
  return { id: newId(w, "m"), date: w.date, role: "system", text: n.headline, meta: { speaker: "Situation Room", newsId: n.id, choices: newsChoices(w, n) } };
}
