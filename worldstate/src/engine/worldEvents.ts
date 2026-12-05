/**
 * Stora, varierade världshändelser som gör världen levande: fredsavtal, handelsjättar, rymdbragder,
 * fyndigheter, toppmöten, cyberattacker, regeringskriser, flyktingkriser, vapenaffärer, mästerskap …
 * De är ovanliga (ungefär en var 7:e vecka) och påverkar världen på riktigt via applyAll.
 * Rör en händelse spelaren blir den inte "breaking" (den ska inte pausa) – den hamnar i rådgivarens flöde.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { chance, nextRandom, pick } from "./rng";
import { getRelation, isAtWar } from "./relations";
import { BORDERS } from "./scenario";
import type { CountryState, NewsCategory, WorldState } from "./types";

const living = (w: WorldState) => Object.values(w.countries).filter((c) => c.alive);
const big = (c: CountryState) => c.stats.gdp > 1000;
const POWERS = ["USA", "CHN", "RUS", "IND", "JPN", "DEU", "GBR", "FRA", "BRA", "TUR", "SAU"];
const stat = (country: string, s: string, delta: number): EngineAction => ({ type: "stat", country, stat: s, delta });
const rel = (a: string, b: string, delta: number): EngineAction[] => [{ type: "relation", from: a, to: b, delta }, { type: "relation", from: b, to: a, delta }];

function weighted(w: WorldState, list: CountryState[], weight: (c: CountryState) => number): CountryState | null {
  const total = list.reduce((s, c) => s + Math.max(0, weight(c)), 0);
  if (!list.length || total <= 0) return null;
  let r = nextRandom(w) * total;
  for (const c of list) { r -= Math.max(0, weight(c)); if (r <= 0) return c; }
  return list[list.length - 1];
}

function report(w: WorldState, n: { headline: string; body: string; countries: string[]; category: NewsCategory; major: boolean; consequences: string[] }) {
  const ours = n.countries.includes(w.playerId);
  addNews(w, { headline: n.headline, body: n.body, countries: n.countries, category: n.category, importance: n.major ? 3 : 2, breaking: n.major && !ours, consequences: n.consequences });
}

/** Ett par länder (inte i krig med varandra) vars relation ligger i [min, max). */
function pair(w: WorldState, min: number, max: number, weight: (c: CountryState) => number): [CountryState, CountryState] | null {
  for (let i = 0; i < 25; i++) {
    const a = weighted(w, living(w), weight);
    if (!a) return null;
    const ids = w.relationIds.filter((id) => id !== a.id && w.countries[id]?.alive && !isAtWar(w, a.id, id) && getRelation(w, a.id, id) >= min && getRelation(w, a.id, id) < max);
    if (ids.length) return [a, w.countries[pick(w, ids)]];
  }
  return null;
}

function historicRapprochement(w: WorldState) {
  const p = pair(w, 10, 35, (c) => Math.sqrt(c.stats.gdp));
  if (!p) return;
  const [a, b] = p;
  applyAll(w, [...rel(a.id, b.id, 12), stat(a.id, "approval", 2), stat(b.id, "approval", 2)]);
  report(w, { headline: `Historic thaw: ${a.name} and ${b.name} restore full diplomatic ties`, body: `After years of hostility, the leaders of ${a.name} and ${b.name} met and agreed to reopen embassies, resume flights and settle old disputes through talks.`, countries: [a.id, b.id], category: "diplomacy", major: big(a) || big(b), consequences: ["Relations between them +12"] });
}

function tradeMegaDeal(w: WorldState) {
  const p = pair(w, 45, 101, (c) => (big(c) ? c.stats.gdp : 0));
  if (!p) return;
  const [a, b] = p;
  applyAll(w, [...rel(a.id, b.id, 5), stat(a.id, "gdpGrowth", 0.4), stat(b.id, "gdpGrowth", 0.4), stat(a.id, "tradeOpenness", 2), stat(b.id, "tradeOpenness", 2)]);
  report(w, { headline: `${a.name} and ${b.name} sign the largest trade deal of the decade`, body: `The agreement removes most tariffs between the two economies and opens public procurement, services and digital trade.`, countries: [a.id, b.id], category: "economy", major: big(a) && big(b), consequences: ["Growth +0.4 for both", "Relations +5"] });
}

