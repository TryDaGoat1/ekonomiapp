/**
 * Motoråtgärder: det enda sättet att ändra spelvärlden.
 * AI-svar (mock eller riktig modell) översätts till dessa, valideras med Zod och regler, och appliceras här.
 */
import { requestAid, requestIntel } from "./aid";
import { mobilize, airStrike, armyDisband, armyMerge, armyMove, armyOrder, armyRecruit, armySplit, createMovement, peaceOffer, spyOp } from "./ops";
import { castVote, startVote } from "./alliances";
import { chooseCrisis } from "./crises";
import { setSupplyLine, type Resource } from "./supply";
import { requestOperation, supportAlly } from "./coalition";
import { campaignAction, respondProtest } from "./domestic";
import { acceptCounter, leaveConference, openConference, proposePeace, setDraft } from "./peace";
import { buyEquipment, importEquipment } from "./forces";
import { acceptTradeCounter, cancelContract, leaveTrade, openTrade, proposeTrade, quickSell, setTradeDraft } from "./trade";
import { applyMeasure, defaultOnDebt, loanTalk, proposeBudget, spendRaw } from "./treasury";
import { parseOffer, talk } from "./talks";
import { z } from "zod";
import { addDays } from "./date";
import {
  adjustBaseline, adjustMutual, adjustRelation, enforceCaps, getRelation, removeFromMatrix,
} from "./relations";
import { newId } from "./scenario";
import { PROVINCE, PROVINCES_OF_TERRITORY, syncTerritoryOwners, transferProvinces } from "./provinces";
import { endWar, sideOf } from "./war";
import { declareIndependence } from "./separatism";
import { clampStat, STAT_BY_ID } from "./stats";
import type { NewsCategory, WorldState } from "./types";

const Id = z.string().min(2).max(12);
const NEWS_CATS = ["diplomacy", "economy", "politics", "military", "conflict", "disaster", "technology", "treaty", "player", "election", "society"] as const;
const GOVS = ["presidential_republic", "parliamentary_republic", "semi_presidential", "constitutional_monarchy", "absolute_monarchy", "one_party_state", "military_junta", "theocracy", "transitional"] as const;

