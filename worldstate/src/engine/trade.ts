/**
 * Handel: spelaren kan alltid sälja det landet producerar – olja, gas, spannmål, halvledare, mineraler,
 * industrivaror och vapen – till länder som behöver det. Marknaden visar köpare med ungefärligt pris;
 * man kan sälja direkt till det priset eller förhandla i chatt (fri text eller reglage), som i krisrummet.
 * Betalning: pengar eller motprestationer (utrustning till vapenlagret, teknik, politiskt stöd, hävda
 * sanktioner eller deras råvaror). Avtalen löper i år och ger effekter varje månad. Deterministiskt.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays, daysBetween } from "./date";
import { ARMS, addArsenal, arsenalOf } from "./forces";
import { getRelation, hasSanction, isAtWar } from "./relations";
import { BORDERS } from "./scenario";
import { gdpPerCapita } from "./stats";
import { EXPORTERS, RESOURCES, RESOURCE_LABEL, type Resource } from "./supply";
import { sideOf, sides } from "./war";
import type { CountryId, ISODate, WorldState } from "./types";

export type TradeGood = Resource | "minerals" | "weapons" | "goods";
export const TRADE_GOODS: TradeGood[] = ["oil", "gas", "grain", "chips", "minerals", "goods", "weapons"];
export const GOOD_LABEL: Record<TradeGood, string> = { ...RESOURCE_LABEL, minerals: "Metals and minerals", goods: "Industrial goods", weapons: "Military equipment" };
export type PayKind = "money" | "equipment" | "tech" | "support" | "sanctions" | "resource";
export const PAY_LABEL: Record<PayKind, string> = {
  money: "Money", equipment: "Their military equipment", tech: "Technology transfer", support: "Political support (part money)",
  sanctions: "Lift their sanctions on us (half money)", resource: "Their raw materials",
};

export const MINERALS: Record<CountryId, number> = {
  AUS: 6, CHL: 4, BRA: 4, CAN: 3, RUS: 3, CHN: 3, COD: 3, ZAF: 3, PER: 2, IDN: 2, KAZ: 1.5, ZMB: 1.5, GIN: 1, MNG: 1,
  SWE: 0.8, NOR: 0.6, UKR: 1, IND: 1.5, MEX: 1, BOL: 0.8, ARG: 0.8, PHL: 0.8, MAR: 1, NAM: 0.5, BWA: 0.6,
};
const SCALE: Record<TradeGood, number> = { oil: 6, gas: 4, grain: 3, chips: 5, minerals: 3, weapons: 1, goods: 1 };
const RATE: Record<TradeGood, number> = { oil: 0.006, gas: 0.003, grain: 0.002, chips: 0.003, minerals: 0.002, weapons: 0.0015, goods: 0.002 };
/** Statens andel av exportintäkterna (skatter, royalty, statliga bolag). */
const STATE_SHARE: Record<TradeGood, number> = { oil: 0.25, gas: 0.25, grain: 0.08, chips: 0.08, minerals: 0.15, weapons: 0.2, goods: 0.08 };
/** Pris för en uppsättning modern utrustning till tusen soldater, miljarder dollar. */
export const KIT_BN = 0.09;
export const MAX_ROUNDS = 4;

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const r1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface TradeTerms { good: TradeGood; value: number; years: number; premium: number; pay: PayKind; resource?: Resource }
export interface Contract extends TradeTerms { id: string; seller: CountryId; buyer: CountryId; start: ISODate; until: ISODate }
export interface TradeTalk { id: string; buyer: CountryId; draft: TradeTerms; log: { who: "us" | "them"; text: string }[]; rounds: number; counter?: TradeTerms; status: "open" | "signed" | "broken" }

// ---------- Utbud ----------

