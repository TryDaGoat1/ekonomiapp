/**
 * Spelarens (och AI:ns) operationer: spioneri, fredsförslag, arméorder och nya självständighetsrörelser.
 * Anropas från applyAction – all ändring av världen sker härifrån eller via andra motoråtgärder.
 */
import { addNews, applyAll, type ApplyResult, type EngineAction } from "./actions";
import { addDays } from "./date";
import { armyPower, createArmy, enemies, nextArmyName, orderMove, placeName, troopTarget } from "./armies";
import { capitalProvince, PROVINCE, transferProvinces } from "./provinces";
import { TACTICS } from "./combat";
import { getRelation, isAtWar } from "./relations";
import { mobilizeTerms, peaceTermsPenalty, recordUsage, recruitTerms, spyTerms, strikeTerms } from "./costs";
import { BORDERS } from "./scenario";
import { addArsenal, unitsOf, upkeepOf } from "./forces";
import { chance, nextRandom } from "./rng";
import { endWar, sideOf, warScore } from "./war";
import { allMovements, parentOf } from "./separatism";
import type { Army, CountryId, War, WorldState } from "./types";

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const alive = (w: WorldState, id: string) => !!w.countries[id]?.alive;

// ---------- Spioneri ----------

export const SPY_OPS = {
  intel: { label: "Gather intelligence", desc: "Reveals their armies and plans for 90 days; +10% combat effectiveness against them" },
  sabotage: { label: "Sabotage", desc: "Damages an army's supplies and morale, lowers readiness" },
  unrest: { label: "Incite unrest", desc: "Funds opposition groups: lower stability, stronger separatists" },
  propaganda: { label: "Propaganda campaign", desc: "Erodes their public's will to fight (war exhaustion)" },
  steal_tech: { label: "Steal technology", desc: "Industrial espionage: raises our technology level" },
  cyber: { label: "Cyberattack", desc: "Disrupts infrastructure and the economy" },
} as const;
export type SpyOp = keyof typeof SPY_OPS;

export function spyOp(w: WorldState, from: CountryId, to: CountryId, op: SpyOp): ApplyResult {
  if (!alive(w, from) || !alive(w, to) || from === to) return { ok: false, error: "Invalid target" };
  const F = w.countries[from], T = w.countries[to];
  const st = spyTerms(w, from, to);
  const ok = chance(w, Math.max(0.05, st.success - (op === "steal_tech" ? 0.12 : 0)));
  const exposed = chance(w, ok ? st.exposure : st.exposureIfFail);
  recordUsage(w, from, "spy", to);
  const acts: unknown[] = [{ type: "spend", country: from, pct: st.costPct, label: `Covert operation against ${T.name}` }];
  let effect = "";
  if (ok) {
    switch (op) {
      case "intel": {
        (w.intel ??= {})[`${from}>${to}`] = addDays(w.date, 90);
        const theirs = (w.armies ?? []).filter((a) => a.owner === to);
        effect = `Intelligence on ${T.name}: ${theirs.length} armies, ${Math.round(theirs.reduce((s, a) => s + a.size, 0))}k troops. Largest: ${theirs.sort((a, b) => b.size - a.size).slice(0, 2).map((a) => `${a.name} at ${placeName(a.location)}`).join(", ")}`;
        break;
      }
      case "sabotage": {
        const target = (w.armies ?? []).filter((a) => a.owner === to).sort((a, b) => b.size - a.size)[0];
        if (target) { target.morale = Math.max(0, target.morale - 20); target.size *= 0.96; }
        acts.push({ type: "stat", country: to, stat: "readiness", delta: -3 });
        effect = `Sabotage succeeded${target ? `: ${target.name} lost supplies and morale` : ""}; ${T.name}'s readiness reduced`;
        break;
      }
      case "unrest":
        acts.push({ type: "stat", country: to, stat: "stability", delta: -4 }, { type: "stat", country: to, stat: "approval", delta: -3 });
        for (const s of allMovements(w)) { const m = w.movements[s.id]; if (m && m.status !== "independent" && parentOf(w, s) === to) m.support = Math.min(100, m.support + 4); }
        effect = `Opposition groups in ${T.name} received covert support; stability falls`;
        break;
      case "propaganda": {
        const war = enemies(w, from, to);
        if (war) { const s = sideOf(war, to) as 0 | 1; war.exhaustion![s] = Math.min(100, (war.exhaustion?.[s] ?? 0) + 6); }
        acts.push({ type: "stat", country: to, stat: "approval", delta: -3 });
        effect = war ? `Propaganda weakens ${T.name}'s will to fight` : `Propaganda erodes support for ${T.name}'s government`;
        break;
      }
      case "steal_tech":
        acts.push({ type: "stat", country: from, stat: "tech", delta: Math.max(0.3, (T.stats.tech - F.stats.tech) / 12) });
        effect = `Stolen designs boost our technology`;
        break;
      case "cyber":
        acts.push({ type: "stat", country: to, stat: "gdpGrowth", delta: -0.3 }, { type: "stat", country: to, stat: "stability", delta: -2 });
        effect = `Cyberattack disrupted ${T.name}'s power grid and banks`;
        break;
    }
  } else effect = `The operation against ${T.name} failed`;
  if (exposed) {
    acts.push({ type: "relation", from: to, to: from, delta: ok ? -8 : -12, lasting: 0.6 }, { type: "credibility", country: from, delta: -3 });
    addNews(w, { headline: `${T.name} exposes ${F.name} ${op === "cyber" ? "hackers" : "spy ring"}`, body: `Authorities in ${T.name} say they uncovered a ${SPY_OPS[op].label.toLowerCase()} operation run by ${F.name}'s intelligence services. Diplomats have been expelled.`, countries: [to, from], category: "diplomacy", importance: 2 });
    effect += `. Our agents were exposed`;
  }
  applyAll(w, acts);
  return { ok: true, effect };
}