export const ActionSchema: z.ZodType<EngineAction> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("relation"), from: Id, to: Id, delta: z.number().min(-60).max(60), mutual: z.boolean().optional(), lasting: z.number().min(0).max(1).optional() }),
    z.object({ type: z.literal("stat"), country: Id, stat: z.string(), delta: z.number() }),
    z.object({ type: z.literal("alignment"), country: Id, delta: z.number().min(-1).max(1) }),
    z.object({ type: z.literal("credibility"), country: Id, delta: z.number().min(-50).max(50) }),
    z.object({ type: z.literal("treaty_create"), name: z.string().min(2).max(80), short: z.string().min(1).max(24), treatyType: z.enum(["defense", "political", "economic", "integration", "organization"]), capTier: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]), members: z.array(Id).min(2), obligations: z.array(z.string()), leader: Id.optional() }),
    z.object({ type: z.literal("treaty_join"), treatyId: z.string(), country: Id }),
    z.object({ type: z.literal("treaty_leave"), treatyId: z.string(), country: Id }),
    z.object({ type: z.literal("sanction"), from: Id, to: Id, active: z.boolean() }),
    z.object({ type: z.literal("war_declare"), attacker: Id, defender: Id }),
    z.object({ type: z.literal("war_end"), a: Id, b: Id, winner: Id.optional() }),
    z.object({ type: z.literal("war_stance"), country: Id, stance: z.enum(["offensive", "defensive", "normal"]) }),
    z.object({ type: z.literal("war_support"), country: Id, supports: Id, active: z.boolean() }),
    z.object({ type: z.literal("province"), province: z.string(), to: Id }),
    z.object({ type: z.literal("movement"), movement: z.string(), support: z.number().min(-50).max(50).optional(), backer: Id.optional(), status: z.enum(["dormant", "referendum", "suppressed"]).optional(), days: z.number().int().min(1).max(720).optional() }),
    z.object({ type: z.literal("independence"), movement: z.string(), hostile: z.boolean().optional() }),
    z.object({ type: z.literal("merge"), absorber: Id, absorbed: Id, newName: z.string().max(60).optional() }),
    z.object({ type: z.literal("territory"), territory: z.string(), to: Id }),
    z.object({ type: z.literal("government"), country: Id, government: z.enum(GOVS) }),
    z.object({ type: z.literal("currency"), country: Id, code: z.string().min(2).max(5), name: z.string().min(2).max(40) }),
    z.object({ type: z.literal("news"), headline: z.string().min(3).max(160), body: z.string().max(1200), countries: z.array(Id), category: z.enum(NEWS_CATS), importance: z.union([z.literal(1), z.literal(2), z.literal(3)]), breaking: z.boolean().optional() }),
    z.object({ type: z.literal("alliance_vote"), treatyId: z.string(), proposer: Id, kind: z.enum(["sanction", "war", "invite", "expel", "exercise", "aid", "condemn", "peace"]), target: Id }),
    z.object({ type: z.literal("vote_cast"), voteId: z.string(), member: Id, choice: z.enum(["yes", "no", "abstain"]) }),
    z.object({ type: z.literal("army_move"), army: z.string(), to: z.string() }),
    z.object({ type: z.literal("army_order"), army: z.string(), stance: z.enum(["defend", "attack", "hold"]).optional(), tactic: z.enum(["balanced", "assault", "cautious", "blitz", "siege", "hold", "fortify", "elastic"]).optional(), auto: z.boolean().optional(), name: z.string().max(40).optional(), hold: z.boolean().optional() }),
    z.object({ type: z.literal("army_recruit"), country: Id, size: z.number().min(1).max(3000).optional(), at: z.string().optional(), equip: z.number().min(0).max(100).optional(), name: z.string().trim().min(1).max(40).optional() }),
    z.object({ type: z.literal("equip_buy"), country: Id, units: z.number().positive().max(100000) }),
    z.object({ type: z.literal("equip_import"), country: Id, from: Id, units: z.number().positive().max(100000) }),
    z.object({ type: z.literal("army_merge"), army: z.string(), into: z.string() }),
    z.object({ type: z.literal("army_split"), army: z.string() }),
    z.object({ type: z.literal("army_disband"), army: z.string() }),
    z.object({ type: z.literal("request_aid"), from: Id, to: Id, kind: z.enum(["any", "weapons", "troops", "intel"]).optional() }),
    z.object({ type: z.literal("request_intel"), from: Id, to: Id }),
    z.object({ type: z.literal("mobilize"), country: Id }),
    z.object({ type: z.literal("supply_set"), resource: z.enum(["oil", "gas", "grain", "chips"]), from: Id, share: z.number().int().min(0).max(100) }),
    z.object({ type: z.literal("crisis_choose"), crisis: z.string().max(40), option: z.enum(["ride", "reserves", "reroute"]) }),
    z.object({ type: z.literal("supply_talk"), crisis: z.string().max(40), partner: Id, resource: z.enum(["oil", "gas", "grain", "chips"]), text: z.string().max(600) }),
    z.object({ type: z.literal("spend"), country: Id, pct: z.number().min(-60).max(30), label: z.string().max(120) }),
    z.object({ type: z.literal("budget_propose"), tax: z.number(), welfare: z.number(), defense: z.number(), invest: z.number(), regional: z.boolean().optional(), confidence: z.boolean().optional() }),
    z.object({ type: z.literal("debt_measure"), measure: z.string().max(20) }),
    z.object({ type: z.literal("debt_loan_talk"), lender: Id, text: z.string().max(600) }),
    z.object({ type: z.literal("debt_default") }),
    z.object({ type: z.literal("peace_open"), enemy: Id, mediator: Id.optional() }),
    z.object({ type: z.literal("peace_draft"), transfers: z.record(z.string(), Id), reparations: z.number().min(-3).max(3), dmz: z.array(z.string()).max(40), pows: z.boolean() }),
    z.object({ type: z.literal("peace_propose") }),
    z.object({ type: z.literal("coalition_op"), ally: Id, kind: z.enum(["attack", "defend"]), province: z.string() }),
    z.object({ type: z.literal("ally_support"), ally: Id }),
    z.object({ type: z.literal("campaign"), issues: z.array(z.string()).max(2).optional(), rally: z.string().optional(), answer: z.object({ q: z.number().int(), a: z.number().int() }).optional() }),
    z.object({ type: z.literal("protest_respond"), protest: z.string(), response: z.enum(["talk", "concede", "police", "ignore"]) }),
    z.object({ type: z.literal("peace_accept_counter") }),
    z.object({ type: z.literal("peace_leave") }),
    z.object({ type: z.literal("trade_open"), buyer: Id, good: z.enum(["oil", "gas", "grain", "chips", "minerals", "weapons", "goods"]) }),
    z.object({ type: z.literal("trade_draft"), value: z.number().optional(), years: z.number().optional(), premium: z.number().optional(), pay: z.enum(["money", "equipment", "tech", "support", "sanctions", "resource"]).optional() }),
    z.object({ type: z.literal("trade_propose"), text: z.string().max(400).optional() }),
    z.object({ type: z.literal("trade_accept_counter") }),
    z.object({ type: z.literal("trade_leave") }),
    z.object({ type: z.literal("trade_quick"), buyer: Id, good: z.enum(["oil", "gas", "grain", "chips", "minerals", "weapons", "goods"]), value: z.number().positive().max(500).optional() }),
    z.object({ type: z.literal("contract_cancel"), contract: z.string() }),
    z.object({ type: z.literal("spy_op"), from: Id, to: Id, op: z.enum(["intel", "sabotage", "unrest", "propaganda", "steal_tech", "cyber"]) }),
    z.object({ type: z.literal("air_strike"), from: Id, to: Id }),
    z.object({ type: z.literal("peace_offer"), from: Id, to: Id, terms: z.enum(["white", "status_quo", "demand", "concede"]) }),
    z.object({ type: z.literal("movement_create"), name: z.string().min(2).max(60), provinces: z.array(z.string()).min(1).max(200), backer: Id.optional(), referendum: z.boolean().optional() }),
    z.object({ type: z.literal("schedule"), days: z.number().int().min(1).max(3650), title: z.string().max(120), actions: z.array(z.unknown()), condition: z.object({ kind: z.enum(["country_alive", "not_at_war", "negotiation_open"]), ref: z.string(), ref2: z.string().optional() }).optional() }),
  ]),
);