/** Exportkapacitet (miljarder dollar per år) för nya avtal. */
export function capacity(w: WorldState, id: CountryId, g: TradeGood): number {
  const c = w.countries[id];
  if (!c?.alive) return 0;
  if (g === "weapons") return (ARMS[id] ?? 0) + arsenalOf(w, id) * KIT_BN * 0.5;
  if (g === "goods") return (c.stats.tech ?? 45) >= 40 ? r1(c.stats.gdp * 0.012) : 0;
  if (g === "minerals") return (MINERALS[id] ?? 0) * SCALE.minerals;
  return (EXPORTERS[g][id] ?? 0) * SCALE[g];
}
export const contractsOf = (w: WorldState, id = w.playerId) => (w.contracts ?? []).filter((c) => c.seller === id);
export function used(w: WorldState, id: CountryId, g: TradeGood) {
  return contractsOf(w, id).filter((c) => c.good === g).reduce((s, c) => s + c.value, 0);
}
export function supplyOf(w: WorldState, id = w.playerId) {
  return TRADE_GOODS.map((g) => { const cap = capacity(w, id, g), u = used(w, id, g); return { good: g, capacity: r1(cap), used: r1(u), free: r1(Math.max(0, cap - u)) }; })
    .filter((x) => x.capacity > 0);
}

// ---------- Efterfrågan ----------

const exporter = (id: CountryId, g: TradeGood) =>
  (RESOURCES as string[]).includes(g) ? !!EXPORTERS[g as Resource][id] : g === "minerals" ? (MINERALS[id] ?? 0) >= 2 : false;

/** Hur mycket köparen behöver varan (0–0,95). */
export function need(w: WorldState, buyer: CountryId, g: TradeGood): number {
  const c = w.countries[buyer];
  if (!c?.alive || exporter(buyer, g)) return 0;
  const s = c.stats, pc = gdpPerCapita(s);
  const size = Math.min(0.4, Math.log10(Math.max(1, s.gdp)) / 10);
  let n = 0;
  switch (g) {
    case "oil": case "gas": n = 0.3 + size; break;
    case "grain": n = 0.25 + size * 0.5 + (pc < 6000 ? 0.25 : 0); break;
    case "chips": n = (s.tech ?? 45) >= 50 ? 0.3 + size : 0.15; break;
    case "minerals": n = 0.15 + (s.tech ?? 45) / 200 + size * 0.3; break;
    case "goods": n = 0.3 + (pc < 8000 ? 0.15 : 0); break;
    case "weapons": {
      const threatened = (BORDERS[buyer] ?? []).some((x) => w.countries[x]?.alive && getRelation(w, buyer, x) < 30);
      n = 0.15 + (isAtWar(w, buyer) ? 0.5 : 0) + (threatened ? 0.15 : 0) + (s.gdp > 200 ? 0.1 : 0) - ((ARMS[buyer] ?? 0) >= 5 ? 0.2 : 0);
    }
  }
  return clamp(n, 0, 0.95);
}
export const demand = (w: WorldState, buyer: CountryId, g: TradeGood) =>
  r1(w.countries[buyer].stats.gdp * RATE[g] * need(w, buyer, g) * (g === "weapons" && isAtWar(w, buyer) ? 3 : 1));

/** Det pristillägg (procent mot världspriset) köparen högst accepterar med pengar. */
export function maxPremium(w: WorldState, buyer: CountryId, g: TradeGood, seller = w.playerId): number {
  const pc = gdpPerCapita(w.countries[buyer].stats);
  return Math.round(clamp(-12 + need(w, buyer, g) * 30 + (getRelation(w, buyer, seller) - 50) * 0.25 + (pc > 20000 ? 3 : 0), -30, 40));
}

export interface Buyer { id: CountryId; need: number; demand: number; price: number; note?: string; blocked?: string }
export function buyers(w: WorldState, g: TradeGood, seller = w.playerId): Buyer[] {
  const out: Buyer[] = [];
  for (const c of Object.values(w.countries)) {
    if (!c.alive || c.id === seller) continue;
    const n = need(w, c.id, g);
    if (n < 0.2) continue;
    const rel = getRelation(w, c.id, seller);
    let blocked: string | undefined;
    if (isAtWar(w, seller, c.id)) blocked = "At war with us";
    else if (hasSanction(w, seller, c.id)) blocked = "We sanction them";
    else if (rel < 30) blocked = "Relations too poor to trade";
    else if ((w.trade?.cooldown?.[c.id] ?? "") > w.date) blocked = `Broke off talks – back ${w.trade!.cooldown![c.id]}`;
    else if (contractsOf(w, seller).some((x) => x.buyer === c.id && x.good === g)) blocked = "Already has a contract for this";
    const note = g === "weapons" && isAtWar(w, c.id) ? "At war – their enemies will object" : hasSanction(w, c.id, seller) ? "Sanctions us – can lift them as payment" : undefined;
    out.push({ id: c.id, need: n, demand: demand(w, c.id, g), price: maxPremium(w, c.id, g, seller) - 4, note, blocked });
  }
  return out.filter((b) => b.demand >= 0.3).sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || b.demand * (1 + b.price / 100) - a.demand * (1 + a.price / 100)).slice(0, 14);
}

