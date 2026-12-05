/**
 * Statskassan. Engångskostnader (arméer, anfall, bistånd, investeringar) läggs på statsskulden och syns i
 * en kostnadslogg – de blir inte permanenta underskott. Landets finansiella utrymme (0–100) räknas fram ur
 * skuld, underskott, nyliga utgifter, krig och inflation och styr vad landet orkar: med tom kassa blir nya
 * arméer färre och sämre, operationer dyrare och vissa saker omöjliga. Faller utrymmet för lågt tappar
 * marknaderna förtroendet: en skuldkris där spelaren måste spara, låna eller ställa in betalningarna.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays, daysBetween } from "./date";
import { getRelation, isAtWar } from "./relations";
import { chance, nextRandom } from "./rng";
import { clampStat, gdpPerCapita } from "./stats";
import type { Resource } from "./supply";
import { parseOffer } from "./talks";
import type { CountryId, ISODate, WorldState } from "./types";

export interface LedgerEntry { date: ISODate; label: string; /** % av BNP; positivt = utgift, negativt = intäkt. */ pct: number; /** Miljarder dollar. */ bn: number }

const r1 = (v: number) => Math.round(v * 10) / 10;

// ---------- Utgifter ----------

/** Dra en engångskostnad (% av BNP) från statskassan: skulden växer och utgiften loggas. Negativt = intäkt. */
export function spendRaw(w: WorldState, country: CountryId, pct: number, label: string): string {
  const c = w.countries[country];
  if (!c?.alive || !pct) return "";
  c.stats.debt = clampStat("debt", c.stats.debt + pct);
  const bn = (pct / 100) * c.stats.gdp;
  if (country === w.playerId) {
    const list = (w.ledger ??= []);
    list.push({ date: w.date, label, pct: r1(pct * 100) / 100, bn: Math.round(bn * 10) / 10 });
    if (list.length > 60) list.splice(0, list.length - 60);
  }
  return `${c.name}: ${pct > 0 ? "spent" : "received"} $${Math.abs(Math.round(bn * 10) / 10)} bn (${Math.abs(r1(pct * 100) / 100)}% of GDP) – ${label}`;
}

export const spend = (country: CountryId, pct: number, label: string): EngineAction => ({ type: "spend", country, pct, label });

/** Summa utgifter (% av BNP) senaste `days` dagarna enligt loggen (bara spelaren loggas). */
export function recentSpending(w: WorldState, country: CountryId, days = 180): number {
  if (country !== w.playerId) return 0;
  return (w.ledger ?? []).filter((e) => daysBetween(e.date, w.date) < days).reduce((s, e) => s + e.pct, 0);
}

// ---------- Finansiellt utrymme ----------

export type FiscalLevel = "healthy" | "stretched" | "strained" | "broke";
export interface FiscalRoom { score: number; level: FiscalLevel; reasons: string[] }

/** Hur mycket skuld landet bär utan att marknaderna oroar sig: startskulden eller ett tak efter rikedom. */
export function debtTolerance(w: WorldState, id: CountryId): number {
  const s = w.countries[id].stats;
  const pc = gdpPerCapita(s);
  return Math.max(w.debtBase?.[id] ?? s.debt, pc > 30000 ? 90 : pc > 10000 ? 70 : 50) + 10;
}