export type EngineAction =
  | { type: "relation"; from: string; to: string; delta: number; mutual?: boolean; lasting?: number }
  | { type: "stat"; country: string; stat: string; delta: number }
  | { type: "alignment"; country: string; delta: number }
  | { type: "credibility"; country: string; delta: number }
  | { type: "treaty_create"; name: string; short: string; treatyType: "defense" | "political" | "economic" | "integration" | "organization"; capTier: 0 | 1 | 2 | 3; members: string[]; obligations: string[]; leader?: string }
  | { type: "treaty_join"; treatyId: string; country: string }
  | { type: "treaty_leave"; treatyId: string; country: string }
  | { type: "sanction"; from: string; to: string; active: boolean }
  | { type: "war_declare"; attacker: string; defender: string }
  | { type: "war_end"; a: string; b: string; winner?: string }
  | { type: "war_stance"; country: string; stance: "offensive" | "defensive" | "normal" }
  | { type: "war_support"; country: string; supports: string; active: boolean }
  | { type: "province"; province: string; to: string }
  | { type: "movement"; movement: string; support?: number; backer?: string; status?: "dormant" | "referendum" | "suppressed"; days?: number }
  | { type: "independence"; movement: string; hostile?: boolean }
  | { type: "merge"; absorber: string; absorbed: string; newName?: string }
  | { type: "territory"; territory: string; to: string }
  | { type: "government"; country: string; government: (typeof GOVS)[number] }
  | { type: "currency"; country: string; code: string; name: string }
  | { type: "news"; headline: string; body: string; countries: string[]; category: NewsCategory; importance: 1 | 2 | 3; breaking?: boolean }
  | { type: "alliance_vote"; treatyId: string; proposer: string; kind: import("./types").VoteKind; target: string }
  | { type: "vote_cast"; voteId: string; member: string; choice: import("./types").VoteChoice }
  | { type: "army_move"; army: string; to: string }
  | { type: "army_order"; army: string; stance?: "defend" | "attack" | "hold"; tactic?: import("./types").Tactic; auto?: boolean; name?: string; hold?: boolean }
  | { type: "army_recruit"; country: string; size?: number; at?: string; equip?: number; name?: string }
  | { type: "equip_buy"; country: string; units: number }
  | { type: "equip_import"; country: string; from: string; units: number }
  | { type: "army_merge"; army: string; into: string }
  | { type: "army_split"; army: string }
  | { type: "army_disband"; army: string }
  | { type: "request_aid"; from: string; to: string; kind?: import("./aid").AidKind }
  | { type: "request_intel"; from: string; to: string }
  | { type: "mobilize"; country: string }
  | { type: "supply_set"; resource: Resource; from: string; share: number }
  | { type: "crisis_choose"; crisis: string; option: "ride" | "reserves" | "reroute" }
  | { type: "supply_talk"; crisis: string; partner: string; resource: Resource; text: string }
  | { type: "spend"; country: string; pct: number; label: string }
  | { type: "budget_propose"; tax: number; welfare: number; defense: number; invest: number; regional?: boolean; confidence?: boolean }
  | { type: "debt_measure"; measure: string }
  | { type: "debt_loan_talk"; lender: string; text: string }
  | { type: "debt_default" }
  | { type: "peace_open"; enemy: string; mediator?: string }
  | { type: "peace_draft"; transfers: Record<string, string>; reparations: number; dmz: string[]; pows: boolean }
  | { type: "peace_propose" }
  | { type: "coalition_op"; ally: string; kind: "attack" | "defend"; province: string }
  | { type: "ally_support"; ally: string }
  | { type: "campaign"; issues?: string[]; rally?: string; answer?: { q: number; a: number } }
  | { type: "protest_respond"; protest: string; response: "talk" | "concede" | "police" | "ignore" }
  | { type: "peace_accept_counter" }
  | { type: "peace_leave" }
  | { type: "trade_open"; buyer: string; good: import("./trade").TradeGood }
  | { type: "trade_draft"; value?: number; years?: number; premium?: number; pay?: import("./trade").PayKind }
  | { type: "trade_propose"; text?: string }
  | { type: "trade_accept_counter" }
  | { type: "trade_leave" }
  | { type: "trade_quick"; buyer: string; good: import("./trade").TradeGood; value?: number }
  | { type: "contract_cancel"; contract: string }
  | { type: "spy_op"; from: string; to: string; op: "intel" | "sabotage" | "unrest" | "propaganda" | "steal_tech" | "cyber" }
  | { type: "air_strike"; from: string; to: string }
  | { type: "peace_offer"; from: string; to: string; terms: "white" | "status_quo" | "demand" | "concede" }
  | { type: "movement_create"; name: string; provinces: string[]; backer?: string; referendum?: boolean }
  | { type: "schedule"; days: number; title: string; actions: unknown[]; condition?: { kind: "country_alive" | "not_at_war" | "negotiation_open"; ref: string; ref2?: string } };