// ---------- Fred ----------

export const PEACE_TERMS = {
  white: { label: "White peace", desc: "Both sides return to pre-war borders" },
  status_quo: { label: "Ceasefire on current lines", desc: "Each side keeps what it occupies" },
  demand: { label: "Demand surrender of occupied land", desc: "They cede the provinces we hold" },
  concede: { label: "Offer concessions", desc: "We cede the provinces they hold" },
} as const;
export type PeaceTerms = keyof typeof PEACE_TERMS;

/** Fiendens bedömning av ett fredsförslag (positivt = accepterar). */
export function peaceAppraisal(w: WorldState, war: War, from: CountryId, terms: PeaceTerms): { score: number; reason: string } {
  const sFrom = sideOf(war, from) as 0 | 1, sEnemy = (1 - sFrom) as 0 | 1;
  const ws = warScore(w, war);
  const enemyScore = sEnemy === 0 ? ws : -ws; // positivt = fienden vinner
  const exh = war.exhaustion?.[sEnemy] ?? 0;
  const capLost = (() => { const e = (sEnemy === 0 ? war.attackers : war.defenders)[0]; const cp = capitalProvince(w, e); return !!cp && !!w.occupied[cp]; })();
  let score: number, reason: string;
  switch (terms) {
    case "white": score = -enemyScore / 2 + exh / 3 - 12; reason = enemyScore > 5 ? "they believe they are winning" : exh > 50 ? "their population is war-weary" : "they see no reason to stop yet"; break;
    case "status_quo": score = enemyScore / 2 + exh / 3 - 10; reason = enemyScore > 0 ? "they keep their gains" : "they would lose territory"; break;
    case "demand": score = -enemyScore - 25 + exh / 2 + (capLost ? 25 : 0); reason = capLost ? "their capital has fallen" : enemyScore < -20 ? "their army is collapsing" : "they will not give up land while they can fight"; break;
    case "concede": score = 20 + enemyScore / 2 + exh / 4; reason = "they gain territory"; break;
  }
  const pen = peaceTermsPenalty(w, from, (sEnemy === 0 ? war.attackers : war.defenders)[0]);
  if (pen.n) reason = `${reason}; repeated offers signal weakness`;
  return { score: Math.round(score - pen.oddsPenalty), reason };
}

