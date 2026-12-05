/**
 * Rådgivarens samtalsminne: vad spelaren nyligen skrivit om, vilka länder och i vilken ton.
 * Används för att lösa upp "dem/them", följdfrågor ("och Finland också") och för att upptäcka
 * order som inte stämmer med samtalet (troligt felskrivning).
 */
import type { WorldState } from "@/engine/types";
import { findCountries } from "./entities";
import { normalize } from "./normalize";

export type Tone = "hostile" | "friendly" | "neutral";
export interface MemoryItem { date: string; text: string; targets: string[]; tone: Tone }

const HOSTILE = /\b(war|attack|invade|invasion|offensive|sanction|embargo|condemn|bomb|strike|spy|spies|sabotage|cyber|propaganda|mobilize|army|armies|front|enemy|enemies|destroy|punish|threat|annex|occupy|counteroffensive|retake|defeat)\b/;
const FRIENDLY = /\b(improve|alliance|ally|trade|aid|visit|friend|cooperat\w*|partner\w*|union|peace|ceasefire|support|help|better|closer)\b/;

export function toneOf(text: string): Tone {
  const low = normalize(text);
  const h = HOSTILE.test(low), f = FRIENDLY.test(low);
  return h && !/\b(peace|ceasefire)\b/.test(low) ? "hostile" : f ? "friendly" : "neutral";
}

/** De senaste spelarmeddelandena (äldst först), med mål och ton. */
export function buildMemory(w: WorldState, max = 12): MemoryItem[] {
  const out: MemoryItem[] = [];
  for (let i = w.chat.length - 1; i >= 0 && out.length < max; i--) {
    const m = w.chat[i];
    if (m.role !== "player") continue;
    const text = m.text.replace(/^\/confirm\s+/, "");
    if (text.startsWith("/")) continue;
    out.unshift({ date: m.date, text, targets: findCountries(w, text).filter((x) => x !== w.playerId), tone: toneOf(text) });
  }
  return out;
}

/** Hur ofta ett land nyligen nämnts i fientlig respektive vänlig ton (de senaste n meddelandena). */
export function mentions(mem: MemoryItem[], id: string, n = 8): { hostile: number; friendly: number; lastTone: Tone | null } {
  const recent = mem.slice(-n).filter((m) => m.targets.includes(id));
  return { hostile: recent.filter((m) => m.tone === "hostile").length, friendly: recent.filter((m) => m.tone === "friendly").length, lastTone: recent.at(-1)?.tone ?? null };
}

/** Senaste meddelandet som nämnde något land. */
export const lastWithTargets = (mem: MemoryItem[]) => [...mem].reverse().find((m) => m.targets.length);
