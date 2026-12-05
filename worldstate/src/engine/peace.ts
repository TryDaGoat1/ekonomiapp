/**
 * Fredskonferensen. Spelaren och fiendens huvudpart förhandlar om ett fredsavtal med konkreta villkor:
 * vilka provinser som byter ägare (ritas på kartan), skadestånd, demilitariserade zoner och fångutväxling.
 * Fienden bedömer utkastet utifrån läget vid fronten, krigströtthet, huvudstaden, stormakters tryck och
 * eventuell medlare – och visar sina skäl. Avvisade utkast ger motbud. Deterministiskt via världens RNG.
 */
import { addNews, applyAll, type EngineAction } from "./actions";
import { addDays } from "./date";
import { PROVINCE, capitalProvince, transferProvinces } from "./provinces";
import { adjustBaseline, getRelation } from "./relations";
import { nextRandom } from "./rng";
import { militaryStrength } from "./stats";
import { sideOf, sides, truceKey, warScore } from "./war";
import type { CountryId, ISODate, War, WorldState } from "./types";

export interface PeaceDraft {
  /** Provins → ny ägare (bara provinser som byter ägare). */
  transfers: Record<string, CountryId>;
  /** Skadestånd per år i tre år, % av BNP. Positivt = fienden betalar oss, negativt = vi betalar. */
  reparations: number;
  /** Demilitariserade provinser (fem år, inga arméer). */
  dmz: string[];
  /** Fångutväxling. */
  pows: boolean;
}

export interface Conference {
  id: string;
  war: string;
  enemy: CountryId;
  started: ISODate;
  draft: PeaceDraft;
  mediator?: CountryId;
  rounds: number;
  log: { who: "us" | "them" | "mediator"; text: string }[];
  counter?: PeaceDraft;
  status: "open" | "signed" | "broken";
  closedUntil?: ISODate;
}

export interface Factor { label: string; value: number }
export interface Assessment { score: number; factors: Factor[]; verdict: "accept" | "close" | "far" | "insulting" }

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const r1 = (v: number) => Math.round(v * 10) / 10;
export const MAX_ROUNDS = 4;
export const DMZ_YEARS = 5;

export function playerWar(w: WorldState, enemy: CountryId): War | undefined {
  return w.wars.find((x) => { const a = sideOf(x, w.playerId), b = sideOf(x, enemy); return a >= 0 && b >= 0 && a !== b; });
}
const partiesOf = (war: War) => [...war.attackers, ...war.defenders];
/** Är spelaren huvudpart på sin sida (då gäller avtalet hela kriget)? */
export const isPrimary = (w: WorldState, war: War) => sides(war)[sideOf(war, w.playerId) as 0 | 1][0] === w.playerId;
/** Länderna avtalet gäller: hela kriget om vi är huvudpart, annars bara vi och fienden (separatfred). */
function covered(w: WorldState, war: War, enemy: CountryId): { ours: CountryId[]; theirs: CountryId[] } {
  const s = sideOf(war, w.playerId) as 0 | 1;
  if (!isPrimary(w, war)) return { ours: [w.playerId], theirs: [enemy] };
  return { ours: sides(war)[s], theirs: sides(war)[1 - s] };
}

/** Provinser som kan förhandlas: ägda eller ockuperade av parterna. */
export function negotiable(w: WorldState, war: War, enemy: CountryId): string[] {
  const { ours, theirs } = covered(w, war, enemy);
  const all = new Set([...ours, ...theirs]);
  const out: string[] = [];
  for (const pid in w.provinceOwner) {
    const o = w.provinceOwner[pid], occ = w.occupied[pid];
    if (!o || !all.has(o)) continue;
    if (occ && all.has(occ)) { out.push(pid); continue; }
    // Gränsprovinser mot motparten kan också krävas.
    const foes = ours.includes(o) ? theirs : theirs.includes(o) ? ours : [];
    if (PROVINCE[pid].n.some((n) => foes.includes(w.occupied[n] ?? w.provinceOwner[n] ?? ""))) out.push(pid);
  }
  return out;
}