// ---------- Betalning ----------

/** Vilka motprestationer köparen kan erbjuda. */
export function payOptions(w: WorldState, buyer: CountryId, seller = w.playerId): PayKind[] {
  const b = w.countries[buyer], s = w.countries[seller];
  const out: PayKind[] = ["money", "support"];
  if ((ARMS[buyer] ?? 0) >= 0.5) out.push("equipment");
  if ((b.stats.tech ?? 45) >= (s.stats.tech ?? 45) + 5) out.push("tech");
  if (hasSanction(w, buyer, seller)) out.push("sanctions");
  if (theirResource(w, buyer, seller)) out.push("resource");
  return out;
}
/** En råvara köparen exporterar och vi inte själva producerar. */
export function theirResource(w: WorldState, buyer: CountryId, seller = w.playerId): Resource | undefined {
  return RESOURCES.find((r) => EXPORTERS[r][buyer] && !EXPORTERS[r][seller]);
}
/** Hur gärna köparen betalar på detta sätt (påverkar hur högt pris de går med på). */
function payTolerance(w: WorldState, buyer: CountryId, pay: PayKind, seller: CountryId): number {
  const pc = gdpPerCapita(w.countries[buyer].stats);
  switch (pay) {
    case "money": return pc < 5000 ? -4 : 0;
    case "equipment": return 5;
    case "tech": return -6;
    case "support": return getRelation(w, buyer, seller) >= 50 ? 4 : -2;
    case "sanctions": return -8;
    case "resource": return 5;
  }
}
const revenue = (t: TradeTerms) => t.value * (1 + t.premium / 100);
const moneyShare = (p: PayKind) => (p === "money" ? 1 : p === "support" ? 0.6 : p === "sanctions" ? 0.5 : 0);

/** Vad avtalet ger oss per år (för visning och motor). */
export function yearlyEffects(w: WorldState, t: TradeTerms, buyer: CountryId, seller = w.playerId) {
  const s = w.countries[seller].stats;
  const rev = revenue(t);
  const pct = (bn: number) => (bn / Math.max(1, s.gdp)) * 100;
  return {
    revenue: r1(rev),
    treasury: r1(rev * moneyShare(t.pay) * STATE_SHARE[t.good]),
    kits: t.pay === "equipment" ? Math.round(rev / KIT_BN) : 0,
    tech: t.pay === "tech" ? r1(Math.min(1.5, pct(rev) * 1.5)) : 0,
    inflation: t.pay === "resource" ? r1(Math.min(1, pct(rev) * 0.4)) : 0,
    growth: r1(Math.min(0.6, pct(rev) * 0.3)),
    buyer: nm(w, buyer),
  };
}
export function describeTerms(w: WorldState, t: TradeTerms, buyer: CountryId): string {
  const e = yearlyEffects(w, t, buyer);
  const pay = t.pay === "resource" && t.resource ? `paid in ${RESOURCE_LABEL[t.resource].toLowerCase()}` : t.pay === "money" ? "paid in money" : `paid with ${PAY_LABEL[t.pay].toLowerCase()}`;
  return `$${r1(t.value)} bn of ${GOOD_LABEL[t.good].toLowerCase()} a year for ${t.years} year${t.years === 1 ? "" : "s"} at ${t.premium >= 0 ? "+" : ""}${t.premium}% vs the world price, ${pay} (about $${e.revenue} bn a year)`;
}

// ---------- Bedömning ----------

