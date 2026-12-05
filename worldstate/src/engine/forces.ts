/**
 * Militära förutsättningar per land: hur stora arméer landet kan sätta upp och hur väl det kan utrusta dem.
 * Folkrika, fattigare länder (Nigeria, Pakistan, Ryssland) kan sätta upp mycket stora men sämre utrustade
 * arméer; rika högteknologiska länder (Sverige, Israel) små men välutrustade. Utrustning över den egna
 * nivån kräver importerad utrustning ur vapenlagret (köps via handel).
 */
import { gdpPerCapita } from "./stats";
import type { CountryId, WorldState } from "./types";

export type EquipLevel = 0 | 1 | 2 | 3;
export const EQUIP: { label: string; text: string; perK: number; aid: number; training: number }[] = [
  { label: "Rifles and trucks", text: "Small arms, no armor, little artillery", perK: 0.003, aid: -22, training: -8 },
  { label: "Basic", text: "Older armor and artillery, few radios", perK: 0.012, aid: -10, training: -3 },
  { label: "Standard", text: "Modern rifles, armor, artillery and communications", perK: 0.035, aid: 0, training: 0 },
  { label: "Modern", text: "Precision weapons, night vision, drones, air defense", perK: 0.09, aid: 10, training: 3 },
];

/** Vapenindustri: exportkapacitet i miljarder dollar per år (gör också egen utrustning billigare). */
export const ARMS: Record<CountryId, number> = {
  USA: 40, RUS: 15, FRA: 10, CHN: 8, DEU: 6, GBR: 5, ISR: 4, KOR: 4, ITA: 3, ESP: 2, TUR: 2, SWE: 2, NLD: 1.5,
  UKR: 1, IND: 1, CHE: 1, NOR: 0.8, BRA: 0.8, POL: 0.8, IRN: 0.8, CZE: 0.6, JPN: 0.6, AUS: 0.6, ZAF: 0.5, PRK: 0.4,
};

export interface Doctrine {
  /** Hur stora arméer landet kan sätta upp i förhållande till befolkningen (0,5–2,5). */
  mass: number;
  /** Bästa utrustning landet kan tillverka själv. */
  maxEquip: EquipLevel;
  /** Lön och underhåll per tusen soldater, miljarder dollar. */
  wage: number;
  /** Egen vapenindustri gör utrustningen billigare. */
  equipCost: number;
  summary: string;
}

export function doctrine(w: WorldState, id: CountryId): Doctrine {
  const s = w.countries[id]?.stats;
  if (!s) return { mass: 1, maxEquip: 1, wage: 0.01, equipCost: 1, summary: "" };
  const pc = gdpPerCapita(s);
  const mass = Math.max(0.5, Math.min(2.5, (pc < 5000 ? 1.6 : pc < 20000 ? 1.25 : 0.85) * (s.population >= 100 ? 1.3 : s.population >= 30 ? 1.1 : 1)));
  const score = (s.tech ?? 45) + Math.min(25, pc / 2500);
  const maxEquip: EquipLevel = score >= 88 ? 3 : score >= 58 ? 2 : score >= 32 ? 1 : 0;
  const equipCost = (ARMS[id] ?? 0) >= 2 ? 0.8 : (ARMS[id] ?? 0) > 0 ? 0.9 : 1;
  const summary = mass >= 1.5 && maxEquip <= 2 ? "Huge reserves of manpower, but limited equipment"
    : mass < 1 && maxEquip === 3 ? "Small, well-equipped forces – every soldier is expensive"
    : maxEquip === 3 ? "Large and modern forces" : maxEquip <= 1 ? "Poorly equipped forces" : "Balanced forces";
  return { mass, maxEquip, wage: pc * 0.5e-6, equipCost, summary };
}

export const arsenalOf = (w: WorldState, id: CountryId) => w.arsenal?.[id] ?? 0;
export function addArsenal(w: WorldState, id: CountryId, kits: number) {
  const a = (w.arsenal ??= {});
  a[id] = Math.max(0, Math.round(((a[id] ?? 0) + kits) * 10) / 10);
}
