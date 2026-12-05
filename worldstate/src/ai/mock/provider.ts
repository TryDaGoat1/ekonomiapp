/**
 * Lokal mock-AI: regelbaserad tolkning av fritext till strukturerade beslut.
 * Gratis, offline och deterministisk nog för utveckling och test. Den följer exakt samma
 * kontrakt (DecisionResponse) som en riktig språkmodell kommer att göra.
 */
import type { EngineAction } from "@/engine/actions";
import { feasibilityFor, evaluateProposal } from "@/engine/interest";
import { getRelation, isAtWar, relationLevel, treatiesOf, hasSanction } from "@/engine/relations";
import { BORDERS } from "@/engine/scenario";
import { militaryStrength } from "@/engine/stats";
import type { CountryState, Treaty, VoteKind, WorldState } from "@/engine/types";
import type { DecisionContext } from "../context";
import type { AIProvider, AITools } from "../types";
import { costly, base, has, list, needTarget, nm, pct, type Ctx, type R } from "./util";
import { normalize } from "../normalize";
import { buildContext } from "../context";
import { lastWithTargets, mentions } from "../memory";
import { airStrike, armyOrder as armyOrderIntent, peaceTerms, regionIndependence, spy, SPY_RE, STRIKE_RE } from "./military";
import { findArmy } from "@/engine/armies";
import { mobilizeTerms, mobilizeView } from "@/engine/costs";
import { LEVEL_LABEL, fiscalRoom } from "@/engine/treasury";
import { GOOD_LABEL, buyers, supplyOf, type TradeGood } from "@/engine/trade";
import { aidRequest, intelRequest, wantsAid, wantsIntel } from "./aid";
import { allMovements } from "@/engine/separatism";
import { parentOf } from "@/engine/separatism";
import { sideOf, sidePower, warScore } from "@/engine/war";
import { playerAlliances, position, ruleFor, RULE_LABEL, VOTE_INFO } from "@/engine/alliances";

const ALLY_REF = /\b(our|my|the) (alliance|pact|bloc|coalition|defen[cs]e (pact|alliance|union))\b|\balliance (page|tab|members|vote|votes|voting)\b|\bpropose (a )?vote\b|\bvote on\b/;
const INTENTS: { re: RegExp; fn: (c: Ctx) => R }[] = [
  { re: /\b(create|form|found|start|establish|launch|set up|make)\b.{0,30}\b(alliance|pact|bloc|coalition|organi[sz]ation|union)\b.{0,80}\b(called|named)\b|\b(new|own) (defen[cs]e |military |economic |political )?(alliance|bloc|coalition)\b/, fn: allianceCreate },
  { re: /^(?!.*\b(military|defen[cs]e|army|armed forces)\b).*\b(budget|treasury|finances|fiscal|deficit|public debt|our debt|bailout)\b/, fn: treasury },
  { re: /\b(sell|export|exports)\b|\b(trade|export) (market|window|contracts?)\b|\bopen (the )?trade\b/, fn: sell },
  { re: /^(what|how|who|why|should|status|brief|advise|advice|recommend|summar|tell me|show me)|\?\s*$/, fn: briefing },
  { re: /\b(offensive|defensive)\b/, fn: stance },
  { re: /\bmobilize\b/, fn: mobilize },
  { re: /\barm\b/, fn: armSupport },
  { re: /\bindependen/, fn: independence },
  { re: /\b(declare war|invade|invasion|attack|military (strike|operation)|go to war)\b/, fn: war },
  { re: /\b(peace|ceasefire|cease-fire|armistice|end the war|mediate|resolve the (conflict|war))\b/, fn: peace },
  { re: /\b(lift|remove|end|drop)\b.*\b(sanction|embargo)/, fn: (c) => sanctions(c, false) },
  { re: /\b(sanction|embargo)/, fn: (c) => sanctions(c, true) },
  { re: /\b(leave|exit|withdraw from|quit|pull out of)\b/, fn: (c) => leaveTreaty(c) },
  { re: /\b(join|apply (for|to)|membership|accede|accession)\b/, fn: joinTreaty },
  { re: /\b(annex)/, fn: annex },
  { re: /\b(union with|unite|unif|merge|federation|confederation|single state|new country|one country)\b/, fn: union },
  { re: /\b(alliance|defen[cs]e pact|mutual defen[cs]e|military pact|security pact)\b/, fn: alliance },
  { re: /\b(tariff|trade (deal|agreement|pact)|free trade|fta|customs union)\b/, fn: trade },
  { re: /\b(currency|dollar|euro\b|yuan|dollari[sz]|euroi[sz])/, fn: currency },
  { re: /\b(military|defen[cs]e|army|armed forces) (spending|budget)|(boost|increase|cut|reduce|raise) (the )?(military|defen[cs]e)\b/, fn: military },
  { re: /\b(monarchy|republic|democra|dictator|authoritarian|constitution|parliamentary system|presidential system|referendum on)/, fn: government },
  { re: /\b(tax|vat)\b|taxes/, fn: taxes },
  { re: /\b(invest|build|fund|programme|program|construct|develop)\b/, fn: invest },
  { re: /\b(migration|immigration|asylum|refugee|border control)/, fn: migration },
  { re: /\b(recogni[sz]e)/, fn: recognize },
  { re: /\b(condemn|denounce|critici[sz]e|expel|recall (our )?ambassador|break (off )?(diplomatic )?relations|cut ties)\b/, fn: worsen },
  { re: /\b(improve|strengthen|deepen|repair|normali[sz]e|visit|praise|support|aid|help|cooperat|friend|apolog|reach out|dialogue|talks with|relations?|relationship|ties|better|closer|congratulat|thank|welcome|invite|partner|engage)/, fn: improve },
];

export const mockProvider: AIProvider = {
  id: "mock", label: "Local simulation (offline)", kind: "local",
  async decide(ctx: DecisionContext, tools: AITools) {
    const w = tools.world;
    const c: Ctx = {
      ctx, w, low: normalize(ctx.input), p: w.countries[ctx.player.id],
      t: ctx.targets.map((x) => w.countries[x.id]), num: parseNum(ctx.input),
    };
    if (/\b(our neighbou?rs|neighbou?ring countries|all neighbou?rs)\b/.test(c.low) && !c.t.length)
      c.t = (BORDERS[c.p.id] ?? []).filter((id) => w.countries[id]?.alive).map((id) => w.countries[id]);
    // Minne: "dem/them/det landet" → landet vi nyss pratade om.
    if (!c.t.length && PRONOUN.test(c.low)) {
      const last = lastWithTargets(ctx.memory);
      if (last) c.t = last.targets.filter((id) => w.countries[id]?.alive).map((id) => w.countries[id]);
    }
    // Följdorder: "och Finland också", "samma för Norge", "gör det igen".
    const follow = followUp(c);
    if (follow) return this.decide(follow, tools);
    return consistency(c, route(c));
  },
};

const PRONOUN = /\b(them|they|their|theirs|there|that country|this country|same country|those guys|the enemy)\b/;
function route(c: Ctx): R {
  if (wantsAid(c)) return aidRequest(c);
  if (wantsIntel(c)) return intelRequest(c);
  const ally = allianceRouting(c);
  if (ally) return ally;
  if (wantsArmy(c)) { const r = armyOrderIntent(c); if (r) return r; }
  if (STRIKE_RE.test(c.low)) return airStrike(c);
  if (SPY_RE.test(c.low)) return spy(c);
  for (const i of INTENTS) if (i.re.test(c.low)) return i.fn(c);
  return fallback(c);
}

function wantsArmy(c: Ctx): boolean {
  if (/\b(spending|budget)\b/.test(c.low)) return false;
  if (findArmy(c.w as WorldState, c.p.id, c.ctx.input)) return true;
  if (/\b(all|every|our) (of our )?arm(y|ies)\b|\ball (our )?(troops|forces)\b/.test(c.low)) return true;
  if (/\b(recruit|raise|form|create|build|establish) (a )?(new )?(field )?army\b|\bnew army\b/.test(c.low)) return true;
  if (/\b(where|status|list|show)\b.*\barm(y|ies)\b/.test(c.low)) return true;
  return /\b(move|send|deploy|station|redeploy|position|march|transfer|relocate)\b.*\b(troops|arm(y|ies)|forces|divisions?)\b/.test(c.low);
}

/** Återanvänd förra ordern med nya länder, eller upprepa den. */
function followUp(c: Ctx): DecisionContext | null {
  const mem = c.ctx.memory;
  const last = [...mem].reverse().find((m) => m.tone !== "neutral" || m.targets.length);
  if (!last) return null;
  const again = /^(do (it|that|this) again|again|repeat( that| it)?|same again|once more)\b/.test(c.low);
  const more = /^(and|also|same (for|with)|what about|how about|plus)\b|\b(too|as well)\s*[.!]?$/.test(c.low) && c.t.length > 0 && !INTENTS.slice(0, -1).some((i) => i.re.test(c.low.replace(/^(and|also|plus)\s+/, "")));
  if (!again && !more) return null;
  let input = last.text;
  if (more) {
    const oldNames = last.targets.map((id) => c.w.countries[id]?.name).filter(Boolean) as string[];
    const newNames = list(c.t.map((t) => t.name));
    const found = oldNames.find((n) => input.toLowerCase().includes(n.toLowerCase()));
    input = found ? input.replace(new RegExp(found.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), newNames) : `${input} ${newNames}`;
  }
  const next = buildContext(c.w as WorldState, input, c.ctx.confirmed);
  next.memory = mem;
  return next;
}

const FRIENDLY_INTENTS = new Set(["improve_relations", "alliance", "trade", "union", "alliance_create"]);
const HOSTILE_INTENTS = new Set(["war", "sanctions", "worsen", "spy", "strike", "condemn"]);

