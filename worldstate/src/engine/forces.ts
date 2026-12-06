/**
 * Militär ekonomi: utrustning, vapenlager, industri, import och underhåll.
 *
 * - Utrustning mäts i enheter: en enhet = full utrustning för tusen soldater. En armé har en utrustningsgrad
 *   0–100 % och använder storlek × grad enheter. Utrustningsgraden väger mycket tungt i strid (combat.ts).
 * - Vapenlagret fylls genom köp från den egna industrin (begränsad kapacitet per år), import från länder med
 *   vapenindustri eller betalning i utrustning vid handel. Avvecklade arméer lämnar tillbaka sin utrustning.
 * - Länder skiljer sig: folkrika fattigare länder har billiga soldater men liten industri; rika
 *   högteknologiska länder dyra soldater och god industri.
 * - Arméer kostar underhåll. Försvarsbudgeten täcker de arméer landet hade från början (andelen följer
 *   budgeten); fler eller bättre utrustade arméer kostar extra, färre sparar pengar.
 */
import { addNews, applyAll, type ApplyResult, type EngineAction } from "./actions";
import { getRelation, hasSanction, isAtWar } from "./relations";
import { defenseBudgetUsdBn, gdpPerCapita } from "./stats";
import type { Army, CountryId, WorldState } from "./types";

/** Vapenindustri: exportkapacitet i miljarder dollar per år (gör också egen utrustning billigare). */
export const ARMS: Record<CountryId, number> = {
  USA: 40, RUS: 15, FRA: 10, CHN: 8, DEU: 6, GBR: 5, ISR: 4, KOR: 4, ITA: 3, ESP: 2, TUR: 2, SWE: 2, NLD: 1.5,
  UKR: 1, IND: 1, CHE: 1, NOR: 0.8, BRA: 0.8, POL: 0.8, IRN: 0.8, CZE: 0.6, JPN: 0.6, AUS: 0.6, ZAF: 0.5, PRK: 0.4,
};
/** Världsmarknadspris för en enhet (full utrustning för tusen soldater), miljarder dollar. */
export const UNIT_BN = 0.09;

const r1 = (v: number) => Math.round(v * 10) / 10;
const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;

export interface Doctrine {
  /** Hur stora arméer landet kan sätta upp i förhållande till befolkningen (0,5–2,5). */
  mass: number;
  /** Lön och underhåll per tusen soldater och år, miljarder dollar. */
  wage: number;
  /** Pris per enhet från den egna industrin. */
  unitPrice: number;
  /** Enheter den egna industrin kan leverera per år. */
  industry: number;
  /** Utrustningsgrad som landets arméer brukar ha. */
  typical: number;
  summary: string;
}

export function doctrine(w: WorldState, id: CountryId): Doctrine {
  const s = w.countries[id]?.stats;
  if (!s) return { mass: 1, wage: 0.01, unitPrice: UNIT_BN, industry: 0, typical: 50, summary: "" };
  const pc = gdpPerCapita(s), tech = s.tech ?? 45;
  const mass = Math.max(0.5, Math.min(2.5, (pc < 5000 ? 1.6 : pc < 20000 ? 1.25 : 0.85) * (s.population >= 100 ? 1.3 : s.population >= 30 ? 1.1 : 1)));
  const arms = ARMS[id] ?? 0;
  const unitPrice = UNIT_BN * (arms >= 2 ? 0.8 : arms > 0 ? 0.9 : 1.05);
  const industry = Math.round((arms + s.gdp * (tech / 100) ** 2 * 0.001) / UNIT_BN);
  const typical = Math.round(Math.max(20, Math.min(95, 15 + tech * 0.55 + Math.log10(Math.max(1000, pc) / 1000) * 12)));
  const summary = mass >= 1.5 && typical < 70 ? "Huge reserves of cheap manpower, but little equipment for them"
    : mass < 1 && typical >= 80 ? "Small, well-equipped forces – every soldier is expensive"
    : typical >= 80 ? "Large and modern forces" : typical < 45 ? "Poorly equipped forces" : "Balanced forces";
  return { mass, wage: pc * 0.5e-6, unitPrice, industry, typical, summary };
}

