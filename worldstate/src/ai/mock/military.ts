/** Rådgivarens militära och hemliga order: arméer, spioneri, flyganfall, fredsvillkor, nya rörelser. */
import { armyDays, borderProvince, CITIES, enemies, findArmy, findPath, frontProvinces, friendly, placeName, troopTarget } from "@/engine/armies";
import { PEACE_TERMS, peaceAppraisal, regionProvinces, SPY_OPS, type PeaceTerms, type SpyOp } from "@/engine/ops";
import { capitalProvince, controllerOf, PROVINCE } from "@/engine/provinces";
import { getRelation, isAtWar } from "@/engine/relations";
import { sideOf } from "@/engine/war";
import type { Army, WorldState } from "@/engine/types";
import { recruitView, spyTerms, spyView, strikeTerms, strikeView } from "@/engine/costs";
import { costly, base, has, list, needTarget, nm, type Ctx, type R } from "./util";

const W = (c: Ctx) => c.w as WorldState;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Stad eller provins som nämns i texten (längsta namnet vinner). */
export function findPlace(w: WorldState, text: string): string | null {
  const low = ` ${text.toLowerCase()} `;
  let best: { pid: string; len: number } | null = null;
  const consider = (name: string, pid: string) => {
    if (name.length < 4 || (best && best.len >= name.length)) return;
    if (new RegExp(`[^\\p{L}]${esc(name.toLowerCase())}[^\\p{L}]`, "u").test(low)) best = { pid, len: name.length };
  };
  for (const c of CITIES) consider(c.name, c.pid);
  for (const pid in w.provinceOwner) consider(PROVINCE[pid].name ?? "", pid);
  return best ? (best as { pid: string }).pid : null;
}

export const ARMY_RE = /\b(arm(y|ies)|troops|division|corps|forces)\b/;

function myArmies(c: Ctx): Army[] { return (c.w.armies ?? []).filter((a) => a.owner === c.p.id); }

function armyLine(c: Ctx, a: Army): string {
  const moving = a.path?.length ? ` → ${placeName((a.target ?? a.path.at(-1)!).replace("~", ""))} (${armyDays(a)} days)` : "";
  return `${a.name}: ${Math.round(a.size)}k at ${placeName(a.location)}${moving}, morale ${Math.round(a.morale)}`;
}