function spaceMilestone(w: WorldState) {
  const c = weighted(w, living(w), (x) => (x.stats.tech > 70 && x.stats.gdp > 300 ? (x.stats.tech - 65) ** 2 : 0));
  if (!c) return;
  const feat = pick(w, ["lands a crewed mission on the Moon", "lands a rover on Mars", "launches its own space station", "returns samples from an asteroid", "tests a reusable heavy rocket"]);
  applyAll(w, [stat(c.id, "tech", 1), stat(c.id, "approval", 4)]);
  report(w, { headline: `${c.name} ${feat}`, body: `Crowds celebrated as ${c.name}'s space agency announced success. Rivals called it a demonstration of strategic capability.`, countries: [c.id], category: "technology", major: true, consequences: ["Technology up", "Approval +4"] });
}

function resourceDiscovery(w: WorldState) {
  const c = weighted(w, living(w), (x) => 1 + x.stats.population / 50);
  if (!c) return;
  const res = pick(w, ["vast offshore gas field", "major oil reserve", "large lithium deposit", "rare-earth deposit", "giant copper find"]);
  const energy = /gas|oil/.test(res);
  applyAll(w, [stat(c.id, "potentialGrowth", 0.4), stat(c.id, "gdpGrowth", 0.5), ...(energy ? [stat(c.id, "energySecurity", 8)] : [])]);
  report(w, { headline: `${c.name} discovers ${res}`, body: `Geologists confirmed a ${res.replace(/^(vast|major|large|giant) /, "")} in ${c.name} that could transform its economy within a decade. Foreign investors are already lining up.`, countries: [c.id], category: "economy", major: big(c), consequences: ["Long-term growth up", ...(energy ? ["Energy security up"] : [])] });
}

function summit(w: WorldState) {
  const pw = POWERS.filter((id) => w.countries[id]?.alive);
  if (pw.length < 2) return;
  const a = pick(w, pw);
  const b = pick(w, pw.filter((x) => x !== a && !isAtWar(w, a, x)));
  if (!b) return;
  const ok = nextRandom(w) < 0.4 + getRelation(w, a, b) / 200;
  applyAll(w, rel(a, b, ok ? 6 : -5));
  const A = w.countries[a].name, B = w.countries[b].name;
  report(w, { headline: ok ? `${A}–${B} summit ends with breakthrough` : `${A}–${B} summit collapses in acrimony`, body: ok ? `The leaders of ${A} and ${B} agreed on a hotline, arms-control talks and new trade channels.` : `Talks between ${A} and ${B} broke down on the second day. Both sides blamed each other.`, countries: [a, b], category: "diplomacy", major: true, consequences: [`Relations ${ok ? "+6" : "−5"}`] });
}

function cyberWave(w: WorldState) {
  const targets = living(w).filter((c) => c.stats.tech > 60).sort(() => nextRandom(w) - 0.5).slice(0, 5);
  if (targets.length < 2) return;
  applyAll(w, targets.flatMap((c) => [stat(c.id, "gdpGrowth", -0.3), stat(c.id, "stability", -1)]));
  report(w, { headline: "Massive cyberattack cripples banks and hospitals", body: `A coordinated ransomware campaign hit ${targets.map((c) => c.name).join(", ")}. Payment systems and hospitals were offline for days; no state has claimed responsibility.`, countries: targets.map((c) => c.id), category: "technology", major: true, consequences: ["Growth −0.3 in the affected countries"] });
}

function megaEvent(w: WorldState) {
  const c = weighted(w, living(w), (x) => (x.stats.gdp > 150 && x.stats.stability > 45 ? Math.sqrt(x.stats.gdp) : 0));
  if (!c) return;
  const ev = pick(w, ["the Olympic Games", "the football World Cup", "a World Expo", "the Winter Olympics"]);
  applyAll(w, [stat(c.id, "approval", 3), stat(c.id, "gdpGrowth", 0.2), { type: "spend", country: c.id, pct: 0.6, label: "Hosting a mega event" }]);
  report(w, { headline: `${c.name} wins the bid to host ${ev}`, body: `The decision sparked celebrations in ${c.name}. Critics warned of the cost; supporters expect tourism and investment.`, countries: [c.id], category: "society", major: false, consequences: ["Approval +3", "Some cost for the budget"] });
}