/** Utrustningsgrad för en armé (fylls i för gamla sparfiler). */
export const equipOf = (w: WorldState, a: Army) => a.equip ?? doctrine(w, a.owner).typical;
/** Enheter en armé använder. */
export const unitsOf = (w: WorldState, a: Army) => (a.size * equipOf(w, a)) / 100;

export const arsenalOf = (w: WorldState, id: CountryId) => w.arsenal?.[id] ?? 0;
export function addArsenal(w: WorldState, id: CountryId, units: number) {
  const a = (w.arsenal ??= {});
  a[id] = Math.max(0, Math.round(((a[id] ?? 0) + units) * 10) / 10);
}

// ---------- Industri och import ----------

const year = (w: WorldState) => w.date.slice(0, 4);
/** Enheter den egna industrin kan leverera resten av året. */
export function industryLeft(w: WorldState, id: CountryId): number {
  const p = w.production?.[id];
  const used = p && p.year === year(w) ? p.units : 0;
  return Math.max(0, Math.round((doctrine(w, id).industry - used) * 10) / 10);
}
function useIndustry(w: WorldState, id: CountryId, units: number) {
  const p = (w.production ??= {});
  const cur = p[id] && p[id].year === year(w) ? p[id].units : 0;
  p[id] = { year: year(w), units: cur + units };
}

/** Köp utrustning från den egna industrin till lagret. */
export function buyEquipment(w: WorldState, id: CountryId, units: number): ApplyResult {
  const c = w.countries[id];
  if (!c?.alive) return { ok: false, error: "Unknown country" };
  const left = industryLeft(w, id);
  if (left < 0.5) return { ok: false, error: `Our arms industry has no capacity left this year (${doctrine(w, id).industry} units a year). Import equipment instead.` };
  const n = Math.min(units, left);
  const bn = n * doctrine(w, id).unitPrice;
  useIndustry(w, id, n);
  addArsenal(w, id, n);
  applyAll(w, [{ type: "spend", country: id, pct: (bn / Math.max(1, c.stats.gdp)) * 100, label: `Military equipment (${r1(n)} units)` }, { type: "stat", country: id, stat: "gdpGrowth", delta: Math.min(0.3, (bn / c.stats.gdp) * 100 * 0.15) }]);
  return { ok: true, effect: `Ordered ${r1(n)} units of equipment from our own industry for $${r1(bn)} bn${n < units ? ` (only ${r1(n)} available this year)` : ""}` };
}

export interface ImportOffer { from: CountryId; price: number; max: number; blocked?: string }
/** Länder som kan sälja utrustning till oss, med pris per enhet och tillgång. */
export function importOffers(w: WorldState, id: CountryId): ImportOffer[] {
  return Object.keys(ARMS).filter((x) => x !== id && w.countries[x]?.alive && (ARMS[x] ?? 0) >= 0.5).map((x) => {
    const rel = getRelation(w, x, id);
    let blocked: string | undefined;
    if (isAtWar(w, x, id)) blocked = "At war with us";
    else if (hasSanction(w, x, id) || hasSanction(w, id, x)) blocked = "Sanctions";
    else if (rel < 50) blocked = "Will not arm us (relations below 50)";
    const sold = w.imports?.[`${x}>${id}`];
    const used = sold && sold.year === year(w) ? sold.units : 0;
    const max = Math.max(0, Math.round(((ARMS[x] / UNIT_BN) * 0.25 - used) * 10) / 10);
    if (!blocked && max < 0.5) blocked = "Sold us all they can this year";
    const price = Math.round(UNIT_BN * (1.25 - (rel - 50) / 200) * 1000) / 1000;
    return { from: x, price, max, blocked };
  }).sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || a.price - b.price);
}