/** Arméorder: flytta, byt namn, hållning, rekrytera, slå ihop, dela, upplös, status. */
export function armyOrder(c: Ctx): R | null {
  const raw = c.ctx.input;
  const mine = myArmies(c);
  const all = /\b(all|every|our) (of our )?arm(y|ies)\b|\ball (our )?(troops|forces)\b/.test(c.low);
  const army = findArmy(W(c), c.p.id, raw);
  const targets = all ? mine : army ? [army] : [];
  // Status
  if (/\b(where|status|list|show|overview|how (are|is))\b/.test(c.low) && !/\b(move|send|deploy)\b/.test(c.low)) {
    const show = targets.length ? targets : mine;
    return base(c, "army_status", { verdict: "briefing", feasibility: 0, interpretation: "Army overview.",
      narrative: show.length ? show.map((a) => armyLine(c, a)).join(". ") + "." : "We have no field armies.",
      choices: show.slice(0, 2).map((a) => ({ label: `Move ${a.name} to the capital`, command: `Move ${a.name} to the capital` })) });
  }
  // Rekrytering
  if (/\b(recruit|raise|form|create|build|establish|new) (a )?(new )?(field )?army\b|\bnew army\b/.test(c.low)) {
    const m = raw.match(/(\d[\d\s,.]*)\s*(k|000|thousand|tusen)?\s*(troops|soldiers|men|soldater)?/i);
    let size = m ? parseFloat(m[1].replace(/[\s,]/g, "")) : undefined;
    if (size && !m![2] && size >= 1000) size /= 1000;
    const place = findPlace(W(c), raw);
    return costly(c, "army_recruit", recruitView(W(c), c.p.id, size ? { size } : {}), { feasibility: 90, interpretation: `Raise a new army${size ? ` of ${Math.round(size)}k` : ""}.`,
      narrative: `Conscription offices are open. New units have little experience at first and gain it in the field.`,
      actions: [{ type: "army_recruit", country: c.p.id, ...(size ? { size } : {}), ...(place && W(c).provinceOwner[place] === c.p.id ? { at: place } : {}) }] });
  }
  if (!mine.length) return null;
  if (!targets.length) {
    return base(c, "army", { verdict: "clarify", feasibility: 0, interpretation: "An order for our armies.",
      narrative: `Which army? We have ${list(mine.map((a) => `${a.name} (${placeName(a.location)})`))}.`,
      choices: mine.slice(0, 3).map((a) => ({ label: a.name, command: raw.replace(/\b(army|armies|our army|the army)\b/i, a.name) })) });
  }
  const a0 = targets[0];
  // Byt namn
  const rename = raw.match(/\b(?:rename|call|name|byt namn på)\b.*?\b(?:to|as|till)\s+["“']?([^"”']{2,40}?)["”']?\s*[.!]?$/i);
  if (rename && army) {
    return base(c, "army_rename", { verdict: "executed", feasibility: 100, interpretation: `Rename ${army.name} to ${rename[1].trim()}.`, narrative: "The order has been issued to all commands.",
      actions: [{ type: "army_order", army: army.id, name: rename[1].trim() }] });
  }
  // Slå ihop / dela / upplös
  if (/\b(merge|combine|join)\b/.test(c.low) && army) {
    const rest = raw.slice(raw.toLowerCase().indexOf(army.name.toLowerCase()) + army.name.length);
    const into = findArmy(W(c), c.p.id, rest);
    if (!into || into === army) return base(c, "army_merge", { verdict: "clarify", feasibility: 0, interpretation: `Merge ${army.name}.`, narrative: `Into which army? For example "Merge ${army.name} into ${mine.find((x) => x !== army)?.name ?? "Army 1"}".` });
    return base(c, "army_merge", { verdict: "executed", feasibility: 95, interpretation: `Merge ${army.name} into ${into.name}.`, narrative: "The formations are being combined under one command.", actions: [{ type: "army_merge", army: army.id, into: into.id }] });
  }
  if (/\b(split|divide)\b/.test(c.low) && army) return base(c, "army_split", { verdict: "executed", feasibility: 95, interpretation: `Split ${army.name} in two.`, narrative: "A new formation is being created from half of its units.", actions: [{ type: "army_split", army: army.id }] });
  if (/\b(disband|demobili[sz]e|dissolve)\b/.test(c.low) && army) return base(c, "army_disband", { verdict: "executed", feasibility: 95, interpretation: `Disband ${army.name}.`, narrative: "Soldiers return to civilian life; the budget gets some relief.", actions: [{ type: "army_disband", army: army.id }] });
  // Generalstab
  if (/\b(general staff|generals|let (the )?(military|commanders)|automatic|auto)\b/.test(c.low))
    return base(c, "army_auto", { verdict: "executed", feasibility: 100, interpretation: `Hand ${list(targets.map((a) => a.name))} to the general staff.`, narrative: "The general staff will deploy them to the front and attack when the odds are favorable.", actions: targets.map((a) => ({ type: "army_order", army: a.id, auto: true })) });
  // Hållning
  const dest = destination(c, a0);
  if (!dest.pid) {
    if (/\b(dig in|fortify|defend|entrench|defensive)\b/.test(c.low)) return base(c, "army_stance", { verdict: "executed", feasibility: 100, interpretation: `${list(targets.map((a) => a.name))}: dig in and defend.`, narrative: "Engineers are preparing positions; defense improves the longer they stay.", actions: targets.map((a) => ({ type: "army_order", army: a.id, stance: "defend", hold: true })) });
    if (/\b(halt|hold|stop|stay)\b/.test(c.low)) return base(c, "army_stance", { verdict: "executed", feasibility: 100, interpretation: `${list(targets.map((a) => a.name))}: halt.`, narrative: "The armies hold their current positions.", actions: targets.map((a) => ({ type: "army_order", army: a.id, stance: "hold", hold: true })) });
    if (/\b(attack|offensive|advance|push)\b/.test(c.low)) return base(c, "army_stance", { verdict: "executed", feasibility: 100, interpretation: `${list(targets.map((a) => a.name))}: go on the attack.`, narrative: "They will attack enemy positions next to them when ordered forward, and the general staff may use them offensively.", actions: targets.map((a) => ({ type: "army_order", army: a.id, stance: "attack" })) });
    return base(c, "army_move", { verdict: "clarify", feasibility: 0, interpretation: `Move ${list(targets.map((a) => a.name))}.`, narrative: dest.why ?? `Where to? Name a city, a province, "the front", "the capital" or a border (e.g. "closer to the Russian border"). You can also click the army on the map.` });
  }
  const pid = dest.pid;
  const ctrl = controllerOf(W(c), pid);
  const hostile = ctrl ? enemies(W(c), c.p.id, ctrl) : undefined;
  const results = targets.map((a) => ({ a, path: findPath(W(c), a.owner, a.location, pid) }));
  const ok = results.filter((r) => r.path !== null);
  if (!ok.length) return base(c, "army_move", { verdict: "rejected", feasibility: 0, interpretation: `Move ${list(targets.map((a) => a.name))} to ${placeName(pid)}.`,
    narrative: ctrl && !friendly(W(c), c.p.id, ctrl) && !hostile ? `${placeName(pid)} is in ${nm(c, ctrl)}. We cannot send troops there without a war or their permission.` : `There is no route to ${placeName(pid)}.` });
  const days = Math.max(...ok.map((r) => r.path!.reduce((s, p) => s + (p.startsWith("~") ? 8 : 2), 0)));
  return base(c, "army_move", {
    verdict: "executed", feasibility: hostile ? 60 : 100, interpretation: `${hostile ? "Attack" : "Move"} ${list(ok.map((r) => r.a.name))} ${hostile ? "toward" : "to"} ${placeName(pid)}${dest.why ? ` (${dest.why})` : ""}.`,
    narrative: `${list(ok.map((r) => r.a.name))} ${ok.length > 1 ? "are" : "is"} on the move${ok.some((r) => r.path!.some((p) => p.startsWith("~"))) ? ", partly by sea" : ""}. Expected arrival in about ${days} days.${hostile ? ` They will engage ${nm(c, ctrl!)}'s forces on arrival.` : ""}`,
    risks: hostile ? ["Attacking prepared defenses is costly", "Deep advances lose supply"] : [],
    actions: ok.map((r) => ({ type: "army_move", army: r.a.id, to: pid })),
  });
}