/** Utkast enligt frontlinjen: ockuperat blir ockupantens. */
export function frontDraft(w: WorldState, war: War, enemy: CountryId): PeaceDraft {
  const { ours, theirs } = covered(w, war, enemy);
  const all = new Set([...ours, ...theirs]);
  const transfers: Record<string, CountryId> = {};
  for (const pid in w.occupied) {
    const o = w.provinceOwner[pid], occ = w.occupied[pid];
    if (o && all.has(o) && all.has(occ) && (ours.includes(o) !== ours.includes(occ))) transfers[pid] = occ;
  }
  return { transfers, reparations: 0, dmz: [], pows: true };
}

/** Andel (0–100) av fiendesidans provinsvärde som de förlorar netto enligt utkastet. */
function netLoss(w: WorldState, war: War, enemy: CountryId, d: PeaceDraft): number {
  const { ours, theirs } = covered(w, war, enemy);
  let tot = 0, lost = 0;
  for (const pid in w.provinceOwner) { const o = w.provinceOwner[pid]; if (o && theirs.includes(o)) tot += PROVINCE[pid].w; }
  for (const [pid, to] of Object.entries(d.transfers)) {
    const o = w.provinceOwner[pid];
    if (o && theirs.includes(o) && ours.includes(to)) lost += PROVINCE[pid].w;
    if (o && ours.includes(o) && theirs.includes(to)) lost -= PROVINCE[pid].w;
  }
  return tot ? (100 * lost) / tot : 0;
}

/** Fiendens bedömning av utkastet, med skälen. */
export function assess(w: WorldState, c: Conference, d: PeaceDraft = c.draft): Assessment {
  const war = w.wars.find((x) => x.id === c.war);
  if (!war) return { score: -99, factors: [], verdict: "far" };
  const sE = sideOf(war, c.enemy) as 0 | 1;
  const ws = warScore(w, war);
  const enemyWinning = sE === 0 ? ws : -ws;
  const ex = war.exhaustion?.[sE] ?? 0;
  const cap = capitalProvince(w, c.enemy);
  const f: Factor[] = [];
  const add = (label: string, value: number) => { if (Math.abs(value) >= 0.5) f.push({ label, value: Math.round(value) }); };
  add("They prefer to keep fighting", -8);
  add(`War weariness on their side (${Math.round(ex)}/100)`, ex / 2.5);
  if (cap && w.occupied[cap]) add("Their capital has fallen", 15);
  const front = netLoss(w, war, c.enemy, frontDraft(w, war, c.enemy));
  const loss = netLoss(w, war, c.enemy, d);
  add(enemyWinning > 0 ? "They are winning on the battlefield" : enemyWinning < 0 ? "They are losing on the battlefield" : "The front is even", enemyWinning > 0 ? -enemyWinning * 0.25 : -enemyWinning * 0.3);
  const extra = loss - front;
  if (extra > 0.5) add(`We demand ${r1(extra)}% of their land beyond the front line`, -extra * 1.6);
  if (extra < -0.5) add(`We hand back ${r1(-extra)}% beyond the front line`, -extra * 1.4);
  if (front > 0.5) add(`They lose the ${r1(front)}% we already hold`, -front * 0.6);
  if (front < -0.5) add("They keep what they have taken from us", -front * 0.4);
  if (d.reparations) add(d.reparations > 0 ? `They pay reparations (${d.reparations}% of GDP a year)` : `We pay reparations (${-d.reparations}% of GDP a year)`, -d.reparations * 6);
  const { theirs } = covered(w, war, c.enemy);
  const dmzTheirs = d.dmz.filter((p) => theirs.includes(d.transfers[p] ?? w.provinceOwner[p] ?? "")).length;
  const dmzOurs = d.dmz.length - dmzTheirs;
  if (dmzTheirs) add(`Demilitarized zone on their side (${dmzTheirs})`, -Math.min(10, dmzTheirs * 2.5));
  if (dmzOurs) add(`Demilitarized zone on our side (${dmzOurs})`, Math.min(8, dmzOurs * 2));
  if (d.pows) add("Prisoner exchange", 3);
  if (c.mediator) add(`${nm(w, c.mediator)} mediates`, extra > 10 ? -4 : 7);
  // Stormakter som står fienden nära protesterar mot annekteringar.
  if (loss > 8) {
    const backers = Object.values(w.countries).filter((x) => x.alive && x.id !== c.enemy && !partiesOf(war).includes(x.id) && militaryStrength(x.stats, false) > 55 && getRelation(w, x.id, c.enemy) >= 62);
    if (backers.length) add(`${backers.slice(0, 2).map((x) => x.name).join(" and ")} back${backers.length === 1 ? "s" : ""} them against annexation`, -Math.min(12, loss * 0.3));
  }
  if (c.rounds) add(`${c.rounds} rejected round${c.rounds === 1 ? "" : "s"} – patience is running out`, -c.rounds * 3);
  const score = Math.round(f.reduce((s, x) => s + x.value, 0));
  return { score, factors: f, verdict: score >= 3 ? "accept" : score >= -6 ? "close" : score >= -25 ? "far" : "insulting" };
}

