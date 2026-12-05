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
  space: "#05080c", ocean: "#7fb8e0", land: "#c9ced3", unowned: "#c9ced3",
  border: "#1d2732", coast: "#3d6f96", accent: "#1f5fc4", select: "#ffffff", label: "#141c24", halo: "#f4f6f8", player: "#2563c9", neutral: "#9aa3ac",
};

// Ljusa, mättade landsfärger (inga blåa – blått är havet och spelarens land).
const POLITICAL = ["#e07a5f", "#f2c14e", "#7fb069", "#b483c9", "#f0965a", "#5fb8a3", "#d9cf5b", "#d47a9b", "#9c92dc"];

export const RELATION_COLORS: Record<string, string> = {
  enemies: "#c0392b", hostile: "#e0704f", tense: "#e8b84b", neutral: "#9aa3ac",
  friendly: "#5cb88a", allied: "#2f9a9a", deep: "#4467d8", integrated: "#8a5fd8",
};

const SEQ = ["#f5ebc0", "#f2d17f", "#ebab5c", "#e08147", "#c9573a", "#9e3633"];
const STAB = ["#c0392b", "#e0704f", "#e8b84b", "#9ccf6a", "#4fb37a"];
const BLOC_COLORS = ["#3a6fd5", "#e0524f", "#3fb68b", "#e8a73b", "#8a63d2", "#2fb0b0", "#d2639f", "#9bb03c"];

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
      for (const c of alive) colors[c.id] = c.id === w.playerId ? MAP.player : POLITICAL[(c.mapColor - 1) % POLITICAL.length];
      return { colors, legend: [{ color: MAP.player, label: "Your nation" }, { color: POLITICAL[0], label: "Sovereign states" }, { color: MAP.unowned, label: "Unclaimed" }] };
    case "diplomatic": {
      for (const c of alive) {
        if (c.id === focus) { colors[c.id] = "#f4f6f8"; continue; }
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
        colors[c.id] = t ? BLOC_COLORS[shown.indexOf(t)] : treatiesOf(w, c.id).some((x) => x.hub && x.obligations.includes("mutual_defense")) ? "#7f9cbb" : MAP.neutral;
      }
      return { colors, legend: [...shown.map((t, i) => ({ color: BLOC_COLORS[i], label: t.short })), { color: MAP.neutral, label: "No defense alliance" }] };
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
      for (const c of alive) colors[c.id] = isAtWar(w, c.id) ? "#e0524f" : (sanctioned[c.id] ?? 0) >= 5 ? "#e8a73b" : c.stats.stability < 25 ? "#b0704f" : MAP.neutral;
      return { colors, legend: [{ color: "#e0524f", label: "At war" }, { color: "#e8a73b", label: "Under broad sanctions" }, { color: "#b0704f", label: "Internal crisis" }, { color: MAP.neutral, label: "At peace" }] };
    }
  }
}

function levelLabel(id: string) {
  return { enemies: "Arch enemies (0–14)", hostile: "Hostile (15–29)", tense: "Tense (30–39)", neutral: "Neutral (40–54)", friendly: "Friendly (55–69)", allied: "Allied (70–89)", deep: "Deep integration (90–99)", integrated: "Integrated (100)" }[id] ?? id;
}
