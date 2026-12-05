/** Förhandlingssystemet: förslag, möten, svar, motkrav och slutliga avtal. */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays } from "./date";
import { evaluateProposal, responseFor } from "./interest";
import { nextRandom } from "./rng";
import { newId } from "./scenario";
import type { CountryId, Negotiation, NegotiationKind, WorldState } from "./types";

/** Speldagar till första mötet per förhandlingstyp: [min, max]. */
export const DURATION: Record<NegotiationKind, [number, number]> = {
  alliance: [21, 60], trade: [30, 120], union: [120, 300], peace: [14, 45], join_treaty: [90, 240], custom: [14, 60],
};

export interface NegotiationInput {
  kind: NegotiationKind; title: string; proposer: CountryId; parties: CountryId[];
  terms?: Negotiation["terms"];
}

export function startNegotiation(w: WorldState, input: NegotiationInput): Negotiation {
  const [lo, hi] = DURATION[input.kind];
  const n: Negotiation = {
    id: newId(w, "neg"), kind: input.kind, title: input.title, proposer: input.proposer,
    parties: input.parties, responses: {}, terms: input.terms ?? {},
    history: [{ date: w.date, party: input.proposer, text: `Proposal submitted: ${input.title}` }],
    status: "open", nextMeeting: addDays(w.date, Math.round(lo + nextRandom(w) * (hi - lo))), opened: w.date,
  };
  w.negotiations.push(n);
  return n;
}

export interface NegotiationOutcome { negotiation: Negotiation; message: string; concluded: boolean; needsPlayer: boolean }

/** Körs dagligen: förhandlingar med möte idag får svar. */
export function processNegotiations(w: WorldState): NegotiationOutcome[] {
  const out: NegotiationOutcome[] = [];
  for (const n of w.negotiations) {
    if (n.status !== "open" || !n.nextMeeting || n.nextMeeting > w.date) continue;
    const reasonsBy: Record<string, string[]> = {};
    for (const p of n.parties) {
      if (n.responses[p] || !w.countries[p]?.alive) continue;
      const ev = evaluateProposal(w, p, n.proposer, n.kind, { treatyId: n.terms.treatyId as string | undefined });
      const r = responseFor(ev.score);
      n.responses[p] = r;
      reasonsBy[p] = ev.reasons;
      n.history.push({ date: w.date, party: p, text: `${verb(r)} – ${ev.reasons.slice(0, 2).join("; ")}` });
    }
    out.push(resolve(w, n, reasonsBy));
  }
  return out;
}

function verb(r: string) { return r === "accept" ? "Accepted" : r === "counter" ? "Demands concessions" : "Rejected"; }

function resolve(w: WorldState, n: Negotiation, reasonsBy: Record<string, string[]>): NegotiationOutcome {
  const parties = n.parties.filter((p) => w.countries[p]?.alive);
  const rejecters = parties.filter((p) => n.responses[p] === "reject");
  const counters = parties.filter((p) => n.responses[p] === "counter");
  const accepters = parties.filter((p) => n.responses[p] === "accept");
  const needsAll = n.kind === "union" || n.kind === "peace" || n.kind === "join_treaty";
  const isPlayer = n.proposer === w.playerId;
  const nm = (id: string) => w.countries[id].name;

  if (rejecters.length && (needsAll || !accepters.length && !counters.length)) {
    n.status = "rejected"; n.nextMeeting = null;
    const why = reasonsBy[rejecters[0]]?.[0] ?? "national interests";
    addNews(w, { headline: `${rejecters.map(nm).join(", ")} reject${rejecters.length === 1 ? "s" : ""} ${n.title}`, body: `Talks proposed by ${nm(n.proposer)} have failed. Key objection: ${why}.`, countries: [n.proposer, ...rejecters], category: "diplomacy", importance: isPlayer ? 2 : 1 });
    for (const r of rejecters) applyAll(w, [{ type: "relation", from: n.proposer, to: r, delta: -2 }]);
    return { negotiation: n, message: `${rejecters.map(nm).join(", ")} rejected the proposal. ${why}.`, concluded: false, needsPlayer: false };
  }
  if (counters.length) {
    const cost = counterCost(w, n);
    n.status = "countered";
    n.counterTerms = cost;
    n.history.push({ date: w.date, party: counters[0], text: `Counter-proposal: ${cost.description}` });
    if (!isPlayer) return acceptCounter(w, n);
    return { negotiation: n, message: `${counters.map(nm).join(", ")} will agree only on new terms: ${cost.description}`, concluded: false, needsPlayer: true };
  }
  return conclude(w, n, needsAll ? parties : accepters);
}

function counterCost(w: WorldState, n: Negotiation): NonNullable<Negotiation["counterTerms"]> {
  const options: NonNullable<Negotiation["counterTerms"]>[] = [
    { description: "financial assistance and investment guarantees (one-off 1.2% of GDP)", cost: [{ stat: "budgetBalance", delta: -0.4 }] },
    { description: "market-access concessions for their exporters (trend growth −0.1 pp, approval −2)", cost: [{ stat: "potentialGrowth", delta: -0.1 }, { stat: "approval", delta: -2 }] },
    { description: "a larger share of joint defense costs (defense budget +0.3% of GDP)", cost: [{ stat: "defenseSpending", delta: 0.3 }, { stat: "budgetBalance", delta: -0.3 }] },
  ];
  const pick = n.kind === "alliance" ? 2 : n.kind === "trade" ? 1 : Math.floor(nextRandom(w) * 3);
  return options[pick];
}

