/**
 * Inrikespolitik för spelarens land:
 * - Valrörelse de sista 90 dagarna före ett val (demokratier): välj två profilfrågor, hålla möten i
 *   städer och svara i en tv-debatt. Hur väl valet går beror på regeringens resultat i just de frågorna.
 * - Protester och strejker som växer om de ignoreras. Spelaren kan förhandla, ge eftergifter,
 *   sätta in polis eller vänta – varje väg har sina följder.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { CITIES, placeName, provincePoint } from "./armies";
import { daysBetween } from "./date";
import { PROVINCE } from "./provinces";
import { isAtWar } from "./relations";
import { chance, nextRandom } from "./rng";
import { sideOf } from "./war";
import type { CountryId, ISODate, WorldState } from "./types";

// ---------- Valrörelse ----------

export type Issue = "economy" | "security" | "welfare" | "jobs" | "corruption" | "prices";
export const ISSUE_LABEL: Record<Issue, string> = { economy: "Economy and growth", security: "Security and defense", welfare: "Welfare and healthcare", jobs: "Jobs", corruption: "Clean government", prices: "Cost of living" };
export const CAMPAIGN_DAYS = 90;
export const MAX_RALLIES = 4;

export interface Campaign {
  election: ISODate;
  started: ISODate;
  issues: Issue[];
  rallies: string[];
  /** Debattsvar per fråga (index i svarslistan). */
  debate: number[];
}

/** Hur mycket en profilfråga hjälper (+) eller stjälper (−) utifrån regeringens resultat. */
export function issueAppeal(w: WorldState, issue: Issue): { value: number; why: string } {
  const s = w.countries[w.playerId].stats;
  const war = isAtWar(w, w.playerId);
  const clamp = (v: number) => Math.round(Math.max(-8, Math.min(9, v)) * 10) / 10;
  switch (issue) {
    case "economy": return { value: clamp((s.gdpGrowth - 1.5) * 3), why: `growth is ${s.gdpGrowth.toFixed(1)}%` };
    case "security": return { value: clamp(war ? 6 + (s.readiness - 50) / 10 : (s.readiness - 55) / 8), why: war ? "we are at war" : `readiness is ${Math.round(s.readiness)}` };
    case "welfare": return { value: clamp((s.stability - 55) / 6 + (s.budgetBalance < -5 ? -3 : 1)), why: s.budgetBalance < -5 ? "voters doubt we can pay for it" : `stability is ${Math.round(s.stability)}` };
    case "jobs": return { value: clamp((7 - s.unemployment) * 1.5), why: `unemployment is ${s.unemployment.toFixed(1)}%` };
    case "corruption": return { value: clamp((40 - s.corruption) / 5), why: `corruption index ${Math.round(s.corruption)}` };
    case "prices": return { value: clamp((5 - s.inflation) * 1.2), why: `inflation is ${s.inflation.toFixed(1)}%` };
  }
}

interface DebateQuestion { q: string; answers: { text: string; value: (w: WorldState) => number }[] }
const st = (w: WorldState) => w.countries[w.playerId].stats;
export const DEBATE: DebateQuestion[] = [
  { q: "Prices keep rising. What will you do about the cost of living?", answers: [
    { text: "Cut taxes on food and energy", value: (w) => (st(w).budgetBalance < -4 ? -2 : 3) },
    { text: "Stay the course – inflation is falling", value: (w) => (st(w).inflation < 4 ? 4 : -4) },
    { text: "Blame the central bank and global markets", value: () => 0 },
  ] },
  { q: "Is the country safe under your government?", answers: [
    { text: "Yes – we have invested in defense", value: (w) => (st(w).readiness > 55 ? 4 : -3) },
    { text: "We seek peace through diplomacy", value: (w) => (isAtWar(w, w.playerId) ? -3 : 3) },
    { text: "Attack the opposition's record instead", value: () => 1 },
  ] },
  { q: "Unemployment: what is your plan?", answers: [
    { text: "Point to the jobs we have created", value: (w) => (st(w).unemployment < 6 ? 4 : -3) },
    { text: "Promise a large public jobs program", value: (w) => (st(w).budgetBalance < -5 ? -2 : 2) },
    { text: "Training and education for the future", value: () => 1.5 },
  ] },
  { q: "The deficit is a burden on our children. Will you cut spending?", answers: [
    { text: "Yes – responsible budgets come first", value: (w) => (st(w).budgetBalance < -3 ? 3 : 0) },
    { text: "No – now is the time to invest", value: (w) => (st(w).gdpGrowth < 1 ? 3 : -1) },
    { text: "We already balanced the books", value: (w) => (st(w).budgetBalance > -2 ? 4 : -5) },
  ] },
];

export function campaignOf(w: WorldState): Campaign | null {
  const c = w.campaign;
  return c && c.election === w.countries[w.playerId].nextElection && c.election > w.date ? c : null;
}