export interface ApplyResult { ok: boolean; error?: string; effect?: string }

const alive = (w: WorldState, id: string) => !!w.countries[id]?.alive;
const name = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const fail = (error: string): ApplyResult => ({ ok: false, error });
const res = (r: { ok: boolean; error?: string; effect?: string }): ApplyResult => (r.ok ? { ok: true, effect: r.effect } : fail(r.error ?? "Failed"));

export function addNews(w: WorldState, n: { headline: string; body: string; countries: string[]; category: NewsCategory; importance: 1 | 2 | 3; consequences?: string[]; breaking?: boolean }) {
  const item = { id: newId(w, "n"), date: w.date, consequences: [], ...n };
  w.news.unshift(item);
  if (w.news.length > 400) w.news.length = 400;
  return item;
}

/** Validerar (schema + regler) och applicerar en åtgärd. Muterar världen. */
export function applyAction(w: WorldState, raw: unknown): ApplyResult {
  const parsed = ActionSchema.safeParse(raw);
  if (!parsed.success) return fail("Invalid action: " + parsed.error.issues[0]?.message);
  const a = parsed.data;
  switch (a.type) {
    case "relation": {
      if (!alive(w, a.from) || !alive(w, a.to) || a.from === a.to) return fail("Unknown or identical countries");
      const before = getRelation(w, a.from, a.to);
      if (a.mutual) adjustMutual(w, a.from, a.to, a.delta); else adjustRelation(w, a.from, a.to, a.delta);
      const lasting = a.lasting ?? 0.5;
      adjustBaseline(w, a.from, a.to, a.delta * lasting);
      if (a.mutual) adjustBaseline(w, a.to, a.from, a.delta * lasting);
      const after = getRelation(w, a.from, a.to);
      return { ok: true, effect: `${name(w, a.from)} → ${name(w, a.to)}: ${Math.round(before)} → ${Math.round(after)}` };
    }
    case "stat": {
      const c = w.countries[a.country];
      if (!c?.alive || !STAT_BY_ID[a.stat]) return fail("Unknown country or stat");
      c.stats[a.stat] = clampStat(a.stat, c.stats[a.stat] + a.delta);
      const label = STAT_BY_ID[a.stat].label;
      return { ok: true, effect: `${c.name}: ${label} ${a.delta > 0 ? "+" : ""}${round1(a.delta)}` };
    }
    case "alignment": {
      const c = w.countries[a.country];
      if (!c?.alive) return fail("Unknown country");
      c.alignment = Math.max(-1, Math.min(1, c.alignment + a.delta));
      return { ok: true };
    }
    case "credibility": {
      const c = w.countries[a.country];
      if (!c?.alive) return fail("Unknown country");
      c.credibility = Math.max(0, Math.min(100, c.credibility + a.delta));
      return { ok: true, effect: `${c.name}: credibility ${a.delta > 0 ? "+" : ""}${a.delta}` };
    }
    case "treaty_create": {
      const members = [...new Set(a.members)].filter((m) => alive(w, m));
      if (members.length < 2) return fail("A treaty needs at least two living members");
      const t = { id: newId(w, "t"), name: a.name, short: a.short, type: a.treatyType, capTier: a.capTier, members, obligations: a.obligations, founded: w.date, active: true, ...(a.leader && members.includes(a.leader) ? { leader: a.leader } : {}) };
      w.treaties.push(t);
      return { ok: true, effect: `Treaty created: ${a.name} (${members.map((m) => name(w, m)).join(", ")})` };
    }
    case "treaty_join": {
      const t = w.treaties.find((x) => x.id === a.treatyId && x.active);
      if (!t || !alive(w, a.country)) return fail("Unknown treaty or country");
      if (t.members.includes(a.country)) return fail(`${name(w, a.country)} is already a member of ${t.short}`);
      t.members.push(a.country);
      return { ok: true, effect: `${name(w, a.country)} joined ${t.short}` };
    }
    case "treaty_leave": {
      const t = w.treaties.find((x) => x.id === a.treatyId && x.active);
      if (!t || !t.members.includes(a.country)) return fail("Not a member of that treaty");
      t.members = t.members.filter((m) => m !== a.country);
      if (t.members.length < 2 || (t.hub && !t.members.includes(t.hub))) t.active = false;
      enforceCaps(w);
      return { ok: true, effect: `${name(w, a.country)} left ${t.short}` };
    }
    case "sanction": {
      if (!alive(w, a.from) || !alive(w, a.to) || a.from === a.to) return fail("Invalid sanction parties");
      const key = `${a.from}>${a.to}`;
      const has = w.sanctions.includes(key);
      if (a.active && has) return fail(`${name(w, a.from)} already sanctions ${name(w, a.to)}`);
      if (!a.active && !has) return fail(`${name(w, a.from)} has no sanctions on ${name(w, a.to)}`);
      w.sanctions = a.active ? [...w.sanctions, key] : w.sanctions.filter((s) => s !== key);
      return { ok: true, effect: `${name(w, a.from)} ${a.active ? "imposed" : "lifted"} sanctions on ${name(w, a.to)}` };
    }
    case "war_declare": {
      if (!alive(w, a.attacker) || !alive(w, a.defender) || a.attacker === a.defender) return fail("Invalid war parties");
      if (w.wars.some((x) => [x.attackers, x.defenders].some((s) => s.includes(a.attacker)) && [x.attackers, x.defenders].some((s) => s.includes(a.defender))))
        return fail("Already at war");
      w.wars.push({ id: newId(w, "war"), name: `${name(w, a.attacker)}–${name(w, a.defender)} War`, attackers: [a.attacker], defenders: [a.defender], started: w.date, intensity: 60, exhaustion: [0, 0], stance: {}, captures: 0, casualties: 0, support: {}, recent: [0, 0] });
      adjustMutual(w, a.attacker, a.defender, -60);
      adjustBaseline(w, a.attacker, a.defender, -40);
      adjustBaseline(w, a.defender, a.attacker, -45);
      const extra = warResponse(w, w.wars[w.wars.length - 1]);
      return { ok: true, effect: [`War: ${name(w, a.attacker)} vs ${name(w, a.defender)}`, ...extra].join("; ") };
    }
    case "war_end": {
      const war = w.wars.find((x) => (x.attackers.includes(a.a) && x.defenders.includes(a.b)) || (x.attackers.includes(a.b) && x.defenders.includes(a.a)));
      if (!war) return fail("No war between those countries");
      const win = a.winner ? sideOf(war, a.winner) : -1;
      const r = endWar(w, war, win === 0 || win === 1 ? win : null);
      if (alive(w, a.a) && alive(w, a.b)) { adjustBaseline(w, a.a, a.b, 15); adjustBaseline(w, a.b, a.a, 15); }
      return { ok: true, effect: `Peace between ${name(w, a.a)} and ${name(w, a.b)}${r.annexed ? ` (${r.annexed} occupied province${r.annexed === 1 ? "" : "s"} annexed)` : ""}` };
    }
    case "war_stance": {
      const war = w.wars.find((x) => sideOf(x, a.country) >= 0);
      if (!war) return fail(`${name(w, a.country)} is not at war`);
      war.stance = { ...(war.stance ?? {}), [a.country]: a.stance };
      return { ok: true, effect: `${name(w, a.country)}: ${a.stance} posture in the ${war.name}` };
    }
    case "war_support": {
      const war = w.wars.find((x) => sideOf(x, a.supports) >= 0);
      if (!war || !alive(w, a.country)) return fail(`${name(w, a.supports)} is not at war`);
      if (sideOf(war, a.country) >= 0) return fail(`${name(w, a.country)} is already fighting in that war`);
      war.support = { ...(war.support ?? {}) };
      if (a.active) war.support[a.country] = sideOf(war, a.supports) as 0 | 1; else delete war.support[a.country];
      return { ok: true, effect: `${name(w, a.country)} ${a.active ? "now arms" : "stopped arming"} ${name(w, a.supports)}` };
    }
    case "province": {
      if (!PROVINCE[a.province] || !alive(w, a.to)) return fail("Unknown province or country");
      const prev = w.provinceOwner[a.province];
      transferProvinces(w, [a.province], a.to);
      return { ok: true, effect: `${PROVINCE[a.province].name}: ${prev ? name(w, prev) : "none"} → ${name(w, a.to)}` };
    }
    case "movement": {
      const m = w.movements[a.movement];
      if (!m) return fail("Unknown movement");
      if (a.support) m.support = Math.max(0, Math.min(100, m.support + a.support));
      if (a.backer && alive(w, a.backer)) m.backers = [...new Set([...(m.backers ?? []), a.backer])];
      if (a.status && m.status !== "independent") { m.status = a.status; m.due = a.days ? addDays(w.date, a.days) : undefined; }
      return { ok: true };
    }
    case "independence":
      return declareIndependence(w, a.movement, !!a.hostile);
    case "merge":
      return merge(w, a.absorber, a.absorbed, a.newName);
    case "territory": {
      const t = w.territories[a.territory];
      if (!t || !alive(w, a.to)) return fail("Unknown territory or country");
      const prev = t.owner;
      transferProvinces(w, PROVINCES_OF_TERRITORY[t.id] ?? [], a.to);
      t.owner = a.to;
      return { ok: true, effect: `${t.name}: ${prev ? name(w, prev) : "none"} → ${name(w, a.to)}` };
    }
    case "government": {
      const c = w.countries[a.country];
      if (!c?.alive) return fail("Unknown country");
      c.government = a.government;
      return { ok: true, effect: `${c.name}: new system of government (${a.government.replace(/_/g, " ")})` };
    }
    case "currency": {
      const c = w.countries[a.country];
      if (!c?.alive) return fail("Unknown country");
      c.currency = { code: a.code, name: a.name };
      return { ok: true, effect: `${c.name} adopted ${a.name}` };
    }
    case "news": {
      addNews(w, { ...a, countries: a.countries.filter((c) => alive(w, c)) });
      return { ok: true };
    }
    case "army_move": return armyMove(w, a.army, a.to);
    case "army_order": return armyOrder(w, a);
    case "army_recruit": return armyRecruit(w, a.country, a.size, a.at, a.equip, a.name);
    case "equip_buy": return buyEquipment(w, a.country, a.units);
    case "equip_import": return importEquipment(w, a.country, a.from, a.units);
    case "army_merge": return armyMerge(w, a.army, a.into);
    case "army_split": return armySplit(w, a.army);
    case "army_disband": return armyDisband(w, a.army);
    case "request_aid": return requestAid(w, a.from, a.to, a.kind);
    case "request_intel": return requestIntel(w, a.from, a.to);
    case "mobilize": return mobilize(w, a.country);
    case "supply_set": {
      const r = setSupplyLine(w, a.resource, a.from, a.share);
      if (r.ok && r.broke) {
        adjustRelation(w, a.from, w.playerId, -8);
        w.countries[w.playerId].credibility = Math.max(0, w.countries[w.playerId].credibility - 2);
      }
      return r.ok ? { ok: true, effect: r.effect } : fail(r.error!);
    }
    case "spend": { const e = spendRaw(w, a.country, a.pct, a.label); return e ? { ok: true, effect: e } : fail("Unknown country"); }
    case "budget_propose": { const r = proposeBudget(w, a); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "debt_measure": { const r = applyMeasure(w, a.measure); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "debt_loan_talk": { const r = loanTalk(w, a.lender, a.text); return r.ok ? { ok: true, effect: r.effect ?? r.reply } : fail(r.error!); }
    case "debt_default": { const r = defaultOnDebt(w); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "peace_open": { const r = openConference(w, a.enemy, a.mediator); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "peace_draft": { const r = setDraft(w, a); return r.ok ? { ok: true, effect: "Draft updated" } : fail(r.error!); }
    case "coalition_op": return requestOperation(w, a.ally, a.kind, a.province);
    case "ally_support": return supportAlly(w, a.ally);
    case "campaign": { const r = campaignAction(w, a); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "protest_respond": { const r = respondProtest(w, a.protest, a.response); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "peace_propose": { const r = proposePeace(w); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "trade_open": return res(openTrade(w, a.buyer, a.good));
    case "trade_draft": return res(setTradeDraft(w, a));
    case "trade_propose": return res(proposeTrade(w, a.text));
    case "trade_accept_counter": return res(acceptTradeCounter(w));
    case "trade_leave": return res(leaveTrade(w));
    case "trade_quick": return res(quickSell(w, a.buyer, a.good, a.value));
    case "contract_cancel": return res(cancelContract(w, a.contract));
    case "peace_accept_counter": { const r = acceptCounter(w); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "peace_leave": { const r = leaveConference(w); return { ok: true, effect: r.effect ?? "" }; }
    case "crisis_choose": { const r = chooseCrisis(w, a.crisis, a.option); return r.ok ? { ok: true, effect: r.effect } : fail(r.error!); }
    case "supply_talk": {
      const c = (w.crises ?? []).find((x) => x.id === a.crisis && x.status !== "ended");
      if (!c) return fail("That crisis is over");
      const r = talk(w, c, a.partner, a.resource, parseOffer(a.text), a.text);
      return r.ok ? { ok: true, effect: r.effect } : fail(r.error!);
    }
    case "spy_op": return spyOp(w, a.from, a.to, a.op);
    case "air_strike": return airStrike(w, a.from, a.to);
    case "peace_offer": return peaceOffer(w, a.from, a.to, a.terms);
    case "movement_create": return createMovement(w, a);
    case "alliance_vote":
      return startVote(w, a);
    case "vote_cast":
      return castVote(w, a.voteId, a.member, a.choice);
    case "schedule": {
      w.scheduled.push({ id: newId(w, "ev"), due: addDays(w.date, a.days), title: a.title, actions: a.actions, condition: a.condition, status: "pending", source: "player" });
      return { ok: true, effect: `Scheduled: ${a.title} (${a.days} days)` };
    }
  }
}

/** Slår ihop två länder: territorier, befolkning och ekonomi överförs; relationen mellan dem upphör. */
function merge(w: WorldState, absorberId: string, absorbedId: string, newName?: string): ApplyResult {
  const A = w.countries[absorberId], B = w.countries[absorbedId];
  if (!A?.alive || !B?.alive || A === B) return fail("Invalid union parties");
  const ga = A.stats.gdp, gb = B.stats.gdp;
  for (const [k, v] of Object.entries(A.stats)) {
    if (k === "gdp" || k === "population") A.stats[k] = v + (B.stats[k] ?? 0);
    else A.stats[k] = clampStat(k, (v * ga + (B.stats[k] ?? v) * gb) / (ga + gb));
  }
  for (const pid in w.provinceOwner) if (w.provinceOwner[pid] === absorbedId) w.provinceOwner[pid] = absorberId;
  for (const pid in w.occupied) if (w.occupied[pid] === absorbedId) w.occupied[pid] = absorberId;
  syncTerritoryOwners(w);
  for (const t of w.treaties) {
    t.members = t.members.filter((m) => m !== absorbedId);
    if (t.members.length < 2) t.active = false;
  }
  for (const war of w.wars) {
    war.attackers = [...new Set(war.attackers.map((m) => (m === absorbedId ? absorberId : m)))];
    war.defenders = [...new Set(war.defenders.map((m) => (m === absorbedId ? absorberId : m)))];
  }
  w.wars = w.wars.filter((x) => !x.attackers.some((m) => x.defenders.includes(m)));
  w.sanctions = w.sanctions.filter((s) => !s.includes(absorbedId));
  for (const n of w.negotiations) if (n.status === "open" && (n.parties.includes(absorbedId) || n.proposer === absorbedId)) n.status = "withdrawn";
  A.alignment = (A.alignment * ga + B.alignment * gb) / (ga + gb);
  A.languages = [...new Set([...A.languages, ...B.languages])];
  const oldName = A.name;
  if (newName) { A.name = newName; A.officialName = newName; A.flag = null; }
  A.notes.push(`Union of ${oldName} and ${B.name} (${w.date})`);
  B.alive = false;
  removeFromMatrix(w, absorbedId);
  if (w.playerId === absorbedId) w.playerId = absorberId;
  return { ok: true, effect: `${B.name} merged into ${A.name}` };
}

/**
 * Regler för hur omvärlden reagerar på en krigsförklaring:
 * försvarsallierade avgör om de uppfyller sina skyldigheter, demokratier kan sanktionera angriparen.
 */
function warResponse(w: WorldState, war: WorldState["wars"][number]): string[] {
  const att = war.attackers[0], def = war.defenders[0];
  const out: string[] = [];
  const allies = new Set<string>();
  for (const t of w.treaties) {
    if (!t.active || !t.obligations.includes("mutual_defense") || !t.members.includes(def)) continue;
    for (const m of t.members) if (m !== def && m !== att && !(t.hub && m !== t.hub && def !== t.hub)) allies.add(m);
  }
  for (const ally of allies) {
    if (!alive(w, ally) || war.attackers.includes(ally)) continue;
    const loyalty = getRelation(w, ally, def) - getRelation(w, ally, att) + w.countries[ally].credibility / 5;
    if (loyalty > 25) {
      war.defenders.push(ally);
      adjustMutual(w, ally, att, -40);
      addNews(w, { headline: `${name(w, ally)} enters the war in defense of ${name(w, def)}`, body: `Citing its treaty obligations, ${name(w, ally)} declared that it is now at war with ${name(w, att)}.`, countries: [ally, def, att], category: "conflict", importance: 3 });
      out.push(`${name(w, ally)} honored its defense obligation`);
    } else {
      w.countries[ally].credibility = Math.max(0, w.countries[ally].credibility - 12);
      adjustRelation(w, def, ally, -15);
      adjustBaseline(w, def, ally, -10);
      addNews(w, { headline: `${name(w, ally)} refuses to honor defense commitment to ${name(w, def)}`, body: `${name(w, ally)} declined to join the war despite its treaty obligations, damaging its international credibility.`, countries: [ally, def], category: "treaty", importance: 2 });
      out.push(`${name(w, ally)} refused its defense obligation`);
    }
  }
  for (const id of w.relationIds) {
    if (id === att || war.defenders.includes(id)) continue;
    const c = w.countries[id];
    const sympathy = (getRelation(w, id, def) - 50) / 8;
    adjustRelation(w, id, att, -(3 + Math.max(0, sympathy)) * (c.stats.democracy > 60 ? 1.4 : 0.8));
    if (c.stats.democracy > 60 && c.stats.gdp > 150 && getRelation(w, id, def) > 55 && getRelation(w, id, att) < 60 && !w.sanctions.includes(`${id}>${att}`))
      w.sanctions.push(`${id}>${att}`);
  }
  return out;
}

export const round1 = (v: number) => Math.round(v * 10) / 10;

/** Applicerar en lista och samlar effekter/fel. */
export function applyAll(w: WorldState, actions: unknown[]) {
  const effects: string[] = [], errors: string[] = [];
  for (const a of actions) {
    const r = applyAction(w, a);
    if (r.ok && r.effect) effects.push(r.effect);
    if (!r.ok && r.error) errors.push(r.error);
  }
  return { effects, errors };
}
