/**
 * Händelsesystemet: schemalagda händelser (med villkor) och självständiga världshändelser
 * som uppstår ur världens tillstånd. Ren regelbaserad kod – inga AI-anrop.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays } from "./date";
import { evaluateProposal } from "./interest";
import { startNegotiation } from "./negotiations";
import { chance, nextRandom, pick } from "./rng";
import { adjustBaseline, adjustMutual, getRelation, isAtWar } from "./relations";
import { BORDERS, LANDLOCKED } from "./scenario";
import { clampStat, militaryStrength } from "./stats";
import { inTruce } from "./war";
import type { CountryState, NewsItem, ScheduledEvent, WorldState } from "./types";

export function processScheduled(w: WorldState): string[] {
  const done: string[] = [];
  for (const ev of w.scheduled) {
    if (ev.status !== "pending" || ev.due > w.date) continue;
    if (!conditionHolds(w, ev)) { ev.status = "cancelled"; done.push(`Cancelled: ${ev.title}`); continue; }
    const res = applyAll(w, ev.actions);
    ev.status = "done";
    done.push(`${ev.title}${res.effects.length ? ": " + res.effects.slice(0, 3).join("; ") : ""}`);
  }
  if (w.scheduled.length > 300) w.scheduled = w.scheduled.filter((e) => e.status === "pending" || e.due > addDays(w.date, -365));
  return done;
}

function conditionHolds(w: WorldState, ev: ScheduledEvent): boolean {
  const c = ev.condition;
  if (!c) return true;
  if (c.kind === "country_alive") return !!w.countries[c.ref]?.alive && (!c.ref2 || !!w.countries[c.ref2]?.alive);
  if (c.kind === "not_at_war") return !isAtWar(w, c.ref, c.ref2);
  if (c.kind === "negotiation_open") return w.negotiations.some((n) => n.id === c.ref && (n.status === "open" || n.status === "countered"));
  return true;
}

const living = (w: WorldState) => Object.values(w.countries).filter((c) => c.alive);
const weighted = (w: WorldState, list: CountryState[], weight: (c: CountryState) => number) => {
  const total = list.reduce((s, c) => s + Math.max(0, weight(c)), 0);
  let r = nextRandom(w) * total;
  for (const c of list) { r -= Math.max(0, weight(c)); if (r <= 0) return c; }
  return list[list.length - 1];
};
const big = (c: CountryState) => c.stats.gdp > 1000;

/** Självständiga dagliga världshändelser. Returnerar nya nyheter. */
export function dailyWorldEvents(w: WorldState): NewsItem[] {
  const before = w.news.length ? w.news[0].id : null;
  elections(w);
  if (chance(w, 0.05)) naturalDisaster(w);
  if (chance(w, 0.04)) diplomaticIncident(w);
  if (chance(w, 0.03)) cooperation(w);
  if (chance(w, 0.02)) economicShock(w);
  if (chance(w, 0.025)) protests(w);
  if (chance(w, 0.012)) techBreakthrough(w);
  if (chance(w, 0.004)) coup(w);
  if (chance(w, 0.0015)) escalation(w);
  if (chance(w, 0.0015)) opportunisticWar(w);
  if (chance(w, 0.02)) warDevelopments(w);
  if (chance(w, 0.0012)) accession(w);
  if (chance(w, 0.003)) revolution(w);
  if (chance(w, 0.0005)) globalShock(w);
  const idx = before ? w.news.findIndex((n) => n.id === before) : w.news.length;
  return w.news.slice(0, idx < 0 ? 0 : idx);
}