// ---------- Åtgärder ----------

export function openConference(w: WorldState, enemy: CountryId, mediator?: CountryId): { ok: boolean; error?: string; effect?: string } {
  const war = playerWar(w, enemy);
  if (!war) return { ok: false, error: `We are not at war with ${nm(w, enemy)}` };
  const s = sideOf(war, enemy) as 0 | 1;
  const main = sides(war)[s][0];
  if (main !== enemy) return { ok: false, error: `Talks must be held with ${nm(w, main)}, which leads their side` };
  const old = w.conference;
  if (old?.status === "open" && old.war === war.id) return { ok: true, effect: "The conference is already in session" };
  if (old?.status === "broken" && old.war === war.id && old.closedUntil && old.closedUntil > w.date) return { ok: false, error: `${nm(w, enemy)} refuses new talks until ${old.closedUntil}` };
  if (mediator && !mediators(w, war).includes(mediator)) return { ok: false, error: `${nm(w, mediator)} cannot mediate` };
  const c: Conference = { id: `pc_${w.nextId++}`, war: war.id, enemy, started: w.date, draft: frontDraft(w, war, enemy), mediator, rounds: 0, log: [], status: "open" };
  w.conference = c;
  const a = assess(w, c);
  if (a.score < -45 && !mediator) {
    c.status = "broken"; c.closedUntil = addDays(w.date, 20);
    return { ok: false, error: `${nm(w, enemy)} refuses to come to the table – they think they can win. A mediator might help.` };
  }
  c.log.push({ who: "them", text: `We are here. Show us your proposal.` });
  if (mediator) c.log.push({ who: "mediator", text: `${nm(w, mediator)} will chair the talks and push both sides toward a fair settlement.` });
  addNews(w, { headline: `${nm(w, w.playerId)} and ${nm(w, enemy)} open peace talks${mediator ? ` mediated by ${nm(w, mediator)}` : ""}`, body: `Delegations met to discuss ending the ${war.name}.`, countries: [w.playerId, enemy, ...(mediator ? [mediator] : [])], category: "conflict", importance: 2 });
  return { ok: true, effect: "Peace conference opened" };
}

/** Neutrala länder som båda sidor litar på någorlunda. */
export function mediators(w: WorldState, war: War): CountryId[] {
  const parties = partiesOf(war);
  const e = sides(war)[1 - (sideOf(war, w.playerId) as 0 | 1)][0];
  return Object.values(w.countries)
    .filter((c) => c.alive && !parties.includes(c.id) && getRelation(w, c.id, w.playerId) >= 50 && getRelation(w, c.id, e) >= 50)
    .sort((a, b) => b.stats.gdp * (b.credibility + 20) - a.stats.gdp * (a.credibility + 20)).slice(0, 4).map((c) => c.id);
}

