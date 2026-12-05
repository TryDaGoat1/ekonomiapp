/** Rådgivaren: be andra länder eller organisationer om hjälp, och om att få se deras trupper. */
import { aidWillingness, intelWillingness, type AidKind, type AidGive } from "@/engine/aid";
import { playerAlliances, position, ruleFor } from "@/engine/alliances";
import { getRelation } from "@/engine/relations";
import { sideOf } from "@/engine/war";
import type { EngineAction } from "@/engine/actions";
import type { Treaty, VoteKind, WorldState } from "@/engine/types";
import { base, list, nm, type Ctx, type R } from "./util";

const OBJ = /\b(military (help|aid|assistance|support)|help|aid|assistance|weapons|arms|arm|ammunition|ammo|equipment|tanks|missiles|air defen[cs]e|troops|soldiers|reinforcements|backup|intelligence)\b/;
const STRONG = /\b(ask|asking|request|requesting|beg|appeal to|call on|call upon|urge|plead with|seek|petition)\b/;
const US = /\b(help|aid|arm|support|defend|assist|reinforce|rescue|save) us\b|\bsend us\b|\bcome to our (aid|help|defen[cs]e|rescue)\b|\bjoin (us|our side|our war|the war on our side)\b|\bfight (with|alongside|beside) us\b/;

export function wantsAid(c: Ctx): boolean {
  if (/\b(sanction|embargo|condemn|expel|invite)\b/.test(c.low)) return false;
  if (STRONG.test(c.low) && OBJ.test(c.low)) return true;
  if (/\b(need|want|get|receive)\b/.test(c.low) && OBJ.test(c.low) && /\bfrom\b/.test(c.low)) return true;
  return US.test(c.low);
}

function kindOf(low: string): AidKind {
  if (/\b(troops|soldiers|reinforcements|join|fight (with|alongside|beside)|send (their )?(army|armies|forces))\b/.test(low)) return "troops";
  if (/\b(weapons|arms|arm|ammunition|ammo|equipment|tanks|missiles|air defen[cs]e)\b/.test(low)) return "weapons";
  if (/\bintel/.test(low)) return "intel";
  return "any";
}

const GIVE: Record<AidGive, string> = {
  troops: "will join the war on our side", weapons: "will send weapons and equipment",
  intel: "will share intelligence", none: "will not help",
};