export function fiscalRoom(w: WorldState, id: CountryId): FiscalRoom {
  const s = w.countries[id]?.stats;
  if (!s) return { score: 50, level: "stretched", reasons: [] };
  const reasons: string[] = [];
  let score = 85;
  const over = s.debt - debtTolerance(w, id);
  if (over > 0) { score -= over * 0.9; reasons.push(`Debt ${Math.round(s.debt)}% of GDP – ${Math.round(over)} points above what markets accept`); }
  const deficit = -s.budgetBalance - 2;
  if (deficit > 0) { score -= deficit * 5; reasons.push(`Budget deficit ${r1(-s.budgetBalance)}% of GDP`); }
  const spent = recentSpending(w, id);
  if (spent > 0.3) { score -= spent * 7; reasons.push(`Spent ${r1(spent)}% of GDP on one-off costs in the last 6 months`); }
  if (isAtWar(w, id)) { score -= 8; reasons.push("War drains the treasury"); }
  if (s.inflation > 8) { score -= (s.inflation - 8) * 1.2; reasons.push(`High inflation (${r1(s.inflation)}%)`); }
  const dc = w.debtCrisis;
  if (dc && dc.country === id && dc.status === "defaulted" && dc.until > w.date) { score = Math.min(score, 30); reasons.push("We defaulted – nobody lends to us"); }
  if (dc && dc.country === id && dc.status === "active") { score = Math.min(score, 12); reasons.push("Debt crisis: markets have shut us out"); }
  if (s.budgetBalance > 0) score += Math.min(10, s.budgetBalance * 3);
  score = Math.max(0, Math.min(100, Math.round(score)));
  const level: FiscalLevel = score >= 60 ? "healthy" : score >= 35 ? "stretched" : score >= 15 ? "strained" : "broke";
  if (!reasons.length) reasons.push("Public finances are in order");
  return { score, level, reasons };
}

export const LEVEL_LABEL: Record<FiscalLevel, string> = { healthy: "Healthy", stretched: "Stretched", strained: "Strained", broke: "Empty" };

/** Hur kassaläget slår mot beslut: kostnader, storlek och kvalitet på nya trupper. */
export function fiscalFactors(w: WorldState, id: CountryId) {
  const f = fiscalRoom(w, id);
  const t = { healthy: [1, 1, 0, 0], stretched: [1.25, 0.75, 10, 4], strained: [1.6, 0.5, 22, 10], broke: [2.2, 0.3, 35, 18] }[f.level];
  return { room: f, cost: t[0], troops: t[1], training: t[2], morale: t[3] };
}

// ---------- Årsbudget ----------

export interface BudgetPlan {
  /** Skatter, % av BNP (−2…+2). */ tax: number;
  /** Välfärd och offentlig service. */ welfare: number;
  /** Försvarsbudget. */ defense: number;
  /** Investeringar i infrastruktur, forskning, utbildning. */ invest: number;
  /** Eftergifter för att vinna omröstningen. */ regional?: boolean; confidence?: boolean;
}
export const BUDGET_GAP_DAYS = 300;
export const BUDGET_RETRY_DAYS = 30;

export function budgetEffects(w: WorldState, id: CountryId, p: BudgetPlan) {
  const war = isAtWar(w, id);
  const balance = p.tax - p.welfare - p.defense - p.invest - (p.regional ? 0.2 : 0);
  return {
    balance: r1(balance * 10) / 10,
    approval: r1(-2.5 * Math.max(0, p.tax) - 1.2 * Math.min(0, p.tax) + 1.8 * p.welfare - (p.welfare < 0 ? 1.5 * -p.welfare : 0) + 0.4 * p.invest + (war ? 1.5 * p.defense : -0.6 * Math.max(0, p.defense))),
    growth: r1(-0.35 * p.tax + 0.15 * p.welfare + 0.12 * p.invest + 0.05 * p.defense),
    potential: Math.round((0.1 * p.invest - 0.04 * Math.max(0, p.tax)) * 100) / 100,
    defense: p.defense,
    readiness: Math.round(p.defense * 8),
    stability: r1((p.welfare < 0 ? 1.5 : 0.4) * p.welfare - (p.tax > 1 ? 1 : 0)),
    inflation: r1(Math.max(0, -balance) * 0.15),
  };
}