export function acceptCounter(w: WorldState, n: Negotiation): NegotiationOutcome {
  if (n.status !== "countered" || !n.counterTerms) return { negotiation: n, message: "No counter-proposal pending.", concluded: false, needsPlayer: false };
  applyAll(w, n.counterTerms.cost.map((c): EngineAction => c.stat === "budgetBalance" && c.delta <= -0.4
    ? { type: "spend", country: n.proposer, pct: 1.2, label: "Financial assistance from a negotiation" }
    : { type: "stat", country: n.proposer, stat: c.stat, delta: c.delta }));
  n.history.push({ date: w.date, party: n.proposer, text: "Accepted the counter-proposal" });
  const parties = n.parties.filter((p) => w.countries[p]?.alive && n.responses[p] !== "reject");
  return conclude(w, n, parties);
}

export function rejectCounter(w: WorldState, n: Negotiation): NegotiationOutcome {
  n.status = "rejected"; n.nextMeeting = null;
  n.history.push({ date: w.date, party: n.proposer, text: "Declined the counter-proposal; talks ended" });
  return { negotiation: n, message: "Talks ended without agreement.", concluded: false, needsPlayer: false };
}

function conclude(w: WorldState, n: Negotiation, parties: CountryId[]): NegotiationOutcome {
  n.status = "accepted"; n.nextMeeting = null;
  const all = [n.proposer, ...parties];
  const nm = (id: string) => w.countries[id].name;
  const names = all.map(nm).join(", ");
  const actions: EngineAction[] = [];
  let headline = `${n.title} agreed`;
  let body = `${names} concluded negotiations.`;
  const rel = (d: number) => { for (const a of all) for (const b of all) if (a !== b) actions.push({ type: "relation", from: a, to: b, delta: d, lasting: 0.8 }); };

  switch (n.kind) {
    case "alliance":
    {
      const tt = n.terms.treatyType === "economic" || n.terms.treatyType === "political" ? n.terms.treatyType : "defense";
      const obligations = tt === "defense" ? ["mutual_defense", "military_coordination"] : tt === "economic" ? ["free_trade"] : ["political_coordination"];
      const tname = String(n.terms.name ?? `${names} ${tt === "defense" ? "Defense Pact" : tt === "economic" ? "Economic Partnership" : "Political Union"}`);
      actions.push({ type: "treaty_create", name: tname, short: String(n.terms.short ?? "Pact").slice(0, 24), treatyType: tt, capTier: 1, members: all, obligations, leader: n.proposer });
      if (tt === "economic") for (const c of all) actions.push({ type: "stat", country: c, stat: "potentialGrowth", delta: 0.15 });
      rel(tt === "defense" ? 8 : 5);
      headline = n.terms.name ? `${tname} founded` : headline;
      body = tt === "defense" ? `${names} signed a mutual defense pact${n.terms.name ? `, the ${tname} (${n.terms.short})` : ""}. An attack on one will be treated as an attack on all.` : `${names} founded the ${tname}${n.terms.short ? ` (${n.terms.short})` : ""}.`;
    }
      break;
    case "trade":
      actions.push({ type: "treaty_create", name: String(n.terms.name ?? `${names} Free Trade Agreement`), short: "FTA", treatyType: "economic", capTier: 1, members: all, obligations: ["free_trade"] });
      for (const c of all) actions.push({ type: "stat", country: c, stat: "potentialGrowth", delta: 0.2 }, { type: "stat", country: c, stat: "tradeOpenness", delta: 4 });
      rel(5);
      body = `${names} signed a free trade agreement removing most tariffs. Economists expect modest growth gains.`;
      break;
    case "union":
      actions.push({ type: "schedule", days: 365, title: `Union of ${names} takes effect`, condition: { kind: "country_alive", ref: parties[0] },
        actions: [{ type: "merge", absorber: n.proposer, absorbed: parties[0], newName: n.terms.newName as string | undefined },
          { type: "news", headline: `${n.terms.newName ?? names} formally united`, body: `The union treaty has entered into force. ${nm(parties[0])} ceases to exist as a separate state.`, countries: all, category: "politics", importance: 3 }] });
      rel(10);
      headline = `Union treaty signed: ${names}`;
      body = `${names} agreed to form a political union. A one-year transition period begins.`;
      break;
    case "peace":
      for (const p of parties) actions.push({ type: "war_end", a: n.proposer, b: p });
      headline = `Peace agreement: ${names}`;
      body = `${names} signed a peace agreement ending hostilities.`;
      break;
    case "join_treaty": {
      const t = w.treaties.find((x) => x.id === n.terms.treatyId);
      if (t) {
        actions.push({ type: "treaty_join", treatyId: t.id, country: n.proposer });
        for (const m of t.members) actions.push({ type: "relation", from: m, to: n.proposer, delta: 5, mutual: true, lasting: 0.8 });
        headline = `${nm(n.proposer)} joins ${t.short}`;
        body = `All members of ${t.name} approved the accession of ${nm(n.proposer)}.`;
      }
      break;
    }
    case "custom":
      rel(4);
      break;
  }
  const res = applyAll(w, actions);
  addNews(w, { headline, body, countries: all, category: "treaty", importance: n.kind === "union" || n.kind === "peace" ? 3 : 2, consequences: res.effects.slice(0, 6) });
  n.history.push({ date: w.date, party: n.proposer, text: "Agreement concluded" });
  return { negotiation: n, message: body, concluded: true, needsPlayer: false };
}
