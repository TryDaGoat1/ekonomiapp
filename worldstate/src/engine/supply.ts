/**
 * Försörjning av strategiska resurser (olja, gas, spannmål, halvledare). Spelaren har försörjningslinjer:
 * andelar (5-procentssteg) av behovet från olika exportländer. Linjerna går längs sjövägar genom sund
 * (Hormuz, Suez, Malacka …); stängs ett sund eller inför ett land embargo klipps linjerna och det uppstår brist.
 * Allt deterministiskt; ändringar sker via åtgärder i actions.ts.
 */
import { addDays } from "./date";
import { labelPoint } from "./provinces";
import { getRelation, hasSanction, isAtWar } from "./relations";
import { BORDERS } from "./scenario";
import type { CountryId, ISODate, WorldState } from "./types";

export type Resource = "oil" | "gas" | "grain" | "chips";
export const RESOURCES: Resource[] = ["oil", "gas", "grain", "chips"];
export const RESOURCE_LABEL: Record<Resource, string> = { oil: "Oil", gas: "Natural gas", grain: "Grain", chips: "Semiconductors" };

export interface SupplyLine { from: CountryId; share: number }
/** Avtal från förhandlingar: pristillägg, extra volym, kontraktstid. */
export interface SupplyDeal { premium: number; extraShare: number; until: ISODate; exempt?: boolean }

/** Exportländer och kapacitet (ungefärlig relativ storlek). */
export const EXPORTERS: Record<Resource, Record<CountryId, number>> = {
  oil: { SAU: 10, RUS: 7, USA: 5, IRQ: 4, CAN: 4, ARE: 3.5, KWT: 2.5, NOR: 2, NGA: 1.8, KAZ: 1.5, BRA: 1.5, IRN: 1.5, AGO: 1.2, VEN: 1, LBY: 1, DZA: 1, MEX: 1, OMN: 0.8, QAT: 0.6, GBR: 0.5 },
  gas: { RUS: 6, QAT: 5, USA: 5, NOR: 4, AUS: 4, DZA: 2, TKM: 2, IRN: 1.5, MYS: 1.5, NGA: 1, AZE: 0.8, EGY: 0.6 },
  grain: { USA: 6, RUS: 5, UKR: 4, CAN: 3, ARG: 3, AUS: 3, BRA: 3, FRA: 2, KAZ: 1, ROU: 1, IND: 1 },
  chips: { TWN: 8, KOR: 5, CHN: 4, JPN: 3, USA: 3, MYS: 1.5, SGP: 1.5, NLD: 1, DEU: 1, VNM: 0.8 },
};

// ---------- Geografi: sund, havsbassänger och rutter ----------

export const CHOKEPOINTS: Record<string, { name: string; at: [number, number] }> = {
  hormuz: { name: "Strait of Hormuz", at: [56.4, 26.4] },
  bab: { name: "Bab el-Mandeb", at: [43.3, 12.6] },
  suez: { name: "Suez Canal", at: [32.4, 30.4] },
  gibraltar: { name: "Strait of Gibraltar", at: [-5.6, 35.95] },
  malacca: { name: "Strait of Malacca", at: [100.5, 3.0] },
  cape: { name: "Cape of Good Hope", at: [19.0, -36.0] },
  panama: { name: "Panama Canal", at: [-79.7, 9.1] },
  bosphorus: { name: "Bosphorus", at: [29.0, 41.1] },
  taiwan: { name: "Taiwan Strait", at: [119.5, 24.0] },
  danish: { name: "Danish Straits", at: [11.0, 57.7] },
};

type Basin = "ATL" | "MED" | "IND" | "PAC" | "LAND";
const GULF = ["SAU", "ARE", "KWT", "QAT", "IRQ", "IRN", "OMN", "BHR"];
const BLACK = ["UKR", "ROU", "BGR", "GEO", "MDA"];
const BALTIC = ["RUS", "EST", "LVA", "LTU", "POL", "FIN"];
const MED_ASIA = ["ISR", "LBN", "SYR", "TUR", "CYP", "PSE", "JOR"];
const PACIFIC_AM = ["CHL", "PER", "ECU"];