/** Stöd i parlamentet (%). Svaga regeringar, skattehöjningar och nedskärningar möter motstånd. */
export function budgetSupport(w: WorldState, id: CountryId, p: BudgetPlan): { support: number; decree: boolean; notes: string[] } {
  const s = w.countries[id].stats;
  const notes: string[] = [];
  let v = 48 + (s.approval - 50) * 0.5 + (s.stability - 50) * 0.15;
  const pain = Math.max(0, p.tax) * 6 + Math.max(0, -p.welfare) * 7 + Math.max(0, -p.defense) * (isAtWar(w, id) ? 8 : 2);
  const sweet = Math.max(0, -p.tax) * 3 + Math.max(0, p.welfare) * 3 + Math.max(0, p.invest) * 2;
  v += sweet - pain;
  const deficitAfter = -(s.budgetBalance + budgetEffects(w, id, p).balance);
  if (deficitAfter > 6) { v -= (deficitAfter - 6) * 2; notes.push("Fiscal hawks object to the size of the deficit"); }
  const room = fiscalRoom(w, id);
  if ((room.level === "strained" || room.level === "broke") && budgetEffects(w, id, p).balance > 0) { v += 6; notes.push("With an empty treasury many accept that savings are needed"); }
  if (p.regional) { v += 7; notes.push("Regional funds win over swing members (+0.2% of GDP)"); }
  if (p.confidence) { v += 9; notes.push("A confidence vote: if it fails, the government is badly damaged"); }
  if (pain > 8) notes.push("Tax rises and cuts are unpopular in parliament");
  return { support: Math.max(5, Math.min(95, Math.round(v))), decree: s.democracy < 35, notes };
}

export function budgetAvailable(w: WorldState, id: CountryId): { ok: boolean; reason?: string } {
  const last = w.budget?.passed;
  if (last && daysBetween(last, w.date) < BUDGET_GAP_DAYS) return { ok: false, reason: `This year's budget was passed on ${last}. Next budget from ${addDays(last, BUDGET_GAP_DAYS)}.` };
  const failed = w.budget?.failed;
  if (failed && daysBetween(failed, w.date) < BUDGET_RETRY_DAYS) return { ok: false, reason: `Parliament rejected the budget on ${failed}. A new proposal is possible from ${addDays(failed, BUDGET_RETRY_DAYS)}.` };
  return { ok: true };
}

const clampPlan = (p: BudgetPlan): BudgetPlan => {
  const c = (v: number) => Math.round(Math.max(-2, Math.min(2, v || 0)) * 2) / 2;
  return { tax: c(p.tax), welfare: c(p.welfare), defense: Math.max(-1, Math.min(1, c(p.defense))), invest: Math.max(-1, Math.min(1.5, c(p.invest))), regional: !!p.regional, confidence: !!p.confidence };
};

export function proposeBudget(w: WorldState, plan: BudgetPlan): { ok: boolean; error?: string; effect?: string; passed?: boolean; yes?: number } {
  const id = w.playerId, c = w.countries[id];
  const av = budgetAvailable(w, id);
  if (!av.ok) return { ok: false, error: av.reason };
  const p = clampPlan(plan);
  const e = budgetEffects(w, id, p);
  const sup = budgetSupport(w, id, p);
  const yes = sup.decree ? 100 : Math.max(0, Math.min(100, Math.round(sup.support + (nextRandom(w) - 0.5) * 8)));
  w.budget ??= {};
  if (!sup.decree && yes <= 50) {
    w.budget.failed = w.date;
    const acts: EngineAction[] = [{ type: "stat", country: id, stat: "approval", delta: p.confidence ? -8 : -2 }];
    if (p.confidence) acts.push({ type: "stat", country: id, stat: "stability", delta: -6 });
    applyAll(w, acts);
    addNews(w, { headline: `Parliament rejects ${c.name}'s budget`, body: `The government's budget was voted down (${yes}% in favor).${p.confidence ? " The defeat in a confidence vote has left the government badly weakened." : ""}`, countries: [id], category: "politics", importance: 2 });
    return { ok: true, passed: false, yes, effect: `The budget was rejected: ${yes}% voted in favor. A new proposal is possible in ${BUDGET_RETRY_DAYS} days.` };
  }
  w.budget.passed = w.date;
  w.budget.last = p;
  const acts: EngineAction[] = [
    { type: "stat", country: id, stat: "budgetBalance", delta: e.balance },
    { type: "stat", country: id, stat: "approval", delta: e.approval },
    { type: "stat", country: id, stat: "gdpGrowth", delta: e.growth },
    { type: "stat", country: id, stat: "potentialGrowth", delta: e.potential },
    { type: "stat", country: id, stat: "defenseSpending", delta: e.defense },
    { type: "stat", country: id, stat: "stability", delta: e.stability - (sup.decree && sup.support < 50 ? (50 - sup.support) / 8 : 0) },
    { type: "stat", country: id, stat: "inflation", delta: e.inflation },
  ];
  if (p.regional) acts.push(spend(id, 0.2, "Regional funds to pass the budget"));
  applyAll(w, acts);
  addNews(w, { headline: sup.decree ? `${c.name}'s government decrees new budget` : `${c.name} passes new budget`, body: `The budget changes the yearly balance by ${e.balance > 0 ? "+" : ""}${e.balance}% of GDP: taxes ${fmtD(p.tax)}, welfare ${fmtD(p.welfare)}, defense ${fmtD(p.defense)}, investment ${fmtD(p.invest)}.`, countries: [id], category: "economy", importance: 1 });
  return { ok: true, passed: true, yes, effect: sup.decree ? "The budget was enacted by decree." : `The budget passed with ${yes}% in favor. Yearly balance ${e.balance > 0 ? "+" : ""}${e.balance}% of GDP.` };
}
const fmtD = (v: number) => `${v > 0 ? "+" : ""}${v}%`;

