/**
 * Kostnader och följder för militära beslut. Samma beräkning används av bekräftelserutan (som visar
 * följderna innan spelaren bestämmer sig) och av motorn (som drar dem) – det som visas är det som händer.
 * Upprepning blir allt dyrare och verkar allt sämre, så att det inte lönar sig att spamma.
 */
import { addDays, daysBetween } from "./date";
import { troopTarget } from "./armies";
import { arsenalOf, doctrine, industryLeft, upkeepOf } from "./forces";
import { isAtWar } from "./relations";
import { sideOf } from "./war";
import { LEVEL_LABEL, fiscalFactors } from "./treasury";
import type { Army, CountryId, WorldState } from "./types";

export type UsageKind = "recruit" | "strike" | "spy" | "mobilize" | "peace" | "coalition";

/** Antal gånger landet gjort detta de senaste `days` dagarna (valfritt mot ett visst mål). */
export function usage(w: WorldState, country: CountryId, kind: UsageKind, days: number, target?: CountryId): number {
  const list = w.usage?.[`${country}:${kind}${target ? ":" + target : ""}`] ?? [];
  return list.filter((d) => daysBetween(d, w.date) < days).length;
}
export function recordUsage(w: WorldState, country: CountryId, kind: UsageKind, target?: CountryId) {
  const u = (w.usage ??= {});
  for (const key of [`${country}:${kind}`, ...(target ? [`${country}:${kind}:${target}`] : [])]) {
    u[key] = [...(u[key] ?? []).filter((d) => daysBetween(d, w.date) < 400), w.date];
  }
}