/** Sannolikhet att vinna valet (0–1) och vad den bygger på. */
export function poll(w: WorldState): { chance: number; parts: { label: string; value: number }[] } {
  const s = st(w);
  const c = campaignOf(w);
  const parts: { label: string; value: number }[] = [{ label: `Government approval ${Math.round(s.approval)}`, value: 20 + s.approval - 50 }];
  if (c) {
    for (const i of c.issues) { const a = issueAppeal(w, i); parts.push({ label: `${ISSUE_LABEL[i]} (${a.why})`, value: a.value }); }
    if (c.rallies.length) parts.push({ label: `${c.rallies.length} rall${c.rallies.length === 1 ? "y" : "ies"}`, value: rallyValue(w, c) });
    const d = c.debate.reduce((sum, ans, q) => sum + (DEBATE[q]?.answers[ans]?.value(w) ?? 0), 0);
    if (c.debate.length) parts.push({ label: `TV debate (${c.debate.length}/${DEBATE.length} answered)`, value: Math.round(d * 10) / 10 });
  }
  const protests = activeProtests(w).filter((p) => p.size > 40).length;
  if (protests) parts.push({ label: "Ongoing protests", value: -3 * protests });
  const total = parts.reduce((x, p) => x + p.value, 0);
  return { chance: Math.max(0.05, Math.min(0.95, 0.5 + total / 100)), parts };
}

function rallyValue(w: WorldState, c: Campaign) {
  let v = 0;
  c.rallies.forEach((pid, i) => { const p = activeProtests(w).some((x) => x.pid === pid) ? -1 : 1.8; v += p * (1 - i * 0.15); });
  return Math.round(v * 10) / 10;
}

export function playerCities(w: WorldState, n = 10) {
  return CITIES.filter((c) => w.provinceOwner[c.pid] === w.playerId && !w.occupied[c.pid]).sort((a, b) => b.pop - a.pop).slice(0, n);
}

/** Daglig kontroll: valrörelsen startar 90 dagar före spelarens val. */
export function checkCampaign(w: WorldState): boolean {
  const c = w.countries[w.playerId];
  if (!c?.nextElection || c.stats.democracy < 35) return false;
  if (w.campaign?.election === c.nextElection) return false;
  if (daysBetween(w.date, c.nextElection) > CAMPAIGN_DAYS) return false;
  w.campaign = { election: c.nextElection, started: w.date, issues: [], rallies: [], debate: [] };
  addNews(w, { headline: `Election campaign begins in ${c.name}`, body: `Voters go to the polls on ${c.nextElection}. The government must choose what to campaign on.`, countries: [c.id], category: "election", importance: 2 });
  return true;
}

export function campaignAction(w: WorldState, a: { issues?: string[]; rally?: string; answer?: { q: number; a: number } }): { ok: boolean; error?: string; effect?: string } {
  const c = campaignOf(w);
  if (!c) return { ok: false, error: "There is no election campaign right now" };
  if (a.issues) {
    if (c.issues.length) return { ok: false, error: "Our campaign themes are already set" };
    const list = [...new Set(a.issues)].filter((x): x is Issue => x in ISSUE_LABEL).slice(0, 2);
    if (list.length !== 2) return { ok: false, error: "Choose two issues" };
    c.issues = list;
    return { ok: true, effect: `We campaign on ${list.map((x) => ISSUE_LABEL[x].toLowerCase()).join(" and ")}` };
  }
  if (a.rally) {
    if (c.rallies.length >= MAX_RALLIES) return { ok: false, error: `At most ${MAX_RALLIES} rallies` };
    if (w.provinceOwner[a.rally] !== w.playerId || c.rallies.includes(a.rally)) return { ok: false, error: "Not possible there" };
    if (c.rallies.length && daysBetween(w.rallyDate ?? w.date, w.date) < 7 && w.rallyDate) return { ok: false, error: "The next rally can be held a week after the last one" };
    c.rallies.push(a.rally);
    w.rallyDate = w.date;
    const unrest = activeProtests(w).some((x) => x.pid === a.rally);
    return { ok: true, effect: unrest ? `Rally in ${placeName(a.rally)} met by protesters – it did us more harm than good` : `Rally in ${placeName(a.rally)}: big crowds and good coverage` };
  }
  if (a.answer) {
    const { q, a: ans } = a.answer;
    if (q !== c.debate.length || !DEBATE[q]?.answers[ans]) return { ok: false, error: "Invalid answer" };
    if (daysBetween(w.date, c.election) > 30) return { ok: false, error: "The TV debate is held in the last 30 days before the election" };
    c.debate.push(ans);
    const v = DEBATE[q].answers[ans].value(w);
    return { ok: true, effect: v >= 3 ? "Strong answer – the studio audience applauds" : v > 0 ? "A solid answer" : v === 0 ? "A safe but forgettable answer" : "That answer backfired – commentators call it a mistake" };
  }
  return { ok: false, error: "Nothing to do" };
}