function elections(w: WorldState) {
  for (const c of living(w)) {
    if (c.nextElection !== w.date) continue;
    const cycle = c.government === "presidential_republic" ? 4 : c.stats.democracy >= 60 ? 4 : 6;
    c.nextElection = addDays(w.date, Math.round(cycle * 365.25));
    if (c.stats.democracy < 35) {
      addNews(w, { headline: `${c.name} holds elections; ruling camp declared winner`, body: `Observers questioned the fairness of the vote in ${c.name}. The incumbent government remains in power.`, countries: [c.id], category: "election", importance: 1 });
      continue;
    }
    const pIncumbent = 0.2 + c.stats.approval / 100;
    if (chance(w, pIncumbent)) {
      applyAll(w, [{ type: "stat", country: c.id, stat: "approval", delta: 4 }, { type: "stat", country: c.id, stat: "stability", delta: 2 }]);
      addNews(w, { headline: `Incumbents re-elected in ${c.name}`, body: `Voters in ${c.name} returned the governing coalition to power with ${Math.round(40 + c.stats.approval / 5)}% of the vote.`, countries: [c.id], category: "election", importance: big(c) ? 2 : 1, consequences: ["Policy continuity expected"] });
    } else {
      const shift = (nextRandom(w) - 0.5) * 0.3;
      applyAll(w, [{ type: "alignment", country: c.id, delta: shift }, { type: "stat", country: c.id, stat: "approval", delta: 55 - c.stats.approval }]);
      const dir = shift > 0.05 ? "a more Western-oriented" : shift < -0.05 ? "a more sovereigntist, less Western-oriented" : "a centrist";
      addNews(w, { headline: `Opposition wins election in ${c.name}`, body: `${c.name} has voted for change. The incoming government campaigned on ${dir} foreign policy and economic reform.`, countries: [c.id], category: "election", importance: big(c) ? 3 : 2, consequences: ["New government", "Foreign policy may shift"] });
    }
  }
}

const DISASTERS: Record<string, string[]> = {
  Asia: ["earthquake", "typhoon", "severe flooding", "heatwave"],
  Americas: ["hurricane", "wildfires", "earthquake", "flooding"],
  Africa: ["drought", "flooding", "cyclone", "locust outbreak"],
  Europe: ["flooding", "heatwave", "wildfires", "storm"],
  Oceania: ["cyclone", "bushfires", "earthquake"],
};

function naturalDisaster(w: WorldState) {
  const c = weighted(w, living(w), (x) => Math.sqrt(x.stats.population) * (x.region === "Asia" ? 1.5 : 1));
  const options = (DISASTERS[c.region] ?? DISASTERS.Asia).filter((k) => !LANDLOCKED.has(c.id) || !/typhoon|hurricane|cyclone|storm/.test(k));
  const kind = pick(w, options.length ? options : ["severe flooding"]);
  const severity = nextRandom(w);
  const actions: EngineAction[] = [
    { type: "stat", country: c.id, stat: "gdpGrowth", delta: -(0.2 + severity * 1.2) },
    { type: "stat", country: c.id, stat: "stability", delta: -Math.round(1 + severity * 4) },
  ];
  // Vänligt sinnade länder skickar bistånd → bättre relationer.
  const donors = living(w).filter((d) => d.id !== c.id && d.stats.gdp > 300 && getRelation(w, c.id, d.id) > 55).slice(0, 4);
  for (const d of donors) actions.push({ type: "relation", from: c.id, to: d.id, delta: 2, lasting: 0.6 });
  applyAll(w, actions);
  addNews(w, {
    headline: `${cap(kind)} ${/s$/.test(kind) && !/locust/.test(kind) ? "hit" : "strikes"} ${c.name}`,
    body: `A ${severity > 0.7 ? "devastating" : "serious"} ${kind} has hit ${c.name}, disrupting the economy and displacing thousands.${donors.length ? ` ${donors.map((d) => d.name).join(", ")} pledged humanitarian aid.` : ""}`,
    countries: [c.id, ...donors.map((d) => d.id)], category: "disaster", importance: severity > 0.85 && c.stats.population > 30 ? 2 : 1,
    consequences: ["Lower growth", "Reduced stability"],
  });
}

/** Välj ett par med låg relation, gärna grannar eller rivaler. */
function tensePair(w: WorldState, max: number): [CountryState, CountryState] | null {
  for (let tries = 0; tries < 30; tries++) {
    const a = weighted(w, living(w), (x) => Math.sqrt(x.stats.gdp));
    const ids = w.relationIds.filter((id) => id !== a.id && getRelation(w, a.id, id) < max);
    if (ids.length) return [a, w.countries[pick(w, ids)]];
  }
  return null;
}

const INCIDENTS = [
  "expels diplomats from", "accuses of espionage", "summons the ambassador of", "condemns military drills by",
  "imposes visa restrictions on citizens of", "protests airspace violation by",
];