// ---------- Skuldkris ----------

export interface Measure { id: string; label: string; saving: number; text: string; acts: (w: WorldState, id: CountryId) => EngineAction[]; available?: (w: WorldState, id: CountryId) => boolean }
const st = (country: CountryId, stat: string, delta: number): EngineAction => ({ type: "stat", country, stat, delta });

export const MEASURES: Measure[] = [
  { id: "vat", label: "Raise VAT", saving: 1, text: "Approval −4, growth −0.3, inflation +0.4", acts: (_, i) => [st(i, "approval", -4), st(i, "gdpGrowth", -0.3), st(i, "inflation", 0.4)] },
  { id: "welfare", label: "Cut welfare and pensions", saving: 1, text: "Approval −5, stability −3", acts: (_, i) => [st(i, "approval", -5), st(i, "stability", -3)] },
  { id: "wages", label: "Freeze public wages", saving: 0.5, text: "Approval −2; unions may strike (stability −2)", acts: (w, i) => [st(i, "approval", -2), ...(chance(w, 0.5) ? [st(i, "stability", -2)] : [])] },
  { id: "invest", label: "Postpone investments", saving: 0.7, text: "Long-term growth −0.15", acts: (_, i) => [st(i, "potentialGrowth", -0.15)] },
  { id: "defense", label: "Cut the defense budget", saving: 0.6, text: "Defense spending −0.6, readiness −6, allies are disappointed", available: (w, i) => w.countries[i].stats.defenseSpending > 1, acts: (w, i) => [st(i, "defenseSpending", -0.6), st(i, "readiness", -6), ...allyIds(w, i).map((a): EngineAction => ({ type: "relation", from: a, to: i, delta: -2 }))] },
  { id: "rich", label: "Tax the wealthy and corporations", saving: 0.5, text: "Growth −0.1; popular with voters, capital may leave", acts: (_, i) => [st(i, "gdpGrowth", -0.1), st(i, "approval", 1), st(i, "potentialGrowth", -0.03)] },
  { id: "privatize", label: "Sell state companies", saving: 0.4, text: "One-off income of 3% of GDP, approval −2", acts: (_, i) => [spend(i, -3, "Privatization revenue"), st(i, "approval", -2)] },
  { id: "aid", label: "Cut foreign aid", saving: 0.2, text: "Credibility −3", acts: (_, i) => [{ type: "credibility", country: i, delta: -3 }] },
];

const allyIds = (w: WorldState, id: CountryId) => [...new Set(w.treaties.filter((t) => t.members.includes(id) && t.type === "defense").flatMap((t) => t.members))].filter((x) => x !== id);

export interface Lender { id: CountryId; cover: number; demand: string }
export interface DebtCrisis {
  id: string;
  country: CountryId;
  started: ISODate;
  deadline: ISODate;
  status: "active" | "resolved" | "defaulted";
  /** Besparing som krävs för att återfå förtroendet, % av BNP per år. */
  target: number;
  saved: number;
  measures: string[];
  loans: { from: CountryId; cover: number; rate: number; years: number }[];
  talks: Record<CountryId, { rounds: number; log: { who: "us" | "them"; text: string }[]; closedUntil?: ISODate; done?: boolean }>;
  /** Hur länge en betalningsinställelse straffar. */
  until: ISODate;
}