function destination(c: Ctx, a: Army): { pid: string | null; why?: string } {
  const w = W(c);
  const low = c.low;
  if (/\b(home|back home|return)\b/.test(low)) return { pid: capitalProvince(w, c.p.id), why: "home" };
  const enemyT = c.t.find((t) => enemies(w, c.p.id, t.id));
  if (/\b(their|enemy) capital\b/.test(low) && enemyT) return { pid: capitalProvince(w, enemyT.id), why: `${enemyT.name}'s capital` };
  if (/\bcapital\b/.test(low) && !c.t.length) return { pid: capitalProvince(w, c.p.id), why: "our capital" };
  if (/\bfront\b/.test(low)) {
    const war = w.wars.find((x) => sideOf(x, c.p.id) >= 0 && (!c.t.length || c.t.some((t) => sideOf(x, t.id) >= 0)));
    if (!war) return { pid: null, why: "We are not at war – there is no front." };
    const f = frontProvinces(w, c.p.id, war);
    const here = PROVINCE[a.location];
    const near = f.sort((x, y) => (PROVINCE[x].x - here.x) ** 2 + (PROVINCE[x].y - here.y) ** 2 - ((PROVINCE[y].x - here.x) ** 2 + (PROVINCE[y].y - here.y) ** 2))[0];
    return { pid: near ?? null, why: "the front" };
  }
  const place = findPlace(w, c.ctx.input);
  if (place && !/\bborder\b/.test(low)) return { pid: place };
  const t = c.t.find((x) => x.id !== c.p.id);
  if (t) {
    if (/\b(border|closer|near|toward|towards|frontier)\b/.test(low) || !enemies(w, c.p.id, t.id)) {
      const b = borderProvince(w, a, t.id);
      return b ? { pid: b, why: `the ${t.name} border` } : { pid: null, why: `We have no land border with ${t.name}.` };
    }
    // Anfall in i fiendeland: närmaste fientliga provins vid fronten.
    const here = PROVINCE[a.location];
    const options = Object.keys(w.provinceOwner).filter((p) => controllerOf(w, p) === t.id && PROVINCE[p].n.some((n) => friendly(w, c.p.id, controllerOf(w, n))));
    const best = options.sort((x, y) => (PROVINCE[x].x - here.x) ** 2 + (PROVINCE[x].y - here.y) ** 2 - ((PROVINCE[y].x - here.x) ** 2 + (PROVINCE[y].y - here.y) ** 2))[0];
    return best ? { pid: best, why: `attack into ${t.name}` } : { pid: null, why: `No front line with ${t.name} yet.` };
  }
  return { pid: null };
}

