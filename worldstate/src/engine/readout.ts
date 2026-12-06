/**
 * Spelarens nyckeltal som siffror, och skillnaden före/efter en åtgärd. Används för de små
 * "+/−"-markeringarna i toppraden och för översikten i husknappen. Ren läsning, ändrar inget.
 */
import { arsenalOf, upkeepView } from "./forces";
import { contractsOf, yearlyEffects } from "./trade";
import { fiscalRoom } from "./treasury";
import type { WorldState } from "./types";

export interface Readout {
  gdp: number; growth: number; inflation: number; approval: number; stability: number;
  debt: number; room: number; balance: number; exports: number;
  soldiers: number; equip: number; arsenal: number; upkeep: number;
}

export type ReadoutKey = keyof Readout;
export interface ReadoutDef { key: ReadoutKey; label: string; /** +1 = högre är bättre, −1 = lägre är bättre, 0 = neutralt. */ good: 1 | -1 | 0; fmt: (v: number) => string; /** Minsta ändring som visas. */ min: number }

const bn = (v: number) => `$${Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)} tn` : `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)} bn`}`;
const pct = (v: number) => `${v.toFixed(1)}%`;
const int = (v: number) => String(Math.round(v));

export const READOUT: ReadoutDef[] = [
  { key: "gdp", label: "GDP", good: 1, fmt: bn, min: 0.05 },
  { key: "growth", label: "Growth", good: 1, fmt: pct, min: 0.05 },
  { key: "approval", label: "Approval", good: 1, fmt: int, min: 0.2 },
  { key: "stability", label: "Stability", good: 1, fmt: int, min: 0.2 },
  { key: "inflation", label: "Inflation", good: -1, fmt: pct, min: 0.05 },
  { key: "debt", label: "Debt", good: -1, fmt: (v) => `${v.toFixed(1)}% of GDP`, min: 0.02 },
  { key: "room", label: "Fiscal room", good: 1, fmt: (v) => `${Math.round(v)}/100`, min: 1 },
  { key: "balance", label: "Budget balance", good: 1, fmt: pct, min: 0.05 },
  { key: "exports", label: "Export income", good: 1, fmt: (v) => `${bn(v)}/yr`, min: 0.05 },
  { key: "soldiers", label: "Soldiers", good: 0, fmt: (v) => `${Math.round(v)}k`, min: 0.5 },
  { key: "equip", label: "Equipped", good: 1, fmt: (v) => `${Math.round(v)}%`, min: 1 },
  { key: "arsenal", label: "Arsenal", good: 1, fmt: (v) => `${Math.round(v)} units`, min: 0.5 },
  { key: "upkeep", label: "Army upkeep", good: -1, fmt: (v) => `${bn(v)}/yr`, min: 0.05 },
];

/** Exportintäkter till statskassan per år från spelarens avtal. */
export function exportIncome(w: WorldState): number {
  return contractsOf(w).reduce((s, c) => s + yearlyEffects(w, c, c.buyer, c.seller).treasury, 0);
}

export function readout(w: WorldState): Readout {
  const s = w.countries[w.playerId].stats;
  const u = upkeepView(w);
  return {
    gdp: s.gdp, growth: s.gdpGrowth, inflation: s.inflation, approval: s.approval, stability: s.stability,
    debt: s.debt, room: fiscalRoom(w, w.playerId).score, balance: s.budgetBalance, exports: exportIncome(w),
    soldiers: u.soldiers, equip: u.avgEquip, arsenal: arsenalOf(w, w.playerId), upkeep: u.total,
  };
}

export interface Change { key: ReadoutKey; label: string; from: string; to: string; delta: string; tone: "good" | "bad" | "neutral" }

/** Skillnader som är stora nog att visa, i READOUT-ordning. */
export function diffReadout(a: Readout, b: Readout): Change[] {
  const out: Change[] = [];
  for (const d of READOUT) {
    const dv = b[d.key] - a[d.key];
    if (Math.abs(dv) < d.min) continue;
    const sign = dv > 0 ? "+" : "−";
    const mag = Math.abs(dv);
    const delta = d.key === "gdp" || d.key === "exports" || d.key === "upkeep" ? `${sign}${bn(mag).replace("/yr", "")}`
      : d.key === "soldiers" ? `${sign}${Math.round(mag)}k`
      : d.key === "arsenal" ? `${sign}${Math.round(mag * 10) / 10}`
      : d.key === "approval" || d.key === "stability" || d.key === "room" || d.key === "equip" ? `${sign}${Math.round(mag * 10) / 10}`
      : `${sign}${mag.toFixed(mag < 0.1 ? 2 : 1)}`;
    out.push({ key: d.key, label: d.label, from: d.fmt(a[d.key]), to: d.fmt(b[d.key]), delta, tone: d.good === 0 ? "neutral" : dv * d.good > 0 ? "good" : "bad" });
  }
  return out;
}
