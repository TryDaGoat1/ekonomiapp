// Save slots in localStorage. The world is regenerated from the seed, so a save holds only GameState.

import { START_TECHS } from "../data/tech";
import { CURRENT_VERSION } from "../sim/create";
import type { GameState } from "../sim/types";
import { fmtDate } from "../core/calendar";

const PREFIX = "cc.save.";
const INDEX = "cc.index";
export const AUTOSAVE = "autosave";

export interface SlotInfo { id: string; name: string; kingdom: string; date: string; saved: number; minute: number; bytes: number }

function readIndex(): SlotInfo[] {
  try { return JSON.parse(localStorage.getItem(INDEX) ?? "[]") as SlotInfo[]; } catch { return []; }
}
function writeIndex(ix: SlotInfo[]): void { try { localStorage.setItem(INDEX, JSON.stringify(ix)); } catch { /* storage unavailable */ } }

/** False where the browser blocks storage (private mode, sandboxed frames). The game still runs, without saves. */
export function storageAvailable(): boolean {
  try { localStorage.setItem("cc.probe", "1"); localStorage.removeItem("cc.probe"); return true; } catch { return false; }
}

export function listSaves(): SlotInfo[] {
  return readIndex().sort((a, b) => b.saved - a.saved);
}

export function latestSave(): SlotInfo | null { return listSaves()[0] ?? null; }

/** Returns an error message, or null on success. */
export function saveGame(st: GameState, slot: string, name?: string): string | null {
  const data = JSON.stringify(st);
  try {
    localStorage.setItem(PREFIX + slot, data);
  } catch {
    return storageAvailable() ? "The browser's storage is full. Delete an old save and try again." : "This browser does not allow saving here. The game continues without saves.";
  }
  const ix = readIndex().filter((s) => s.id !== slot);
  const k = st.kingdoms[st.player];
  ix.push({ id: slot, name: name ?? (slot === AUTOSAVE ? "Autosave" : st.campaignName), kingdom: k?.name ?? "", date: fmtDate(st.minute), saved: Date.now(), minute: st.minute, bytes: data.length });
  writeIndex(ix);
  return null;
}

export function loadGame(slot: string): GameState | string {
  let raw: string | null = null;
  try { raw = localStorage.getItem(PREFIX + slot); } catch { /* storage unavailable */ }
  if (!raw) return "This save no longer exists.";
  try {
    const st = JSON.parse(raw) as GameState;
    if (typeof st.version !== "number" || st.version > CURRENT_VERSION) return "This save was made by a newer version of the game.";
    return migrate(st);
  } catch {
    return "The save file is damaged and cannot be read.";
  }
}

export function deleteSave(slot: string): void {
  try { localStorage.removeItem(PREFIX + slot); } catch { /* storage unavailable */ }
  writeIndex(readIndex().filter((s) => s.id !== slot));
}

export function newSlotId(): string { return "s" + Date.now().toString(36); }

/** Future save format changes are upgraded here, one version at a time. */
function migrate(st: GameState): GameState {
  st.shipOrders ??= [];
  st.settings ??= { pauseOnBattle: true, autosaveDays: 30, notify: { war: true, military: true, economy: true, production: true, diplomacy: true, population: true, construction: true, event: true } };
  st.tutorial ??= { step: 0, done: true };
  // research tree (v0.2): basics became technologies, and subjects can be queued
  for (const k of Object.values(st.kingdoms)) {
    for (const t of START_TECHS) if (!k.tech.includes(t)) k.tech.push(t);
    k.researchQueue ??= [];
  }
  return st;
}

// ---- preferences and campaign statistics (independent of saves) ----
export interface Prefs { uiScale: number; edgePan: boolean; revealMap: boolean; reduceMotion: boolean; showTutorialHints: boolean }
const PREFS = "cc.prefs";
export function getPrefs(): Prefs {
  const d: Prefs = { uiScale: 1, edgePan: false, revealMap: false, reduceMotion: false, showTutorialHints: true };
  try { return { ...d, ...(JSON.parse(localStorage.getItem(PREFS) ?? "{}") as Partial<Prefs>) }; } catch { return d; }
}
export function setPrefs(p: Prefs): void { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* storage unavailable */ } }

export interface CampaignStats { started: number; won: number; lost: number; battlesWon: number; battlesLost: number; daysPlayed: number; best: { kingdom: string; land: number }[] }
const STATS = "cc.stats";
export function getStats(): CampaignStats {
  const d: CampaignStats = { started: 0, won: 0, lost: 0, battlesWon: 0, battlesLost: 0, daysPlayed: 0, best: [] };
  try { return { ...d, ...(JSON.parse(localStorage.getItem(STATS) ?? "{}") as Partial<CampaignStats>) }; } catch { return d; }
}
export function updateStats(f: (s: CampaignStats) => void): void {
  const s = getStats();
  f(s);
  try { localStorage.setItem(STATS, JSON.stringify(s)); } catch { /* storage unavailable */ }
}