// ---------- Spioneri ----------
const SPY_WORDS: [RegExp, SpyOp][] = [
  [/\b(cyber|hack)/, "cyber"], [/\bsabotage/, "sabotage"], [/\b(propaganda|disinformation|psychological|info(rmation)? war)/, "propaganda"],
  [/\b(steal|industrial espionage)\b/, "steal_tech"], [/\b(unrest|destabili[sz]e|incite|riot|opposition|revolution|regime change|overthrow)/, "unrest"],
  [/\b(spy|spies|espionage|intelligence|intel|recon|scout|agents?)\b/, "intel"],
];
export const SPY_RE = /\b(spy|spies|espionage|intelligence|intel|sabotage|cyber|hack\w*|propaganda|disinformation|destabili[sz]e|incite|steal (their )?tech\w*|industrial espionage|regime change|overthrow|covert)\b/;

export function spy(c: Ctx): R {
  const miss = needTarget(c, "run a covert operation against"); if (miss) return miss;
  const t = c.t[0];
  const op = SPY_WORDS.find(([re]) => re.test(c.low))?.[1] ?? "intel";
  const chanceOk = Math.round(spyTerms(W(c), c.p.id, t.id).success * 100 - (op === "steal_tech" ? 12 : 0));
  return costly(c, "spy", spyView(W(c), c.p.id, t.id, SPY_OPS[op].label), {
    feasibility: chanceOk, interpretation: `${SPY_OPS[op].label} against ${t.name}.`,
    narrative: `Our intelligence service has been tasked: ${SPY_OPS[op].desc.toLowerCase()}. Estimated chance of success ${chanceOk}%.`,
    risks: [`If exposed, relations with ${t.name} will suffer`],
    actions: [{ type: "spy_op", from: c.p.id, to: t.id, op }],
    choices: op !== "intel" ? [{ label: `Also gather intelligence`, command: `Send spies to gather intelligence on ${t.name}` }] : [{ label: `Sabotage ${t.name}'s army`, command: `Sabotage ${t.name}'s army` }],
  });
}

// ---------- Flyganfall ----------
export const STRIKE_RE = /\b(bomb\w*|air ?strikes?|airstrikes?|missile strikes?|air campaign|drone strikes?|strike (their|the enemy))\b/;
export function airStrike(c: Ctx): R {
  const miss = needTarget(c, "strike"); if (miss) return miss;
  const t = c.t[0];
  if (!enemies(W(c), c.p.id, t.id)) return base(c, "strike", { verdict: "confirm", feasibility: 0, interpretation: `Air strikes on ${t.name}.`,
    narrative: `We are not at war with ${t.name}. Bombing them would be an act of war.`, choices: [{ label: `Declare war on ${t.name}`, command: `/confirm Declare war on ${t.name}` }] });
  return costly(c, "strike", strikeView(W(c), c.p.id, t.id), { feasibility: Math.round(strikeTerms(W(c), c.p.id, t.id).hit * 100), interpretation: `Air and missile strikes on ${t.name}'s forces.`,
    narrative: `Our air force is striking ${t.name}'s largest formation.`, actions: [{ type: "air_strike", from: c.p.id, to: t.id }] });
}