export interface TradeAssessment { score: number; verdict: "accept" | "close" | "far" | "insulting"; factors: { label: string; value: number }[] }
export function assessTrade(w: WorldState, buyer: CountryId, t: TradeTerms, rounds = 0, seller = w.playerId): TradeAssessment {
  const f: { label: string; value: number }[] = [];
  const mp = maxPremium(w, buyer, t.good, seller);
  f.push({ label: `What they would pay (need and relations)`, value: mp });
  f.push({ label: `Our price ${t.premium >= 0 ? "+" : ""}${t.premium}%`, value: -t.premium });
  const tol = payTolerance(w, buyer, t.pay, seller);
  if (tol) f.push({ label: `Payment: ${PAY_LABEL[t.pay].toLowerCase()}`, value: tol });
  const d = Math.max(0.3, demand(w, buyer, t.good));
  if (t.value > d) f.push({ label: `More than they need ($${d} bn a year)`, value: -Math.round((t.value / d - 1) * 25) });
  if (t.years > 5) f.push({ label: "Very long contract", value: -(t.years - 5) * 2 });
  if (need(w, buyer, t.good) > 0.6 && t.years >= 3) f.push({ label: "Secure supply for years", value: 3 });
  if (rounds) f.push({ label: `${rounds} round${rounds === 1 ? "" : "s"} of haggling`, value: -Math.round(rounds * 1.5) });
  const score = f.reduce((s, x) => s + x.value, 0);
  return { score, factors: f, verdict: score >= 0 ? "accept" : score >= -8 ? "close" : score >= -25 ? "far" : "insulting" };
}

// ---------- Förhandling ----------

export function defaultTerms(w: WorldState, buyer: CountryId, g: TradeGood, seller = w.playerId): TradeTerms {
  const free = Math.max(0, capacity(w, seller, g) - used(w, seller, g));
  const value = r1(Math.max(0.1, Math.min(free * 0.5, demand(w, buyer, g) * 0.4)));
  return { good: g, value, years: 3, premium: maxPremium(w, buyer, g, seller) - 4, pay: "money" };
}

function check(w: WorldState, buyer: CountryId, t: TradeTerms, seller = w.playerId): string | null {
  const b = buyers(w, t.good, seller).find((x) => x.id === buyer);
  if (!w.countries[buyer]?.alive) return "Unknown country";
  if (!b) return `${nm(w, buyer)} has no interest in ${GOOD_LABEL[t.good].toLowerCase()}`;
  if (b.blocked) return `${nm(w, buyer)}: ${b.blocked.toLowerCase()}`;
  const free = capacity(w, seller, t.good) - used(w, seller, t.good);
  if (t.value > free + 0.05) return `We can only offer $${r1(free)} bn more of ${GOOD_LABEL[t.good].toLowerCase()} a year`;
  if (!payOptions(w, buyer, seller).includes(t.pay)) return `${nm(w, buyer)} cannot pay that way`;
  return null;
}

export interface TradeResult { ok: boolean; error?: string; effect?: string }

export function openTrade(w: WorldState, buyer: CountryId, g: TradeGood): TradeResult {
  const t = defaultTerms(w, buyer, g);
  const err = check(w, buyer, t);
  if (err) return { ok: false, error: err };
  (w.trade ??= {}).talk = { id: `tr${w.date}${buyer}${g}`, buyer, draft: t, log: [{ who: "them", text: `${nm(w, buyer)} is interested in ${GOOD_LABEL[g].toLowerCase()}. What do you offer?` }], rounds: 0, status: "open" };
  return { ok: true, effect: `Trade talks with ${nm(w, buyer)} opened` };
}

export function setTradeDraft(w: WorldState, patch: Partial<TradeTerms>): TradeResult {
  const talk = w.trade?.talk;
  if (!talk || talk.status !== "open") return { ok: false, error: "No open trade talks" };
  const d: TradeTerms = { ...talk.draft };
  if (patch.value !== undefined) d.value = patch.value;
  if (patch.years !== undefined) d.years = patch.years;
  if (patch.premium !== undefined) d.premium = patch.premium;
  if (patch.pay !== undefined) d.pay = patch.pay;
  d.value = r1(clamp(d.value, 0.1, 500)); d.years = Math.round(clamp(d.years, 1, 10)); d.premium = Math.round(clamp(d.premium, -50, 80));
  if (d.pay === "resource") d.resource = theirResource(w, talk.buyer); else delete d.resource;
  talk.draft = d;
  return { ok: true, effect: "Draft updated" };
}

