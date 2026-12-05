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
  space: "#05080c", ocean: "#2b4a62", land: "#4a5057", unowned: "#4a5057",
  border: "#141b22", coast: "#3d6a8c", accent: "#5aa9e6", select: "#ffffff", label: "#dfe6ee", halo: "#0d141b", player: "#2a62a8", neutral: "#5d6672",
  protest: "#e8a13a",
};
/** RGB för mönster (demilitariserad zon). */
export const MAP_RGB = { dmz: [232, 196, 92] as [number, number, number] };

// Dämpade men tydliga landsfärger (inga blåa – blått är havet och spelarens land).
const POLITICAL = ["#8a5a4e", "#8f7a3f", "#5f7a48", "#735a8a", "#966346", "#3f7a72", "#80803f", "#8a5873", "#5f659a"];

export const RELATION_COLORS: Record<string, string> = {
  enemies: "#8b2e27", hostile: "#a25540", tense: "#a7873d", neutral: "#717981",
  friendly: "#458769", allied: "#267274", deep: "#344fa0", integrated: "#6549a0",
};

const SEQ = ["#b0ab8f", "#ae9962", "#a97e49", "#a2613a", "#924431", "#732c2c"];
const STAB = ["#8b2e27", "#a25540", "#a7873d", "#729753", "#3c845e"];
const BLOC_COLORS = ["#2d549e", "#a24040", "#31866a", "#a77b32", "#654c9c", "#268284", "#984c78", "#718233"];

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
        colors[c.id] = t ? BLOC_COLORS[shown.indexOf(t)] : treatiesOf(w, c.id).some((x) => x.hub && x.obligations.includes("mutual_defense")) ? "#4f6a85" : MAP.neutral;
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
      for (const c of alive) colors[c.id] = isAtWar(w, c.id) ? "#b8443f" : (sanctioned[c.id] ?? 0) >= 5 ? "#b07f33" : c.stats.stability < 25 ? "#85563f" : MAP.neutral;
      return { colors, legend: [{ color: "#b8443f", label: "At war" }, { color: "#b07f33", label: "Under broad sanctions" }, { color: "#85563f", label: "Internal crisis" }, { color: MAP.neutral, label: "At peace" }] };
    }
  }
}

function levelLabel(id: string) {
  return { enemies: "Arch enemies (0–14)", hostile: "Hostile (15–29)", tense: "Tense (30–39)", neutral: "Neutral (40–54)", friendly: "Friendly (55–69)", allied: "Allied (70–89)", deep: "Deep integration (90–99)", integrated: "Integrated (100)" }[id] ?? id;
}

// ---------- Färg på arméernas vägar ----------

/** Förflyttning är blå (annars grön), anfall rött (annars svart) – alternativet används om grundfärgen smälter in. */
export const PATH_COLORS = { move: "#5aa9e6", moveAlt: "#3fd17a", attack: "#ff5a52", attackAlt: "#0a0d10", casing: "#0a0d10", casingLight: "#f4f6f8" } as const;
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** Ungefärligt perceptuellt avstånd mellan två hex-färger (viktad RGB, 0–~765). */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  const r = (r1 + r2) / 2;
  return Math.sqrt((2 + r / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - r) / 256) * (b1 - b2) ** 2);
}
export const PATH_MIN_CONTRAST = 210;
/** Välj vägfärg som syns mot länderna vägen går genom. */
export function pathColor(kind: "move" | "attack", under: string[]): string {
  const base = kind === "move" ? PATH_COLORS.move : PATH_COLORS.attack;
  const alt = kind === "move" ? PATH_COLORS.moveAlt : PATH_COLORS.attackAlt;
  const worst = (c: string) => Math.min(Infinity, ...under.map((u) => colorDistance(c, u)));
  return worst(base) >= PATH_MIN_CONTRAST || worst(base) >= worst(alt) ? base : alt;
}