/** Stämmer ordern med det vi pratat om? Annars: fråga om det var en felskrivning. */
function consistency(c: Ctx, r: R): R {
  if (c.ctx.confirmed || r.verdict === "clarify" || r.verdict === "confirm" || r.verdict === "briefing" || r.verdict === "rejected") return r;
  const w = c.w as WorldState;
  for (const id of r.targets) {
    const t = w.countries[id];
    if (!t || id === c.p.id) continue;
    const m = mentions(c.ctx.memory, id);
    const atWar = isAtWar(w, c.p.id, id);
    if (FRIENDLY_INTENTS.has(r.intent) && (atWar || (m.hostile >= 2 && m.lastTone === "hostile"))) {
      const alt = similarCountries(c, id);
      return base(c, "check", { verdict: "confirm", feasibility: r.feasibility, interpretation: `Check: ${r.interpretation}`,
        narrative: `That surprises me. ${atWar ? `We are at war with ${t.name}` : `We have just been discussing action against ${t.name}`}${m.hostile ? ` (${m.hostile} of your recent orders)` : ""}, and now you want to ${r.interpretation.replace(/\.$/, "").replace(/^\w/, (x) => x.toLowerCase())}? Did you mean that, or was it a slip of the keyboard?`,
        choices: [{ label: `Yes – ${r.interpretation.replace(/\.$/, "")}`, command: `/confirm ${c.ctx.input}` },
          ...(atWar ? [{ label: `Peace options with ${t.name}`, command: `What peace terms could we offer ${t.name}?` }] : []),
          ...alt.map((a) => ({ label: `I meant ${a}`, command: c.ctx.input.replace(new RegExp(t.name, "i"), a) })),
          { label: "No, cancel", command: `Brief me on ${t.name}` }].slice(0, 4) });
    }
    if (HOSTILE_INTENTS.has(r.intent) && !atWar && (m.friendly >= 2 && m.lastTone === "friendly" || w.treaties.some((x) => x.active && x.members.includes(id) && x.members.includes(c.p.id) && x.obligations.includes("mutual_defense")))) {
      const alt = similarCountries(c, id);
      return base(c, "check", { verdict: "confirm", feasibility: r.feasibility, interpretation: `Check: ${r.interpretation}`,
        narrative: `Are you sure? ${t.name} ${w.treaties.some((x) => x.active && x.members.includes(id) && x.members.includes(c.p.id)) ? "is one of our treaty partners" : "is a country we have been courting"}${m.friendly ? ` – your recent orders aimed to improve ties` : ""}. Did you mean to ${r.interpretation.replace(/\.$/, "").replace(/^\w/, (x) => x.toLowerCase())}?`,
        choices: [{ label: "Yes, go ahead", command: `/confirm ${c.ctx.input}` }, ...alt.map((a) => ({ label: `I meant ${a}`, command: c.ctx.input.replace(new RegExp(t.name, "i"), a) })), { label: "No, cancel", command: `Brief me on ${t.name}` }].slice(0, 4) });
    }
  }
  return r;
}

/** Länder vi pratat om som liknar det nämnda (felskrivning?). */
function similarCountries(c: Ctx, id: string): string[] {
  const out = new Set<string>();
  for (const m of c.ctx.memory.slice(-8)) for (const x of m.targets) if (x !== id && c.w.countries[x]?.alive) out.add(c.w.countries[x].name);
  return [...out].slice(0, 1);
}

function parseNum(s: string): number | null {
  const m = s.match(/(-?\d+(?:[.,]\d+)?)\s*(%|percent|pp|percentage)/i);
  return m ? Number(m[1].replace(",", ".")) : null;
}

// ---------- Rådgivning ----------
function briefing(c: Ctx): R {
  const { w, p } = c;
  if (c.t.length) {
    const t = c.t[0];
    const to = getRelation(w, p.id, t.id), from = getRelation(w, t.id, p.id);
    const shared = treatiesOf(w, t.id).filter((x) => x.members.includes(p.id)).map((x) => x.short);
    const ev = evaluateProposal(w, t.id, p.id, "trade", { noise: false });
    return base(c, "briefing", {
      verdict: "briefing", feasibility: 100, interpretation: `Briefing on ${t.name}.`,
      narrative: `${t.name} views us as ${relationLevel(from).label.toLowerCase()} (${Math.round(from)}); our view of them is ${Math.round(to)}. ` +
        `${shared.length ? `We share ${list(shared)}. ` : "We share no formal agreements. "}` +
        `${t.name} is ${t.government.replace(/_/g, " ")} with a GDP of about $${Math.round(t.stats.gdp)} bn and stability ${Math.round(t.stats.stability)}/100.`,
      advisors: [
        { role: "Foreign Ministry", view: ev.score > 10 ? `${t.name} is receptive to closer economic ties.` : `Expect resistance from ${t.name}: ${ev.reasons[0]}.` },
        { role: "Defense Staff", view: `Military strength index: ${t.name} ${militaryStrength(t.stats, t.nuclear)} vs our ${militaryStrength(p.stats, p.nuclear)}.` },
      ],
      choices: [
        { label: `Propose trade agreement`, command: `Propose a free trade agreement with ${t.name}` },
        { label: `State visit`, command: `Make a state visit to ${t.name} to improve relations` },
        ...(to < 40 ? [{ label: `Condemn ${t.name}`, command: `Condemn ${t.name}` }] : [{ label: `Propose alliance`, command: `Propose a defense alliance with ${t.name}` }]),
      ],
    });
  }
  const ranked = w.relationIds.filter((id) => id !== p.id).map((id) => ({ id, v: getRelation(w, id, p.id) }));
  ranked.sort((a, b) => a.v - b.v);
  const threats = ranked.slice(0, 3).map((x) => `${nm(c, x.id)} (${Math.round(x.v)})`);
  const friends = ranked.slice(-3).reverse().map((x) => `${nm(c, x.id)} (${Math.round(x.v)})`);
  const s = p.stats;
  const issues = [
    s.inflation > 6 && `inflation is high at ${s.inflation.toFixed(1)}%`,
    s.budgetBalance < -4 && `the budget deficit is ${(-s.budgetBalance).toFixed(1)}% of GDP`,
    s.approval < 40 && `government approval is weak (${Math.round(s.approval)})`,
    s.stability < 40 && `political stability is fragile (${Math.round(s.stability)})`,
    s.unemployment > 9 && `unemployment stands at ${s.unemployment.toFixed(1)}%`,
  ].filter(Boolean) as string[];
  return base(c, "briefing", {
    verdict: "briefing", feasibility: 100, interpretation: "Situation briefing.",
    narrative: `Growth is ${s.gdpGrowth.toFixed(1)}%, inflation ${s.inflation.toFixed(1)}%, approval ${Math.round(s.approval)}. ` +
      (issues.length ? `Main concerns: ${list(issues)}. ` : "No acute domestic crisis. ") +
      `Closest partners: ${list(friends)}. Most hostile: ${list(threats)}.`,
    advisors: [
      { role: "Finance Ministry", view: s.budgetBalance < -3 ? "Fiscal room is limited. Large programs need tax increases or cuts." : "We have fiscal room for targeted investment." },
      { role: "Domestic Politics", view: s.approval < 45 ? "Avoid unpopular reforms before the next election." : "Political capital is available for reform." },
    ],
    choices: [
      { label: "Invest in research", command: "Invest in research and technology" },
      { label: "Improve ties with a rival", command: `Seek dialogue with ${nm(c, ranked[0].id)}` },
    ],
  });
}

// ---------- Säkerhet ----------
function war(c: Ctx): R { return war_(c); }
function war_(c: Ctx): R {
  const miss = needTarget(c, "go to war"); if (miss) return miss;
  const { w, p } = c, t = c.t[0];
  if (isAtWar(w, p.id, t.id)) return base(c, "war", { verdict: "rejected", feasibility: 0, interpretation: `We are already at war with ${t.name}.`, narrative: "Consider peace talks instead." });
  const mp = militaryStrength(p.stats, p.nuclear), mt = militaryStrength(t.stats, t.nuclear);
  const defenders = treatiesOf(w, t.id).filter((x) => x.obligations.includes("mutual_defense")).flatMap((x) => x.members).filter((m) => m !== t.id && m !== p.id);
  const risks = [
    `${t.name}'s military strength: ${mt} vs our ${mp}.`,
    defenders.length ? `${list([...new Set(defenders)].slice(0, 5).map((d) => nm(c, d)))} ${defenders.length > 5 ? "and others " : ""}are bound to defend ${t.name}.` : `${t.name} has no mutual defense partners.`,
    "Expect sanctions and severe diplomatic isolation from democracies.",
    ...(t.nuclear ? [`${t.name} is a nuclear power.`] : []),
  ];
  const feas = Math.max(2, Math.min(80, 40 + (mp - mt) - defenders.length * 3));
  if (!c.ctx.confirmed)
    return base(c, "war", { verdict: "confirm", feasibility: feas, interpretation: `Declare war on ${t.name}.`, risks,
      narrative: `This is the gravest decision a government can take. Your chiefs of staff and foreign ministry advise strongly against it.`,
      advisors: [{ role: "Defense Staff", view: mp > mt + 15 ? "We can achieve initial military gains, but occupation would be costly." : "We do not have the military advantage required." }, { role: "Foreign Ministry", view: "This would destroy years of diplomacy and trigger sanctions." }],
      choices: [{ label: `Confirm: declare war on ${t.name}`, command: `/confirm Declare war on ${t.name}` }, { label: "Cancel", command: `Seek dialogue with ${t.name}` }] });
  return base(c, "war", { verdict: "executed", feasibility: feas, interpretation: `Declare war on ${t.name}.`, risks,
    narrative: `We are now at war with ${t.name}. International reactions are coming in.`,
    actions: [
      { type: "war_declare", attacker: p.id, defender: t.id },
      { type: "stat", country: p.id, stat: "stability", delta: -6 },
      { type: "stat", country: p.id, stat: "approval", delta: p.stats.democracy > 60 ? -10 : 4 },
      { type: "news", headline: `${p.name} declares war on ${t.name}`, body: `${p.name} has formally declared war on ${t.name}. Markets fell and the UN Security Council was called into emergency session.`, countries: [p.id, t.id], category: "conflict", importance: 3 },
    ] satisfies EngineAction[],
    reactions: [{ country: t.id, text: `"We will defend every inch of our territory."` }] });
}

