/**
 * Fredskonferensens karta: världen grå, vår sida blå, deras sida röd. Provinser som byter ägare enligt
 * utkastet färgas efter mottagaren (till oss grönt, till dem orange), förhandlingsbara provinser är ljusare
 * och demilitariserade zoner randas gult. Ren beräkning från motorn.
 */
import { PROVINCE } from "@/engine/provinces";
import { negotiable, type Conference } from "@/engine/peace";
import { sideOf, sides } from "@/engine/war";
import type { WorldState } from "@/engine/types";
import type { CrisisMapData } from "./crisisMap";
import { MAP, type LegendItem } from "./modes";

export const PEACE_COLORS = {
  world: "#3a4047", us: MAP.player, ally: "#3b5f8a", them: "#7a3a36", toUs: "#3fae7a", toThem: "#d9822b", open: "#566270", openThem: "#c27a72",
} as const;

export function peaceMapData(w: WorldState, c: Conference): CrisisMapData | null {
  const war = w.wars.find((x) => x.id === c.war);
  if (!war) return null;
  const s = sideOf(war, w.playerId) as 0 | 1;
  const ours = new Set(sides(war)[s]), theirs = new Set(sides(war)[1 - s]);
  const colors: Record<string, string> = {};
  for (const x of Object.values(w.countries)) if (x.alive) colors[x.id] = ours.has(x.id) ? (x.id === w.playerId ? PEACE_COLORS.us : PEACE_COLORS.ally) : theirs.has(x.id) ? PEACE_COLORS.them : PEACE_COLORS.world;
  const provinces: Record<string, string> = {};
  const open = negotiable(w, war, c.enemy);
  const pts = open.map((pid) => PROVINCE[pid]).filter(Boolean);
  const bounds: CrisisMapData["bounds"] = pts.length ? [Math.min(...pts.map((q) => q.x)) - 2, Math.min(...pts.map((q) => q.y)) - 2, Math.max(...pts.map((q) => q.x)) + 2, Math.max(...pts.map((q) => q.y)) + 2] : undefined;
  for (const pid of open) {
    const o = w.provinceOwner[pid] ?? "";
    provinces[pid] = theirs.has(o) ? PEACE_COLORS.openThem : PEACE_COLORS.open;
  }
  for (const [pid, to] of Object.entries(c.draft.transfers)) provinces[pid] = ours.has(to) ? PEACE_COLORS.toUs : PEACE_COLORS.toThem;
  const legend: LegendItem[] = [
    { color: PEACE_COLORS.us, label: "Our side" },
    { color: PEACE_COLORS.them, label: "Their side" },
    { color: PEACE_COLORS.toUs, label: "Goes to our side" },
    { color: PEACE_COLORS.toThem, label: "Goes to their side" },
    { color: PEACE_COLORS.openThem, label: "Can be negotiated" },
  ];
  const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  const key = `${c.id}|${JSON.stringify(c.draft)}|${w.date}`;
  return { key, colors, legend, lines: empty, dots: empty, points: empty, provinces, dmz: c.draft.dmz, bounds };
}