/** Används på valdagen i stället för den vanliga sannolikheten. */
export function playerElectionChance(w: WorldState, id: CountryId): number | null {
  if (id !== w.playerId) return null;
  return poll(w).chance;
}

// ---------- Protester ----------

export type ProtestCause = "cuts" | "prices" | "war" | "jobs" | "corruption";
export const CAUSE_LABEL: Record<ProtestCause, string> = { cuts: "spending cuts", prices: "rising prices", war: "the war", jobs: "job losses", corruption: "corruption" };
export interface Protest { id: string; pid: string; cause: ProtestCause; size: number; started: ISODate; status: "active" | "ended"; spread?: boolean; outcome?: string }
export const MAX_PROTESTS = 3;
export type ProtestResponse = "talk" | "concede" | "police" | "ignore";

export const activeProtests = (w: WorldState) => (w.protests ?? []).filter((p) => p.status === "active");

export const CONCESSION: Record<ProtestCause, string> = {
  cuts: "Reverse part of the cuts (budget −0.3% of GDP a year)",
  prices: "Subsidize food and energy (one-off 0.4% of GDP)",
  war: "Open a public inquiry into the war effort (0.1% of GDP)",
  jobs: "Launch a jobs program (one-off 0.5% of GDP)",
  corruption: "Fire the accused ministers (stability −1)",
};

export function responseView(w: WorldState, p: Protest, r: ProtestResponse): string {
  const dem = st(w).democracy >= 60;
  switch (r) {
    case "talk": return "Meet the organizers: the protest shrinks by about a third; costs 0.1% of GDP; may fail";
    case "concede": return `${CONCESSION[p.cause]}. Ends the protest, approval +2`;
    case "police": return dem ? "Clear the streets: protest shrinks, but approval −4 and credibility −3, and it may backfire" : "Crack down: the protest ends; stability −1, credibility −1";
    case "ignore": return "Wait it out: it may fade, or grow and spread";
  }
}

function causeFor(w: WorldState): ProtestCause {
  const s = st(w);
  const opts: [ProtestCause, number][] = [
    ["cuts", (w.debtCrisis?.measures.length ?? 0) * 3 + (w.budget?.last && (w.budget.last.welfare < 0 || w.budget.last.tax > 0) ? 3 : 0)],
    ["prices", Math.max(0, s.inflation - 4)],
    ["war", isAtWar(w, w.playerId) ? 3 + exhaustion(w) / 20 : 0],
    ["jobs", Math.max(0, s.unemployment - 6)],
    ["corruption", Math.max(0, s.corruption - 40) / 10],
  ];
  const total = opts.reduce((x, o) => x + o[1], 0);
  if (total <= 0) return "prices";
  let r = nextRandom(w) * total;
  for (const [c, v] of opts) { r -= v; if (r <= 0) return c; }
  return opts[0][0];
}
const exhaustion = (w: WorldState) => { const war = w.wars.find((x) => sideOf(x, w.playerId) >= 0); return war ? war.exhaustion?.[sideOf(war, w.playerId) as 0 | 1] ?? 0 : 0; };

/** Månatligt: nya protester när läget är dåligt; pågående växer om de lämnas åt sig själva. */
export function monthlyProtests(w: WorldState): Protest | null {
  const s = st(w);
  const p = w.playerId;
  const acts: EngineAction[] = [];
  for (const x of activeProtests(w)) {
    // Efter ett halvår tröttnar rörelsen och krymper av sig själv.
    const old = daysBetween(x.started, w.date) > 180;
    x.size = Math.min(100, x.size + (old ? -12 : 7 + (s.approval < 35 ? 5 : 0) - (s.approval > 60 ? 6 : 0)) + (nextRandom(w) - 0.5) * 6);
    if (x.size < 10) { x.status = "ended"; x.outcome = "faded"; continue; }
    if (x.size > 60) acts.push({ type: "stat", country: p, stat: "stability", delta: -1.5 }, { type: "stat", country: p, stat: "gdpGrowth", delta: -0.05 }, { type: "stat", country: p, stat: "approval", delta: -0.8 });
    if (x.size >= 85 && !x.spread && activeProtests(w).length < MAX_PROTESTS) {
      x.spread = true;
      const next = PROVINCE[x.pid].n.find((n) => w.provinceOwner[n] === p && !activeProtests(w).some((y) => y.pid === n));
      if (next) { startProtest(w, next, x.cause, 35); addNews(w, { headline: `Protests over ${CAUSE_LABEL[x.cause]} spread to ${placeName(next)}`, body: "The movement is growing.", countries: [p], category: "politics", importance: 2 }); }
    }
  }
  applyAll(w, acts);
  if (activeProtests(w).length >= 2) return null;
  if ((w.protests ?? []).some((x) => daysBetween(x.started, w.date) < 60)) return null;
  const pr = 0.03 + Math.max(0, 45 - s.approval) * 0.008 + Math.max(0, s.inflation - 8) * 0.01 + Math.max(0, s.unemployment - 9) * 0.01 + (w.debtCrisis?.status === "active" ? 0.15 : 0) + exhaustion(w) / 400;
  if (!chance(w, Math.min(0.45, pr))) return null;
  const cities = playerCities(w, 6);
  if (!cities.length) return null;
  const city = cities[Math.floor(nextRandom(w) * cities.length)];
  const cause = causeFor(w);
  const pt = startProtest(w, city.pid, cause, 25 + nextRandom(w) * 20);
  addNews(w, { headline: `Thousands protest ${CAUSE_LABEL[cause]} in ${city.name}`, body: `Demonstrators and unions in ${city.name} demand that the government act on ${CAUSE_LABEL[cause]}.`, countries: [p], category: "politics", importance: 2 });
  return pt;
}