function diplomaticIncident(w: WorldState) {
  const p = tensePair(w, 35);
  if (!p) return;
  const [a, b] = p;
  const d = -Math.round(2 + nextRandom(w) * 5);
  adjustMutual(w, a.id, b.id, d);
  adjustBaseline(w, a.id, b.id, d / 2);
  const verb = pick(w, INCIDENTS);
  addNews(w, { headline: `${a.name} ${verb} ${b.name}`, body: `Relations between ${a.name} and ${b.name} deteriorated further after a new diplomatic dispute.`, countries: [a.id, b.id], category: "diplomacy", importance: big(a) && big(b) ? 2 : 1, consequences: [`Relations worsened (${d})`] });
}

function cooperation(w: WorldState) {
  for (let tries = 0; tries < 20; tries++) {
    const a = weighted(w, living(w), (x) => Math.sqrt(x.stats.gdp));
    const cands = w.relationIds.filter((id) => id !== a.id && getRelation(w, a.id, id) >= 52 && getRelation(w, a.id, id) < 75);
    if (!cands.length) continue;
    const b = w.countries[pick(w, cands)];
    const kind = pick(w, ["an energy cooperation agreement", "a defense-industrial partnership", "a joint research program", "an investment protection treaty", "a visa facilitation agreement", "an infrastructure financing deal"]);
    adjustMutual(w, a.id, b.id, 3);
    adjustBaseline(w, a.id, b.id, 2);
    adjustBaseline(w, b.id, a.id, 2);
    addNews(w, { headline: `${a.name} and ${b.name} sign ${kind.replace(/^an? /, "")}`, body: `${a.name} and ${b.name} signed ${kind}, deepening bilateral ties.`, countries: [a.id, b.id], category: "diplomacy", importance: 1, consequences: ["Relations improved (+3)"] });
    return;
  }
}

function economicShock(w: WorldState) {
  const c = weighted(w, living(w), (x) => 1 + Math.max(0, x.stats.debt - 100) / 60 + Math.max(0, x.stats.inflation - 10) / 5 + (x.stats.stability < 35 ? 2 : 0) + (x.stats.budgetBalance < -6 ? 1 : 0));
  const severe = (c.stats.debt > 120 && c.stats.inflation > 8) || c.stats.inflation > 25 || (c.stats.debt > 90 && c.stats.budgetBalance < -6);
  applyAll(w, [
    { type: "stat", country: c.id, stat: "gdpGrowth", delta: severe ? -3 : -1.2 },
    { type: "stat", country: c.id, stat: "approval", delta: severe ? -7 : -3 },
    { type: "stat", country: c.id, stat: "unemployment", delta: severe ? 1.5 : 0.5 },
  ]);
  addNews(w, {
    headline: severe ? `Financial crisis grips ${c.name}` : `${c.name} economy slows sharply`,
    body: severe ? `Investors fled ${c.name}'s bond market amid fears over debt sustainability and inflation. The currency fell to record lows.` : `Weak demand and tighter credit conditions pushed ${c.name} toward stagnation, official figures show.`,
    countries: [c.id], category: "economy", importance: severe && big(c) ? 3 : severe ? 2 : 1, consequences: ["Growth down", "Approval down"],
  });
}

function protests(w: WorldState) {
  const c = weighted(w, living(w), (x) => Math.max(0, 60 - x.stats.approval) + Math.max(0, 50 - x.stats.stability));
  const large = c.stats.approval < 35 && c.stats.stability < 45;
  applyAll(w, [{ type: "stat", country: c.id, stat: "stability", delta: large ? -4 : -1.5 }]);
  addNews(w, { headline: large ? `Mass protests sweep ${c.name}` : `Protests in ${c.capital || c.name} over living costs`, body: `Thousands took to the streets in ${c.name} demanding ${pick(w, ["economic relief", "an end to corruption", "political reform", "the government's resignation"])}.`, countries: [c.id], category: "society", importance: large && c.stats.population > 20 ? 2 : 1, consequences: ["Stability down"] });
}