export function peaceOffer(w: WorldState, from: CountryId, to: CountryId, terms: PeaceTerms): ApplyResult {
  const war = enemies(w, from, to);
  if (!war) return { ok: false, error: `We are not at war with ${nm(w, to)}` };
  const sFrom = sideOf(war, from) as 0 | 1, sEnemy = (1 - sFrom) as 0 | 1;
  const primaryEnemy = (sEnemy === 0 ? war.attackers : war.defenders)[0];
  const ap = peaceAppraisal(w, war, from, terms);
  const pen = peaceTermsPenalty(w, from, to);
  recordUsage(w, from, "peace", to);
  if (ap.score + (nextRandom(w) - 0.5) * 10 < 0) {
    // Avvisat: ser svagt ut.
    war.exhaustion![sFrom] = Math.min(100, (war.exhaustion?.[sFrom] ?? 0) + pen.exhaustion);
    applyAll(w, [{ type: "relation", from: to, to: from, delta: -1 }, ...(pen.credibility ? [{ type: "credibility", country: from, delta: -pen.credibility }] : [])]);
    return { ok: true, effect: `${nm(w, primaryEnemy)} rejected the offer (${PEACE_TERMS[terms].label.toLowerCase()}): ${ap.reason}` };
  }
  const mainFrom = (sFrom === 0 ? war.attackers : war.defenders)[0];
  if (mainFrom !== from) {
    // En allierad sluter separatfred: lämnar kriget.
    for (const pid in w.occupied) if ((w.occupied[pid] === from && w.provinceOwner[pid] === primaryEnemy) || (w.provinceOwner[pid] === from && [...war.attackers, ...war.defenders].includes(w.occupied[pid]))) delete w.occupied[pid];
    war.attackers = war.attackers.filter((x) => x !== from); war.defenders = war.defenders.filter((x) => x !== from);
    addNews(w, { headline: `${nm(w, from)} signs separate peace with ${nm(w, primaryEnemy)}`, body: `${nm(w, from)} withdraws from the ${war.name}.`, countries: [from, primaryEnemy], category: "conflict", importance: 3, breaking: true });
    return { ok: true, effect: `${nm(w, from)} has left the ${war.name}` };
  }
  let effect = "";
  if (terms === "white") {
    for (const pid in w.occupied) if ([...war.attackers, ...war.defenders].includes(w.occupied[pid])) delete w.occupied[pid];
    endWar(w, war, null);
    effect = `White peace: the ${war.name} is over and pre-war borders are restored`;
  } else if (terms === "status_quo") {
    const by: Record<string, string[]> = {};
    for (const pid in w.occupied) { const o = w.occupied[pid]; if ([...war.attackers, ...war.defenders].includes(o) && [...war.attackers, ...war.defenders].includes(w.provinceOwner[pid] ?? "")) (by[o] ??= []).push(pid); }
    for (const [o, ps] of Object.entries(by)) transferProvinces(w, ps, o);
    endWar(w, war, null);
    effect = `Ceasefire: the ${war.name} ends on the current front line`;
  } else {
    const r = endWar(w, war, terms === "demand" ? sFrom : sEnemy);
    effect = `Peace treaty signed: ${r.annexed} province${r.annexed === 1 ? "" : "s"} change hands`;
  }
  addNews(w, { headline: `${nm(w, from)} and ${nm(w, primaryEnemy)} sign peace`, body: `${effect}.`, countries: [from, primaryEnemy], category: "conflict", importance: 3, breaking: true });
  return { ok: true, effect };
}

// ---------- Arméorder ----------

export function armyOrder(w: WorldState, a: { army: string; stance?: Army["stance"]; tactic?: Army["tactic"]; auto?: boolean; name?: string; hold?: boolean }): ApplyResult {
  const army = w.armies?.find((x) => x.id === a.army);
  if (!army) return { ok: false, error: "Unknown army" };
  const out: string[] = [];
  if (a.name !== undefined) {
    const n = a.name.trim().replace(/\s+/g, " ").slice(0, 40);
    if (n.length < 2) return { ok: false, error: "Name too short" };
    if (w.armies.some((x) => x.owner === army.owner && x !== army && x.name.toLowerCase() === n.toLowerCase())) return { ok: false, error: `Another army is already called ${n}` };
    out.push(`${army.name} renamed ${n}`); army.name = n;
  }
  if (a.tactic) { army.tactic = a.tactic; out.push(`${army.name}: ${TACTICS[a.tactic].label.toLowerCase()}`); }
  if (a.stance) { army.stance = a.stance; out.push(`${army.name}: ${a.stance === "attack" ? "ordered to attack" : a.stance === "defend" ? "ordered to dig in and defend" : "holding position"}`); if (a.stance === "hold") army.path = []; }
  if (a.hold) { army.path = []; army.target = undefined; out.push(`${army.name} halts at ${placeName(army.location)}`); }
  if (a.auto !== undefined) { army.auto = a.auto; out.push(`${army.name}: ${a.auto ? "under general staff command" : "under our direct command"}`); }
  return { ok: true, effect: out.join("; ") };
}