function startProtest(w: WorldState, pid: string, cause: ProtestCause, size: number): Protest {
  const pt: Protest = { id: `pr_${w.nextId++}`, pid, cause, size: Math.round(size), started: w.date, status: "active" };
  (w.protests ??= []).push(pt);
  if (w.protests.length > 30) w.protests.splice(0, w.protests.length - 30);
  return pt;
}

export function respondProtest(w: WorldState, id: string, r: ProtestResponse): { ok: boolean; error?: string; effect?: string } {
  const x = activeProtests(w).find((p) => p.id === id);
  if (!x) return { ok: false, error: "That protest is over" };
  const p = w.playerId;
  const dem = st(w).democracy >= 60;
  const acts: EngineAction[] = [];
  let effect = "";
  const city = placeName(x.pid);
  switch (r) {
    case "talk": {
      acts.push({ type: "spend", country: p, pct: 0.1, label: `Talks with protesters in ${city}` });
      if (chance(w, x.cause === "war" ? 0.45 : 0.75)) { x.size -= 35; acts.push({ type: "stat", country: p, stat: "approval", delta: 1 }); effect = `Talks in ${city} calmed the protest`; }
      else { x.size += 5; effect = `Talks in ${city} broke down – the organizers walked out`; }
      break;
    }
    case "concede": {
      const c: Record<ProtestCause, EngineAction[]> = {
        cuts: [{ type: "stat", country: p, stat: "budgetBalance", delta: -0.3 }],
        prices: [{ type: "spend", country: p, pct: 0.4, label: "Price subsidies after protests" }, { type: "stat", country: p, stat: "inflation", delta: -0.2 }],
        war: [{ type: "spend", country: p, pct: 0.1, label: "Public inquiry into the war" }],
        jobs: [{ type: "spend", country: p, pct: 0.5, label: "Jobs program after protests" }, { type: "stat", country: p, stat: "unemployment", delta: -0.3 }],
        corruption: [{ type: "stat", country: p, stat: "corruption", delta: -3 }, { type: "stat", country: p, stat: "stability", delta: -1 }],
      };
      acts.push(...c[x.cause], { type: "stat", country: p, stat: "approval", delta: 2 });
      x.size = 0; effect = `Concession in ${city}: ${CONCESSION[x.cause].toLowerCase()}`;
      break;
    }
    case "police": {
      if (dem) {
        acts.push({ type: "stat", country: p, stat: "approval", delta: -4 }, { type: "credibility", country: p, delta: -3 });
        if (chance(w, 0.35)) { x.size = Math.min(100, x.size + 30); effect = `Police violence in ${city} on camera – the protests grow`; addNews(w, { headline: `Clashes in ${city} as police break up protest`, body: "Images of the crackdown spread widely.", countries: [p], category: "politics", importance: 2 }); }
        else { x.size -= 60; effect = `Police cleared the streets of ${city}`; }
      } else { acts.push({ type: "stat", country: p, stat: "stability", delta: -1 }, { type: "credibility", country: p, delta: -1 }); x.size = 0; effect = `Security forces ended the protest in ${city}`; }
      break;
    }
    case "ignore": effect = `We let the protest in ${city} run its course`; break;
  }
  applyAll(w, acts);
  if (x.size <= 10) { x.status = "ended"; x.outcome = r; }
  x.size = Math.max(0, Math.round(x.size));
  return { ok: true, effect };
}

export function protestPoints(w: WorldState): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features: activeProtests(w).map((x) => {
    const pt = provincePoint(x.pid);
    return { type: "Feature", properties: { id: x.id, r: 5 + x.size / 10 }, geometry: { type: "Point", coordinates: [pt.x, pt.y] } };
  }) };
}