export interface Consequence { text: string; tone: "bad" | "warn" | "info" }
export interface Terms {
  title: string;
  question: string;
  consequences: Consequence[];
  /** Satt om beslutet inte går att genomföra (förklaring). */
  blocked?: string;
  /** Extra varning när det börjar bli dåligt. */
  warning?: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** Rader som förklarar hur kassaläget påverkar ett beslut. */
function fiscalLines(f: ReturnType<typeof fiscalFactors>, full?: number, size?: number): Consequence[] {
  if (f.room.level === "healthy") return [];
  const out: Consequence[] = [{ text: `Treasury ${LEVEL_LABEL[f.room.level].toLowerCase()} (${f.room.score}/100): everything costs ${Math.round((f.cost - 1) * 100)}% more`, tone: f.room.level === "broke" ? "bad" : "warn" }];
  if (full && size && size < full) out.push({ text: `Only ${Math.round(size)}k instead of ${Math.round(full)}k troops, with poor training and equipment – we cannot afford more`, tone: "bad" });
  return out;
}
const defendingNow = (w: WorldState, c: CountryId) => w.wars.some((x) => x.defenders.includes(c));

// ---------- Ny armé ----------

export interface RecruitOptions { size?: number; equip?: number; name?: string }

/**
 * Kostnad och följder för en ny armé: antal soldater och utrustningsgrad (0–100 %). Utrustningen tas ur
 * vapenlagret; det som fattas köps av den egna industrin om den har kapacitet kvar i år, annars går det inte.
 * Inget tak per år, men varje armé inom tolv månader kostar mer och väcker mer motstånd hemma och utomlands.
 */
export function recruitTerms(w: WorldState, country: CountryId, opt: RecruitOptions = {}) {
  const c = w.countries[country];
  const n = usage(w, country, "recruit", 365);
  const troops = (w.armies ?? []).filter((a) => a.owner === country).reduce((s, a) => s + a.size, 0);
  const target = troopTarget(w, country);
  const f = fiscalFactors(w, country);
  const d = doctrine(w, country);
  const base = Math.max(2, Math.min(target * 0.12, c.stats.population * 8));
  const full = base * d.mass;
  const maxSize = Math.max(1, Math.round(base * 1.6 * d.mass * f.troops * 10) / 10);
  const def = Math.max(1, full * f.troops);
  const size = Math.max(1, Math.min(maxSize, opt.size ?? def));
  const stock = arsenalOf(w, country), industry = industryLeft(w, country);
  const available = stock + industry;
  const equip = Math.round(Math.max(0, Math.min(100, opt.equip ?? Math.min(d.typical, Math.floor((available / size) * 100)))));
  const units = (size * equip) / 100;
  const fromStock = Math.min(stock, units);
  const fromIndustry = Math.min(industry, units - fromStock);
  const missing = Math.max(0, units - fromStock - fromIndustry);
  const esc = 1 + n * 0.35;
  const soldiersBn = size * d.wage * esc * f.cost;
  const equipBn = fromIndustry * d.unitPrice * f.cost;
  const costBn = soldiersBn + equipBn;
  const costPct = (costBn / Math.max(1, c.stats.gdp)) * 100;
  const growth = ((size * 1000) / Math.max(1, c.stats.population * 1e6)) * 100 * 2.5 * (1 + n * 0.5);
  const defending = defendingNow(w, country);
  const scale = Math.sqrt(size / Math.max(1, def));
  const approval = (3 + 2 * n) * scale * (defending ? 0.5 : 1);
  const stability = (1 + n) * Math.min(1.5, scale);
  let blocked: string | undefined;
  if (troops + size > target * 1.6) blocked = "Our manpower is exhausted – there are not enough fit, trained people left to form another army of that size.";
  else if (missing > 0.05) blocked = `Not enough equipment: ${Math.round(units)} units needed, ${Math.round(stock)} in the arsenal and ${Math.round(industry)} our industry can still deliver this year. Buy or import ${Math.ceil(missing)} more units – or lower the equipment level.`;
  const war = isAtWar(w, country);
  const neighbors = defending ? 0 : war ? 1 + n : 2 + n;
  const world = defending ? 0 : Math.round((war ? 0.5 * n : 0.5 + 0.5 * n + (size > full * 1.2 ? 0.5 : 0)) * 10) / 10;
  const army = { id: "new", owner: country, size, equip } as Army;
  return { n, size, full, def, maxSize, equip, units, fromStock, fromIndustry, missing, available, costPct, costBn, soldiersBn, equipBn, upkeep: upkeepOf(w, army), growth, approval, stability, blocked, fiscal: f, neighbors, world, doctrine: d };
}

const fmtPct = (v: number) => (v < 0.1 ? Math.round(v * 100) / 100 : r1(v));

export function recruitView(w: WorldState, country: CountryId, opt: RecruitOptions = {}): Terms {
  const t = recruitTerms(w, country, opt);
  return {
    title: "Raise a new army",
    question: `Conscript about ${Math.round(t.size)}k people into a new army, ${t.equip}% equipped?`,
    blocked: t.blocked,
    warning: t.n >= 1 ? `Army number ${t.n + 1} in twelve months: ${Math.round(t.n * 35)}% higher costs and stronger reactions at home and abroad.` : undefined,
    consequences: [
      { text: `Costs about $${r1(t.costBn)} bn (${fmtPct(t.costPct)}% of GDP) – added to the debt: soldiers $${r1(t.soldiersBn)} bn, new equipment $${r1(t.equipBn)} bn`, tone: "bad" },
      ...(t.fromStock ? [{ text: `${Math.round(t.fromStock)} units of equipment taken from the arsenal`, tone: "info" as const }] : []),
      { text: `Upkeep about $${r1(t.upkeep)} bn a year while the army exists`, tone: "warn" },
      { text: `Economic growth −${r1(t.growth)} points: workers leave farms and factories`, tone: "bad" },
      { text: `Government approval −${r1(t.approval)} – conscription is unpopular${defendingNow(w, country) ? " (less so while defending the homeland)" : ""}`, tone: "bad" },
      { text: `Stability −${r1(t.stability)}`, tone: "bad" },
      ...fiscalLines(t.fiscal, t.full, Math.min(t.size, t.def)),
      ...(t.neighbors ? [{ text: `Neighbors see a military build-up: relations −${t.neighbors}`, tone: "bad" as const }] : []),
      ...(t.world ? [{ text: `The rest of the world grows wary: relations −${t.world} with every country`, tone: "bad" as const }] : []),
      { text: t.equip < 40 ? "Poorly equipped recruits: weak in battle, suffer heavy losses" : "Recruits are untrained: low morale and no experience – weak in battle for months", tone: "warn" },
      { text: `${t.n} new armies raised in the last 12 months – each one costs more`, tone: "info" },
    ],
  };
}

// ---------- Flyganfall ----------

export const STRIKE_SOFT_LIMIT = 5;

export function strikeTerms(w: WorldState, from: CountryId, to: CountryId) {
  const F = w.countries[from];
  const n = usage(w, from, "strike", 30);
  const f = fiscalFactors(w, from);
  const costPct = ((0.4 + F.stats.gdp * 0.0005) / Math.max(1, F.stats.gdp)) * 100 * (1 + 0.5 * n) * f.cost;
  const hit = Math.max(0.1, Math.min(0.85, 0.4 + F.stats.tech / 250 - 0.07 * n));
  const damage = (n < STRIKE_SOFT_LIMIT ? 1 : 0.5 ** (n - STRIKE_SOFT_LIMIT + 1)) * (f.room.level === "broke" ? 0.6 : f.room.level === "strained" ? 0.85 : 1);
  const readiness = n < STRIKE_SOFT_LIMIT ? 0.5 : 2;
  const civilian = Math.min(0.6, 0.2 + 0.05 * n);
  return { n, costPct, hit, damage, readiness, civilian, rally: n >= 3, fiscal: f, credibility: defendingNow(w, from) ? 0 : 1, war: w.wars.find((x) => sideOf(x, from) >= 0 && sideOf(x, to) >= 0 && sideOf(x, from) !== sideOf(x, to)) };
}

export function strikeView(w: WorldState, from: CountryId, to: CountryId): Terms {
  const t = strikeTerms(w, from, to);
  const name = w.countries[to]?.name ?? to;
  return {
    title: "Air strike",
    question: `Are you sure you want to launch air strikes on ${name}?`,
    blocked: t.war ? undefined : `We are not at war with ${name}.`,
    warning: t.n >= STRIKE_SOFT_LIMIT ? `${t.n} strikes in 30 days: munitions are running out and the enemy has adapted – effect is now ${Math.round(t.damage * 100)}% at most.` : t.n >= 3 ? "Repeated strikes harden the enemy's resolve." : undefined,
    consequences: [
      { text: `Costs about ${r1(t.costPct)}% of GDP in munitions and fuel`, tone: "bad" },
      { text: `${Math.round(t.hit * 100)}% chance to hit their strongest army${t.damage < 1 ? ` (reduced effect: ${Math.round(t.damage * 100)}%)` : ""}`, tone: "info" },
      { text: `${Math.round(t.civilian * 100)}% risk of civilian casualties: lost credibility and anger from their friends`, tone: "bad" },
      { text: `Military readiness −${t.readiness} (stockpiles)${t.n >= STRIKE_SOFT_LIMIT ? " – stockpiles are nearly empty" : ""}`, tone: "bad" },
      { text: "Our war exhaustion rises slightly", tone: "warn" },
      ...(t.credibility ? [{ text: `Credibility −${t.credibility}: we are the side doing the bombing`, tone: "bad" as const }] : []),
      ...fiscalLines(t.fiscal),
      ...(t.fiscal.room.level === "broke" || t.fiscal.room.level === "strained" ? [{ text: "We cannot pay for enough precision munitions – less damage", tone: "bad" as const }] : []),
      ...(t.rally ? [{ text: "Their population rallies: their war exhaustion falls", tone: "bad" as const }] : []),
      { text: `${t.n} strike${t.n === 1 ? "" : "s"} in the last 30 days; after ${STRIKE_SOFT_LIMIT} they become far less effective and much more costly`, tone: "info" },
    ],
  };
}

// ---------- Spionage ----------

export function spyTerms(w: WorldState, from: CountryId, to: CountryId) {
  const n = usage(w, from, "spy", 30, to);
  const F = w.countries[from], T = w.countries[to];
  const success = Math.max(0.08, Math.min(0.85, 0.5 + (F.stats.tech - T.stats.tech) / 150 - 0.07 * n - (T.stats.democracy < 30 ? 0.08 : 0)));
  const exposure = Math.min(0.9, 0.2 + 0.1 * n);
  const f = fiscalFactors(w, from);
  const costPct = 0.02 * (1 + n) * f.cost;
  const poor = f.room.level === "broke" ? 0.12 : f.room.level === "strained" ? 0.05 : 0;
  return { n, success: Math.max(0.05, success - poor), exposure, fiscal: f, exposureIfFail: Math.min(0.95, 0.55 + 0.1 * n), costPct };
}

export function spyView(w: WorldState, from: CountryId, to: CountryId, label: string): Terms {
  const t = spyTerms(w, from, to);
  const name = w.countries[to]?.name ?? to;
  return {
    title: label,
    question: `Order a covert operation against ${name}?`,
    warning: t.n >= 2 ? `${t.n} operations against ${name} in 30 days – their counter-intelligence is on alert.` : undefined,
    consequences: [
      { text: `${Math.round(t.success * 100)}% chance of success`, tone: "info" },
      { text: `${Math.round(t.exposure * 100)}% risk of exposure if it succeeds, ${Math.round(t.exposureIfFail * 100)}% if it fails`, tone: "bad" },
      { text: "If exposed: relations with them fall sharply, our credibility drops and it becomes world news", tone: "bad" },
      { text: `Costs ${r1(t.costPct)}% of GDP`, tone: "warn" },
      ...fiscalLines(t.fiscal),
    ],
  };
}

// ---------- Mobilisering ----------

export function mobilizeTerms(w: WorldState, country: CountryId) {
  const n = usage(w, country, "mobilize", 365);
  const c = w.countries[country];
  const war = isAtWar(w, country);
  const f = fiscalFactors(w, country);
  const readiness = Math.round(Math.max(0, Math.min(100 - c.stats.readiness, n === 0 ? 15 : n === 1 ? 6 : 2)) * (f.room.level === "broke" ? 0.5 : f.room.level === "strained" ? 0.75 : 1));
  return {
    n, readiness, fiscal: f,
    growth: 0.4 * (1 + n), costPct: 0.3 * (1 + n) * f.cost,
    approval: (war ? 0 : 4) + 3 * n,
    stability: n,
    neighbors: war ? 0 : 3,
  };
}

export function mobilizeView(w: WorldState, country: CountryId): Terms {
  const t = mobilizeTerms(w, country);
  return {
    title: "Mobilize the reserves",
    question: "Call up the military reserves?",
    warning: t.n >= 1 ? "The reserves were already called up this year – most fit reservists are already serving." : undefined,
    consequences: [
      { text: `Military readiness +${t.readiness}${t.n >= 1 ? " (little left to gain)" : ""}`, tone: "info" },
      { text: `Economic growth −${r1(t.growth)} points and about ${r1(t.costPct)}% of GDP in costs`, tone: "bad" },
      ...(t.approval ? [{ text: `Government approval −${t.approval}`, tone: "bad" as const }] : []),
      ...(t.stability ? [{ text: `Stability −${t.stability}`, tone: "bad" as const }] : []),
      ...(t.neighbors ? [{ text: `Neighbors see a threat: relations −${t.neighbors}`, tone: "bad" as const }] : []),
      ...fiscalLines(t.fiscal),
      ...(t.fiscal.room.level === "broke" || t.fiscal.room.level === "strained" ? [{ text: "Not enough money for fuel, ammunition and pay – readiness gain is reduced", tone: "bad" as const }] : []),
    ],
  };
}

// ---------- Fredsförslag ----------

/** Avvisade förslag kort efter varandra ser svagt ut: sämre odds och lägre trovärdighet. */
export function peaceTermsPenalty(w: WorldState, from: CountryId, to: CountryId) {
  const n = usage(w, from, "peace", 30, to);
  return { n, oddsPenalty: 6 * n, credibility: n >= 1 ? 2 : 0, exhaustion: 1 + n };
}

export function peaceView(w: WorldState, from: CountryId, to: CountryId, label: string, odds: string): Terms {
  const t = peaceTermsPenalty(w, from, to);
  const name = w.countries[to]?.name ?? to;
  return {
    title: label,
    question: `Send this peace offer to ${name}?`,
    warning: t.n >= 1 ? `We already sent ${t.n} offer${t.n === 1 ? "" : "s"} this month – another one signals desperation.` : undefined,
    consequences: [
      { text: `Assessment: ${odds.toLowerCase()}`, tone: "info" },
      { text: `If rejected: our war exhaustion +${t.exhaustion}${t.credibility ? `, credibility −${t.credibility}` : ""} and they think we are weakening`, tone: "bad" },
    ],
  };
}