export function importEquipment(w: WorldState, id: CountryId, from: CountryId, units: number): ApplyResult {
  const o = importOffers(w, id).find((x) => x.from === from);
  if (!o) return { ok: false, error: `${nm(w, from)} does not export military equipment` };
  if (o.blocked) return { ok: false, error: `${nm(w, from)}: ${o.blocked.toLowerCase()}` };
  const n = Math.min(units, o.max);
  const bn = n * o.price;
  const key = `${from}>${id}`;
  const prev = w.imports?.[key];
  (w.imports ??= {})[key] = { year: year(w), units: (prev && prev.year === year(w) ? prev.units : 0) + n };
  addArsenal(w, id, n);
  const acts: EngineAction[] = [{ type: "spend", country: id, pct: (bn / Math.max(1, w.countries[id].stats.gdp)) * 100, label: `Arms import from ${nm(w, from)}` }, { type: "relation", from, to: id, delta: 1 }];
  // Den som beväpnar ett land i krig gör dess fiender arga.
  for (const war of w.wars) {
    const foes = war.attackers.includes(id) ? war.defenders : war.defenders.includes(id) ? war.attackers : [];
    for (const f of foes) if (w.countries[f]?.alive && f !== from) acts.push({ type: "relation", from: f, to: from, delta: -2 });
  }
  applyAll(w, acts);
  if (n >= 20) addNews(w, { headline: `${nm(w, id)} buys weapons from ${nm(w, from)}`, body: `A deal for equipment worth about $${r1(bn)} bn has been signed.`, countries: [id, from], category: "conflict", importance: 1 });
  return { ok: true, effect: `Imported ${r1(n)} units of equipment from ${nm(w, from)} for $${r1(bn)} bn${n < units ? ` (all they could sell this year)` : ""}` };
}

// ---------- Underhåll ----------

/** Årligt underhåll för en armé, miljarder dollar: löner och slitage på utrustningen. */
export function upkeepOf(w: WorldState, a: Army): number {
  const d = doctrine(w, a.owner);
  return a.size * d.wage * 0.9 + unitsOf(w, a) * d.unitPrice * 0.07;
}
export const totalUpkeep = (w: WorldState, id: CountryId) => w.armies.filter((a) => a.owner === id).reduce((s, a) => s + upkeepOf(w, a), 0);

/** Den del av underhållet som försvarsbudgeten täcker (kalibreras första gången, följer sedan budgeten). */
export function coveredUpkeep(w: WorldState, id: CountryId): number {
  const budget = defenseBudgetUsdBn(w.countries[id].stats);
  const share = (w.upkeepShare ??= {});
  if (share[id] === undefined) share[id] = Math.min(3, totalUpkeep(w, id) / Math.max(0.01, budget));
  return budget * share[id];
}

export interface UpkeepView { total: number; covered: number; extra: number; armies: number; soldiers: number; units: number; avgEquip: number }
export function upkeepView(w: WorldState, id = w.playerId): UpkeepView {
  const mine = w.armies.filter((a) => a.owner === id);
  const total = totalUpkeep(w, id), covered = coveredUpkeep(w, id);
  const soldiers = mine.reduce((s, a) => s + a.size, 0), units = mine.reduce((s, a) => s + unitsOf(w, a), 0);
  return { total: r1(total), covered: r1(covered), extra: r1(total - covered), armies: mine.length, soldiers: Math.round(soldiers), units: r1(units), avgEquip: soldiers ? Math.round((units / soldiers) * 100) : 0 };
}

/** Månatligt för spelaren: extra underhåll belastar statskassan; färre arméer än budgeten räknar med sparar. */
export function monthlyUpkeep(w: WorldState) {
  const id = w.playerId, c = w.countries[id];
  if (!c?.alive) return;
  const v = upkeepView(w, id);
  if (Math.abs(v.extra) < 0.01) return;
  applyAll(w, [{ type: "spend", country: id, pct: ((v.extra / 12) / Math.max(1, c.stats.gdp)) * 100, label: v.extra > 0 ? "Army upkeep beyond the defense budget" : "Savings on army upkeep" }]);
}