export function setDraft(w: WorldState, d: PeaceDraft): { ok: boolean; error?: string } {
  const c = w.conference;
  if (!c || c.status !== "open") return { ok: false, error: "No peace conference" };
  const war = w.wars.find((x) => x.id === c.war);
  if (!war) return { ok: false, error: "The war is over" };
  const allowed = new Set(negotiable(w, war, c.enemy));
  const { ours, theirs } = covered(w, war, c.enemy);
  const transfers: Record<string, CountryId> = {};
  for (const [pid, to] of Object.entries(d.transfers)) {
    if (!allowed.has(pid) || w.provinceOwner[pid] === to) continue;
    if (![...ours, ...theirs].includes(to)) continue;
    transfers[pid] = to;
  }
  c.draft = { transfers, reparations: Math.max(-3, Math.min(3, Math.round((d.reparations || 0) * 2) / 2)), dmz: [...new Set(d.dmz)].filter((p) => allowed.has(p)).slice(0, 12), pows: !!d.pows };
  return { ok: true };
}

/** Lägg fram utkastet. */
export function proposePeace(w: WorldState): { ok: boolean; error?: string; effect?: string; accepted?: boolean } {
  const c = w.conference;
  if (!c || c.status !== "open") return { ok: false, error: "No peace conference" };
  const war = w.wars.find((x) => x.id === c.war);
  if (!war) { c.status = "broken"; return { ok: false, error: "The war is over" }; }
  const a = assess(w, c);
  c.log.push({ who: "us", text: describeDraft(w, c.draft) });
  if (a.score + (nextRandom(w) - 0.5) * 6 >= 0) {
    sign(w, c, war, c.draft);
    return { ok: true, accepted: true, effect: `Peace signed with ${nm(w, c.enemy)}` };
  }
  c.rounds++;
  const sFrom = sideOf(war, w.playerId) as 0 | 1;
  war.exhaustion![sFrom] = Math.min(100, (war.exhaustion?.[sFrom] ?? 0) + 1);
  const worst = [...a.factors].sort((x, y) => x.value - y.value)[0];
  c.counter = counterDraft(w, c, war);
  const say = a.verdict === "insulting" ? `This is an insult. ${worst ? worst.label + "." : ""}` : a.verdict === "far" ? `We are far apart. The main problem: ${worst?.label.toLowerCase()}.` : `We are close. ${worst ? "Move on this: " + worst.label.toLowerCase() + "." : ""}`;
  c.log.push({ who: "them", text: `${say} Our counter-proposal is on the table.` });
  if (c.mediator && a.verdict !== "insulting") c.log.push({ who: "mediator", text: a.verdict === "close" ? "A small step from either side would settle this." : "Both sides must give ground. Look at what they object to most." });
  if (c.rounds >= MAX_ROUNDS) {
    c.status = "broken"; c.closedUntil = addDays(w.date, 45); c.counter = undefined;
    c.log.push({ who: "them", text: "We see no point in continuing. The talks are over – for now." });
    addNews(w, { headline: `Peace talks between ${nm(w, w.playerId)} and ${nm(w, c.enemy)} collapse`, body: `After ${c.rounds} rounds the delegations left without an agreement.`, countries: [w.playerId, c.enemy], category: "conflict", importance: 2 });
  }
  return { ok: true, accepted: false, effect: `${nm(w, c.enemy)} rejected the proposal` };
}

