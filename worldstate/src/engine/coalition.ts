/**
 * Koalitionskrig: när spelaren krigar tillsammans med allierade. Spelaren ser varje allierads styrka,
 * vad de håller och hur engagerade de är; kan be dem om gemensamma operationer (anfalla eller försvara
 * en viss provins) och stötta dem med pengar för att hålla dem kvar. Allierade som tappar engagemanget
 * kan lämna kriget. Allierade delar läget vid fronten: deras arméer och fiender intill dem syns.
 */
import { addNews, applyAll, type ApplyResult, type EngineAction } from "./actions";
import { findPath, placeName } from "./armies";
import { recordUsage, usage } from "./costs";
import { addDays } from "./date";
import { PROVINCE, controllerOf, occupationShare } from "./provinces";
import { getRelation } from "./relations";
import { fiscalFactors } from "./treasury";
import { sideOf, sides } from "./war";
import type { Army, CountryId, War, WorldState } from "./types";

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
export const OP_DAYS = 40;

export const playerWarAny = (w: WorldState) => w.wars.find((x) => sideOf(x, w.playerId) >= 0);
export function partnersOf(w: WorldState, war: War, id = w.playerId): CountryId[] {
  const s = sideOf(war, id);
  return s < 0 ? [] : sides(war)[s as 0 | 1].filter((x) => x !== id && w.countries[x]?.alive);
}
const defenseTreaty = (w: WorldState, a: CountryId, b: CountryId) =>
  w.treaties.some((t) => t.active && t.members.includes(a) && t.members.includes(b) && t.obligations.includes("mutual_defense"));

export interface AllyView {
  id: CountryId;
  troops: number;
  armies: number;
  holds: number;
  commitment: number;
  mood: "committed" | "wavering" | "wants out";
  reasons: string[];
  op?: { kind: "attack" | "defend"; pid: string; until: string };
}

/** Hur engagerad en allierad är i det gemensamma kriget (0–100). */
export function commitment(w: WorldState, war: War, ally: CountryId): { score: number; reasons: string[] } {
  const p = w.playerId;
  const reasons: string[] = [];
  let s = 45 + (getRelation(w, ally, p) - 55) * 0.6;
  if (defenseTreaty(w, ally, p)) { s += 15; reasons.push("bound by our defense treaty"); }
  const side = sideOf(war, ally) as 0 | 1;
  const ex = war.exhaustion?.[side] ?? 0;
  if (ex > 30) { s -= (ex - 30) * 0.6; reasons.push(`war-weary (${Math.round(ex)}/100)`); }
  const occ = occupationShare(w, ally);
  if (occ > 0.02) { s += Math.min(25, occ * 80); reasons.push("fighting for its own land"); }
  const asked = usage(w, p, "coalition", 60, ally);
  if (asked) { s -= asked * 6; reasons.push(`we asked ${asked} time${asked === 1 ? "" : "s"} recently`); }
  if ((w.allyBoost?.[ally] ?? "") > w.date) { s += 20; reasons.push("our recent support"); }
  if (getRelation(w, ally, p) >= 75) reasons.push("close friends");
  return { score: Math.max(0, Math.min(100, Math.round(s))), reasons };
}

export function coalitionView(w: WorldState, war: War): AllyView[] {
  return partnersOf(w, war).map((id) => {
    const mine = w.armies.filter((a) => a.owner === id);
    const c = commitment(w, war, id);
    const op = mine.find((a) => a.op && a.op.until > w.date)?.op;
    return {
      id, troops: Math.round(mine.reduce((s, a) => s + a.size, 0)), armies: mine.length,
      holds: Object.entries(w.occupied).filter(([pid, o]) => o === id && sides(war).flat().includes(w.provinceOwner[pid] ?? "")).length,
      commitment: c.score, mood: c.score >= 60 ? "committed" : c.score >= 35 ? "wavering" : "wants out", reasons: c.reasons, op,
    };
  });
}

/** Vilka arméer en allierad kan skicka till provinsen, och hur lång vägen är. */
function candidates(w: WorldState, ally: CountryId, pid: string): { a: Army; steps: number }[] {
  return w.armies.filter((a) => a.owner === ally && !(a.op && a.op.until > w.date) && a.size >= 2 && !a.battle)
    .map((a) => ({ a, path: a.location === pid ? [] : findPath(w, ally, a.location, pid, 80) }))
    .filter((x): x is { a: Army; path: string[] } => x.path !== null)
    .map((x) => ({ a: x.a, steps: x.path.length }))
    .sort((x, y) => x.steps - y.steps);
}

export function operationOdds(w: WorldState, ally: CountryId, kind: "attack" | "defend", pid: string): { score: number; reason: string; armies: number } {
  const war = playerWarAny(w);
  if (!war || !partnersOf(w, war).includes(ally)) return { score: 0, reason: `${nm(w, ally)} is not fighting on our side`, armies: 0 };
  const ctrl = controllerOf(w, pid);
  const foes = sides(war)[1 - (sideOf(war, w.playerId) as 0 | 1)];
  if (kind === "attack" && !(ctrl && foes.includes(ctrl))) return { score: 0, reason: "The target is not held by the enemy", armies: 0 };
  if (kind === "defend" && !(ctrl && sides(war)[sideOf(war, w.playerId) as 0 | 1].includes(ctrl))) return { score: 0, reason: "We can only ask them to defend territory our side holds", armies: 0 };
  const list = candidates(w, ally, pid);
  if (!list.length) return { score: 0, reason: `${nm(w, ally)} has no army that can reach ${placeName(pid)}`, armies: 0 };
  const c = commitment(w, war, ally);
  let s = c.score;
  const why: string[] = [];
  const steps = list[0].steps;
  if (steps > 6) { s -= (steps - 6) * 3; why.push("far from their forces"); }
  if (kind === "defend" && w.provinceOwner[pid] === w.playerId) { s += 8; why.push("defending an ally's homeland"); }
  if (kind === "attack" && w.provinceOwner[pid] === ally) { s += 15; why.push("liberating their own land"); }
  if (kind === "attack" && w.provinceOwner[pid] !== ally) { s -= 8; why.push("an offensive risks their soldiers"); }
  return { score: Math.round(s), reason: [...why, ...c.reasons].join(", ") || "neutral", armies: Math.min(2, list.length) };
}