function techBreakthrough(w: WorldState) {
  const c = weighted(w, living(w), (x) => Math.max(0, x.stats.tech - 55) ** 2);
  const field = pick(w, ["semiconductors", "fusion research", "battery storage", "artificial intelligence", "quantum computing", "biotechnology", "hypersonic propulsion"]);
  applyAll(w, [{ type: "stat", country: c.id, stat: "tech", delta: 1.5 }, { type: "stat", country: c.id, stat: "potentialGrowth", delta: 0.1 }]);
  addNews(w, { headline: `${c.name} announces breakthrough in ${field}`, body: `Researchers in ${c.name} reported a significant advance in ${field}, with potential economic and strategic implications.`, countries: [c.id], category: "technology", importance: 1, consequences: ["Technology level up"] });
}

function coup(w: WorldState) {
  const cands = living(w).filter((c) => c.stats.stability < 30 && c.stats.democracy < 55 && c.id !== w.playerId);
  if (!cands.length) return;
  const c = pick(w, cands);
  const ok = chance(w, 0.45);
  if (ok) {
    applyAll(w, [
      { type: "government", country: c.id, government: "military_junta" },
      { type: "stat", country: c.id, stat: "democracy", delta: -15 },
      { type: "stat", country: c.id, stat: "stability", delta: -8 },
      { type: "alignment", country: c.id, delta: -0.2 },
    ]);
  }
  addNews(w, { headline: ok ? `Military seizes power in ${c.name}` : `Coup attempt fails in ${c.name}`, body: ok ? `Soldiers detained the president of ${c.name} and suspended the constitution. Regional organizations condemned the takeover.` : `Loyalist forces in ${c.name} put down an attempted military takeover.`, countries: [c.id], category: "politics", importance: ok ? (c.stats.gdp > 200 ? 3 : 2) : 1, breaking: ok && c.stats.gdp > 200, consequences: ok ? ["Military government", "Democracy suspended"] : ["Stability shaken"] });
}

/** Mycket sällsynt: eskalering till krig mellan ärkefiender med gemensam gräns eller hög spänning. */
function escalation(w: WorldState) {
  const pairs: [CountryState, CountryState][] = [];
  for (const a of living(w)) for (const id of w.relationIds) {
    if (id <= a.id || id === w.playerId || a.id === w.playerId) continue;
    if (getRelation(w, a.id, id) < 8 && getRelation(w, id, a.id) < 8 && !isAtWar(w, a.id, id) && !inTruce(w, a.id, id)) pairs.push([a, w.countries[id]]);
  }
  if (!pairs.length) return;
  const [a, b] = pick(w, pairs);
  const ma = militaryStrength(a.stats, a.nuclear), mb = militaryStrength(b.stats, b.nuclear);
  const [att, def] = ma >= mb ? [a, b] : [b, a];
  // Demokratier inleder sällan krig; skyddade stater (starkare försvarsallierad) angrips inte.
  const shielded = w.treaties.some((t) => t.active && t.obligations.includes("mutual_defense") && t.members.includes(def.id) && t.members.some((m) => m !== def.id && militaryStrength(w.countries[m]?.stats ?? {}, false) > Math.max(ma, mb)));
  if (a.nuclear && b.nuclear || att.stats.democracy >= 60 || shielded || def.nuclear) {
    adjustMutual(w, a.id, b.id, -3);
    addNews(w, { headline: `Border clashes between ${a.name} and ${b.name}`, body: `Nuclear-armed rivals ${a.name} and ${b.name} exchanged fire along their frontier before international pressure forced a pause.`, countries: [a.id, b.id], category: "conflict", importance: 3 });
    return;
  }
  applyAll(w, [{ type: "war_declare", attacker: att.id, defender: def.id }]);
  addNews(w, { headline: `War breaks out: ${att.name} attacks ${def.name}`, body: `After months of escalating tension, ${att.name} launched military operations against ${def.name}. The international community called for an immediate ceasefire.`, countries: [att.id, def.id], category: "conflict", importance: 3, breaking: true, consequences: ["New war", "Regional instability"] });
}