/** Motbud: fienden stryker våra dyraste krav tills de själva kan godta. */
function counterDraft(w: WorldState, c: Conference, war: War): PeaceDraft {
  const { ours, theirs } = covered(w, war, c.enemy);
  const d: PeaceDraft = { transfers: { ...c.draft.transfers }, reparations: Math.min(0, c.draft.reparations), dmz: c.draft.dmz.filter((p) => !theirs.includes(c.draft.transfers[p] ?? w.provinceOwner[p] ?? "")), pows: true };
  const front = frontDraft(w, war, c.enemy).transfers;
  const ok = () => assess(w, c, d).score >= 4;
  // 1) Släpp krav bortom fronten (största först).
  const extra = Object.keys(d.transfers).filter((p) => ours.includes(d.transfers[p]) && !front[p]).sort((a, b) => PROVINCE[b].w - PROVINCE[a].w);
  for (const p of extra) { if (ok()) break; delete d.transfers[p]; }
  // 2) Kräv att vi lämnar tillbaka ockuperad mark (minst värdefull för oss först = störst för dem).
  const held = Object.keys(d.transfers).filter((p) => ours.includes(d.transfers[p])).sort((a, b) => PROVINCE[b].w - PROVINCE[a].w);
  for (const p of held) { if (ok()) break; delete d.transfers[p]; }
  // 3) Behåll det de tagit och kräv skadestånd.
  if (!ok()) for (const [p, to] of Object.entries(front)) if (theirs.includes(to)) d.transfers[p] = to;
  for (let r = -0.5; r >= -3 && !ok(); r -= 0.5) d.reparations = r;
  return d;
}

export function acceptCounter(w: WorldState): { ok: boolean; error?: string; effect?: string } {
  const c = w.conference;
  if (!c || c.status !== "open" || !c.counter) return { ok: false, error: "No counter-proposal" };
  const war = w.wars.find((x) => x.id === c.war);
  if (!war) return { ok: false, error: "The war is over" };
  c.log.push({ who: "us", text: "We accept your proposal." });
  sign(w, c, war, c.counter);
  return { ok: true, effect: `Peace signed with ${nm(w, c.enemy)} on their terms` };
}

export function leaveConference(w: WorldState): { ok: boolean; effect?: string } {
  const c = w.conference;
  if (!c || c.status !== "open") return { ok: true };
  c.status = "broken"; c.closedUntil = addDays(w.date, 20);
  return { ok: true, effect: "We left the conference" };
}

export function describeDraft(w: WorldState, d: PeaceDraft): string {
  const by: Record<string, number> = {};
  for (const to of Object.values(d.transfers)) by[to] = (by[to] ?? 0) + 1;
  const parts = Object.entries(by).map(([to, n]) => `${n} province${n === 1 ? "" : "s"} to ${nm(w, to)}`);
  if (!parts.length) parts.push("pre-war borders");
  if (d.reparations > 0) parts.push(`they pay ${d.reparations}% of GDP a year for three years`);
  if (d.reparations < 0) parts.push(`we pay ${-d.reparations}% of GDP a year for three years`);
  if (d.dmz.length) parts.push(`${d.dmz.length} demilitarized province${d.dmz.length === 1 ? "" : "s"}`);
  if (d.pows) parts.push("prisoner exchange");
  return `We propose: ${parts.join(", ")}.`;
}