export function armyMove(w: WorldState, armyId: string, to: string): ApplyResult { return orderMove(w, armyId, to); }

export function armyRecruit(w: WorldState, country: CountryId, sizeK?: number, at?: string, equip?: number, name?: string): ApplyResult {
  const c = w.countries[country];
  if (!c?.alive) return { ok: false, error: "Unknown country" };
  const loc = at && w.provinceOwner[at] === country && !w.occupied[at] ? at : capitalProvince(w, country);
  if (!loc || w.occupied[loc]) return { ok: false, error: "No free territory to raise an army" };
  const t = recruitTerms(w, country, { size: sizeK, equip });
  if (t.blocked) return { ok: false, error: t.blocked };
  const clean = name?.trim();
  if (clean && w.armies.some((x) => x.owner === country && x.name.toLowerCase() === clean.toLowerCase())) return { ok: false, error: `We already have an army called ${clean}` };
  const a = createArmy(w, country, t.size, loc, clean || undefined);
  a.equip = t.equip; a.momentum = 45;
  a.experience = 0; a.morale = 55 - t.fiscal.morale;
  a.training = Math.max(8, (a.training ?? 50) - 15 - t.fiscal.training);
  if (t.fromStock) addArsenal(w, country, -t.fromStock);
  if (t.fromIndustry) { (w.production ??= {}); const y = w.date.slice(0, 4); const p = w.production[country]; w.production[country] = { year: y, units: (p && p.year === y ? p.units : 0) + t.fromIndustry }; }
  recordUsage(w, country, "recruit");
  const others = t.world ? Object.values(w.countries).filter((x) => x.alive && x.id !== country && !(BORDERS[country] ?? []).includes(x.id)) : [];
  applyAll(w, [
    { type: "spend", country, pct: t.costPct, label: `Raising ${a.name}` },
    { type: "stat", country, stat: "gdpGrowth", delta: -t.growth }, { type: "stat", country, stat: "approval", delta: -t.approval },
    { type: "stat", country, stat: "stability", delta: -t.stability }, { type: "stat", country, stat: "readiness", delta: -1 },
    ...(t.neighbors ? (BORDERS[country] ?? []).filter((n) => w.countries[n]?.alive).map((n): EngineAction => ({ type: "relation", from: n, to: country, delta: -t.neighbors })) : []),
    ...others.map((x): EngineAction => ({ type: "relation", from: x.id, to: country, delta: -t.world, lasting: 0.3 })),
  ]);
  if (t.n >= 2 && !isAtWar(w, country)) addNews(w, { headline: `${c.name} raises yet another army`, body: `${c.name} has formed ${t.n + 1} new armies in a year. Governments around the world voice concern over the build-up.`, countries: [country], category: "conflict", importance: 2 });
  return { ok: true, effect: `${a.name} raised at ${placeName(loc)}: ${Math.round(t.size)}k recruits, ${t.equip}% equipped.${t.fiscal.troops < 1 ? ` The treasury could only pay for ${Math.round(t.fiscal.troops * 100)}% of a full army.` : ""} Cost $${Math.round(t.costBn * 10) / 10} bn; upkeep $${Math.round(t.upkeep * 10) / 10} bn a year; approval −${Math.round(t.approval * 10) / 10}` };
}

export function armyMerge(w: WorldState, armyId: string, intoId: string): ApplyResult {
  const a = w.armies.find((x) => x.id === armyId), b = w.armies.find((x) => x.id === intoId);
  if (!a || !b || a === b || a.owner !== b.owner) return { ok: false, error: "Cannot merge those armies" };
  if (a.location !== b.location && !PROVINCE[a.location].n.includes(b.location)) return { ok: false, error: `${a.name} and ${b.name} must be in the same or neighboring provinces` };
  const t = a.size + b.size;
  b.morale = (a.morale * a.size + b.morale * b.size) / t; b.experience = (a.experience * a.size + b.experience * b.size) / t; b.size = t;
  w.armies = w.armies.filter((x) => x !== a);
  return { ok: true, effect: `${a.name} merged into ${b.name} (${Math.round(t)}k troops)` };
}