/** Auktoritär stat med militärt övertag angriper en svag, fientlig granne utan starka allierade. */
function opportunisticWar(w: WorldState) {
  const cands: [CountryState, CountryState][] = [];
  for (const a of living(w)) {
    if (a.id === w.playerId || a.stats.democracy > 45 || isAtWar(w, a.id)) continue;
    const ma = militaryStrength(a.stats, false);
    if (ma < 35) continue;
    for (const bid of BORDERS[a.id] ?? []) {
      const b = w.countries[bid];
      if (!b?.alive || b.nuclear || isAtWar(w, bid) || getRelation(w, a.id, bid) > 22 || inTruce(w, a.id, bid)) continue;
      if (ma < militaryStrength(b.stats, false) * 1.6) continue;
      const protectedBy = w.treaties.some((t) => t.active && t.obligations.includes("mutual_defense") && t.members.includes(bid) && t.members.some((m) => m !== bid && militaryStrength(w.countries[m]?.stats ?? {}, false) > ma));
      if (!protectedBy) cands.push([a, b]);
    }
  }
  if (!cands.length) return;
  const [a, b] = pick(w, cands);
  applyAll(w, [{ type: "war_declare", attacker: a.id, defender: b.id }]);
  const war = w.wars[w.wars.length - 1];
  if (war) war.stance = { [a.id]: "offensive" };
  addNews(w, { headline: `${a.name} invades ${b.name}`, body: `${a.name} launched a full-scale invasion of ${b.name} after months of border disputes. Columns of armor crossed the frontier at dawn. ${b.name} has appealed for international help.`, countries: [a.id, b.id], category: "conflict", importance: 3, breaking: true, consequences: ["New war", "Refugee flows expected", "Calls for sanctions"] });
}

