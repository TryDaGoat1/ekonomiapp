/**
 * Kriskartan: världen grå, vårt land blått, länder som inte kan leverera röda, möjliga leverantörer
 * blågröna (blinkar), våra försörjningslinjer som sjövägar genom sunden. Ren beräkning från motorn.
 */
import type { Crisis } from "@/engine/crises";
import { CHOKEPOINTS, closedPoints, route, suppliers, type Resource } from "@/engine/supply";
import type { WorldState } from "@/engine/types";
import { MAP, type LegendItem } from "./modes";

export const CRISIS_COLORS = {
  world: "#3a4047", player: MAP.player, supplier: "#2fb5a0", talks: "#4f8f85", cut: "#c0392b", refuses: "#5a4a4a",
  line: "#5aa9e6", lineCut: "#e5484d", preview: "#f4f6f8", point: "#dfe6ee",
} as const;

export interface CrisisMapData {
  key: string;
  colors: Record<string, string>;
  legend: LegendItem[];
  lines: GeoJSON.FeatureCollection;
  dots: GeoJSON.FeatureCollection;
  points: GeoJSON.FeatureCollection;
  /** Färg per provins (fredskonferensen) – går före färgen per land. */
  provinces?: Record<string, string>;
  /** Provinser som visas som demilitariserad zon (fredskonferensens utkast). */
  dmz?: string[];
  /** Kameran passas in mot detta område när rummet öppnas: [väst, syd, öst, nord]. */
  bounds?: [number, number, number, number];
}

/** Linjer över datumgränsen: välj den kortare vägen genom att "veckla ut" longituderna. */
function unwrap(pts: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const p of pts) {
    if (!out.length) { out.push(p); continue; }
    let x = p[0];
    const prev = out[out.length - 1][0];
    while (x - prev > 180) x -= 360;
    while (prev - x > 180) x += 360;
    out.push([x, p[1]]);
  }
  return out;
}

export function crisisMapData(w: WorldState, crisis: Crisis, r: Resource, selected: string | null): CrisisMapData {
  const colors: Record<string, string> = {};
  for (const c of Object.values(w.countries)) if (c.alive) colors[c.id] = CRISIS_COLORS.world;
  colors[w.playerId] = CRISIS_COLORS.player;
  const list = suppliers(w, r);
  const dots: GeoJSON.Feature[] = [];
  for (const s of list) {
    colors[s.id] = s.willing === "cut" ? CRISIS_COLORS.cut : s.willing === "willing" ? CRISIS_COLORS.supplier : s.willing === "talks" ? CRISIS_COLORS.talks : CRISIS_COLORS.refuses;
    const at = s.route.points[0];
    if (s.willing !== "cut" && s.willing !== "refuses") dots.push({ type: "Feature", properties: { r: 4 + Math.min(10, s.capacity * 1.2), color: CRISIS_COLORS.supplier }, geometry: { type: "Point", coordinates: at } });
  }
  for (const b of crisis.blockedCountries) colors[b] = CRISIS_COLORS.cut;
  const lines: GeoJSON.Feature[] = [];
  for (const l of w.supply?.[r] ?? []) {
    const s = list.find((x) => x.id === l.from);
    if (!s) continue;
    const cut = s.willing === "cut";
    lines.push({ type: "Feature", properties: { color: cut ? CRISIS_COLORS.lineCut : CRISIS_COLORS.line, width: 1.5 + l.share / 12, dash: cut ? 1 : 0 }, geometry: { type: "LineString", coordinates: unwrap(s.route.points) } });
  }
  // Förhandsvisning av vägen från det land spelaren klickat på.
  const sel = selected ? list.find((x) => x.id === selected && !(w.supply?.[r] ?? []).some((l) => l.from === x.id)) : undefined;
  if (sel) lines.push({ type: "Feature", properties: { color: CRISIS_COLORS.preview, width: 1.5, dash: 1 }, geometry: { type: "LineString", coordinates: unwrap(route(w, sel.id, w.playerId, r).points) } });
  const closed = closedPoints(w);
  const used = new Set((w.supply?.[r] ?? []).flatMap((l) => list.find((x) => x.id === l.from)?.route.via ?? []));
  const points: GeoJSON.Feature[] = Object.entries(CHOKEPOINTS).filter(([k]) => closed.has(k) || used.has(k)).map(([k, v]) => ({
    type: "Feature", properties: { name: v.name, color: closed.has(k) ? CRISIS_COLORS.cut : CRISIS_COLORS.point }, geometry: { type: "Point", coordinates: v.at },
  }));
  const legend: LegendItem[] = [
    { color: CRISIS_COLORS.player, label: "Us" },
    { color: CRISIS_COLORS.supplier, label: "Can supply us" },
    { color: CRISIS_COLORS.talks, label: "Supplies after talks" },
    { color: CRISIS_COLORS.cut, label: "Cut off / crisis" },
    { color: CRISIS_COLORS.line, label: "Our supply routes" },
  ];
  const key = `${crisis.id}|${r}|${w.date}|${selected}|${JSON.stringify(w.supply?.[r])}|${Object.keys(w.deals ?? {}).length}`;
  return { key, colors, legend, lines: { type: "FeatureCollection", features: lines }, dots: { type: "FeatureCollection", features: dots }, points: { type: "FeatureCollection", features: points } };
}