function armsDeal(w: WorldState) {
  const seller = weighted(w, living(w).filter((c) => ["USA", "RUS", "FRA", "CHN", "DEU", "GBR", "KOR", "TUR", "ISR"].includes(c.id)), (c) => c.stats.gdp);
  if (!seller) return;
  const buyers = w.relationIds.filter((id) => id !== seller.id && w.countries[id]?.alive && getRelation(w, seller.id, id) >= 55 && !isAtWar(w, seller.id, id));
  if (!buyers.length) return;
  const b = w.countries[pick(w, buyers)];
  const rivals = w.relationIds.filter((id) => id !== b.id && id !== seller.id && w.countries[id]?.alive && getRelation(w, id, b.id) < 30).slice(0, 3);
  applyAll(w, [...rel(seller.id, b.id, 4), stat(b.id, "readiness", 5), { type: "spend", country: b.id, pct: 0.8, label: `Arms purchase from ${seller.name}` }, ...rivals.map((r): EngineAction => ({ type: "relation", from: r, to: b.id, delta: -3 }))]);
  report(w, { headline: `${b.name} signs record arms deal with ${seller.name}`, body: `The package includes fighter jets, air defense and training. ${rivals.length ? `${rivals.map((r) => w.countries[r].name).join(", ")} condemned the purchase.` : "Neighbours are watching closely."}`, countries: [b.id, seller.id, ...rivals], category: "military", major: big(b) || rivals.length > 1, consequences: ["Their military readiness rises", ...(rivals.length ? ["Rivals react with anger"] : [])] });
}

function governmentCollapse(w: WorldState) {
  const c = weighted(w, living(w).filter((x) => x.stats.democracy > 55 && x.stats.approval < 38 && x.id !== w.playerId), (x) => 45 - x.stats.approval);
  if (!c) return;
  applyAll(w, [stat(c.id, "stability", -4), stat(c.id, "approval", 50 - c.stats.approval)]);
  report(w, { headline: `Government of ${c.name} falls in no-confidence vote`, body: `Parliament in ${c.name} withdrew its support after months of crisis. A caretaker government will rule until new elections.`, countries: [c.id], category: "politics", major: big(c), consequences: ["Stability −4", "New government starts with fresh support"] });
}

function migrationCrisis(w: WorldState) {
  const src = weighted(w, living(w).filter((c) => c.stats.stability < 35 || w.wars.some((x) => x.defenders.includes(c.id))), (c) => 40 - c.stats.stability + c.stats.population / 20);
  if (!src) return;
  const hosts = (BORDERS[src.id] ?? []).filter((id) => w.countries[id]?.alive && !isAtWar(w, src.id, id)).slice(0, 3);
  if (!hosts.length) return;
  applyAll(w, hosts.flatMap((h) => [stat(h, "stability", -2), { type: "spend", country: h, pct: 0.5, label: "Hosting refugees" }]));
  report(w, { headline: `Hundreds of thousands flee ${src.name}`, body: `Refugees are crossing into ${hosts.map((h) => w.countries[h].name).join(", ")}. Reception centres are overwhelmed and governments call for international help.`, countries: [src.id, ...hosts], category: "society", major: hosts.some((h) => big(w.countries[h])) || hosts.length >= 2, consequences: ["Pressure on neighbouring countries", "Stability falls in host countries"] });
}

function borderClash(w: WorldState) {
  for (let i = 0; i < 20; i++) {
    const a = weighted(w, living(w), (c) => Math.sqrt(c.stats.gdp));
    if (!a) return;
    const nb = (BORDERS[a.id] ?? []).filter((id) => w.countries[id]?.alive && !isAtWar(w, a.id, id) && getRelation(w, a.id, id) < 30);
    if (!nb.length) continue;
    const b = w.countries[pick(w, nb)];
    applyAll(w, [...rel(a.id, b.id, -7), stat(a.id, "readiness", 3), stat(b.id, "readiness", 3)]);
    report(w, { headline: `Deadly clashes on the ${a.name}–${b.name} border`, body: `Soldiers exchanged fire at a disputed border post. Both governments blamed each other and moved reinforcements to the area.`, countries: [a.id, b.id], category: "military", major: big(a) || big(b), consequences: ["Relations −7", "Both sides raise readiness"] });
    return;
  }
}