function peace(c: Ctx): R {
  const terms = peaceTerms(c);
  if (terms && (!/\b(talks|negotiat|mediat)/.test(c.low))) return terms;
  const { w, p } = c;
  const ownWar = w.wars.find((x) => [...x.attackers, ...x.defenders].includes(p.id) && (!c.t.length || c.t.some((t) => [...x.attackers, ...x.defenders].includes(t.id))));
  if (ownWar) {
    const enemy = ownWar.attackers.includes(p.id) ? ownWar.defenders[0] : ownWar.attackers[0];
    return base(c, "peace", { verdict: "executed", feasibility: 70, interpretation: `Open a peace conference with ${nm(c, enemy)}.`,
      narrative: "The conference room is ready. Draw the new border on the map, add reparations, a demilitarized zone or a prisoner exchange, and see how they judge each term before you propose.",
      actions: [{ type: "peace_open", enemy }], open: "peace" });
  }
  const war = w.wars.find((x) => c.t.some((t) => [...x.attackers, ...x.defenders].includes(t.id))) ?? (c.t.length ? undefined : w.wars[0]);
  if (!war) return base(c, "peace", { verdict: "clarify", feasibility: 0, interpretation: "Mediate a conflict.", narrative: c.t.length ? `There is no active war involving ${list(c.t.map((t) => t.name))}.` : "There are no active wars." });
  const a = war.attackers[0], d = war.defenders[0];
  const standing = (getRelation(w, a, p.id) + getRelation(w, d, p.id)) / 2;
  const feas = Math.round(Math.max(3, Math.min(70, standing - 25 + p.credibility / 5)));
  if (standing < 40) return base(c, "mediate", { verdict: "rejected", feasibility: feas, interpretation: `Mediate in the ${war.name}.`,
    narrative: `Neither side sees ${p.name} as a neutral broker (average standing ${Math.round(standing)}). The offer was politely declined.`,
    actions: [{ type: "relation", from: a, to: p.id, delta: 1 }, { type: "relation", from: d, to: p.id, delta: 1 }] });
  return base(c, "mediate", { verdict: "negotiating", feasibility: feas, interpretation: `Mediate in the ${war.name}.`,
    narrative: `${nm(c, a)} and ${nm(c, d)} accepted ${p.name}'s offer to host talks. Success depends on both governments' calculations.`,
    negotiation: { kind: "peace", title: `${war.name} talks (mediated by ${p.name})`, parties: [d], proposer: a, terms: { mediator: p.id } },
    actions: [{ type: "relation", from: a, to: p.id, delta: 3 }, { type: "relation", from: d, to: p.id, delta: 3 }, { type: "credibility", country: p.id, delta: 3 }] });
}

const GOOD_WORDS: [RegExp, TradeGood][] = [
  [/\b(weapons?|arms|equipment|tanks|missiles|military (equipment|hardware))\b/, "weapons"], [/\boil\b/, "oil"], [/\b(natural )?gas\b|\blng\b/, "gas"],
  [/\b(grain|wheat|food)\b/, "grain"], [/\b(chips|semiconductors?)\b/, "chips"], [/\b(minerals?|metals?|copper|iron|cobalt|lithium)\b/, "minerals"], [/\b(goods|machinery|cars|products)\b/, "goods"],
];
function sell(c: Ctx): R {
  const w = c.w as WorldState;
  const good = GOOD_WORDS.find(([re]) => re.test(c.low))?.[1];
  const supply = supplyOf(w);
  if (good && !supply.some((x) => x.good === good)) return base(c, "trade_sell", { verdict: "rejected", feasibility: 0, interpretation: `Sell ${GOOD_LABEL[good].toLowerCase()}.`, open: "trade",
    narrative: `We do not produce ${GOOD_LABEL[good].toLowerCase()} for export. What we can sell: ${supply.map((x) => GOOD_LABEL[x.good].toLowerCase()).join(", ") || "very little"}.` });
  const t = c.t[0];
  if (good && t) {
    const b = buyers(w, good).find((x) => x.id === t.id);
    if (!b) return base(c, "trade_sell", { verdict: "rejected", feasibility: 0, interpretation: `Sell ${GOOD_LABEL[good].toLowerCase()} to ${t.name}.`, open: "trade", good,
      narrative: `${t.name} has no need for our ${GOOD_LABEL[good].toLowerCase()}. The trade window shows who is buying.` });
    if (b.blocked) return base(c, "trade_sell", { verdict: "rejected", feasibility: 0, interpretation: `Sell ${GOOD_LABEL[good].toLowerCase()} to ${t.name}.`, open: "trade", good, narrative: `${t.name}: ${b.blocked.toLowerCase()}.` });
    return base(c, "trade_sell", { verdict: "executed", feasibility: 85, interpretation: `Open trade talks with ${t.name} on ${GOOD_LABEL[good].toLowerCase()}.`, open: "trade", good,
      narrative: `${t.name} needs about $${b.demand} bn of ${GOOD_LABEL[good].toLowerCase()} a year and would likely pay around ${b.price >= 0 ? "+" : ""}${b.price}% versus the world price. The talks are open – set the terms or write your offer.`,
      actions: [{ type: "trade_open", buyer: t.id, good }] });
  }
  return base(c, "trade_sell", { verdict: "briefing", feasibility: 0, interpretation: "Open the trade market.", open: "trade", ...(good ? { good } : {}),
    narrative: supply.length ? `We can sell ${supply.map((x) => `${GOOD_LABEL[x.good].toLowerCase()} (up to $${x.free} bn a year)`).join(", ")}. The trade window lists buyers and prices.` : "We have little to export. The trade window shows what is possible." });
}

function treasury(c: Ctx): R {
  const f = fiscalRoom(c.w as WorldState, c.p.id);
  const budget = has(c, /\bbudget\b/);
  return base(c, "treasury", { verdict: "executed", feasibility: 100, interpretation: budget ? "Open the yearly budget." : "Report on public finances.",
    narrative: `Fiscal room is ${f.score}/100 (${LEVEL_LABEL[f.level].toLowerCase()}): ${f.reasons.join("; ").toLowerCase()}.${budget ? " The yearly budget is open – set taxes and spending and put it to parliament." : ""}`,
    advisors: [{ role: "Finance Ministry", view: f.level === "healthy" ? "We can afford our plans." : f.level === "broke" ? "We are out of money. Without savings, markets will stop lending to us." : "Every new expense now costs more. Prioritize." }],
    open: budget ? "budget" : "treasury" });
}

function military(c: Ctx): R {
  const { w, p } = c;
  const cut = has(c, /\b(cut|reduce|lower|decrease|slash)\b/);
  const cur = p.stats.defenseSpending;
  let delta = c.num !== null ? (has(c, /\bto\b/) ? c.num - cur : c.num) : 0.5;
  if (cut && delta > 0) delta = -delta;
  delta = Math.max(-cur + 0.3, Math.min(10, delta));
  const rivals = w.relationIds.filter((id) => id !== p.id && getRelation(w, id, p.id) < 35 && (BORDERS[p.id] ?? []).includes(id));
  return base(c, "military_budget", {
    verdict: "scheduled", feasibility: delta > 2 ? 55 : 85,
    interpretation: `${delta > 0 ? "Increase" : "Reduce"} defense spending by ${Math.abs(delta).toFixed(1)}% of GDP.`,
    narrative: `The budget change takes effect immediately; readiness changes over the next year.`,
    risks: delta > 0 ? ["Higher deficit", ...(rivals.length ? [`${list(rivals.map((r) => nm(c, r)))} may see this as a threat.`] : [])] : ["Allies may question our commitment."],
    advisors: [{ role: "Finance Ministry", view: `Budget balance ${pct(-delta)} pp of GDP.` }, { role: "Defense Staff", view: delta > 0 ? "Welcome. Procurement takes time." : "This will erode readiness." }],
    actions: [
      { type: "stat", country: p.id, stat: "defenseSpending", delta },
      { type: "stat", country: p.id, stat: "budgetBalance", delta: -delta },
      ...rivals.map((r) => ({ type: "relation" as const, from: r, to: p.id, delta: delta > 0 ? -2 : 1 })),
      ...treatiesOf(w, p.id).filter((t) => t.type === "defense").flatMap((t) => t.members).filter((m) => m !== p.id).slice(0, 30)
        .map((m) => ({ type: "relation" as const, from: m, to: p.id, delta: delta > 0 ? 1 : -2 })),
      { type: "schedule", days: 365, title: "Defense budget reaches the armed forces", actions: [{ type: "stat", country: p.id, stat: "readiness", delta: delta * 5 }] },
    ],
  });
}

// ---------- Diplomati ----------
function negotiate(c: Ctx, kind: "alliance" | "trade" | "union" | "peace" | "join_treaty" | "custom", parties: string[], title: string, interp: string, terms: Record<string, string> = {}): R {
  const { w, p } = c;
  const feas = feasibilityFor(w as WorldState, parties, p.id, kind, terms.treatyId);
  const evals = parties.map((id) => ({ id, ev: evaluateProposal(w as WorldState, id, p.id, kind, { treatyId: terms.treatyId, noise: false }) }));
  evals.sort((a, b) => a.ev.score - b.ev.score);
  const hardest = evals[0];
  return base(c, kind, {
    verdict: "negotiating", feasibility: feas, interpretation: interp,
    narrative: `Our diplomats have delivered the proposal. ${parties.length > 1 ? `${parties.length} governments must respond` : `${nm(c, parties[0])} will respond`} after internal deliberations.`,
    risks: hardest && hardest.ev.score < 14 ? [`${nm(c, hardest.id)}: ${hardest.ev.reasons.filter((r) => !r.startsWith("Good") && !r.startsWith("Neutral")).slice(0, 2).join("; ") || "lukewarm interest"}.`] : [],
    advisors: [{ role: "Foreign Ministry", view: feas > 60 ? "Prospects are good." : feas > 30 ? "This will be a tough negotiation; expect counter-demands." : "Success is unlikely. Consider improving relations first." }],
    negotiation: { kind, title, parties, terms },
  });
}

function alliance(c: Ctx): R {
  if (allianceName(c.ctx.input).name) return allianceCreate(c);
  const miss = needTarget(c, "form an alliance"); if (miss) return miss;
  if (has(c, /\b(economic|trade)\b/)) return trade(c);
  const names = [c.p.name, ...c.t.map((t) => t.name)];
  return negotiate(c, "alliance", c.t.map((t) => t.id), `${list(names)} defense pact`, `Propose a mutual defense alliance with ${list(c.t.map((t) => t.name))}.`, {});
}

