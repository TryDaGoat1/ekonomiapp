/**
 * Sparsystem. Lagringsgränssnittet är abstrakt så att molnlagring (t.ex. Supabase) kan läggas till
 * utan att resten av spelet ändras. Version 1 använder localStorage.
 */
import { initArmies } from "@/engine/armies";
import { seedHidden } from "@/engine/combat";
import { SCHEMA_VERSION } from "@/engine/scenario";
import { initialProvinceOwners } from "@/engine/provinces";
import { initialMovements } from "@/engine/separatism";
import { STATS } from "@/engine/stats";
import type { WorldState } from "@/engine/types";

export interface SaveMeta { slot: string; name: string; savedAt: string; gameDate: string; countryId: string; countryName: string; auto: boolean }

export interface SaveStorage {
  list(): Promise<SaveMeta[]>;
  load(slot: string): Promise<WorldState | null>;
  save(slot: string, name: string, w: WorldState, auto: boolean): Promise<SaveMeta>;
  remove(slot: string): Promise<void>;
}

const PREFIX = "worldstate:save:";
const INDEX = "worldstate:saves";
export const AUTOSAVE_SLOT = "autosave";

export class LocalSaveStorage implements SaveStorage {
  private index(): SaveMeta[] {
    try { return JSON.parse(localStorage.getItem(INDEX) ?? "[]"); } catch { return []; }
  }
  private writeIndex(list: SaveMeta[]) { localStorage.setItem(INDEX, JSON.stringify(list)); }
  async list() { return this.index().sort((a, b) => b.savedAt.localeCompare(a.savedAt)); }
  async load(slot: string) {
    const raw = localStorage.getItem(PREFIX + slot);
    return raw ? migrate(JSON.parse(raw)) : null;
  }
  async save(slot: string, name: string, w: WorldState, auto: boolean) {
    const meta: SaveMeta = { slot, name, savedAt: new Date().toISOString(), gameDate: w.date, countryId: w.playerId, countryName: w.countries[w.playerId]?.name ?? w.playerId, auto };
    localStorage.setItem(PREFIX + slot, serialize(w));
    this.writeIndex([...this.index().filter((m) => m.slot !== slot), meta]);
    return meta;
  }
  async remove(slot: string) {
    localStorage.removeItem(PREFIX + slot);
    this.writeIndex(this.index().filter((m) => m.slot !== slot));
  }
}

/** Avrundar flyttal för att hålla sparfilerna små. */
export function serialize(w: WorldState): string {
  return JSON.stringify(w, (_k, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
}

/** Uppgraderar äldre sparfiler till aktuellt schema. Nya egenskaper får standardvärden. */
export function migrate(w: WorldState): WorldState {
  if (!w || typeof w !== "object" || !w.countries) throw new Error("Invalid save file");
  for (const c of Object.values(w.countries))
    for (const s of STATS) if (typeof c.stats[s.id] !== "number") c.stats[s.id] = s.default;
  // Schema 2: provinser, ockupation, självständighetsrörelser och beslutssituationer.
  if (!w.provinceOwner) w.provinceOwner = initialProvinceOwners(w);
  w.occupied ??= {};
  w.movements ??= initialMovements();
  w.dilemmas ??= [];
  w.votes ??= [];
  // Schema 3: arméer, underrättelser, nya självständighetsrörelser.
  if (!Array.isArray(w.armies)) initArmies(w);
  // Dolda stridsvärden (0.5).
  for (const a of w.armies) seedHidden(w, a);
  w.garrisons ??= {};
  w.aidAsked ??= {};
  w.usage ??= {};
  w.intel ??= {};
  w.customMovements ??= [];
  w.debtBase ??= Object.fromEntries(Object.values(w.countries).map((c) => [c.id, c.stats.debt]));
  w.schemaVersion = SCHEMA_VERSION;
  return w;
}

export const storage: SaveStorage = new LocalSaveStorage();