function weaponsTest(w: WorldState) {
  const c = weighted(w, living(w).filter((x) => x.nuclear || x.stats.tech > 55), (x) => (x.nuclear ? 3 : 1) * (60 - Math.min(59, x.stats.democracy)));
  if (!c) return;
  const nb = (BORDERS[c.id] ?? []).filter((id) => w.countries[id]?.alive).slice(0, 4);
  const what = c.nuclear ? "an underground nuclear test" : "a long-range ballistic missile";
  applyAll(w, nb.flatMap((id): EngineAction[] => [{ type: "relation", from: id, to: c.id, delta: -4 }]));
  report(w, { headline: `${c.name} conducts ${what}`, body: `Seismic stations and satellites registered the test. ${nb.length ? `${nb.map((x) => w.countries[x].name).join(", ")} demanded an emergency UN session.` : "The UN Security Council will meet."}`, countries: [c.id, ...nb], category: "military", major: true, consequences: ["Neighbours' trust falls"] });
}

const MAJOR = [historicRapprochement, tradeMegaDeal, spaceMilestone, resourceDiscovery, summit, cyberWave, megaEvent, armsDeal, governmentCollapse, migrationCrisis, borderClash, weaponsTest];

/** Händelser som påverkar hela världen (väldigt ovanliga). Ingen sjukdom/pandemi. */
const GLOBAL = {
  oil: { headline: "Oil prices surge 60% as supply shock hits world markets", body: "A sudden supply disruption sent crude prices to multi-year highs. Importers face inflation; exporters enjoy a windfall.", cons: ["Inflation rises for importers", "Oil exporters gain"] },
  finance: { headline: "Global financial crisis: markets crash worldwide", body: "A wave of bank failures spread from major financial centers. Stock markets lost a quarter of their value in a week.", cons: ["Growth falls everywhere", "Unemployment rises"] },
  boom: { headline: "World markets hit record highs as trade booms", body: "Falling energy prices and strong demand lifted stock markets on every continent.", cons: ["Growth rises everywhere"] },
  food: { headline: "Global food crisis: grain prices double", body: "Droughts in several breadbaskets and export bans sent grain prices soaring. Poorer importers are hit hardest.", cons: ["Inflation rises", "Unrest in poorer countries"] },
  climate: { headline: "World leaders sign landmark climate accord", body: "After two weeks of talks, nearly every nation agreed on binding emission cuts and a fund for vulnerable countries.", cons: ["Relations improve slightly worldwide"] },
} as const;
const OIL = ["SAU", "RUS", "ARE", "KWT", "QAT", "IRQ", "NOR", "NGA", "AGO", "DZA", "KAZ", "IRN", "VEN", "OMN", "LBY"];

export function globalShock(w: WorldState, kind = pick(w, Object.keys(GLOBAL) as (keyof typeof GLOBAL)[])) {
  const acts: EngineAction[] = [];
  for (const c of living(w)) {
    const exporter = OIL.includes(c.id);
    if (kind === "oil") acts.push(stat(c.id, "inflation", exporter ? 0.3 : 1.2), stat(c.id, "gdpGrowth", exporter ? 0.8 : -0.6));
    if (kind === "finance") acts.push(stat(c.id, "gdpGrowth", -1 - c.stats.tradeOpenness / 150), stat(c.id, "unemployment", 0.8), stat(c.id, "approval", -3));
    if (kind === "boom") acts.push(stat(c.id, "gdpGrowth", 0.5 + c.stats.tradeOpenness / 300));
    if (kind === "food") acts.push(stat(c.id, "inflation", c.stats.gdp < 200 ? 2 : 0.6), ...(c.stats.gdp < 200 ? [stat(c.id, "stability", -2)] : []));
  }
  if (kind === "climate") {
    const pw = POWERS.filter((id) => w.countries[id]?.alive);
    for (const a of pw) for (const b of pw) if (a !== b) acts.push({ type: "relation", from: a, to: b, delta: 1 });
  }
  applyAll(w, acts);
  const t = GLOBAL[kind];
  const shown = POWERS.filter((id) => w.countries[id]?.alive && id !== w.playerId).slice(0, 3);
  addNews(w, { headline: t.headline, body: t.body, countries: shown, category: kind === "climate" ? "diplomacy" : "economy", importance: 3, breaking: true, consequences: ["Affects every country", ...t.cons] });
}

/** Anropas dagligen från dailyWorldEvents. */
export function majorWorldEvents(w: WorldState) {
  if (chance(w, 0.02)) pick(w, MAJOR)(w);
  if (chance(w, 0.0008)) globalShock(w);
}