export const DEBT_CRISIS_DAYS = 150;
/** Största andel av gapet som får lånas. */
export const LOAN_SHARE = 0.6;
export const covered = (d: DebtCrisis) => d.saved + d.loans.reduce((s, l) => s + l.cover, 0);

/** Kontroll en gång i månaden: tom kassa länge → marknaderna stänger. */
export function monthlyTreasury(w: WorldState): DebtCrisis | undefined {
  const id = w.playerId;
  contractPremiums(w);
  const d = w.debtCrisis;
  if (d?.status === "active") {
    const c = w.countries[id];
    applyAll(w, [st(id, "gdpGrowth", -0.25), st(id, "approval", -1.2), spend(id, c.stats.debt * 0.004, "Emergency interest on the debt")]);
    if (w.date >= d.deadline) defaultOnDebt(w, true);
    return;
  }
  if (d && daysBetween(d.started, w.date) < 720) return;
  const room = fiscalRoom(w, id);
  if (room.score >= 10) { w.lowRoomMonths = 0; return; }
  w.lowRoomMonths = (w.lowRoomMonths ?? 0) + 1;
  if (w.lowRoomMonths < 2) return;
  return startDebtCrisis(w);
}

/** Avtal från krisförhandlingar kostar sitt pristillägg varje månad så länge kontraktet löper. */
export function contractPremiums(w: WorldState) {
  const crisisOn = new Set((w.crises ?? []).filter((c) => c.status !== "ended").flatMap((c) => c.resources));
  let pct = 0;
  const names: string[] = [];
  for (const [key, deal] of Object.entries(w.deals ?? {})) {
    if (deal.until <= w.date || !deal.premium) continue;
    const [r, from] = key.split(":") as [Resource, CountryId];
    if (crisisOn.has(r)) continue; // under krisen ingår pristillägget i krisens kostnad
    const share = (w.supply?.[r] ?? []).find((l) => l.from === from)?.share ?? 0;
    if (!share) continue;
    pct += (share / 100) * (deal.premium / 100) * (IMPORT_BILL[r] / 12);
    names.push(w.countries[from]?.name ?? from);
  }
  if (pct > 0.005) spendRaw(w, w.playerId, Math.round(pct * 1000) / 1000, `Contract premiums (${names.join(", ")})`);
}
/** Ungefärlig årlig importnota per resurs, % av BNP. */
const IMPORT_BILL: Record<Resource, number> = { oil: 2.5, gas: 1.2, grain: 0.8, chips: 1.5 };

export function startDebtCrisis(w: WorldState): DebtCrisis {
  const id = w.playerId, c = w.countries[id];
  const target = Math.max(1.5, Math.min(4.5, r1(1 + Math.max(0, -c.stats.budgetBalance - 1) * 0.6)));
  const d: DebtCrisis = { id: `debt_${w.nextId++}`, country: id, started: w.date, deadline: addDays(w.date, DEBT_CRISIS_DAYS), status: "active", target, saved: 0, measures: [], loans: [], talks: {}, until: w.date };
  w.debtCrisis = d;
  w.lowRoomMonths = 0;
  addNews(w, { headline: `Markets lose faith in ${c.name}: borrowing costs soar`, body: `Investors are refusing to buy ${c.name}'s bonds after months of heavy spending. Without savings or a rescue loan the government may run out of money.`, countries: [id], category: "economy", importance: 3, breaking: true });
  return d;
}