/** Var landet skeppar ifrån: havsbassäng och sund på vägen ut (resursen spelar roll för t.ex. rysk spannmål). */
function port(w: WorldState, id: CountryId, r?: Resource): { basin: Basin; exits: string[] } {
  const c = w.countries[id];
  const sub = c?.subregion ?? "";
  if ((id === "RUS" || id === "KAZ") && r === "grain") return { basin: "MED", exits: ["bosphorus"] };
  if (id === "TWN") return { basin: "PAC", exits: ["taiwan"] };
  if (GULF.includes(id)) return { basin: "IND", exits: ["hormuz"] };
  if (BLACK.includes(id)) return { basin: "MED", exits: ["bosphorus"] };
  if (BALTIC.includes(id)) return { basin: "ATL", exits: ["danish"] };
  if (MED_ASIA.includes(id) || ["Southern Europe", "Northern Africa", "Southeast Europe"].includes(sub)) return { basin: "MED", exits: [] };
  if (sub === "Central Asia" || ["BLR", "AZE", "ARM", "AFG", "MNG"].includes(id)) return { basin: "LAND", exits: [] };
  if (["Southern Asia", "Eastern Africa"].includes(sub) || id === "YEM") return { basin: "IND", exits: [] };
  if (["Eastern Asia", "South-Eastern Asia", "Australia and New Zealand", "Melanesia", "Micronesia", "Polynesia"].includes(sub) || PACIFIC_AM.includes(id)) return { basin: "PAC", exits: [] };
  return { basin: "ATL", exits: [] };
}

/** Förbindelser mellan bassänger: alternativ i ordning (kortast först). */
const LINKS: Record<string, string[][]> = {
  "ATL|MED": [["gibraltar"]],
  "ATL|IND": [["gibraltar", "suez", "bab"], ["cape"]],
  "ATL|PAC": [["panama"], ["cape", "malacca"]],
  "MED|IND": [["suez", "bab"], ["gibraltar", "cape"]],
  "MED|PAC": [["suez", "bab", "malacca"], ["gibraltar", "panama"]],
  "IND|PAC": [["malacca"]],
};
function link(a: Basin, b: Basin): string[][] {
  if (a === b) return [[]];
  const k = `${a}|${b}`, rk = `${b}|${a}`;
  if (LINKS[k]) return LINKS[k];
  if (LINKS[rk]) return LINKS[rk].map((o) => [...o].reverse());
  return [[]];
}

/** Sund som är stängda just nu (av kriser). */
export function closedPoints(w: WorldState): Set<string> {
  return new Set((w.crises ?? []).filter((c) => c.status !== "ended").flatMap((c) => c.blockedPoints));
}

export interface Route { points: [number, number][]; via: string[]; blockedBy?: string; length: number }

const pointOf = (w: WorldState, id: CountryId): [number, number] => {
  const p = labelPoint(w, id);
  return p ? [p.x, p.y] : [0, 0];
};
const dist = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180)), a[1] - b[1]);

/** Sjöväg (eller ledning/järnväg över land) från exportör till mottagare. */
export function route(w: WorldState, from: CountryId, to: CountryId, r?: Resource): Route {
  const a = port(w, from, r), b = port(w, to, r);
  const closed = closedPoints(w);
  const ends = [pointOf(w, from), pointOf(w, to)] as const;
  const land = (BORDERS[from] ?? []).includes(to) || a.basin === "LAND" || b.basin === "LAND" || (r === "chips");
  let options: string[][];
  if (land) options = [[]];
  else options = link(a.basin, b.basin).map((o) => [...a.exits, ...o, ...[...b.exits].reverse()]);
  // Ta bort dubbletter (t.ex. två länder bakom samma sund).
  options = options.map((o) => o.filter((x, i) => o.indexOf(x) === i && !(a.exits.includes(x) && b.exits.includes(x))));
  // Halvledare flygs men måste ändå ut från Taiwan.
  if (r === "chips" && from === "TWN") options = [["taiwan"]];
  const open = options.find((o) => !o.some((x) => closed.has(x)));
  const via = open ?? options[0];
  const pts: [number, number][] = [ends[0], ...via.map((x) => CHOKEPOINTS[x].at), ends[1]];
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += dist(pts[i - 1], pts[i]);
  return { points: pts, via, blockedBy: open ? undefined : via.find((x) => closed.has(x)), length };
}

// ---------- Spelarens försörjning ----------

