/** Kartlägen: varje läge färgar länder utifrån världens tillstånd och har en egen legend. */
import { getRelation, isAtWar, relationLevel, treatiesOf } from "@/engine/relations";
import { gdpPerCapita, militaryStrength } from "@/engine/stats";
import type { WorldState } from "@/engine/types";

export type MapMode = "political" | "diplomatic" | "alliances" | "economy" | "stability" | "military" | "conflicts";
export const MAP_MODES: { id: MapMode; label: string; ready: boolean }[] = [
  { id: "political", label: "Political", ready: true },
  { id: "diplomatic", label: "Diplomatic", ready: true },
  { id: "alliances", label: "Alliances", ready: true },
  { id: "economy", label: "Economy", ready: true },
  { id: "stability", label: "Stability", ready: true },
  { id: "military", label: "Military", ready: true },
  { id: "conflicts", label: "Conflicts", ready: true },
];

/** Kartans färger (MapLibre kräver konkreta färgvärden; de speglar tokens i globals.css). */
export const MAP = {
  space: "#05080c", ocean: "#0b121a", land: "#1d2631", unowned: "#20252b",
  border: "#0b121a", coast: "#2a3a4c", accent: "#5aa9e6", select: "#e8eef4", label: "#9fb0c2", halo: "#071018",
};

const POLITICAL = ["#2b3a49", "#33423a", "#463e33", "#3d3549", "#4a3838", "#2f444a", "#3f4633", "#423a4c", "#37404f"];

export const RELATION_COLORS: Record<string, string> = {
  enemies: "#8c2a2f", hostile: "#a6503a", tense: "#9c7a3c", neutral: "#46505d",
  friendly: "#3d7a64", allied: "#2f7ea6", deep: "#3d63c4", integrated: "#7b5fd4",
};

const SEQ = ["#17222d", "#1b3446", "#1f4a63", "#246382", "#2d7fa3", "#4aa0c4"];
const STAB = ["#8c2a2f", "#a6503a", "#9c7a3c", "#5b7d58", "#3d7a64"];
const BLOC_COLORS = ["#2f6fa8", "#a6463d", "#3d8a6a", "#9c7a3c", "#6b54b8", "#2f8c8c", "#a35a8c", "#7c8a3c"];

export interface LegendItem { color: string; label: string; dashed?: boolean; hatch?: boolean }

export function computeColors(w: WorldState, mode: MapMode, focus: string, perspective: "them" | "us"): { colors: Record<string, string>; legend: LegendItem[] } {
  const r = baseColors(w, mode, focus, perspective);
  // Ockupation: streckning i tre färger (se MapView).
  const occ = Object.entries(w.occupied);
  const extra: LegendItem[] = [];
  if (occ.some(([, c]) => c === w.playerId)) extra.push({ color: "#3fb68b", label: "Held by us", hatch: true });
  if (occ.some(([p]) => w.provinceOwner[p] === w.playerId)) extra.push({ color: "#e5484d", label: "Our land held by the enemy", hatch: true });
  if (occ.some(([p, c]) => c !== w.playerId && w.provinceOwner[p] !== w.playerId)) extra.push({ color: "#8c96a2", label: "Occupied (other wars)", hatch: true });
  return { colors: r.colors, legend: [...r.legend, ...extra] };
}

function baseColors(w: WorldState, mode: MapMode, focus: string, perspective: "them" | "us"): { colors: Record<string, string>; legend: LegendItem[] } {
  const colors: Record<string, string> = {};
  const alive = Object.values(w.countries).filter((c) => c.alive);
  switch (mode) {
    case "political":
      for (const c of alive) colors[c.id] = c.id === w.playerId ? "#1f4f73" : POLITICAL[(c.mapColor - 1) % POLITICAL.length];
      return { colors, legend: [{ color: "#1f4f73", label: "Your nation" }, { color: POLITICAL[0], label: "Sovereign states" }, { color: MAP.unowned, label: "Unclaimed" }] };
    case "diplomatic": {
      for (const c of alive) {
        if (c.id === focus) { colors[c.id] = "#c9d6e2"; continue; }
        const v = perspective === "them" ? getRelation(w, c.id, focus) : getRelation(w, focus, c.id);
        colors[c.id] = RELATION_COLORS[relationLevel(v).id];
      }
      const legend = Object.entries(RELATION_COLORS).reverse().map(([id, color]) => ({ color, label: levelLabel(id) }));
      return { colors, legend };
    }
    case "alliances": {
      const defense = w.treaties.filter((t) => t.active && (t.type === "defense" || t.type === "integration") && !t.hub)
        .sort((a, b) => b.members.length - a.members.length);
      const shown = defense.slice(0, BLOC_COLORS.length);
      for (const c of alive) {
        const t = shown.find((x) => x.members.includes(c.id));
        colors[c.id] = t ? BLOC_COLORS[shown.indexOf(t)] : treatiesOf(w, c.id).some((x) => x.hub && x.obligations.includes("mutual_defense")) ? "#2a4f6e" : "#2a313a";
      }
      return { colors, legend: [...shown.map((t, i) => ({ color: BLOC_COLORS[i], label: t.short })), { color: "#2a313a", label: "No defense alliance" }] };
    }
    case "economy": {
      const steps = [1000, 4000, 10000, 25000, 50000];
      for (const c of alive) { const v = gdpPerCapita(c.stats); colors[c.id] = SEQ[steps.filter((s) => v >= s).length]; }
      return { colors, legend: ["< $1k", "$1–4k", "$4–10k", "$10–25k", "$25–50k", "> $50k"].map((label, i) => ({ color: SEQ[i], label: `${label} per capita` })) };
    }
    case "stability": {
      for (const c of alive) colors[c.id] = STAB[Math.min(4, Math.floor(c.stats.stability / 20))];
      return { colors, legend: ["Collapse risk (0–19)", "Fragile (20–39)", "Strained (40–59)", "Stable (60–79)", "Very stable (80+)"].map((label, i) => ({ color: STAB[i], label })) };
    }
    case "military": {
      for (const c of alive) colors[c.id] = SEQ[Math.min(5, Math.floor(militaryStrength(c.stats, c.nuclear) / 17))];
      return { colors, legend: ["Minimal", "Limited", "Moderate", "Significant", "Major", "Superpower"].map((label, i) => ({ color: SEQ[i], label })) };
    }
    case "conflicts": {
      const sanctioned: Record<string, number> = {};
      for (const s of w.sanctions) { const t = s.split(">")[1]; sanctioned[t] = (sanctioned[t] ?? 0) + 1; }
      for (const c of alive) colors[c.id] = isAtWar(w, c.id) ? "#a6363b" : (sanctioned[c.id] ?? 0) >= 5 ? "#9c6a3c" : c.stats.stability < 25 ? "#6e4a3c" : "#2a313a";
      return { colors, legend: [{ color: "#a6363b", label: "At war" }, { color: "#9c6a3c", label: "Under broad sanctions" }, { color: "#6e4a3c", label: "Internal crisis" }, { color: "#2a313a", label: "At peace" }] };
    }
  }
}

function levelLabel(id: string) {
  return { enemies: "Arch enemies (0–14)", hostile: "Hostile (15–29)", tense: "Tense (30–39)", neutral: "Neutral (40–54)", friendly: "Friendly (55–69)", allied: "Allied (70–89)", deep: "Deep integration (90–99)", integrated: "Integrated (100)" }[id] ?? id;
}