/** Namn och förkortning ur fritext: "called the African Defence Alliance (ADA)", 'named "Nordic Shield"', "som heter …". */
export function allianceName(input: string): { name?: string; short?: string } {
  const q = input.match(/["“']([^"”']{3,60})["”']/)?.[1];
  const called = input.match(/(?:called|named|som heter|kallad|med namnet)\s+(?:the\s+)?([A-Za-zÀ-ÿ][\wÀ-ÿ\s&-]{2,60}?)(?=\s*\(|\s+(?:with|and|including|med|och|abbreviat\w*|short)\b|[.,;!]|$)/i)?.[1];
  const name = (q ?? called)?.trim().replace(/\s+/g, " ");
  const short = input.match(/\(([A-Za-z]{2,8})\)/)?.[1] ?? input.match(/(?:abbreviat\w*|short(?:ened)?|förkortning(?:en)?|acronym)\s*(?:as|to|is|:|=)?\s*["“']?([A-Za-z]{2,8})\b/i)?.[1];
  return { name: name ? name.replace(/\b\w/g, (x) => x.toUpperCase()) : undefined, short: short?.toUpperCase() };
}

function allianceCreate(c: Ctx): R {
  const { name, short } = allianceName(c.ctx.input);
  const tt = has(c, /\b(economic|trade|customs|market)\b/) ? "economic" : has(c, /\b(political|diplomatic)\b/) ? "political" : "defense";
  if (!c.t.length) return base(c, "alliance", { verdict: "clarify", feasibility: 0, open: "alliances",
    interpretation: `Found a new ${tt} alliance${name ? ` – the ${name}` : ""}.`,
    narrative: `Which countries should we invite as founding members? Name them (for example "Create an alliance called the African Defence Alliance (ADA) with Kenya and Ethiopia"), or use the form in the Alliances tab.` });
  const fullName = name ?? `${c.p.name.split(" ")[0]}-led ${tt === "defense" ? "Defence Alliance" : tt === "economic" ? "Economic Community" : "Political Union"}`;
  const abbr = (short ?? fullName.split(/[\s-]+/).filter((x) => x && !/^(of|and|the|for)$/i.test(x)).map((x) => x[0]).join("")).toUpperCase().slice(0, 8);
  const r = negotiate(c, "alliance", c.t.map((t) => t.id), `${fullName} (${abbr})`, `Found the ${fullName} (${abbr}), a ${tt} alliance with ${list(c.t.map((t) => t.name))}.`, { name: fullName, short: abbr, treatyType: tt });
  return { ...r, intent: "alliance_create", open: "alliances" };
}

const VOTE_WORDS: [RegExp, VoteKind][] = [
  [/\b(declare war|invade|invasion|attack|military (action|operation|strike)|go to war|war against|war on)\b/, "war"],
  [/\b(lift|remove|end)\b.*\bsanction/, "aid"],
  [/\b(sanction|embargo)/, "sanction"],
  [/\b(expel|kick (out)?|throw out|remove|suspend)\b/, "expel"],
  [/\b(invite|admit|accept|enlarge|bring in|let in|join)\b/, "invite"],
  [/\b(exercise|drill|show of force|manoeuv|maneuv)/, "exercise"],
  [/\b(aid|help|assist|support|relief)\b/, "aid"],
  [/\b(condemn|denounce|criticize|warn)\b/, "condemn"],
  [/\b(peace|ceasefire|cease-fire|truce)\b/, "peace"],
];

/** Allt som nämner spelarens allians: omröstning, översikt eller skapande. */
function allianceRouting(c: Ctx): R | null {
  const { w, p } = c;
  const named = c.ctx.treaties.map((x) => w.treaties.find((t) => t.id === x.id)!).filter((t) => t?.members.includes(p.id) && !t.hub);
  const refers = ALLY_REF.test(c.low) || named.length > 0;
  if (!refers) return null;
  const kind = VOTE_WORDS.find(([re]) => re.test(c.low))?.[1];
  if (!ALLY_REF.test(c.low) && !kind) return null;
  if (/\b(create|form|found|establish|set up|start)\b.{0,25}\b(new|own)\b/.test(c.low) || allianceName(c.ctx.input).name && /\b(create|form|found|establish)\b/.test(c.low)) return allianceCreate(c);
  if (/\b(leave|exit|withdraw from|quit)\b/.test(c.low)) return named.length ? null : playerAlliances(w as WorldState, p.id)[0] ? leaveTreaty(c, playerAlliances(w as WorldState, p.id)[0]) : null;
  const mine = playerAlliances(w as WorldState, p.id);
  const t = named[0] ?? mine[0];
  if (!t) return base(c, "alliance_info", { verdict: "briefing", feasibility: 0, open: "alliances", interpretation: "Alliance matters.",
    narrative: `${p.name} is not a member of any alliance yet. You can found one from the Alliances tab – give it a name and an abbreviation and invite founding members.` });
  if (!kind) return allianceBriefing(c, mine);
  const target = c.t.find((x) => x.id !== p.id);
  if (!target) return base(c, "alliance_vote", { verdict: "clarify", feasibility: 0, open: "alliances", interpretation: `Propose a ${t.short} vote: ${VOTE_INFO[kind].label.toLowerCase()}.`,
    narrative: `Against which country? Name it, or use the "Propose a vote" form in the Alliances tab.` });
  const draft = { id: "draft", treatyId: t.id, proposer: p.id, kind, target: target.id, title: "", rule: ruleFor(kind), votes: {}, reasons: {}, status: "open" as const, opened: w.date, closes: w.date };
  const views = t.members.filter((m) => m !== p.id && m !== target.id).map((m) => ({ m, ...position(w as WorldState, m, draft) }));
  const yes = views.filter((v) => v.choice === "yes").length, no = views.filter((v) => v.choice === "no");
  const feas = Math.round(Math.max(3, Math.min(95, ruleFor(kind) === "consensus" ? (no.length ? 12 / no.length : 85) : (100 * (yes + 1)) / (views.length + 1))));
  return base(c, "alliance_vote", {
    verdict: "executed", feasibility: feas, open: "alliances",
    interpretation: `Ask the ${t.name} (${t.short}) to vote: ${VOTE_INFO[kind].label.toLowerCase()} – ${target.name}.`,
    narrative: `We have tabled a motion in the ${t.short}: ${VOTE_INFO[kind].verb} ${target.name}. Members have ten days to vote (${RULE_LABEL[ruleFor(kind)].toLowerCase()}). Early soundings: ${yes} in favor, ${no.length} against, ${views.length - yes - no.length} undecided.`,
    risks: no.slice(0, 3).map((v) => `${nm(c, v.m)} is likely to vote no: ${v.reason}.`),
    advisors: [{ role: "Alliance Envoy", view: feas > 60 ? "The motion should pass." : no.length ? `Lobby ${list(no.slice(0, 2).map((v) => nm(c, v.m)))} before the vote closes – better relations change votes.` : "Many members are undecided." }],
    actions: [{ type: "alliance_vote", treatyId: t.id, proposer: p.id, kind, target: target.id }],
  });
}

function allianceBriefing(c: Ctx, mine: Treaty[]): R {
  const { w, p } = c;
  const open = (w.votes ?? []).filter((v) => v.status === "open" && mine.some((t) => t.id === v.treatyId));
  const lines = mine.slice(0, 4).map((t) => `${t.name} (${t.short}): ${t.members.length} members${t.leader ? `, led by ${nm(c, t.leader)}` : ""}.`);
  return base(c, "alliance_info", { verdict: "briefing", feasibility: 0, open: "alliances", interpretation: "Alliance overview.",
    narrative: `${lines.join(" ")} ${open.length ? `${open.length} vote${open.length > 1 ? "s are" : " is"} open – ${open.filter((v) => !v.votes[p.id]).length} still need our vote.` : "No votes are open."} You can propose sanctions, joint military action, invitations and more from the Alliances tab, or just tell me (e.g. "Ask our alliance to sanction Iran").`,
    choices: [{ label: "Open the Alliances tab", command: "Show our alliance" }] });
}

function trade(c: Ctx): R {
  const miss = needTarget(c, "negotiate trade"); if (miss) return miss;
  const { p } = c;
  if (has(c, /\b(impose|raise|increase|introduce|slap)\b.*tariff/)) {
    const t = c.t[0];
    return base(c, "tariffs", { verdict: "executed", feasibility: 95, interpretation: `Impose tariffs on imports from ${t.name}.`,
      narrative: `Tariffs take effect immediately. ${t.name} is considering retaliation.`,
      risks: ["Higher consumer prices", "Retaliatory tariffs likely"],
      advisors: [{ role: "Finance Ministry", view: "Small revenue gain, net economic loss." }, { role: "Domestic Politics", view: "Popular with affected domestic industries." }],
      actions: [
        { type: "relation", from: t.id, to: p.id, delta: -7, lasting: 0.6 }, { type: "relation", from: p.id, to: t.id, delta: -3 },
        { type: "stat", country: p.id, stat: "inflation", delta: 0.2 }, { type: "stat", country: p.id, stat: "potentialGrowth", delta: -0.05 },
        { type: "stat", country: t.id, stat: "potentialGrowth", delta: -0.05 },
        { type: "news", headline: `${p.name} imposes tariffs on ${t.name}`, body: `${p.name} announced new tariffs on imports from ${t.name}, escalating trade tensions.`, countries: [p.id, t.id], category: "economy", importance: 2 },
      ],
      reactions: [{ country: t.id, text: `"We reserve the right to respond proportionately."` }] });
  }
  const union = c.w.treaties.find((x) => x.active && x.obligations.includes("customs_union") && x.members.includes(p.id) && c.t.some((t) => !x.members.includes(t.id)));
  if (union) return base(c, "trade", { verdict: "rejected", feasibility: 0, interpretation: `Negotiate a free trade agreement with ${list(c.t.map((t) => t.name))}.`,
    narrative: `As a member of the ${union.short} customs union, ${p.name} cannot sign its own trade agreements. Trade policy is negotiated by the union on behalf of all members. Leaving the union would be required, at high cost.`,
    choices: [{ label: "Improve relations instead", command: `Seek closer cooperation with ${c.t[0].name}` }] });
  return negotiate(c, "trade", c.t.map((t) => t.id), `${list([p.name, ...c.t.map((t) => t.name)])} free trade agreement`, `Negotiate a free trade agreement with ${list(c.t.map((t) => t.name))}.`);
}

function union(c: Ctx): R {
  const miss = needTarget(c, "form a union"); if (miss) return miss;
  const t = c.t[0];
  const newName = c.ctx.input.match(/(?:called|named)\s+(?:the\s+)?["“]?([A-Z][\w\s'-]{2,40}?)["”]?(?:\.|,|$)/)?.[1]?.trim();
  if (!c.ctx.confirmed) {
    const feas = feasibilityFor(c.w as WorldState, [t.id], c.p.id, "union");
    return base(c, "union", { verdict: "confirm", feasibility: feas, interpretation: `Propose a full political union with ${t.name}${newName ? ` as "${newName}"` : ""}.`,
      narrative: `A union would end ${t.name}'s existence as a separate state after a transition period. Very few governments accept this.`,
      risks: ["Failure damages relations", "Domestic opposition to sharing sovereignty"],
      advisors: [{ role: "Constitutional Advisor", view: "Requires treaty ratification and likely referendums in both countries." }],
      choices: [{ label: "Submit the union proposal", command: `/confirm ${c.ctx.input}` }] });
  }
  return negotiate(c, "union", [t.id], `Union of ${c.p.name} and ${t.name}`, `Propose a political union with ${t.name}.`, newName ? { newName } : {});
}

function annex(c: Ctx): R {
  const miss = needTarget(c, "annex territory"); if (miss) return miss;
  const t = c.t[0];
  return base(c, "annex", { verdict: "rejected", feasibility: 1, interpretation: `Annex ${t.name}.`,
    narrative: `${t.name} is a sovereign state and will not consent to annexation. This could only be achieved by military force, which would violate international law. You can propose a voluntary union or, at extreme cost, declare war.`,
    choices: [{ label: "Propose a voluntary union", command: `Propose a political union with ${t.name}` }] });
}

function joinTreaty(c: Ctx): R {
  const { w, p } = c;
  const tid = c.ctx.treaties[0]?.id;
  const t = w.treaties.find((x) => x.id === tid);
  if (!t) return base(c, "join", { verdict: "clarify", feasibility: 0, interpretation: "Join an organization.", narrative: `Which organization? Known: ${w.treaties.filter((x) => x.active && x.members.length > 3).map((x) => x.short).join(", ")}.` });
  if (t.members.includes(p.id)) return base(c, "join", { verdict: "rejected", feasibility: 0, interpretation: `Join ${t.short}.`, narrative: `${p.name} is already a member of ${t.short}.` });
  const parties = t.hub ? [t.hub] : t.members;
  return negotiate(c, "join_treaty", parties, `${p.name} accession to ${t.short}`, `Apply for membership of ${t.name}. All ${parties.length} members must approve.`, { treatyId: t.id });
}

function leaveTreaty(c: Ctx, forced?: Treaty): R {
  const { w, p } = c;
  const t = forced ?? w.treaties.find((x) => c.ctx.treaties.some((y) => y.id === x.id) && x.members.includes(p.id));
  if (!t) return base(c, "leave", { verdict: "clarify", feasibility: 0, interpretation: "Leave an organization.", narrative: `Name the organization. ${p.name} is a member of: ${treatiesOf(w, p.id).map((x) => x.short).join(", ") || "none"}.` });
  const notice = t.id === "eu" ? 730 : t.id === "nato" ? 365 : 180;
  const major = t.capTier >= 1 && t.members.length > 4;
  if (major && !c.ctx.confirmed)
    return base(c, "leave", { verdict: "confirm", feasibility: 95, interpretation: `Leave ${t.name}.`,
      narrative: `Withdrawal takes effect after a ${Math.round(notice / 30)}-month notice period. Relations with remaining members will suffer.`,
      risks: t.type === "integration" ? ["Loss of single-market access (lower growth)", "Business investment will fall during the transition"] : ["Loss of collective security guarantees"],
      choices: [{ label: `Confirm withdrawal from ${t.short}`, command: `/confirm Leave ${t.short}` }] });
  const others = t.members.filter((m) => m !== p.id);
  return base(c, "leave", { verdict: "scheduled", feasibility: 95, interpretation: `Leave ${t.name}.`,
    narrative: `Formal notice of withdrawal from ${t.short} has been submitted. It takes effect in ${notice} days.`,
    actions: [
      ...others.slice(0, 60).map((m) => ({ type: "relation" as const, from: m, to: p.id, delta: -5, lasting: 0.6 })),
      { type: "stat", country: p.id, stat: "approval", delta: 2 },
      { type: "news", headline: `${p.name} announces withdrawal from ${t.short}`, body: `${p.name} formally notified ${t.name} of its intention to leave.`, countries: [p.id], category: "treaty", importance: major ? 3 : 2 },
      { type: "schedule", days: notice, title: `${p.name} leaves ${t.short}`, actions: [
        { type: "treaty_leave", treatyId: t.id, country: p.id },
        ...(t.type === "integration" || t.type === "economic" ? [{ type: "stat", country: p.id, stat: "potentialGrowth", delta: -0.4 }, { type: "stat", country: p.id, stat: "tradeOpenness", delta: -8 }] : []),
        { type: "news", headline: `${p.name} formally leaves ${t.short}`, body: `The withdrawal of ${p.name} from ${t.name} is now complete.`, countries: [p.id], category: "treaty", importance: 2 },
      ] },
    ] });
}

function sanctions(c: Ctx, impose: boolean): R {
  const miss = needTarget(c, impose ? "impose sanctions" : "lift sanctions"); if (miss) return miss;
  const { w, p } = c, t = c.t[0];
  const exists = hasSanction(w as WorldState, p.id, t.id);
  if (impose === exists) return base(c, "sanctions", { verdict: "rejected", feasibility: 0, interpretation: `${impose ? "Impose" : "Lift"} sanctions on ${t.name}.`, narrative: impose ? `We already sanction ${t.name}.` : `We have no sanctions on ${t.name}.` });
  const allies = w.relationIds.filter((id) => getRelation(w, id, t.id) < 30 && getRelation(w, id, p.id) > 55).slice(0, 4);
  return base(c, "sanctions", { verdict: "executed", feasibility: 95,
    interpretation: `${impose ? "Impose" : "Lift"} economic sanctions on ${t.name}.`,
    narrative: impose ? `Sanctions are in force. Their economic bite depends on our share of ${t.name}'s trade.` : `Sanctions on ${t.name} have been lifted.`,
    risks: impose ? [`Lost exports to ${t.name}`, "Counter-sanctions possible"] : (allies.length ? [`${list(allies.map((a) => nm(c, a)))} will object.`] : []),
    actions: [
      { type: "sanction", from: p.id, to: t.id, active: impose },
      { type: "relation", from: t.id, to: p.id, delta: impose ? -12 : 8, lasting: 0.7 },
      { type: "relation", from: p.id, to: t.id, delta: impose ? -4 : 3 },
      ...allies.map((a) => ({ type: "relation" as const, from: a, to: p.id, delta: impose ? 2 : -3 })),
      { type: "news", headline: `${p.name} ${impose ? "imposes" : "lifts"} sanctions on ${t.name}`, body: `${p.name} has ${impose ? "imposed" : "lifted"} economic sanctions on ${t.name}.`, countries: [p.id, t.id], category: "economy", importance: 2 },
    ],
    reactions: [{ country: t.id, text: impose ? `"An unfriendly act that will not go unanswered."` : `"A welcome step."` }] });
}

function recognize(c: Ctx): R {
  const miss = needTarget(c, "recognize a state"); if (miss) return miss;
  const { p } = c, t = c.t[0];
  const opponents: Record<string, string> = { TWN: "CHN", UNK: "SRB", PSE: "ISR" };
  const opp = opponents[t.id];
  return base(c, "recognize", { verdict: "executed", feasibility: 90, interpretation: `Formally recognize ${t.name}.`,
    narrative: `${p.name} has extended formal diplomatic recognition to ${t.name}.`,
    risks: opp ? [`${nm(c, opp)} will react strongly.`] : [],
    actions: [
      { type: "relation", from: t.id, to: p.id, delta: 12, lasting: 0.8 },
      ...(opp ? [{ type: "relation" as const, from: opp, to: p.id, delta: -15, lasting: 0.7 }] : []),
      { type: "news", headline: `${p.name} recognizes ${t.name}`, body: `${p.name} established formal diplomatic relations with ${t.name}.`, countries: [p.id, t.id, ...(opp ? [opp] : [])], category: "diplomacy", importance: opp ? 2 : 1 },
    ],
    reactions: opp ? [{ country: opp, text: `"A gross interference in our internal affairs."` }] : [] });
}

function improve(c: Ctx): R {
  const miss = needTarget(c, "improve relations"); if (miss) return miss;
  const { p } = c;
  const aid = has(c, /\b(aid|assistance|help|donat)/);
  const visit = has(c, /\bvisit\b/);
  const apology = has(c, /\bapolog/);
  const delta = aid ? 7 : visit ? 5 : apology ? 6 : 3;
  const actions: EngineAction[] = [];
  for (const t of c.t) {
    const hostility = getRelation(c.w, t.id, p.id) < 25;
    const d = hostility ? Math.ceil(delta / 2) : delta;
    if (visit) {
      actions.push({ type: "relation", from: t.id, to: p.id, delta: 1 },
        { type: "schedule", days: 14, title: `State visit to ${t.name}`, actions: [{ type: "relation", from: t.id, to: p.id, delta: d, mutual: true, lasting: 0.6 },
          { type: "news", headline: `${p.name}'s leader on state visit to ${t.name}`, body: `The visit focused on trade, security and cultural ties.`, countries: [p.id, t.id], category: "diplomacy", importance: 1 }] });
    } else actions.push({ type: "relation", from: t.id, to: p.id, delta: d, lasting: 0.6 }, { type: "relation", from: p.id, to: t.id, delta: 2 });
  }
  if (aid) actions.push({ type: "stat", country: p.id, stat: "budgetBalance", delta: -0.05 * c.t.length });
  if (apology) actions.push({ type: "stat", country: p.id, stat: "approval", delta: -2 });
  return base(c, "improve_relations", { verdict: visit ? "scheduled" : "executed", feasibility: 90,
    interpretation: `${aid ? "Provide assistance to" : visit ? "Make a state visit to" : apology ? "Issue an apology to" : "Reach out diplomatically to"} ${list(c.t.map((t) => t.name))}.`,
    narrative: visit ? "The visit is being prepared and will take place in two weeks." : "The gesture has been noted.",
    risks: c.t.filter((t) => getRelation(c.w, t.id, p.id) < 25).map((t) => `${t.name} remains deeply distrustful; gains will be limited.`),
    actions });
}

function worsen(c: Ctx): R {
  const miss = needTarget(c, "condemn a country"); if (miss) return miss;
  const { p } = c;
  const severe = has(c, /\bbreak|cut ties/), expel = has(c, /expel/), recall = has(c, /recall/);
  const d = severe ? -20 : expel ? -9 : recall ? -7 : -4;
  return base(c, "worsen_relations", { verdict: "executed", feasibility: 100,
    interpretation: `${severe ? "Break diplomatic relations with" : expel ? "Expel diplomats of" : recall ? "Recall our ambassador from" : "Publicly condemn"} ${list(c.t.map((t) => t.name))}.`,
    narrative: "Our statement has been delivered.",
    actions: c.t.flatMap((t): EngineAction[] => [
      { type: "relation", from: t.id, to: p.id, delta: d, lasting: 0.5 }, { type: "relation", from: p.id, to: t.id, delta: d / 2 },
      { type: "news", headline: `${p.name} ${severe ? "breaks off relations with" : expel ? "expels diplomats from" : recall ? "recalls ambassador from" : "condemns"} ${t.name}`, body: `Diplomatic tensions rose after ${p.name}'s move against ${t.name}.`, countries: [p.id, t.id], category: "diplomacy", importance: severe ? 2 : 1 },
    ]),
    reactions: c.t.slice(0, 2).map((t) => ({ country: t.id, text: `"${p.name}'s accusations are baseless."` })) });
}

// ---------- Inrikespolitik ----------
function taxes(c: Ctx): R {
  const { p } = c;
  const lower = has(c, /\b(lower|cut|reduce|decrease|abolish)\b/);
  const n = Math.min(10, Math.abs(c.num ?? 2)) * (lower ? -1 : 1);
  const kind = has(c, /\bvat\b/) ? "VAT" : has(c, /corporate/) ? "corporate tax" : has(c, /carbon/) ? "carbon tax" : has(c, /income/) ? "income tax" : "taxes";
  return base(c, "taxes", { verdict: "scheduled", feasibility: p.stats.approval > 35 ? 80 : 55,
    interpretation: `${lower ? "Lower" : "Raise"} ${kind} by about ${Math.abs(n)} percentage points.`,
    narrative: `The bill goes to the legislature. If passed, it takes effect in about four months.`,
    risks: lower ? ["Larger budget deficit", "Higher debt"] : ["Weaker growth", "Lower approval"],
    advisors: [{ role: "Finance Ministry", view: `Budget balance ${pct(n * 0.4)} pp of GDP once in force.` }, { role: "Domestic Politics", view: lower ? "Popular with voters." : "Expect a public backlash." }],
    actions: [
      { type: "stat", country: p.id, stat: "approval", delta: -n * 1.2 },
      { type: "schedule", days: 120, title: `${kind} reform takes effect`, actions: [
        { type: "stat", country: p.id, stat: "taxRevenue", delta: n * 0.4 }, { type: "stat", country: p.id, stat: "budgetBalance", delta: n * 0.4 },
        { type: "stat", country: p.id, stat: "potentialGrowth", delta: -n * 0.04 },
        ...(kind === "carbon tax" && !lower ? [{ type: "stat", country: p.id, stat: "energySecurity", delta: 3 }] : []),
      ] },
    ] });
}

const SECTORS: { re: RegExp; label: string; years: number; cost: number; done: { stat: string; delta: number }[]; now?: { stat: string; delta: number }[] }[] = [
  { re: /nuclear/, label: "nuclear power program", years: 8, cost: 0.4, done: [{ stat: "energySecurity", delta: 20 }, { stat: "tech", delta: 2 }, { stat: "potentialGrowth", delta: 0.1 }] },
  { re: /renewable|solar|wind|green|clean energy/, label: "renewable energy expansion", years: 4, cost: 0.4, done: [{ stat: "energySecurity", delta: 12 }, { stat: "potentialGrowth", delta: 0.05 }] },
  { re: /infrastructure|rail|road|port|bridge|highway|transport/, label: "national infrastructure program", years: 5, cost: 0.8, done: [{ stat: "potentialGrowth", delta: 0.3 }], now: [{ stat: "unemployment", delta: -0.3 }] },
  { re: /research|technolog|science|\bai\b|artificial intelligence|semiconductor|space|innovation/, label: "research and technology initiative", years: 4, cost: 0.4, done: [{ stat: "tech", delta: 6 }, { stat: "potentialGrowth", delta: 0.15 }] },
  { re: /education|school|universit/, label: "education reform", years: 6, cost: 0.5, done: [{ stat: "potentialGrowth", delta: 0.25 }, { stat: "tech", delta: 2 }], now: [{ stat: "approval", delta: 2 }] },
  { re: /health|hospital|medical/, label: "healthcare investment", years: 3, cost: 0.5, done: [{ stat: "approval", delta: 4 }, { stat: "stability", delta: 2 }] },
  { re: /housing|homes/, label: "housing program", years: 3, cost: 0.4, done: [{ stat: "approval", delta: 3 }], now: [{ stat: "unemployment", delta: -0.2 }] },
];

function invest(c: Ctx): R {
  const { p } = c;
  if (has(c, /military|defen[cs]e|army|navy|air force/)) return military(c);
  if (has(c, /nuclear weapon|atomic bomb|nuclear arsenal/)) return nuclearWeapons(c);
  const s = SECTORS.find((x) => x.re.test(c.low));
  if (!s) return fallback(c);
  const scale = has(c, /\b(massive|major|huge|large-scale|ambitious)\b/) ? 1.6 : 1;
  const cost = s.cost * scale;
  const tight = p.stats.budgetBalance < -5 || p.stats.debt > 120;
  return base(c, "invest", { verdict: "scheduled", feasibility: tight ? 50 : 85,
    interpretation: `Launch a ${scale > 1 ? "major " : ""}${s.label} (about ${cost.toFixed(1)}% of GDP per year for ${s.years} years).`,
    narrative: `The program starts now. Results are expected around ${new Date(Date.parse(c.ctx.date) + s.years * 3.156e10).getUTCFullYear()}.`,
    risks: [...(tight ? ["Public finances are already strained; markets may react"] : []), "Cost overruns are common in large programs"],
    advisors: [{ role: "Finance Ministry", view: `Budget balance −${cost.toFixed(1)} pp of GDP during construction.` }],
    actions: [
      { type: "stat", country: p.id, stat: "budgetBalance", delta: -cost },
      ...(s.now ?? []).map((x) => ({ type: "stat" as const, country: p.id, stat: x.stat, delta: x.delta * scale })),
      { type: "news", headline: `${p.name} launches ${s.label}`, body: `The government of ${p.name} unveiled a ${s.years}-year ${s.label}.`, countries: [p.id], category: "player", importance: 1 },
      { type: "schedule", days: Math.round(s.years * 365), title: `${cap(s.label)} completed`, condition: { kind: "country_alive", ref: p.id }, actions: [
        { type: "stat", country: p.id, stat: "budgetBalance", delta: cost },
        ...s.done.map((x) => ({ type: "stat", country: p.id, stat: x.stat, delta: x.delta * scale })),
        { type: "news", headline: `${p.name} completes ${s.label}`, body: `After ${s.years} years, the ${s.label} is complete.`, countries: [p.id], category: "player", importance: 1 },
      ] },
    ] });
}

function nuclearWeapons(c: Ctx): R {
  const { w, p } = c;
  if (p.nuclear) return base(c, "nuclear", { verdict: "rejected", feasibility: 0, interpretation: "Build nuclear weapons.", narrative: `${p.name} already has nuclear weapons.` });
  const powers = w.relationIds.filter((id) => w.countries[id].stats.gdp > 1500 && id !== p.id);
  return base(c, "nuclear", { verdict: "scheduled", feasibility: Math.round(Math.min(60, p.stats.tech * 0.6)),
    interpretation: "Start a nuclear weapons program.",
    narrative: "A covert program has been authorized. It will take years and is unlikely to stay secret.",
    risks: ["Violation of the Non-Proliferation Treaty", "Severe sanctions and possible military strikes"],
    actions: [
      { type: "stat", country: p.id, stat: "budgetBalance", delta: -0.5 },
      ...powers.map((id) => ({ type: "relation" as const, from: id, to: p.id, delta: -8, lasting: 0.7 })),
      { type: "schedule", days: 2190, title: `${p.name} tests a nuclear device`, actions: [
        { type: "news", headline: `${p.name} conducts nuclear test`, body: `Seismic monitors confirmed a nuclear test by ${p.name}.`, countries: [p.id], category: "military", importance: 3 },
        ...powers.map((id) => ({ type: "relation", from: id, to: p.id, delta: -15 })),
        { type: "stat", country: p.id, stat: "budgetBalance", delta: 0.5 },
      ] },
    ] });
}

function currency(c: Ctx): R {
  const { w, p } = c;
  const cur = has(c, /dollar|usd/) ? { code: "USD", name: "United States dollar", anchor: "USA" }
    : has(c, /euro/) ? { code: "EUR", name: "Euro", anchor: "DEU" }
    : has(c, /yuan|renminbi/) ? { code: "CNY", name: "Chinese yuan", anchor: "CHN" }
    : has(c, /own currency|new (national )?currency/) ? { code: p.id.slice(0, 2) + "D", name: `${p.name} dollar`, anchor: "" } : null;
  if (!cur) return base(c, "currency", { verdict: "clarify", feasibility: 0, interpretation: "Change the national currency.", narrative: "Which currency? For example the US dollar, the euro or a new national currency." });
  if (p.currency?.code === cur.code) return base(c, "currency", { verdict: "rejected", feasibility: 0, interpretation: `Adopt the ${cur.name}.`, narrative: `${p.name} already uses the ${cur.name}.` });
  const big = p.stats.gdp > 1000;
  const euMember = w.treaties.find((t) => t.id === "eu")?.members.includes(p.id);
  const feas = big ? 15 : p.stats.gdp > 100 ? 55 : 80;
  const actions: EngineAction[] = [
    { type: "stat", country: p.id, stat: "stability", delta: -3 },
    { type: "schedule", days: 180, title: `${p.name} switches to the ${cur.name}`, actions: [
      { type: "currency", country: p.id, code: cur.code, name: cur.name },
      { type: "stat", country: p.id, stat: "inflation", delta: cur.anchor ? Math.min(0, 3 - p.stats.inflation) * 0.7 : 2 },
      { type: "stat", country: p.id, stat: "potentialGrowth", delta: cur.anchor ? -0.1 : -0.2 },
      { type: "news", headline: `${p.name} completes switch to the ${cur.name}`, body: `${p.name}'s banks and businesses now operate in the ${cur.name}.`, countries: [p.id], category: "economy", importance: big ? 3 : 2 },
    ] },
  ];
  if (cur.anchor === "USA") actions.push({ type: "relation", from: "USA", to: p.id, delta: 3 });
  if (cur.code === "EUR" && !euMember) for (const m of (w.treaties.find((t) => t.id === "eu")?.members ?? []).slice(0, 27)) actions.push({ type: "relation", from: m, to: p.id, delta: -1 });
  return base(c, "currency", { verdict: "scheduled", feasibility: feas, interpretation: `Replace the ${p.currency?.name ?? "current currency"} with the ${cur.name}.`,
    narrative: `The central bank will manage a six-month conversion. ${cur.anchor ? "We give up independent monetary policy." : "A new currency must earn market trust."}`,
    risks: [...(big ? ["An economy of this size switching currency would shake global markets"] : []), cur.anchor ? "No independent interest-rate policy in a crisis" : "Risk of devaluation and inflation", ...(cur.code === "EUR" && !euMember ? ["Unilateral euro adoption is opposed by the ECB and EU"] : [])],
    advisors: [{ role: "Central Bank", view: cur.anchor ? "Inflation will converge toward the anchor economy." : "We would need large reserves to defend the new currency." }],
    actions });
}

function government(c: Ctx): R {
  const { p } = c;
  const d = p.stats.democracy;
  let target: EngineAction & { type: "government" } | null = null;
  let label = "";
  const extra: EngineAction[] = [];
  if (has(c, /dictator|authoritarian|suspend (the )?(constitution|elections)|one-party/)) {
    target = { type: "government", country: p.id, government: "one_party_state" }; label = "authoritarian rule";
    extra.push({ type: "stat", country: p.id, stat: "democracy", delta: -35 }, { type: "alignment", country: p.id, delta: -0.25 });
  } else if (has(c, /monarchy/)) {
    target = { type: "government", country: p.id, government: has(c, /absolute/) ? "absolute_monarchy" : "constitutional_monarchy" }; label = "a monarchy";
  } else if (has(c, /presidential/)) { target = { type: "government", country: p.id, government: "presidential_republic" }; label = "a presidential republic"; }
  else if (has(c, /republic|parliamentary|abolish the monarchy/)) { target = { type: "government", country: p.id, government: "parliamentary_republic" }; label = "a parliamentary republic"; }
  else if (has(c, /democra|free elections/)) {
    if (d >= 70) return base(c, "government", { verdict: "rejected", feasibility: 0, interpretation: "Democratize.", narrative: `${p.name} is already a democracy (${Math.round(d)}/100).` });
    target = { type: "government", country: p.id, government: "parliamentary_republic" }; label = "a multi-party democracy";
    extra.push({ type: "stat", country: p.id, stat: "democracy", delta: 25 }, { type: "alignment", country: p.id, delta: 0.15 });
  }
  if (!target) return fallback(c);
  if (target.government === p.government) return base(c, "government", { verdict: "rejected", feasibility: 0, interpretation: `Become ${label}.`, narrative: "That is already our system of government." });
  const support = p.stats.approval * 0.6 + (label.includes("authoritarian") ? (100 - d) * 0.4 : d * 0.2) + (label.includes("monarchy") && d > 60 ? -25 : 0);
  const passes = support > 40;
  const feas = Math.round(Math.max(5, Math.min(85, support)));
  return base(c, "government", { verdict: "scheduled", feasibility: feas, interpretation: `Change the system of government to ${label}.`,
    narrative: d >= 50 ? "A constitutional amendment and referendum will be held in about nine months." : "The transition will be decreed and implemented over nine months.",
    risks: ["Constitutional crisis and protests", ...(label.includes("authoritarian") ? ["Democracies will impose sanctions"] : [])],
    actions: [
      { type: "stat", country: p.id, stat: "stability", delta: -5 },
      { type: "news", headline: `${p.name} announces constitutional overhaul`, body: `The government of ${p.name} proposed changing the country to ${label}.`, countries: [p.id], category: "politics", importance: 2 },
      { type: "schedule", days: 270, title: `Constitutional change in ${p.name}`, actions: passes ? [
        target, ...extra,
        { type: "news", headline: `${p.name} becomes ${label}`, body: `The constitutional change was approved and has entered into force.`, countries: [p.id], category: "politics", importance: 2 },
      ] : [
        { type: "stat", country: p.id, stat: "approval", delta: -6 },
        { type: "news", headline: `${p.name} constitutional change fails`, body: `The proposal to make ${p.name} ${label} was defeated.`, countries: [p.id], category: "politics", importance: 2 },
      ] },
    ] });
}

function migration(c: Ctx): R {
  const { p } = c;
  const tighten = has(c, /\b(tight|restrict|reduce|limit|stop|close|stricter|tougher|cut)/);
  const nb = (BORDERS[p.id] ?? []).filter((id) => c.w.countries[id]?.alive);
  return base(c, "migration", { verdict: "scheduled", feasibility: 85,
    interpretation: `${tighten ? "Tighten" : "Liberalize"} migration and asylum policy.`,
    narrative: "New rules take effect in about three months.",
    risks: tighten ? ["Labour shortages", "Criticism from human-rights organizations"] : ["Domestic backlash", "Integration costs"],
    actions: [
      { type: "stat", country: p.id, stat: "approval", delta: tighten ? 3 : -3 },
      ...nb.map((n) => ({ type: "relation" as const, from: n, to: p.id, delta: tighten ? -1 : 1 })),
      { type: "schedule", days: 90, title: "Migration reform in force", actions: [{ type: "stat", country: p.id, stat: "potentialGrowth", delta: tighten ? -0.08 : 0.08 }] },
    ] });
}

/**
 * Okänd formulering: gissa avsikten i stället för att be om förtydligande.
 * Med ett land i texten tolkas tonen (positiv/negativ); utan land blir det ett nationellt initiativ.
 */
const NEGATIVE = /\b(against|enemy|enemies|hostile|hate|angry|retaliat|isolate|weaken|pressure|confront|stop|block|ban|boycott|deter|scare|intimidat|cut|reduce ties|distance)\b/;
function fallback(c: Ctx): R {
  if (c.t.length) {
    const r = NEGATIVE.test(c.low) ? worsen(c) : improve(c);
    r.interpretation = `Interpreted as: ${r.interpretation.charAt(0).toLowerCase()}${r.interpretation.slice(1)}`;
    r.narrative = `I took your instruction as ${NEGATIVE.test(c.low) ? "a call to put pressure on" : "a wish to strengthen ties with"} ${list(c.t.map((t) => t.name))}. ${r.narrative}`;
    return r;
  }
  const STOP = new Set(["the", "and", "thing", "things", "something", "stuff", "that", "this", "what", "please", "now", "our", "for", "with", "some", "just", "want", "make", "let", "lets", "can", "you", "all"]);
  const words = c.low.split(" ").filter((x) => x.length > 2 && !STOP.has(x));
  if (words.length < 2 && !TOPICS.some((t) => t.re.test(c.low))) return base(c, "unknown", { verdict: "clarify", feasibility: 0, interpretation: "Too short to act on.",
    narrative: "Give me a little more to go on – for example who it concerns, or what you want to achieve.",
    choices: [{ label: "Briefing", command: "What is our situation?" }, { label: "Improve ties with a neighbor", command: `Improve relations with ${nm(c, (BORDERS[c.p.id] ?? ["USA"])[0])}` }] });
  return initiative(c);
}

/** Fritt nationellt initiativ: effekter efter ämnesord, alltid genomförbart men med kostnad. */
const TOPICS: { re: RegExp; label: string; effects: { stat: string; delta: number }[]; cost: number; later?: { stat: string; delta: number }[] }[] = [
  { re: /space|rocket|satellite|moon|mars/, label: "national space program", cost: 0.25, effects: [{ stat: "approval", delta: 1 }], later: [{ stat: "tech", delta: 3 }] },
  { re: /olympic|world cup|expo|festival|games|tournament|celebrat|parade|monument/, label: "prestige event", cost: 0.2, effects: [{ stat: "approval", delta: 3 }, { stat: "stability", delta: 1 }] },
  { re: /police|crime|security|terror|gang/, label: "public security package", cost: 0.15, effects: [{ stat: "stability", delta: 3 }, { stat: "approval", delta: 1 }, { stat: "democracy", delta: -0.5 }] },
  { re: /climate|emission|carbon|forest|environment|pollution/, label: "climate and environment plan", cost: 0.2, effects: [{ stat: "approval", delta: 1 }], later: [{ stat: "energySecurity", delta: 4 }] },
  { re: /propaganda|censor|media control|state media|internet/, label: "information control measures", cost: 0.05, effects: [{ stat: "approval", delta: 2 }, { stat: "democracy", delta: -4 }, { stat: "stability", delta: 1 }] },
  { re: /corruption|transparen|audit|anti-graft/, label: "anti-corruption campaign", cost: 0.05, effects: [{ stat: "corruption", delta: -3 }, { stat: "approval", delta: 2 }] },
  { re: /pension|welfare|benefit|subsid|poverty|stimulus|cheque|check/, label: "social support package", cost: 0.4, effects: [{ stat: "approval", delta: 4 }, { stat: "inflation", delta: 0.2 }] },
  { re: /army|navy|air force|soldier|drone|missile|fighter|warship|submarine|bunker|fortif/, label: "armed forces modernization", cost: 0.3, effects: [{ stat: "readiness", delta: 6 }], later: [{ stat: "defenseSpending", delta: 0.2 }] },
  { re: /ban|prohibit|outlaw|restrict/, label: "new restrictions", cost: 0, effects: [{ stat: "approval", delta: -1 }, { stat: "stability", delta: 1 }, { stat: "democracy", delta: -1 }] },
  { re: /tourism|tourist|culture|art|sport/, label: "culture and tourism push", cost: 0.1, effects: [{ stat: "approval", delta: 1 }], later: [{ stat: "potentialGrowth", delta: 0.05 }] },
  { re: /farm|agricultur|food|fish/, label: "agriculture and food security plan", cost: 0.15, effects: [{ stat: "stability", delta: 1 }], later: [{ stat: "potentialGrowth", delta: 0.05 }] },
  { re: /startup|business|deregulat|privati|market/, label: "pro-business reform", cost: 0.05, effects: [{ stat: "approval", delta: -1 }], later: [{ stat: "potentialGrowth", delta: 0.15 }] },
];
function initiative(c: Ctx): R {
  const { p } = c;
  const topic = TOPICS.find((t) => t.re.test(c.low)) ?? { label: "national initiative", cost: 0.1, effects: [{ stat: "approval", delta: 1 }], later: [{ stat: "potentialGrowth", delta: 0.03 }] };
  const title = c.ctx.input.trim().replace(/[.!]+$/, "");
  const actions: EngineAction[] = [
    ...topic.effects.map((e) => ({ type: "stat" as const, country: p.id, stat: e.stat, delta: e.delta })),
    ...(topic.cost ? [{ type: "stat" as const, country: p.id, stat: "budgetBalance", delta: -topic.cost }] : []),
    { type: "news", headline: `${p.name} launches ${topic.label}`, body: `The government announced: "${title.slice(0, 140)}".`, countries: [p.id], category: "politics", importance: 1 },
  ];
  if (topic.later) actions.push({ type: "schedule", days: 365, title: `${cap(topic.label)} delivers results`, actions: topic.later.map((e) => ({ type: "stat", country: p.id, stat: e.stat, delta: e.delta })) });
  return base(c, "initiative", { verdict: topic.later ? "scheduled" : "executed", feasibility: 85,
    interpretation: `Launch a ${topic.label}: "${title.slice(0, 80)}".`,
    narrative: `Understood – I have turned this into a ${topic.label}${topic.cost ? ` costing about ${topic.cost}% of GDP` : ""}. ${topic.later ? "Most of the effect will show within a year." : "The effect is immediate."} If you meant something else, rephrase and I will adjust.`,
    actions });
}

// ---------- Krigföring ----------
function myWar(c: Ctx) {
  return c.w.wars.find((x) => sideOf(x, c.p.id) >= 0 && (!c.t.length || c.t.some((t) => sideOf(x, t.id) >= 0)));
}

function stance(c: Ctx): R {
  const war = myWar(c);
  const offensive = /\boffensive\b/.test(c.low);
  if (!war) {
    if (offensive && c.t.length) return war_(c);
    return base(c, "stance", { verdict: "rejected", feasibility: 0, interpretation: offensive ? "Launch an offensive." : "Adopt a defensive posture.", narrative: "We are not at war. Forces remain in their peacetime posture." });
  }
  const side = sideOf(war, c.p.id) as 0 | 1;
  const ratio = sidePower(c.w, war, side) / Math.max(1, sidePower(c.w, war, (1 - side) as 0 | 1));
  const st = offensive ? "offensive" : "defensive";
  return base(c, "stance", { verdict: "executed", feasibility: Math.round(Math.max(5, Math.min(95, 50 * ratio))),
    interpretation: offensive ? `Launch an offensive in the ${war.name}.` : `Adopt a defensive posture in the ${war.name}.`,
    narrative: offensive
      ? `The general staff has issued orders for a general offensive. Our forces are ${ratio > 1.2 ? "stronger" : ratio < 0.8 ? "weaker" : "evenly matched"} (ratio ${ratio.toFixed(2)}). Expect faster gains – and faster exhaustion.`
      : "Units are digging in along the front. Enemy advances will slow, but so will ours.",
    risks: offensive ? ["Higher casualties and war weariness", ratio < 0.8 ? "We lack the strength for a sustained offensive" : "Overextension"] : ["Few territorial gains"],
    actions: [{ type: "war_stance", country: c.p.id, stance: st }, ...(offensive ? [{ type: "stat" as const, country: c.p.id, stat: "approval", delta: c.p.stats.democracy > 60 ? -1 : 1 }] : [])] });
}

function mobilize(c: Ctx): R {
  const { p } = c;
  const t = mobilizeTerms(c.w as WorldState, p.id);
  const war = c.w.wars.some((x) => sideOf(x, p.id) >= 0);
  return costly(c, "mobilize", mobilizeView(c.w as WorldState, p.id), { feasibility: t.n ? 60 : 90, interpretation: "Order a general mobilization.",
    narrative: t.n ? `The reserves were already called up this year. A new call-up adds little (readiness +${t.readiness}) and hurts the economy and morale at home.` : `Reservists are being called up. Readiness rises sharply, but the economy loses workers${war ? " – the public largely accepts it while we are at war" : " and the move will alarm our neighbors"}.`,
    risks: [`Growth −${Math.round(t.growth * 10) / 10} points`, ...(t.approval ? [`Approval −${t.approval}`] : []), ...(war ? [] : ["Neighbors may see this as a threat"])],
    actions: [{ type: "mobilize", country: p.id }] });
}

function armSupport(c: Ctx): R {
  const miss = needTarget(c, "send weapons"); if (miss) return miss;
  const { w, p } = c, t = c.t[0];
  const war = w.wars.find((x) => sideOf(x, t.id) >= 0);
  if (!war) return base(c, "arm", { verdict: "executed", feasibility: 90, interpretation: `Sell weapons to ${t.name}.`,
    narrative: `${t.name} is not at war, so this becomes a defense-industrial deal: they get modern equipment, we get export revenue and goodwill.`,
    actions: [{ type: "relation", from: t.id, to: p.id, delta: 4, lasting: 0.7 }, { type: "stat", country: t.id, stat: "readiness", delta: 4 }, { type: "stat", country: p.id, stat: "gdpGrowth", delta: 0.05 }] });
  if (sideOf(war, p.id) >= 0) return base(c, "arm", { verdict: "rejected", feasibility: 0, interpretation: `Arm ${t.name}.`, narrative: "We are already a party to that war." });
  const enemy = sideOf(war, t.id) === 0 ? war.defenders[0] : war.attackers[0];
  return base(c, "arm", { verdict: "executed", feasibility: 85, interpretation: `Send weapons and military aid to ${t.name} in the ${war.name}.`,
    narrative: `The first deliveries of air defense, artillery and ammunition are on their way. ${t.name}'s forces at the front will be noticeably stronger. ${nm(c, enemy)} will consider us hostile.`,
    risks: [`${nm(c, enemy)} may retaliate with sanctions or sabotage`, "Our own stockpiles shrink"],
    actions: [
      { type: "war_support", country: p.id, supports: t.id, active: true },
      { type: "relation", from: t.id, to: p.id, delta: 10, lasting: 0.7 },
      { type: "relation", from: enemy, to: p.id, delta: -14, lasting: 0.6 },
      { type: "stat", country: p.id, stat: "budgetBalance", delta: -0.25 },
      { type: "stat", country: p.id, stat: "readiness", delta: -3 },
      { type: "news", headline: `${p.name} sends weapons to ${t.name}`, body: `${p.name} announced a military aid package for ${t.name}.`, countries: [p.id, t.id, enemy], category: "military", importance: 2 },
    ] satisfies EngineAction[] });
}

function independence(c: Ctx): R {
  const { w, p } = c;
  const m = allMovements(w as WorldState).find((s) => c.low.includes(s.name.toLowerCase().slice(0, 5)));
  if (!m) {
    const region = regionIndependence(c);
    if (region) return region;
    const own = allMovements(w as WorldState).filter((s) => parentOf(w, s) === p.id && w.movements[s.id]?.status !== "independent");
    return base(c, "independence", { verdict: "clarify", feasibility: 0, interpretation: "Act on an independence question.",
      narrative: `Which region do you mean? Active movements: ${list(allMovements(w as WorldState).filter((s) => w.movements[s.id]?.status !== "independent").map((s) => s.name))}.`,
      choices: own.slice(0, 2).map((s) => ({ label: `Grant ${s.name} a referendum`, command: `Allow an independence referendum in ${s.name}` })) });
  }
  const st = w.movements[m.id];
  const parent = parentOf(w, m);
  if (!st || st.status === "independent" || !parent) return base(c, "independence", { verdict: "rejected", feasibility: 0, interpretation: `Support ${m.name}.`, narrative: `${m.name} is already independent.`, choices: [{ label: `Recognize ${m.name}`, command: `Recognize ${m.name}` }] });
  if (parent === p.id) {
    const grant = /\b(grant|give|accept|let|allow|recogni[sz]e)\b/.test(c.low) && !/referendum/.test(c.low);
    return base(c, "independence", { verdict: "executed", feasibility: 95,
      interpretation: grant ? `Grant ${m.name} independence.` : `Allow an independence referendum in ${m.name}.`,
      narrative: grant ? `${m.name} will become a sovereign state. We lose the territory and its population, but gain goodwill.` : `A binding referendum will be held in four months. Current support for independence: about ${Math.round(st.support)}%.`,
      actions: grant ? [{ type: "independence", movement: m.id }, { type: "credibility", country: p.id, delta: 4 }] : [{ type: "movement", movement: m.id, status: "referendum", days: 120 }] });
  }
  return base(c, "independence", { verdict: "executed", feasibility: 70, interpretation: `Support the independence movement in ${m.name}.`,
    narrative: `We are now openly backing ${m.name}'s cause with funding and diplomatic support. ${nm(c, parent)} regards this as interference in its internal affairs.`,
    risks: [`Relations with ${nm(c, parent)} will suffer`],
    actions: [{ type: "movement", movement: m.id, backer: p.id, support: 6 }, { type: "relation", from: parent, to: p.id, delta: -12, lasting: 0.7 }] });
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