export function lenders(w: WorldState): Lender[] {
  const id = w.playerId;
  return Object.values(w.countries)
    .filter((c) => c.alive && c.id !== id && c.stats.gdp > 400 && gdpPerCapita(c.stats) > 12000 && getRelation(w, c.id, id) >= 35 && !isAtWar(w, c.id))
    .sort((a, b) => b.stats.gdp - a.stats.gdp).slice(0, 6)
    .map((c) => ({ id: c.id, cover: loanCover(w, c.id), demand: lenderDesire(w, c.id) }))
    .filter((l) => l.cover >= 0.1 || w.debtCrisis?.talks[l.id]?.done);
}
function loanCover(w: WorldState, from: CountryId) {
  const d = w.debtCrisis;
  const max = (w.countries[from].stats.gdp / Math.max(1, w.countries[w.playerId].stats.gdp)) * 1.2;
  const target = d?.target ?? 3;
  const borrowed = d ? d.loans.reduce((x, l) => x + l.cover, 0) : 0;
  // Lån täcker högst 60 % av gapet totalt – resten måste sparas.
  return r1(Math.max(0, Math.min(max, target * 0.4, target * LOAN_SHARE - borrowed)));
}
function lenderDesire(w: WorldState, from: CountryId) {
  const rel = getRelation(w, from, w.playerId);
  const ally = allyIds(w, w.playerId).includes(from);
  return ally ? "reforms and a fair interest rate" : rel < 50 ? "political support, access for their companies and a high interest rate" : "reforms, a high interest rate and political support";
}

/** Förhandla om ett räddningslån. Långivaren vill ha ränta, reformer och politiska tjänster. */
export function loanTalk(w: WorldState, from: CountryId, text: string): { ok: boolean; error?: string; reply?: string; accepted?: boolean; effect?: string } {
  const d = w.debtCrisis;
  if (!d || d.status !== "active") return { ok: false, error: "There is no debt crisis" };
  const L = lenders(w).find((x) => x.id === from);
  const T = w.countries[from];
  if (!L || !T) return { ok: false, error: "They are not willing to lend to us" };
  const s = (d.talks[from] ??= { rounds: 0, log: [] });
  if (s.done) return { ok: false, error: `We already have a loan from ${T.name}` };
  if (s.closedUntil && s.closedUntil > w.date) return { ok: false, error: `${T.name} has broken off talks until ${s.closedUntil}` };
  const t = ` ${text.toLowerCase()} `;
  const o = parseOffer(text);
  const reform = /(reform|austerity|åtstram|spara|savings|cut spending|skära ner|budget discipline|budgetdisciplin|nedskärning)/.test(t);
  const base = /(base|military base|bas\b|baser|militärbas)/.test(t);
  const rate = o.premium ?? (t.match(/(\d+(?:[.,]\d+)?)\s*(percent|procent)?\s*(interest|ränta)/) ? parseFloat(t.match(/(\d+(?:[.,]\d+)?)/)![1]) : 0);
  s.log.push({ who: "us", text: text.trim() });
  const say = (r: string) => { s.log.push({ who: "them", text: r }); return r; };
  if (!rate && !reform && !base && !o.support && !o.rights && !o.sell && !o.years) {
    const r = say(`We could lend you about ${L.cover}% of your GDP. What do you offer? We want ${L.demand}.`);
    return { ok: true, reply: r };
  }
  s.rounds++;
  const rel = getRelation(w, from, w.playerId);
  const ally = allyIds(w, w.playerId).includes(from);
  const need = 45 + (60 - rel) * 0.7 - (ally ? 15 : 0) + Math.max(0, w.countries[w.playerId].stats.debt - debtTolerance(w, w.playerId)) * 0.15;
  const value = Math.min(8, rate) * 4 + (reform ? 18 : 0) + (base ? 14 : 0) + (o.support ? 10 : 0) + (o.rights ? 8 : 0) + (o.sell ? 5 : 0) + (o.years && o.years <= 5 ? 4 : 0) + d.measures.length * 4;
  if (value >= need) {
    s.done = true;
    const years = o.years ?? 5;
    const r = Math.max(1, Math.min(8, rate || 2));
    d.loans.push({ from, cover: L.cover, rate: r, years });
    const yearly = r1((L.cover * (r + 2)) / 10) / 10;
    const acts: EngineAction[] = [
      st(w.playerId, "budgetBalance", -yearly),
      { type: "schedule", days: years * 365, title: `Loan from ${T.name} repaid`, actions: [st(w.playerId, "budgetBalance", yearly)] },
      { type: "relation", from, to: w.playerId, delta: 3 },
    ];
    if (reform) acts.push(st(w.playerId, "approval", -2));
    if (base) acts.push({ type: "relation", from: w.playerId, to: from, delta: 4 }, st(w.playerId, "stability", -1));
    applyAll(w, acts);
    const reply = say(`Agreed. We lend you ${L.cover}% of your GDP over ${years} years at ${r}% interest${reform ? ", on condition of reforms" : ""}${base ? " and the base agreement" : ""}.`);
    addNews(w, { headline: `${T.name} agrees rescue loan for ${w.countries[w.playerId].name}`, body: `The loan covers about ${L.cover}% of GDP. Interest costs will weigh on the budget for ${years} years.`, countries: [from, w.playerId], category: "economy", importance: 2 });
    checkResolved(w);
    return { ok: true, accepted: true, reply, effect: `Loan agreed: covers ${L.cover}% of GDP; interest costs ${yearly}% of GDP per year for ${years} years` };
  }
  const ratio = value / need;
  let reply = ratio < 0.4 ? `That is not enough to risk our money. We want ${L.demand}.` : ratio < 0.8 ? `We are not there yet. ${rate < 4 ? "A higher interest rate" : reform ? "Political support" : "Credible reforms"} would help.` : `Almost. A little more and we can sign.`;
  if (s.rounds >= 4) { s.closedUntil = addDays(w.date, 45); reply += " We need time to consider. Come back later."; }
  return { ok: true, reply: say(reply) };
}