export const isExporter = (id: CountryId, r: Resource) => (EXPORTERS[r][id] ?? 0) >= 1;
/** Resurser spelaren importerar (exportländer importerar inte sin egen resurs). */
export const importsOf = (w: WorldState, id = w.playerId) => RESOURCES.filter((r) => !isExporter(id, r));

export function dealOf(w: WorldState, r: Resource, from: CountryId): SupplyDeal | undefined {
  const d = w.deals?.[`${r}:${from}`];
  return d && d.until > w.date ? d : undefined;
}

const round5 = (v: number) => Math.round(v / 5) * 5;
/** Största andel av vårt behov som landet kan leverera (stora importörer får mindre andel per leverantör). */
export function maxShare(w: WorldState, from: CountryId, r: Resource, to = w.playerId): number {
  const cap = EXPORTERS[r][from] ?? 0;
  const size = Math.sqrt(Math.max(1, (w.countries[to]?.stats.gdp ?? 100) / 100));
  return Math.max(5, Math.min(100, round5((cap * 25) / size) + (dealOf(w, r, from)?.extraShare ?? 0)));
}

/** Krisen som stoppar landets export av resursen, om någon. */
function cutBy(w: WorldState, from: CountryId, r: Resource, to: CountryId): string | undefined {
  for (const c of w.crises ?? []) {
    if (c.status === "ended" || !c.resources.includes(r) || !c.blockedCountries.includes(from)) continue;
    if (c.kind === "embargo" && dealOf(w, r, from)?.exempt) continue;
    return c.kind === "embargo" ? "Embargo" : c.kind === "harvest" ? "Harvest failure" : "Production halted";
  }
  void to;
  return undefined;
}

export type Willing = "willing" | "talks" | "refuses" | "cut";
export interface SupplierView {
  id: CountryId; capacity: number; maxShare: number; price: number; willing: Willing; reason: string; route: Route; current: number;
}

/** Leverantörens läge för oss: pris, kapacitet, villighet och rutt. */
export function supplier(w: WorldState, from: CountryId, r: Resource, to = w.playerId): SupplierView {
  const rt = route(w, from, to, r);
  const current = (w.supply?.[r] ?? []).find((l) => l.from === from)?.share ?? 0;
  const deal = dealOf(w, r, from);
  const rel = getRelation(w, from, to);
  const crisis = (w.crises ?? []).find((c) => c.status !== "ended" && c.resources.includes(r));
  const reluctant = !!crisis?.reluctant.includes(from) && !deal;
  let price = 100 + rt.length * 0.06 + (rel < 40 ? 10 : 0) + (deal?.premium ?? 0) + (crisis && crisis.status !== "resolved" ? 15 : 0);
  price = Math.round(price);
  const base = { id: from, capacity: EXPORTERS[r][from] ?? 0, maxShare: maxShare(w, from, r, to), price, route: rt, current };
  const cut = cutBy(w, from, r, to);
  if (!w.countries[from]?.alive) return { ...base, willing: "cut", reason: "No longer exists" };
  if (isAtWar(w, from, to)) return { ...base, willing: "cut", reason: "At war with us" };
  if (cut) return { ...base, willing: "cut", reason: cut };
  if (rt.blockedBy) return { ...base, willing: "cut", reason: `Route blocked: ${CHOKEPOINTS[rt.blockedBy].name}` };
  if (hasSanction(w, from, to)) return { ...base, willing: deal ? "willing" : "refuses", reason: deal ? "Deal in force" : "They sanction us" };
  let score = rel - (hasSanction(w, to, from) ? 30 : 0) - (reluctant ? 25 : 0);
  if (deal) score += 40;
  const willing: Willing = score >= 55 ? "willing" : score >= 30 ? "talks" : "refuses";
  const reason = deal ? "Deal in force" : reluctant ? "Prioritizes other customers in the crisis" : willing === "willing" ? "Ready to sell" : hasSanction(w, to, from) ? "We sanction them" : willing === "talks" ? "Wants something in return" : "Unwilling to sell to us";
  return { ...base, willing, reason };
}

export function suppliers(w: WorldState, r: Resource, to = w.playerId): SupplierView[] {
  return Object.keys(EXPORTERS[r]).filter((id) => id !== to && w.countries[id]).map((id) => supplier(w, id, r, to));
}

