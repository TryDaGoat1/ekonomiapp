/** Formatering av tal och belopp för gränssnittet. */
import { STAT_BY_ID } from "@/engine/stats";

export function fmtUsdBn(v: number): string {
  if (v >= 1000) return `$${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} tn`;
  if (v >= 1) return `$${v.toFixed(v >= 100 ? 0 : 1)} bn`;
  return `$${Math.round(v * 1000)} m`;
}
export function fmtPop(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)} bn`;
  if (m >= 1) return `${m.toFixed(m >= 100 ? 0 : 1)} m`;
  return `${Math.round(m * 1000)}k`;
}
export function fmtStat(id: string, v: number): string {
  const d = STAT_BY_ID[id];
  if (!d) return String(v);
  switch (d.format) {
    case "usd_bn": return fmtUsdBn(v);
    case "millions": return fmtPop(v);
    case "pct": return `${v.toFixed(1)}%`;
    case "usd": return `$${Math.round(v).toLocaleString("en-US")}`;
    default: return String(Math.round(v));
  }
}
export const govLabel = (g: string) => g.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