export function applyMeasure(w: WorldState, measureId: string): { ok: boolean; error?: string; effect?: string } {
  const d = w.debtCrisis;
  if (!d || d.status !== "active") return { ok: false, error: "There is no debt crisis" };
  const m = MEASURES.find((x) => x.id === measureId);
  if (!m) return { ok: false, error: "Unknown measure" };
  if (d.measures.includes(m.id)) return { ok: false, error: "Already decided" };
  if (m.available && !m.available(w, d.country)) return { ok: false, error: "Not possible for us" };
  d.measures.push(m.id);
  d.saved = r1(d.saved + m.saving);
  applyAll(w, [st(d.country, "budgetBalance", m.saving), ...m.acts(w, d.country)]);
  checkResolved(w);
  return { ok: true, effect: `${m.label}: budget +${m.saving}% of GDP per year. ${m.text}.` };
}

function checkResolved(w: WorldState) {
  const d = w.debtCrisis!;
  if (d.status !== "active" || covered(d) < d.target) return;
  d.status = "resolved";
  addNews(w, { headline: `Markets calm as ${w.countries[d.country].name} closes funding gap`, body: `Savings and loans have restored confidence. Borrowing costs are falling again.`, countries: [d.country], category: "economy", importance: 2 });
}

/** Ställ in betalningarna: skulden skrivs ned men landet blir en paria på kapitalmarknaden i tre år. */
export function defaultOnDebt(w: WorldState, forced = false): { ok: boolean; error?: string; effect?: string } {
  const d = w.debtCrisis;
  if (!d || d.status !== "active") return { ok: false, error: "There is no debt crisis" };
  const id = d.country, c = w.countries[id];
  d.status = "defaulted";
  d.until = addDays(w.date, 365 * 3);
  const acts: EngineAction[] = [
    spend(id, -c.stats.debt * 0.3, "Debt write-down after default"),
    st(id, "gdpGrowth", -4), st(id, "approval", -8), st(id, "stability", -8), st(id, "inflation", 6),
    { type: "credibility", country: id, delta: -20 },
    ...lenders(w).map((l): EngineAction => ({ type: "relation", from: l.id, to: id, delta: -10 })),
  ];
  applyAll(w, acts);
  addNews(w, { headline: `${c.name} defaults on its debt`, body: `${forced ? "Unable to find savings or lenders in time, " : ""}${c.name} has stopped paying its creditors. Banks are closed, the currency is collapsing and lenders vow to remember.`, countries: [id], category: "economy", importance: 3, breaking: true });
  return { ok: true, effect: `${c.name} defaulted: debt cut by 30%, but growth −4, approval −8, stability −8 and no credit for three years` };
}