const num = (s: string) => parseFloat(s.replace(",", "."));
/** Tolka fri text (svenska eller engelska) till ändringar i utkastet. */
export function parseTradeText(text: string): Partial<TradeTerms> {
  const t = ` ${text.toLowerCase()} `;
  const o: Partial<TradeTerms> = {};
  if (/(market price|marknadspris|world price|världspris)/.test(t)) o.premium = 0;
  const pct = t.match(/([+-]?\d+(?:[.,]\d+)?)\s*(%|procent|percent)/);
  if (pct) {
    const v = Math.abs(num(pct[1]));
    o.premium = /(below|under|discount|rabatt|lägre|billigare|cheaper|less)/.test(t) || pct[1].startsWith("-") ? -v : v;
  }
  const bn = t.match(/\$?\s*(\d+(?:[.,]\d+)?)\s*(bn|billion|billions|miljard|miljarder|mdr|b)\b/);
  if (bn) o.value = num(bn[1]);
  const yrs = t.match(/(\d+)\s*(years?|år|yrs?)\b/);
  if (yrs) o.years = parseInt(yrs[1]);
  if (/(cash|money|pengar|kontant|dollar)/.test(t)) o.pay = "money";
  if (/(equipment|weapons|arms|utrustning|vapen|tanks|stridsvagn)/.test(t) && /(pay|betala|exchange|utbyte|instead|istället|in return|i gengäld|swap|byt)/.test(t)) o.pay = "equipment";
  if (/(tech|technology|teknik|know-how|licens)/.test(t)) o.pay = "tech";
  if (/(support|stöd|vote|röst|back us|backa)/.test(t)) o.pay = "support";
  if (/(sanction|sanktion)/.test(t)) o.pay = "sanctions";
  if (/(oil|olja|gas|grain|spannmål|vete|chips|halvledare)/.test(t) && /(pay|betala|exchange|utbyte|in return|i gengäld|swap|byt)/.test(t)) o.pay = "resource";
  return o;
}

function counterFor(w: WorldState, talk: TradeTalk): TradeTerms {
  const d = talk.draft;
  const dem = Math.max(0.3, demand(w, talk.buyer, d.good));
  const c: TradeTerms = { ...d, value: r1(Math.min(d.value, dem)), years: Math.min(d.years, 5) };
  const a = assessTrade(w, talk.buyer, { ...c, premium: 0 }, talk.rounds);
  c.premium = Math.floor(a.score) - 1;
  return c;
}

/** Lägg fram utkastet (efter ev. fri text). */
export function proposeTrade(w: WorldState, text?: string): TradeResult {
  const talk = w.trade?.talk;
  if (!talk || talk.status !== "open") return { ok: false, error: "No open trade talks" };
  if (text?.trim()) {
    const patch = parseTradeText(text);
    talk.log.push({ who: "us", text: text.trim() });
    if (!Object.keys(patch).length) {
      talk.log.push({ who: "them", text: "Name your terms: how much a year, for how long, at what price and how we pay." });
      return { ok: true, effect: "They want concrete terms" };
    }
    if (patch.pay && !payOptions(w, talk.buyer).includes(patch.pay)) {
      talk.log.push({ who: "them", text: `We cannot pay with ${PAY_LABEL[patch.pay].toLowerCase()}.` });
      return { ok: true, effect: "Payment not possible" };
    }
    setTradeDraft(w, patch);
  } else talk.log.push({ who: "us", text: `We offer: ${describeTerms(w, talk.draft, talk.buyer)}.` });
  const err = check(w, talk.buyer, talk.draft);
  if (err) { talk.log.push({ who: "them", text: err }); return { ok: false, error: err }; }
  const a = assessTrade(w, talk.buyer, talk.draft, talk.rounds);
  if (a.verdict === "accept") return sign(w, talk, talk.draft);
  talk.rounds++;
  if (a.verdict === "insulting" || talk.rounds >= MAX_ROUNDS) {
    talk.status = "broken";
    ((w.trade!.cooldown ??= {}))[talk.buyer] = addDays(w.date, 60);
    talk.log.push({ who: "them", text: a.verdict === "insulting" ? "This is not a serious offer. We will buy elsewhere." : "We are going around in circles. We will look for other suppliers." });
    applyAll(w, [{ type: "relation", from: talk.buyer, to: w.playerId, delta: -2 }]);
    return { ok: true, effect: `${nm(w, talk.buyer)} broke off the talks` };
  }
  talk.counter = counterFor(w, talk);
  const worst = [...a.factors].filter((x) => x.value < 0).sort((x, y) => x.value - y.value)[0];
  talk.log.push({ who: "them", text: `${a.verdict === "close" ? "We are close." : "We are far apart."}${worst ? ` The problem: ${worst.label.toLowerCase()}.` : ""} We can agree to ${describeTerms(w, talk.counter, talk.buyer)}.` });
  return { ok: true, effect: `${nm(w, talk.buyer)} made a counter-offer` };
}