// ---------- Fredsvillkor ----------
export function peaceTerms(c: Ctx): R | null {
  const w = W(c);
  const t = c.t.find((x) => enemies(w, c.p.id, x.id)) ?? (c.t.length ? undefined : (() => { const war = w.wars.find((x) => sideOf(x, c.p.id) >= 0); if (!war) return undefined; const e = (sideOf(war, c.p.id) === 0 ? war.defenders : war.attackers)[0]; return w.countries[e]; })());
  if (!t) return null;
  const war = enemies(w, c.p.id, t.id)!;
  const explicit: PeaceTerms | null = /\bwhite peace|pre-?war borders|status quo ante\b/.test(c.low) ? "white"
    : /\b(current (lines|front)|status quo|freeze|keep what)\b/.test(c.low) ? "status_quo"
    : /\b(demand|cede|surrender|give up|capitulat|unconditional)\b/.test(c.low) ? "demand"
    : /\b(concession|concede|give them|hand over|offer (them )?land)\b/.test(c.low) ? "concede" : null;
  const ap = (k: PeaceTerms) => peaceAppraisal(w, war, c.p.id, k);
  if (explicit) {
    const a = ap(explicit);
    return base(c, "peace_offer", { verdict: "executed", feasibility: Math.round(Math.max(3, Math.min(97, 50 + a.score * 2))), interpretation: `Offer ${t.name}: ${PEACE_TERMS[explicit].label.toLowerCase()}.`,
      narrative: `The offer has been transmitted through intermediaries. ${PEACE_TERMS[explicit].desc}.`, actions: [{ type: "peace_offer", from: c.p.id, to: t.id, terms: explicit }] });
  }
  const opts = (Object.keys(PEACE_TERMS) as PeaceTerms[]).map((k) => ({ k, a: ap(k) }));
  return base(c, "peace_options", { verdict: "briefing", feasibility: 0, interpretation: `Peace with ${t.name}: options.`,
    narrative: `Our assessment of how ${t.name} would receive each offer: ${opts.map((o) => `${PEACE_TERMS[o.k].label} – ${o.a.score >= 5 ? "likely accepted" : o.a.score >= -5 ? "uncertain" : "likely rejected"} (${o.a.reason})`).join("; ")}.`,
    choices: opts.sort((x, y) => y.a.score - x.a.score).slice(0, 4).map((o) => ({ label: PEACE_TERMS[o.k].label, command: `Offer ${PEACE_TERMS[o.k].label.toLowerCase()} to ${t.name}` })) });
}

// ---------- Självständighet för valfri region ----------
export function regionIndependence(c: Ctx): R | null {
  const w = W(c);
  const r = regionProvinces(w, c.ctx.input);
  if (!r) return null;
  const parent = w.countries[r.parent];
  if (r.parent === c.p.id) {
    if (c.ctx.confirmed) return base(c, "independence", { verdict: "executed", feasibility: 95, interpretation: `Allow an independence referendum in ${r.name}.`,
      narrative: `A binding referendum will be held in ${r.name} in about four months.`, actions: [{ type: "movement_create", name: r.name, provinces: r.provinces, referendum: true }, { type: "stat", country: c.p.id, stat: "democracy", delta: 1 }] });
    return base(c, "independence", { verdict: "confirm", feasibility: 90, interpretation: `Allow ${r.name} to seek independence.`,
      narrative: `${r.name} is part of our own country. We can recognize a regional independence movement and allow a referendum – we may lose the region.`,
      choices: [{ label: `Allow a referendum in ${r.name}`, command: `/confirm Allow an independence referendum in ${r.name}` }] });
  }
  const rel = getRelation(w, r.parent, c.p.id);
  return base(c, "independence", {
    verdict: "executed", feasibility: 60, interpretation: `Back an independence movement in ${r.name} (${parent.name}).`,
    narrative: `We will fund and publicly support activists in ${r.name} seeking independence from ${parent.name}. Movements grow when the parent state is unstable or at war; a referendum or a unilateral declaration may follow.`,
    risks: [`${parent.name} will see this as hostile interference (relations ${Math.round(rel)} → about ${Math.round(rel - 10)})`, "Our credibility suffers if the movement fails"],
    actions: [{ type: "movement_create", name: r.name, provinces: r.provinces, backer: c.p.id }],
  });
}

export const troopsSummary = (c: Ctx) => `${Math.round(myArmies(c).reduce((s, a) => s + a.size, 0))}k troops in ${myArmies(c).length} armies (target strength ${Math.round(troopTarget(W(c), c.p.id))}k)`;
export const hasArmyWords = (c: Ctx) => has(c, ARMY_RE);