export function armySplit(w: WorldState, armyId: string): ApplyResult {
  const a = w.armies.find((x) => x.id === armyId);
  if (!a || a.size < 4) return { ok: false, error: "The army is too small to split" };
  a.size /= 2;
  const b = createArmy(w, a.owner, a.size, a.location, nextArmyName(w, a.owner));
  b.morale = a.morale; b.experience = a.experience; b.auto = a.auto; b.stance = a.stance;
  return { ok: true, effect: `${a.name} split; ${b.name} formed with ${Math.round(b.size)}k troops` };
}

/** Vad som händer om en armé avvecklas (visas innan och används av motorn). */
export function disbandTerms(w: WorldState, a: Army) {
  const c = w.countries[a.owner];
  const war = isAtWar(w, a.owner);
  const share = a.size / Math.max(1, troopTarget(w, a.owner));
  return {
    units: Math.round(unitsOf(w, a) * 10) / 10,
    upkeep: Math.round(upkeepOf(w, a) * 10) / 10,
    approval: war ? -Math.min(4, 1 + share * 6) : Math.min(3, 0.5 + share * 6),
    stability: war ? -Math.min(3, 0.5 + share * 4) : 0,
    growth: Math.min(0.4, ((a.size * 1000) / Math.max(1, c.stats.population * 1e6)) * 100 * 1.5),
    war,
  };
}

export function armyDisband(w: WorldState, armyId: string): ApplyResult {
  const a = w.armies.find((x) => x.id === armyId);
  if (!a) return { ok: false, error: "Unknown army" };
  if (a.battle) return { ok: false, error: `${a.name} is in battle – break off the attack first` };
  const t = disbandTerms(w, a);
  w.armies = w.armies.filter((x) => x !== a);
  addArsenal(w, a.owner, t.units);
  applyAll(w, [
    { type: "stat", country: a.owner, stat: "approval", delta: t.approval },
    ...(t.stability ? [{ type: "stat", country: a.owner, stat: "stability", delta: t.stability } as EngineAction] : []),
    { type: "stat", country: a.owner, stat: "gdpGrowth", delta: t.growth },
  ]);
  return { ok: true, effect: `${a.name} disbanded: ${Math.round(a.size)}k soldiers go home${t.units ? `, ${t.units} units of equipment back in the arsenal` : ""}. Saves $${t.upkeep} bn a year in upkeep; approval ${t.approval >= 0 ? "+" : ""}${Math.round(t.approval * 10) / 10}` };
}

/** Flyg- och robotanfall mot fiendens starkaste armé. Allt dyrare och allt mindre verkningsfullt vid upprepning. */
export function airStrike(w: WorldState, from: CountryId, to: CountryId): ApplyResult {
  const war = enemies(w, from, to);
  if (!war) return { ok: false, error: `We are not at war with ${nm(w, to)}` };
  const t = strikeTerms(w, from, to);
  recordUsage(w, from, "strike");
  const sFrom = sideOf(war, from) as 0 | 1;
  const acts: EngineAction[] = [
    { type: "spend", country: from, pct: t.costPct, label: `Air strikes on ${nm(w, to)}` },
    { type: "stat", country: from, stat: "readiness", delta: -t.readiness },
  ];
  if (t.credibility) acts.push({ type: "credibility", country: from, delta: -t.credibility });
  war.exhaustion![sFrom] = Math.min(100, (war.exhaustion?.[sFrom] ?? 0) + 0.4);
  if (t.rally) war.exhaustion![(1 - sFrom) as 0 | 1] = Math.max(0, (war.exhaustion?.[1 - sFrom] ?? 0) - 1);
  const notes: string[] = [];
  if (chance(w, t.civilian)) {
    acts.push({ type: "credibility", country: from, delta: -3 });
    for (const id of Object.keys(w.countries)) if (id !== from && id !== to && w.countries[id].alive && getRelation(w, id, to) >= 60) acts.push({ type: "relation", from: id, to: from, delta: -3 });
    addNews(w, { headline: `Civilian casualties reported after ${nm(w, from)} air strikes on ${nm(w, to)}`, body: `Strikes by ${nm(w, from)} hit residential areas in ${nm(w, to)}, according to local officials. Several governments condemned the attack.`, countries: [from, to], category: "conflict", importance: 2 });
    notes.push("civilian casualties were reported – our credibility suffers");
  }
  applyAll(w, acts);
  const target = (w.armies ?? []).filter((a) => a.owner === to).sort((a, b) => armyPower(w, b) - armyPower(w, a))[0];
  const tail = notes.length ? `; ${notes.join("; ")}` : "";
  if (!target || !chance(w, t.hit)) return { ok: true, effect: `Air strikes on ${nm(w, to)} caused limited damage; air defenses were effective${tail}` };
  const loss = (0.03 + nextRandom(w) * 0.05) * t.damage;
  target.size *= 1 - loss; target.morale = Math.max(0, target.morale - 8 * t.damage);
  war.casualties = (war.casualties ?? 0) + target.size * loss;
  return { ok: true, effect: `Air strikes hit ${nm(w, to)}'s ${target.name} near ${placeName(target.location)}: about ${Math.round(target.size * loss * 10) / 10}k casualties${t.damage < 1 ? " (munitions are running low)" : ""}${tail}` };
}