/** Underteckna: gränser, skadestånd, zoner, fångar, vapenvila och omvärldens reaktioner. */
function sign(w: WorldState, c: Conference, war: War, d: PeaceDraft) {
  const { ours, theirs } = covered(w, war, c.enemy);
  const all = new Set([...ours, ...theirs]);
  const p = w.playerId;
  // Allierade som får lämna tillbaka det de erövrat blir missnöjda.
  const unhappy = new Set<string>();
  for (const pid in w.occupied) {
    const occ = w.occupied[pid];
    if (occ !== p && ours.includes(occ) && theirs.includes(w.provinceOwner[pid] ?? "") && d.transfers[pid] !== occ) unhappy.add(occ);
  }
  const by: Record<string, string[]> = {};
  for (const [pid, to] of Object.entries(d.transfers)) (by[to] ??= []).push(pid);
  for (const pid in w.occupied) if (all.has(w.occupied[pid]) && all.has(w.provinceOwner[pid] ?? "")) delete w.occupied[pid];
  for (const [to, ps] of Object.entries(by)) transferProvinces(w, ps, to);
  const acts: EngineAction[] = [];
  if (isPrimary(w, war)) w.wars = w.wars.filter((x) => x !== war);
  else {
    war.attackers = war.attackers.filter((x) => x !== p); war.defenders = war.defenders.filter((x) => x !== p);
    const lead = sides(war)[sideOf(war, c.enemy) === 0 ? 1 : 0][0];
    if (lead) acts.push({ type: "relation", from: lead, to: p, delta: -12 }, { type: "credibility", country: p, delta: -6 });
  }
  w.truces ??= {};
  for (const x of ours) for (const y of theirs) w.truces[truceKey(x, y)] = addDays(w.date, 365 * (d.dmz.length ? 5 : 3));
  if (d.dmz.length) { w.dmz ??= {}; for (const pid of d.dmz) w.dmz[pid] = addDays(w.date, 365 * DMZ_YEARS); clearDmz(w); }
  if (d.reparations) {
    const payer = d.reparations > 0 ? c.enemy : p, payee = d.reparations > 0 ? p : c.enemy;
    const pct = Math.abs(d.reparations);
    const ratio = (w.countries[payer].stats.gdp / Math.max(1, w.countries[payee].stats.gdp));
    for (let y = 0; y < 3; y++) acts.push({ type: "schedule", days: 1 + y * 365, title: `Reparations from ${nm(w, payer)}`, actions: [
      { type: "spend", country: payer, pct, label: `Reparations to ${nm(w, payee)}` },
      { type: "spend", country: payee, pct: -Math.min(5, pct * ratio), label: `Reparations from ${nm(w, payer)}` },
    ] });
  }
  if (d.pows) acts.push({ type: "stat", country: p, stat: "approval", delta: 3 }, { type: "stat", country: c.enemy, stat: "approval", delta: 3 }, { type: "relation", from: c.enemy, to: p, delta: 3, mutual: true });
  for (const a of unhappy) acts.push({ type: "relation", from: a, to: p, delta: -8 });
  if (c.mediator) acts.push({ type: "relation", from: p, to: c.mediator, delta: 4, mutual: true }, { type: "credibility", country: c.mediator, delta: 3 });
  // Annektering bortom fronten och hårda villkor: demokratier reagerar.
  const gained = (by[p] ?? []).reduce((s, pid) => s + PROVINCE[pid].w, 0);
  if (gained > 0) for (const x of w.relationIds) if (x !== p && w.countries[x]?.stats.democracy > 60 && !ours.includes(x)) adjustBaseline(w, x, p, -Math.min(6, gained / 2));
  acts.push({ type: "stat", country: p, stat: "approval", delta: d.reparations > 0 || gained > 0 ? 6 : d.reparations < 0 || (by[c.enemy]?.length ?? 0) > 0 ? -4 : 3 });
  applyAll(w, acts);
  c.status = "signed"; c.counter = undefined;
  c.log.push({ who: "them", text: "Agreed. Let us sign." });
  addNews(w, { headline: `${nm(w, p)} and ${nm(w, c.enemy)} sign peace treaty`, body: `${describeDraft(w, d).replace("We propose: ", "Terms: ")}${unhappy.size ? ` ${[...unhappy].map((x) => nm(w, x)).join(", ")} criticized the terms.` : ""}`, countries: [p, c.enemy], category: "conflict", importance: 3, breaking: true, consequences: ["The war is over", ...(d.dmz.length ? ["Demilitarized zone for five years"] : [])] });
}

/** Arméer i demilitariserade zoner dras tillbaka till närmaste egna icke-zonprovins (huvudstaden). */
export function clearDmz(w: WorldState) {
  for (const a of w.armies) {
    if (!inDmz(w, a.location)) continue;
    const home = capitalProvince(w, a.owner);
    if (home && !inDmz(w, home)) { a.location = home; a.path = []; a.target = undefined; }
  }
}
export const inDmz = (w: WorldState, pid: string) => (w.dmz?.[pid] ?? "") > w.date;