export function aidRequest(c: Ctx): R {
  const w = c.w as WorldState;
  const p = c.p.id;
  const war = w.wars.find((x) => sideOf(x, p) >= 0);
  const foes = war ? (sideOf(war, p) === 0 ? war.defenders : war.attackers) : [];
  const kind = kindOf(c.low);
  const named = c.ctx.treaties.map((x) => w.treaties.find((t) => t.id === x.id)).filter((t): t is Treaty => !!t?.active);
  const actions: EngineAction[] = [];
  const lines: string[] = [];

  // Egen försvarsallians i krig: begär en omröstning om gemensamt försvar.
  const own = named.find((t) => t.members.includes(p)) ?? (/\b(our|my) (alliance|allies|pact)\b/.test(c.low) ? playerAlliances(w, p)[0] : undefined);
  if (own && war && foes[0] && own.type === "defense") {
    const draft = { id: "draft", treatyId: own.id, proposer: p, kind: "war" as VoteKind, target: foes[0], title: "", rule: ruleFor("war"), votes: {}, reasons: {}, status: "open" as const, opened: w.date, closes: w.date };
    const views = own.members.filter((m) => m !== p && m !== foes[0]).map((m) => position(w, m, draft));
    const yes = views.filter((v) => v.choice === "yes").length;
    actions.push({ type: "alliance_vote", treatyId: own.id, proposer: p, kind: "war", target: foes[0] });
    lines.push(`We have called on ${own.short.length <= 3 ? "the " : ""}${own.short} to come to our defense against ${nm(c, foes[0])}: members vote within ten days (early soundings: ${yes} of ${views.length} in favor).`);
  }

  // Länder att fråga: namngivna länder, annars medlemmar i namngivna organisationer (de närmaste först).
  let helpers = c.t.map((x) => x.id).filter((id) => id !== p && !foes.includes(id));
  if (!helpers.length) {
    for (const t of named) if (!(own && t === own && actions.length)) helpers.push(...t.members.filter((m) => m !== p && !foes.includes(m)));
    helpers = [...new Set(helpers)].sort((a, b) => getRelation(w, b, p) - getRelation(w, a, p)).slice(0, 8);
  }
  if (!helpers.length && !actions.length) {
    // Ingen mottagare: föreslå de mest villiga.
    const cands = Object.keys(w.countries).filter((id) => id !== p && w.countries[id].alive && !foes.includes(id))
      .map((id) => ({ id, ...aidWillingness(w, id, p, kind) })).filter((x) => x.give !== "none").sort((a, b) => b.score - a.score).slice(0, 3);
    return base(c, "request_aid", { verdict: "clarify", feasibility: 0, interpretation: "Request military help, but from whom?",
      narrative: cands.length ? `Who should we ask? The most likely to help are ${list(cands.map((x) => `${nm(c, x.id)} (${GIVE[x.give].replace("will ", "")})`))}.` : "Who should we ask? No country is currently close enough to us to help – improve relations first.",
      choices: cands.map((x) => ({ label: `Ask ${nm(c, x.id)}`, command: `Ask ${nm(c, x.id)} for military help` })) });
  }
  const results = helpers.map((id) => ({ id, ...aidWillingness(w, id, p, kind) }));
  for (const r of results) actions.push({ type: "request_aid", from: p, to: r.id, kind });
  const helping = results.filter((r) => r.give !== "none");
  const groups = (["troops", "weapons", "intel", "none"] as AidGive[]).map((g) => [g, results.filter((r) => r.give === g)] as const).filter(([, xs]) => xs.length);
  for (const [g, xs] of groups) lines.push(`${list(xs.map((x) => nm(c, x.id)))} ${GIVE[g]}${g === "none" ? ` (${xs[0].reason})` : ""}.`);
  const org = (t: Treaty) => (t.short.length <= 3 ? `the ${t.short}` : t.short);
  const fromOrg = !c.t.length && named.length ? ` from ${named.map(org).join(" and ")}` : "";
  return base(c, "request_aid", {
    verdict: "executed", feasibility: Math.round((100 * (helping.length + (actions.length > results.length ? 1 : 0))) / Math.max(1, results.length + (actions.length > results.length ? 1 : 0))),
    targets: helpers,
    interpretation: `Request ${kind === "any" ? "military help" : kind === "troops" ? "troops" : kind === "weapons" ? "weapons" : "intelligence"}${fromOrg || (helpers.length ? ` from ${list(helpers.map((id) => nm(c, id)))}` : "")}.`,
    narrative: lines.join(" ") + (war ? "" : " We are not at war, so any help is limited to equipment and intelligence."),
    risks: helping.length ? [] : ["Asking again within two months will be received worse."],
    advisors: [{ role: "Foreign Minister", view: helping.length ? "Help depends on good relations – keep them warm." : "Nobody is ready to help. Improve relations or offer something in return first." }],
    actions,
  });
}

const SEE = /\b(see|show|view|share|reveal|access|know where|tell us where|locate)\b.{0,40}\b(troops|arm(y|ies)|forces|military positions|positions|deployments|units)\b|\b(troop|army|military) (positions|locations|deployments)\b/;

export function wantsIntel(c: Ctx): boolean {
  return SEE.test(c.low) && c.t.some((x) => x.id !== c.p.id);
}

export function intelRequest(c: Ctx): R {
  const w = c.w as WorldState;
  const p = c.p.id;
  const targets = c.t.filter((x) => x.id !== p).slice(0, 5);
  const res = targets.map((t) => ({ t, ...intelWillingness(w, t.id, p) }));
  const enemies = res.filter((r) => /enemy/.test(r.reason));
  if (enemies.length === res.length) {
    const e = enemies[0].t;
    return base(c, "request_intel", { verdict: "clarify", feasibility: 0, interpretation: `See ${e.name}'s troops.`,
      narrative: `${e.name} is our enemy and will not show us anything. Our intelligence service can try to find their armies.`,
      choices: [{ label: `Send spies to ${e.name}`, command: `Gather intelligence on ${e.name}` }] });
  }
  const ok = res.filter((r) => r.ok), no = res.filter((r) => !r.ok && !/enemy/.test(r.reason));
  return base(c, "request_intel", {
    verdict: "executed", feasibility: Math.round((100 * ok.length) / Math.max(1, res.length)),
    interpretation: `Ask ${list(targets.map((t) => t.name))} to share troop positions.`,
    narrative: [ok.length ? `${list(ok.map((r) => r.t.name))} agreed – their armies are now shown on our map for a year.` : "", no.length ? `${list(no.map((r) => r.t.name))} declined (${no[0].reason}).` : ""].filter(Boolean).join(" "),
    advisors: [{ role: "Defense Attaché", view: ok.length ? "Shared positions make joint planning far easier." : "Only our closest partners share this. Raise relations above 80, or sign a defense treaty." }],
    actions: res.filter((r) => !/enemy/.test(r.reason)).map((r) => ({ type: "request_intel", from: p, to: r.t.id })),
  });
}

