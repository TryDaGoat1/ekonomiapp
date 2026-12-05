/**
 * Årskrönika: på nyårsdagen sammanfattar rådgivaren det gångna året – krig, fredsslut, nya allianser,
 * de största händelserna och hur vårt land har utvecklats (med plats bland världens ekonomier och militärer).
 * Ren sammanställning; ändrar inget i världen utom ögonblicksbilden för nästa år.
 */
import { addNews } from "./actions";
import { militaryStrength } from "./stats";
import type { WorldState } from "./types";

export interface YearSnapshot { date: string; gdp: number; approval: number; stability: number; credibility: number }

function snapshot(w: WorldState): YearSnapshot {
  const c = w.countries[w.playerId];
  return { date: w.date, gdp: c.stats.gdp, approval: c.stats.approval, stability: c.stats.stability, credibility: c.credibility };
}

const sign = (v: number, d = 0) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** Plats (1 = störst) bland levande länder. */
export function rank(w: WorldState, value: (id: string) => number): number {
  const ids = Object.values(w.countries).filter((c) => c.alive).map((c) => c.id).sort((a, b) => value(b) - value(a));
  return ids.indexOf(w.playerId) + 1;
}

/** Anropas dagligen; gör något bara på nyårsdagen (och tar första ögonblicksbilden när den saknas). */
export function yearInReview(w: WorldState) {
  if (!w.yearStart) { w.yearStart = snapshot(w); return; }
  if (!w.date.endsWith("-01-01")) return;
  const prev = w.yearStart;
  w.yearStart = snapshot(w);
  const me = w.countries[w.playerId];
  if (!me?.alive || prev.date >= w.date) return;
  const since = prev.date;
  const year = since.slice(0, 4);
  const news = w.news.filter((n) => n.date >= since && n.date < w.date);
  const titles = (re: RegExp, max = 3) => news.filter((n) => re.test(n.headline)).slice(0, max).map((n) => n.headline);
  const wars = titles(/^War breaks out|invades|enters the war/);
  const peace = titles(/^Ceasefire|sign peace|signs separate peace/);
  const pacts = titles(/^New military alliance|joins the/);
  const used = new Set([...wars, ...peace, ...pacts]);
  const big = news.filter((n) => n.importance >= 3 && !used.has(n.headline)).slice(0, 3).map((n) => n.headline);
  const growth = ((me.stats.gdp - prev.gdp) / Math.max(1, prev.gdp)) * 100;
  const gdpRank = rank(w, (id) => w.countries[id].stats.gdp);
  const milRank = rank(w, (id) => militaryStrength(w.countries[id].stats, w.countries[id].nuclear));
  const lines = [
    `Economy: GDP $${Math.round(prev.gdp)} bn → $${Math.round(me.stats.gdp)} bn (${sign(growth, 1)}%) – ${ordinal(gdpRank)} largest in the world`,
    `Military strength: ${ordinal(milRank)} in the world`,
    `Approval ${Math.round(prev.approval)} → ${Math.round(me.stats.approval)}, stability ${Math.round(prev.stability)} → ${Math.round(me.stats.stability)}, credibility ${Math.round(prev.credibility)} → ${Math.round(me.credibility)}`,
    wars.length ? `New wars: ${wars.join("; ")}` : "No new wars broke out",
    ...(peace.length ? [`Wars ended: ${peace.join("; ")}`] : []),
    ...(pacts.length ? [`Alliances: ${pacts.join("; ")}`] : []),
    ...(big.length ? [`Also: ${big.join("; ")}`] : []),
  ];
  addNews(w, {
    headline: `${year} in review`,
    body: `A look back at ${year}: ${wars.length} new war${wars.length === 1 ? "" : "s"}, ${peace.length} ended, ${pacts.length} alliance change${pacts.length === 1 ? "" : "s"}. ${me.name}'s economy ${growth >= 0 ? "grew" : "shrank"} by ${Math.abs(growth).toFixed(1)}%.`,
    countries: [w.playerId], category: "politics", importance: 2, consequences: lines,
  });
}