export function acceptTradeCounter(w: WorldState): TradeResult {
  const talk = w.trade?.talk;
  if (!talk?.counter || talk.status !== "open") return { ok: false, error: "No counter-offer to accept" };
  talk.log.push({ who: "us", text: "We accept your terms." });
  return sign(w, talk, talk.counter);
}

export function leaveTrade(w: WorldState): TradeResult {
  const talk = w.trade?.talk;
  if (!talk) return { ok: false, error: "No trade talks" };
  if (talk.status === "open") { talk.status = "broken"; talk.log.push({ who: "us", text: "We will not continue." }); }
  delete w.trade!.talk;
  return { ok: true, effect: "Trade talks closed" };
}

/** Sälj direkt till köparens ungefärliga pris (betalning i pengar). */
export function quickSell(w: WorldState, buyer: CountryId, g: TradeGood, value?: number): TradeResult {
  const t = defaultTerms(w, buyer, g);
  if (value) t.value = r1(value);
  const err = check(w, buyer, t);
  if (err) return { ok: false, error: err };
  if (assessTrade(w, buyer, t).verdict !== "accept") t.premium = maxPremium(w, buyer, g) - 4 + Math.floor(assessTrade(w, buyer, t).score);
  return sign(w, { id: `q${w.date}${buyer}`, buyer, draft: t, log: [], rounds: 0, status: "open" }, t);
}

/** Nya exporter syns direkt i BNP (en del ersätter annan produktion); när avtalet tar slut försvinner de. */
export const EXPORT_GDP = 0.3;
const exportGdp = (c: { seller: CountryId; value: number }, sign: 1 | -1): EngineAction => ({ type: "stat", country: c.seller, stat: "gdp", delta: sign * r1(c.value * EXPORT_GDP) });

function sign(w: WorldState, talk: TradeTalk, t: TradeTerms): TradeResult {
  const p = w.playerId, b = talk.buyer;
  const err = check(w, b, t);
  if (err) return { ok: false, error: err };
  const c: Contract = { ...t, id: `ct${(w.contracts?.length ?? 0) + 1}${w.date}${b}`, seller: p, buyer: b, start: w.date, until: addDays(w.date, 365 * t.years) };
  (w.contracts ??= []).push(c);
  talk.status = "signed"; delete talk.counter;
  talk.log.push({ who: "them", text: "Agreed. Our ministries will sign the contract." });
  const e = yearlyEffects(w, t, b);
  const acts: EngineAction[] = [{ type: "relation", from: b, to: p, delta: 2 }, { type: "stat", country: p, stat: "gdpGrowth", delta: e.growth }, exportGdp(c, 1)];
  if (t.pay === "support") acts.push({ type: "relation", from: b, to: p, delta: 6, lasting: 0.6 });
  if (t.pay === "sanctions") acts.push({ type: "sanction", from: b, to: p, active: false });
  if (t.pay === "equipment") addArsenal(w, p, e.kits / 12);
  // Vapen till ett land i krig: dess fiender protesterar.
  if (t.good === "weapons") {
    const war = w.wars.find((x) => sideOf(x, b) >= 0);
    if (war) for (const foe of sides(war)[1 - (sideOf(war, b) as 0 | 1)]) if (w.countries[foe]?.alive && foe !== p) acts.push({ type: "relation", from: foe, to: p, delta: -5, lasting: 0.6 });
  }
  applyAll(w, acts);
  addNews(w, { headline: `${nm(w, p)} signs ${GOOD_LABEL[t.good].toLowerCase()} deal with ${nm(w, b)}`, body: `${nm(w, p)} will deliver ${GOOD_LABEL[t.good].toLowerCase()} worth about $${r1(t.value)} bn a year to ${nm(w, b)} for ${t.years} years.`, countries: [p, b], category: "economy", importance: t.value >= 10 || t.good === "weapons" ? 2 : 1 });
  return { ok: true, effect: `Contract signed with ${nm(w, b)}: ${describeTerms(w, t, b)}. GDP +$${r1(t.value * EXPORT_GDP)} bn` };
}