/** Andel av behovet som faktiskt levereras (klippta linjer räknas inte). */
export function coverage(w: WorldState, r: Resource, to = w.playerId): number {
  return Math.min(100, (w.supply?.[r] ?? []).reduce((s, l) => s + (supplier(w, l.from, r, to).willing === "cut" ? 0 : l.share), 0));
}

/** Genomsnittligt prisindex (100 = normalt) för det som levereras. */
export function priceIndex(w: WorldState, r: Resource, to = w.playerId): number {
  let s = 0, n = 0;
  for (const l of w.supply?.[r] ?? []) {
    const v = supplier(w, l.from, r, to);
    if (v.willing === "cut") continue;
    s += v.price * l.share; n += l.share;
  }
  return n ? Math.round(s / n) : 100;
}

/** Skapa spelarens försörjningsmix första gången (vänliga, stora och närliggande leverantörer). */
export function ensureSupply(w: WorldState) {
  if (w.supply) return;
  w.supply = {};
  w.deals ??= {};
  for (const r of importsOf(w)) {
    const cands = suppliers(w, r).filter((s) => s.willing === "willing")
      .sort((a, b) => (getRelation(w, b.id, w.playerId) + b.capacity * 3 - b.route.length * 0.15) - (getRelation(w, a.id, w.playerId) + a.capacity * 3 - a.route.length * 0.15));
    const lines: SupplyLine[] = [];
    let left = 100;
    for (const s of cands) {
      if (left <= 0 || lines.length >= 4) break;
      const share = Math.min(s.maxShare, left, lines.length === 0 ? 60 : lines.length === 1 ? 30 : 100);
      if (share < 5) continue;
      lines.push({ from: s.id, share });
      left -= share;
    }
    // Saknas något fylls det på hos de redan valda så långt kapaciteten räcker.
    for (const l of lines) {
      if (left <= 0) break;
      const extra = Math.min(left, maxShare(w, l.from, r) - l.share);
      if (extra > 0) { l.share += extra; left -= extra; }
    }
    w.supply[r] = lines;
  }
}

/** Ändra en linje (0 tar bort den). Returnerar fel eller en beskrivning. */
export function setSupplyLine(w: WorldState, r: Resource, from: CountryId, share: number): { ok: boolean; error?: string; effect?: string; broke?: boolean } {
  ensureSupply(w);
  if (!importsOf(w).includes(r)) return { ok: false, error: `We export ${RESOURCE_LABEL[r].toLowerCase()} ourselves` };
  if (share < 0 || share > 100 || share % 5 !== 0) return { ok: false, error: "Shares go in steps of 5%" };
  const lines = (w.supply![r] ??= []);
  const cur = lines.find((l) => l.from === from);
  const before = cur?.share ?? 0;
  const name = w.countries[from]?.name ?? from;
  if (share > before) {
    const v = supplier(w, from, r);
    if (v.willing === "cut") return { ok: false, error: `${name}: ${v.reason}` };
    if (v.willing !== "willing") return { ok: false, error: `${name} will not sell more without talks (${v.reason.toLowerCase()})` };
    if (share > v.maxShare) return { ok: false, error: `${name} can deliver at most ${v.maxShare}% of our needs` };
    // Klippta linjer räknas inte (de levererar inget nu); kommer de tillbaka blir det bara överskott.
    const total = lines.reduce((s, l) => s + (l.from === from || supplier(w, l.from, r).willing === "cut" ? 0 : l.share), 0) + share;
    if (total > 100) return { ok: false, error: "That would be more than we need (over 100%) – reduce another supplier first" };
  }
  if (share === 0) w.supply![r] = lines.filter((l) => l.from !== from);
  else if (cur) cur.share = share;
  else lines.push({ from, share });
  // Att bryta ett gällande avtal kostar.
  const deal = dealOf(w, r, from);
  if (deal && share < before) {
    w.deals![`${r}:${from}`] = { ...deal, until: w.date };
    return { ok: true, effect: `${RESOURCE_LABEL[r]} from ${name}: ${share}% – the contract is broken (relations and credibility suffer)`, broke: true };
  }
  return { ok: true, effect: `${RESOURCE_LABEL[r]} from ${name}: ${before}% → ${share}%` };
}

/** Datum ett avtal gäller till. */
export const dealUntil = (w: WorldState, years: number) => addDays(w.date, Math.round(Math.max(1, years) * 365));