/** Allmän mobilisering: stor effekt första gången, sedan allt mindre och allt dyrare. */
export function mobilize(w: WorldState, country: CountryId): ApplyResult {
  const c = w.countries[country];
  if (!c?.alive) return { ok: false, error: "Unknown country" };
  const t = mobilizeTerms(w, country);
  recordUsage(w, country, "mobilize");
  const acts: EngineAction[] = [
    { type: "stat", country, stat: "readiness", delta: t.readiness }, { type: "stat", country, stat: "gdpGrowth", delta: -t.growth },
    { type: "spend", country, pct: t.costPct, label: "Mobilizing the reserves" },
  ];
  if (t.approval) acts.push({ type: "stat", country, stat: "approval", delta: -t.approval });
  if (t.stability) acts.push({ type: "stat", country, stat: "stability", delta: -t.stability });
  if (t.neighbors) for (const n of BORDERS[country] ?? []) if (w.countries[n]?.alive) acts.push({ type: "relation", from: n, to: country, delta: -t.neighbors });
  applyAll(w, acts);
  if (t.n === 0) addNews(w, { headline: `${c.name} orders general mobilization`, body: `${c.name} has called up its military reserves.`, countries: [country], category: "military", importance: 2 });
  return { ok: true, effect: `Reserves called up: readiness +${t.readiness}, growth −${Math.round(t.growth * 10) / 10}${t.approval ? `, approval −${t.approval}` : ""}` };
}

// ---------- Nya självständighetsrörelser ----------

export function createMovement(w: WorldState, a: { name: string; provinces: string[]; backer?: CountryId; referendum?: boolean }): ApplyResult {
  const ps = a.provinces.filter((p) => PROVINCE[p]);
  if (!ps.length) return { ok: false, error: "No such region" };
  const parent = w.provinceOwner[ps[0]];
  if (!parent || !alive(w, parent)) return { ok: false, error: "The region has no parent state" };
  const owned = ps.filter((p) => w.provinceOwner[p] === parent);
  const total = Object.values(w.provinceOwner).filter((o) => o === parent).length;
  if (owned.length >= total) return { ok: false, error: `${a.name} is the whole of ${nm(w, parent)}` };
  const existing = w.customMovements?.find((m) => m.name.toLowerCase() === a.name.toLowerCase() && w.movements[m.id]?.status !== "independent");
  if (existing) {
    const m = w.movements[existing.id];
    if (a.backer && !m.backers?.includes(a.backer)) (m.backers ??= []).push(a.backer);
    m.support = Math.min(100, m.support + 6);
    return { ok: true, effect: `Support for the ${a.name} movement increased to about ${Math.round(m.support)}%` };
  }
  const id = `M${(w.nextId++).toString(36).toUpperCase()}`;
  (w.customMovements ??= []).push({ id, name: a.name, parent, flag: null, provinces: owned });
  const base = 12 + (w.countries[parent].stats.stability < 40 ? 10 : 0) + (isAtWar(w, parent) ? 8 : 0);
  w.movements[id] = { status: a.referendum ? "referendum" : "dormant", support: base + (a.backer ? 8 : 0) + (a.referendum ? 25 : 0), backers: a.backer ? [a.backer] : [], ...(a.referendum ? { due: addDays(w.date, 120) } : {}) };
  if (a.backer) applyAll(w, [{ type: "relation", from: parent, to: a.backer, delta: -10, lasting: 0.7 }]);
  addNews(w, { headline: `Independence movement emerges in ${a.name}`, body: `Activists in ${a.name} (${nm(w, parent)}) demand self-determination${a.backer ? `, with open backing from ${nm(w, a.backer)}` : ""}. ${nm(w, parent)} denounced foreign interference.`, countries: [parent, ...(a.backer ? [a.backer] : [])], category: "politics", importance: 2 });
  return { ok: true, effect: `New independence movement in ${a.name} (${owned.length} province${owned.length === 1 ? "" : "s"}), initial support about ${Math.round(w.movements[id].support)}%` };
}