/** Be en allierad om en gemensam operation. */
export function requestOperation(w: WorldState, ally: CountryId, kind: "attack" | "defend", pid: string): ApplyResult {
  if (!PROVINCE[pid]) return { ok: false, error: "Unknown province" };
  const o = operationOdds(w, ally, kind, pid);
  if (!o.armies) return { ok: false, error: o.reason };
  recordUsage(w, w.playerId, "coalition", ally);
  if (o.score < 45) {
    applyAll(w, [{ type: "relation", from: ally, to: w.playerId, delta: -1 }]);
    return { ok: true, effect: `${nm(w, ally)} declines: ${o.reason}` };
  }
  const until = addDays(w.date, OP_DAYS);
  const sent: string[] = [];
  for (const { a } of candidates(w, ally, pid).slice(0, o.armies)) {
    const path = a.location === pid ? [] : findPath(w, ally, a.location, pid, 80);
    if (path === null) continue;
    a.path = path; a.progress = 0; a.target = pid; a.op = { kind, pid, until };
    a.stance = kind === "attack" ? "attack" : "defend";
    sent.push(a.name);
  }
  addNews(w, { headline: `${nm(w, ally)} joins ${nm(w, w.playerId)} in ${kind === "attack" ? "an offensive toward" : "defending"} ${placeName(pid)}`, body: `${sent.join(" and ")} ${sent.length === 1 ? "is" : "are"} on the move.`, countries: [ally, w.playerId], category: "conflict", importance: 1 });
  return { ok: true, effect: `${nm(w, ally)} agrees: ${sent.join(" and ")} will ${kind === "attack" ? "attack" : "defend"} ${placeName(pid)} for ${OP_DAYS} days` };
}

export function supportTerms(w: WorldState, ally: CountryId) {
  const f = fiscalFactors(w, w.playerId);
  return { costPct: Math.round(0.25 * f.cost * 100) / 100, fiscal: f, again: (w.allyBoost?.[ally] ?? "") > w.date };
}

/** Stötta en allierad med pengar och vapen: höjer engagemanget i 90 dagar. */
export function supportAlly(w: WorldState, ally: CountryId): ApplyResult {
  const war = playerWarAny(w);
  if (!war || !partnersOf(w, war).includes(ally)) return { ok: false, error: `${nm(w, ally)} is not fighting on our side` };
  const t = supportTerms(w, ally);
  if (t.again) return { ok: false, error: `We already support ${nm(w, ally)} – it lasts until ${w.allyBoost![ally]}` };
  (w.allyBoost ??= {})[ally] = addDays(w.date, 90);
  for (const a of w.armies) if (a.owner === ally) { a.aid = Math.min(30, Math.max(0, a.aid ?? 0) + 5); a.morale = Math.min(95, a.morale + 4); }
  const acts: EngineAction[] = [{ type: "spend", country: w.playerId, pct: t.costPct, label: `War aid to ${nm(w, ally)}` }, { type: "relation", from: ally, to: w.playerId, delta: 3 }];
  applyAll(w, acts);
  return { ok: true, effect: `Money and weapons sent to ${nm(w, ally)}: their commitment rises for 90 days` };
}

/** Generalstabens hantering av arméer på uppdrag: håll kursen tills uppdraget löper ut. */
export function steerOperation(w: WorldState, a: Army): boolean {
  if (!a.op) return false;
  if (a.op.until <= w.date) { delete a.op; return false; }
  if (a.path?.length) return true;
  if (a.location === a.op.pid) { if (a.op.kind === "defend") a.stance = "defend"; return true; }
  const p = findPath(w, a.owner, a.location, a.op.pid, 80);
  if (p) { a.path = p; a.progress = 0; }
  else delete a.op;
  return true;
}

/** Allierade som tappat engagemanget kan sluta separatfred. Returnerar landet som lämnade. */
export function wavering(w: WorldState, war: War): CountryId | null {
  for (const v of coalitionView(w, war)) {
    if (v.commitment >= 25) continue;
    if (sides(war)[sideOf(war, v.id) as 0 | 1][0] === v.id) continue;
    // Varning först, sedan risk.
    const key = `waver:${v.id}`;
    if (!w.aidAsked?.[key]) { (w.aidAsked ??= {})[key] = addDays(w.date, 30); addNews(w, { headline: `${nm(w, v.id)} questions its role in the ${war.name}`, body: `Leaders in ${nm(w, v.id)} say the war is costing too much. Without more support they may seek a separate peace.`, countries: [v.id, w.playerId], category: "conflict", importance: 2 }); continue; }
    if (w.aidAsked[key] > w.date) continue;
    return v.id;
  }
  return null;
}

/** Fiender som syns tack vare koalitionen: intill provinser som partnerna håller. */
export function coalitionSight(w: WorldState): Set<string> {
  const war = playerWarAny(w);
  const out = new Set<string>();
  if (!war) return out;
  const side = new Set([w.playerId, ...partnersOf(w, war)]);
  for (const a of w.armies) if (side.has(a.owner)) { out.add(a.location); for (const n of PROVINCE[a.location].n) out.add(n); }
  return out;
}