function warDevelopments(w: WorldState) {
  if (!w.wars.length) return;
  const war = pick(w, w.wars);
  const months = (Date.parse(w.date) - Date.parse(war.started)) / 2.6e9;
  const a = w.countries[war.attackers[0]], d = w.countries[war.defenders[0]];
  if (!a || !d) return;
  const involvesPlayer = [...war.attackers, ...war.defenders].includes(w.playerId);
  const talking = w.negotiations.some((n) => n.kind === "peace" && (n.status === "open" || n.status === "countered") && [n.proposer, ...n.parties].includes(a.id));
  if (!involvesPlayer && !talking && chance(w, 0.08 + Math.min(0.2, months / 300))) {
    const ev = evaluateProposal(w, a.id, d.id, "peace", { noise: false });
    startNegotiation(w, { kind: "peace", title: `${war.name} peace talks`, proposer: ev.score > 0 ? a.id : d.id, parties: [ev.score > 0 ? d.id : a.id] });
    addNews(w, { headline: `Peace talks announced in ${war.name}`, body: `Delegations from ${a.name} and ${d.name} agreed to meet under international mediation.`, countries: [a.id, d.id], category: "conflict", importance: 2 });
    return;
  }
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Kandidatländer ansluter till NATO eller EU när relationerna till medlemmarna är goda. */
const CANDIDATES: Record<string, string[]> = {
  eu: ["UKR", "MDA", "GEO", "SRB", "MNE", "ALB", "MKD", "BIH", "UNK", "ISL", "NOR", "CHE", "TUR", "ARM"],
  nato: ["UKR", "GEO", "BIH", "MDA", "IRL", "AUT", "CHE", "SRB", "UNK", "CYP", "MLT", "ARM", "AZE"],
};
function accession(w: WorldState) {
  const tid = pick(w, ["eu", "nato"]);
  const t = w.treaties.find((x) => x.id === tid && x.active);
  if (!t) return;
  const opts = CANDIDATES[tid].filter((id) => w.countries[id]?.alive && !t.members.includes(id) && !isAtWar(w, id) && id !== w.playerId);
  if (!opts.length) return;
  const c = w.countries[pick(w, opts)];
  const avg = t.members.reduce((s, m) => s + getRelation(w, m, c.id), 0) / t.members.length;
  const own = t.members.reduce((s, m) => s + getRelation(w, c.id, m), 0) / t.members.length;
  if (avg < 58 || own < 60 || c.alignment < 0.2 || (tid === "eu" && c.stats.democracy < 60)) {
    if (avg >= 50 && own >= 58 && chance(w, 0.4))
      addNews(w, { headline: `${c.name} formally applies to join ${t.short === "EU" ? "the EU" : t.short}`, body: `${c.name} submitted a membership application. Accession talks could take years.`, countries: [c.id], category: "treaty", importance: 2 });
    return;
  }
  applyAll(w, [{ type: "treaty_join", treatyId: t.id, country: c.id }, ...t.members.map((m) => ({ type: "relation" as const, from: m, to: c.id, delta: 5, mutual: true, lasting: 0.8 }))]);
  addNews(w, { headline: `${c.name} joins ${t.short === "EU" ? "the EU" : t.short}`, body: `After years of negotiations, ${c.name} became the newest member of the ${t.name}. ${tid === "nato" ? "Moscow condemned the enlargement." : "The bloc's leaders hailed a historic day."}`, countries: [c.id], category: "treaty", importance: 3, breaking: true, consequences: [tid === "nato" ? "New mutual defense commitment" : "Joins the single market", "Geopolitical map shifts"] });
  if (tid === "nato" && w.countries.RUS?.alive) adjustMutual(w, "RUS", c.id, -10);
}

/** Massprotester fäller en regering i ett instabilt land: ny regim, ny utrikespolitisk kurs. */
function revolution(w: WorldState) {
  const cands = living(w).filter((c) => c.stats.stability < 25 && c.stats.approval < 30 && c.id !== w.playerId);
  if (!cands.length) return;
  const c = pick(w, cands);
  const toDemocracy = chance(w, 0.5);
  applyAll(w, [
    { type: "government", country: c.id, government: toDemocracy ? "transitional" : "military_junta" },
    { type: "stat", country: c.id, stat: "democracy", delta: toDemocracy ? 15 : -12 },
    { type: "stat", country: c.id, stat: "stability", delta: 12 },
    { type: "stat", country: c.id, stat: "approval", delta: 30 },
    { type: "alignment", country: c.id, delta: (toDemocracy ? 1 : -1) * (0.2 + nextRandom(w) * 0.3) },
  ]);
  addNews(w, { headline: `Revolution in ${c.name}: government falls`, body: `After weeks of mass protests, the government of ${c.name} has collapsed. ${toDemocracy ? "A transitional council promised free elections within a year." : "The army stepped in and announced a national salvation council."}`, countries: [c.id], category: "politics", importance: 3, breaking: c.stats.population > 10, consequences: ["Regime change", "Foreign policy realignment"] });
}

/** Sällsynta globala chocker som påverkar alla länder. */
function globalShock(w: WorldState) {
  const kind = pick(w, ["oil", "finance", "pandemic"] as const);
  const all = living(w);
  for (const c of all) {
    const exporter = ["SAU", "RUS", "ARE", "KWT", "QAT", "IRQ", "NOR", "NGA", "AGO", "DZA", "KAZ", "IRN", "VEN", "OMN", "LBY"].includes(c.id);
    if (kind === "oil") { c.stats.inflation += exporter ? 0.3 : 1.2; c.stats.gdpGrowth += exporter ? 0.8 : -0.6; }
    if (kind === "finance") { c.stats.gdpGrowth -= 1 + c.stats.tradeOpenness / 150; c.stats.unemployment += 0.8; c.stats.approval -= 3; }
    if (kind === "pandemic") { c.stats.gdpGrowth -= 1.5; c.stats.stability -= 3; c.stats.budgetBalance -= 1; }
    for (const k of ["inflation", "gdpGrowth", "unemployment", "approval", "stability", "budgetBalance"]) c.stats[k] = clampStat(k, c.stats[k]);
  }
  const t = {
    oil: ["Oil prices surge 60% as supply shock hits world markets", "A sudden supply disruption sent crude prices to multi-year highs. Importers face inflation; exporters enjoy a windfall."],
    finance: ["Global financial crisis: markets crash worldwide", "A wave of bank failures spread from major financial centers. Stock markets lost a quarter of their value in a week."],
    pandemic: ["WHO declares new pandemic", "A fast-spreading respiratory virus has been detected on several continents. Governments are imposing travel restrictions."],
  }[kind];
  addNews(w, { headline: t[0], body: t[1], countries: [w.playerId], category: kind === "pandemic" ? "society" : "economy", importance: 3, breaking: true, consequences: ["Affects every country", "Growth falls"] });
}