/** Provinser för en region: namngiven provins (+ små grannar) eller en väderstreckshalva av ett land. */
export function regionProvinces(w: WorldState, text: string): { name: string; provinces: string[]; parent: CountryId } | null {
  const low = text.toLowerCase();
  const dir = low.match(/\b(north(?:ern)?|south(?:ern)?|east(?:ern)?|west(?:ern)?)\s+(?:part of\s+)?([a-z][a-z .'-]{2,40})/);
  if (dir) {
    const country = Object.values(w.countries).find((c) => c.alive && dir[2].startsWith(c.name.toLowerCase()));
    if (country) {
      const own = Object.keys(w.provinceOwner).filter((p) => w.provinceOwner[p] === country.id);
      const cx = own.reduce((s, p) => s + PROVINCE[p].x, 0) / own.length, cy = own.reduce((s, p) => s + PROVINCE[p].y, 0) / own.length;
      const d = dir[1][0];
      const key = (p: string) => (d === "n" ? PROVINCE[p].y - cy : d === "s" ? cy - PROVINCE[p].y : d === "e" ? PROVINCE[p].x - cx : cx - PROVINCE[p].x);
      const cap = capitalProvince(w, country.id);
      const pick = own.filter((p) => key(p) > 0 && p !== cap).sort((a, b) => key(b) - key(a));
      const part = pick.slice(0, Math.max(1, Math.ceil(own.length / 3)));
      const label = `${d === "n" ? "Northern" : d === "s" ? "Southern" : d === "e" ? "Eastern" : "Western"} ${country.name}`;
      return part.length ? { name: label, provinces: part, parent: country.id } : null;
    }
  }
  let best: string | null = null;
  for (const p in w.provinceOwner) {
    const n = PROVINCE[p].name;
    if (!n || n.length < 4) continue;
    const re = new RegExp(`\\b${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (re.test(low) && (!best || n.length > PROVINCE[best].name.length || (n.length === PROVINCE[best].name.length && PROVINCE[p].w > PROVINCE[best].w))) best = p;
  }
  if (!best) return null;
  const parent = w.provinceOwner[best];
  if (!parent) return null;
  return { name: PROVINCE[best].name, provinces: [best], parent };
}

export const relationLabel = (w: WorldState, a: CountryId, b: CountryId) => Math.round(getRelation(w, a, b));

/** Månatligt: datorstyrda underrättelsetjänster agerar mot rivaler (även mot spelaren). */
export function monthlyCovertOps(w: WorldState) {
  const n = chance(w, 0.5) ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const actors = Object.values(w.countries).filter((c) => c.alive && c.id !== w.playerId && c.stats.tech > 45);
    if (!actors.length) return;
    const a = actors[Math.floor(nextRandom(w) * actors.length)];
    const rivals = w.relationIds.filter((x) => x !== a.id && alive(w, x) && getRelation(w, a.id, x) < 25);
    if (!rivals.length) continue;
    const t = rivals[Math.floor(nextRandom(w) * rivals.length)];
    const ops: SpyOp[] = enemies(w, a.id, t) ? ["sabotage", "propaganda", "intel", "cyber"] : ["intel", "cyber", "unrest", "steal_tech"];
    spyOp(w, a.id, t, ops[Math.floor(nextRandom(w) * ops.length)]);
  }
}