export function cancelContract(w: WorldState, id: string): TradeResult {
  const c = (w.contracts ?? []).find((x) => x.id === id && x.seller === w.playerId);
  if (!c) return { ok: false, error: "Unknown contract" };
  w.contracts = w.contracts!.filter((x) => x !== c);
  // exportGdp nedan drar tillbaka BNP-tillskottet från när avtalet skrevs.
  applyAll(w, [{ type: "relation", from: c.buyer, to: c.seller, delta: -10, lasting: 0.6 }, { type: "credibility", country: c.seller, delta: -3 }, exportGdp(c, -1)]);
  addNews(w, { headline: `${nm(w, c.seller)} breaks ${GOOD_LABEL[c.good].toLowerCase()} contract with ${nm(w, c.buyer)}`, body: `${nm(w, c.buyer)} calls the decision a breach of trust.`, countries: [c.seller, c.buyer], category: "economy", importance: 1 });
  return { ok: true, effect: `Contract with ${nm(w, c.buyer)} cancelled: relations −10, credibility −3` };
}

/** Månatligt: intäkter och motprestationer; avtal som löper ut eller bryts av krig och sanktioner. */
export function monthlyTrade(w: WorldState) {
  const keep: Contract[] = [];
  for (const c of w.contracts ?? []) {
    const s = w.countries[c.seller], b = w.countries[c.buyer];
    if (!s?.alive || !b?.alive) continue;
    if (isAtWar(w, c.seller, c.buyer) || hasSanction(w, c.seller, c.buyer) || (c.pay !== "sanctions" && hasSanction(w, c.buyer, c.seller))) {
      addNews(w, { headline: `${GOOD_LABEL[c.good]} deal between ${s.name} and ${b.name} collapses`, body: "War and sanctions have made deliveries impossible.", countries: [c.seller, c.buyer], category: "economy", importance: 1 });
      applyAll(w, [exportGdp(c, -1)]);
      continue;
    }
    if (c.until <= w.date) {
      addNews(w, { headline: `${s.name}'s ${GOOD_LABEL[c.good].toLowerCase()} contract with ${b.name} ends`, body: "The contract has run its course. It can be renewed through trade talks.", countries: [c.seller, c.buyer], category: "economy", importance: 1 });
      applyAll(w, [exportGdp(c, -1)]);
      continue;
    }
    keep.push(c);
    if (daysBetween(c.start, w.date) < 25) continue;
    const e = yearlyEffects(w, c, c.buyer, c.seller);
    const acts: EngineAction[] = [];
    if (e.treasury) acts.push({ type: "spend", country: c.seller, pct: -(e.treasury / 12 / Math.max(1, s.stats.gdp)) * 100, label: `${GOOD_LABEL[c.good]} exports to ${b.name}` });
    if (e.tech) acts.push({ type: "stat", country: c.seller, stat: "tech", delta: e.tech / 12 });
    if (e.inflation) acts.push({ type: "stat", country: c.seller, stat: "inflation", delta: -e.inflation / 12 });
    if (c.pay === "support") acts.push({ type: "relation", from: c.buyer, to: c.seller, delta: 0.3 });
    if (e.kits) addArsenal(w, c.seller, e.kits / 12);
    if (c.good === "weapons" && arsenalOf(w, c.seller) > 0 && !ARMS[c.seller]) addArsenal(w, c.seller, -(c.value / KIT_BN) / 12);
    applyAll(w, acts);
  }
  w.contracts = keep;
}
