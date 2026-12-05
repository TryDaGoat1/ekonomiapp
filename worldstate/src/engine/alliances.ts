/**
 * Alliansliv: omröstningar inom allianser (kollektiva sanktioner, krig, inval, uteslutning …),
 * datorstyrda länder som bildar nya allianser och bjuder in spelaren, samt ultimatum mellan stater.
 * Allt verkställs som vanliga motoråtgärder.
 */
import { addNews, applyAll, type ApplyResult, type EngineAction } from "./actions";
import { addDays } from "./date";
import { openDilemma } from "./dilemmas";
import { evaluateProposal } from "./interest";
import { startNegotiation } from "./negotiations";
import { PROVINCE, provincesOwnedBy } from "./provinces";
import { getRelation, hasSanction, isAtWar, treatiesOf } from "./relations";
import { chance, hash01, nextRandom, pick } from "./rng";
import { BORDERS, newId } from "./scenario";
import { militaryStrength } from "./stats";
import { inTruce, sideOf } from "./war";
import type { AllianceVote, CountryId, Treaty, VoteChoice, VoteKind, WorldState } from "./types";

const nm = (w: WorldState, id: string) => w.countries[id]?.name ?? id;
const alive = (w: WorldState, id: string) => !!w.countries[id]?.alive;
const VOTE_DAYS = 10;

export const VOTE_KINDS: { id: VoteKind; label: string; verb: string; target: "outside" | "member" | "any" }[] = [
  { id: "sanction", label: "Collective sanctions", verb: "impose collective sanctions on", target: "outside" },
  { id: "war", label: "Joint military action", verb: "go to war against", target: "outside" },
  { id: "invite", label: "Invite new member", verb: "invite", target: "outside" },
  { id: "expel", label: "Expel member", verb: "expel", target: "member" },
  { id: "exercise", label: "Joint military exercise", verb: "hold joint exercises as a warning to", target: "outside" },
  { id: "aid", label: "Joint aid package", verb: "send a joint aid package to", target: "any" },
  { id: "condemn", label: "Joint condemnation", verb: "jointly condemn", target: "outside" },
  { id: "peace", label: "Call for ceasefire", verb: "demand a ceasefire from", target: "any" },
];
export const VOTE_INFO = Object.fromEntries(VOTE_KINDS.map((k) => [k.id, k])) as Record<VoteKind, (typeof VOTE_KINDS)[number]>;

export function ruleFor(kind: VoteKind): AllianceVote["rule"] {
  // Uteslutning kräver två tredjedelar: annars kunde en enda vän alltid rädda den som missköter sig.
  return kind === "war" || kind === "invite" ? "consensus" : kind === "sanction" || kind === "expel" ? "two_thirds" : "majority";
}
export const RULE_LABEL = { consensus: "Consensus (no votes against)", two_thirds: "Two-thirds majority", majority: "Simple majority" } as const;

/** Spelarens "egen" allians: den hen leder, annars den största försvarsalliansen hen tillhör. */
export function playerAlliances(w: WorldState, id = w.playerId): Treaty[] {
  return w.treaties.filter((t) => t.active && t.members.includes(id) && !(t.hub && t.hub !== id))
    .sort((a, b) => Number(b.leader === id) - Number(a.leader === id) || Number(b.type === "defense") - Number(a.type === "defense") || b.members.length - a.members.length);
}

// ---------- Omröstningar ----------

export function startVote(w: WorldState, a: { treatyId: string; proposer: CountryId; kind: VoteKind; target: CountryId }): ApplyResult {
  const t = w.treaties.find((x) => x.id === a.treatyId && x.active);
  if (!t) return { ok: false, error: "Unknown alliance" };
  if (!t.members.includes(a.proposer)) return { ok: false, error: `${nm(w, a.proposer)} is not a member of ${t.short}` };
  if (!alive(w, a.target) || a.target === a.proposer) return { ok: false, error: "Invalid target" };
  const info = VOTE_INFO[a.kind];
  const member = t.members.includes(a.target);
  if (info.target === "outside" && member) return { ok: false, error: `${nm(w, a.target)} is a member of ${t.short}` };
  if (info.target === "member" && !member) return { ok: false, error: `${nm(w, a.target)} is not a member of ${t.short}` };
  w.votes ??= [];
  if (w.votes.some((v) => v.status === "open" && v.treatyId === t.id && v.kind === a.kind && v.target === a.target)) return { ok: false, error: "That vote is already under way" };
  const v: AllianceVote = {
    id: newId(w, "vote"), treatyId: t.id, proposer: a.proposer, kind: a.kind, target: a.target,
    title: `${t.short}: ${info.label.toLowerCase()} – ${nm(w, a.target)}`, rule: ruleFor(a.kind),
    votes: { [a.proposer]: "yes" }, reasons: { [a.proposer]: "Proposer" }, status: "open", opened: w.date, closes: addDays(w.date, VOTE_DAYS),
  };
  // Datorstyrda medlemmar tar ställning direkt (spelaren ser läget och kan påverka med diplomati).
  for (const m of t.members) if (m !== a.proposer && m !== w.playerId && m !== a.target) {
    const p = position(w, m, v);
    v.votes[m] = p.choice; v.reasons[m] = p.reason;
  }
  w.votes.push(v);
  if (w.votes.length > 120) w.votes = w.votes.filter((x) => x.status === "open" || x.closes > addDays(w.date, -365));
  addNews(w, { headline: `${t.short} members to vote: ${info.verb} ${nm(w, a.target)}?`, body: `${nm(w, a.proposer)} has asked the ${t.name} to ${info.verb} ${nm(w, a.target)}. The vote closes in ${VOTE_DAYS} days (${RULE_LABEL[v.rule].toLowerCase()}).${t.members.includes(w.playerId) && a.proposer !== w.playerId ? (a.target === w.playerId ? " We are not allowed to vote on our own expulsion." : " We may vote in the Alliances tab.") : ""}`, countries: [a.proposer, a.target, ...(t.members.includes(w.playerId) && a.proposer !== w.playerId ? [w.playerId] : [])], category: "treaty", importance: a.kind === "war" ? 3 : 2 });
  return { ok: true, effect: `Vote opened in ${t.short}: ${info.label} – ${nm(w, a.target)} (closes ${v.closes})` };
}

export function castVote(w: WorldState, voteId: string, member: CountryId, choice: VoteChoice): ApplyResult {
  const v = w.votes?.find((x) => x.id === voteId);
  if (!v || v.status !== "open") return { ok: false, error: "That vote is closed" };
  const t = w.treaties.find((x) => x.id === v.treatyId);
  if (!t?.members.includes(member)) return { ok: false, error: "Not a member" };
  if (member === v.target) return { ok: false, error: `${nm(w, member)} cannot vote on a motion about itself` };
  v.votes[member] = choice;
  v.reasons[member] = member === w.playerId ? "Our vote" : v.reasons[member] ?? "";
  return { ok: true, effect: `${nm(w, member)} votes ${choice} on "${v.title}"` };
}

/** Medlemmens hållning: egna intressen, relationer och risker. */
export function position(w: WorldState, m: CountryId, v: AllianceVote): { choice: VoteChoice; reason: string } {
  const M = w.countries[m], T = w.countries[v.target];
  if (!M || !T) return { choice: "abstain", reason: "" };
  const rT = getRelation(w, m, v.target), rP = getRelation(w, m, v.proposer);
  const aggressor = w.wars.some((x) => x.attackers.includes(v.target));
  const hitsMember = w.wars.some((x) => sideOf(x, v.target) >= 0 && (sideOf(x, v.target) === 0 ? x.defenders : x.attackers).some((d) => w.treaties.find((t) => t.id === v.treatyId)?.members.includes(d)));
  let s = (rP - 55) / 5 + (hash01(v.id + m) - 0.5) * 6;
  let reason = "";
  switch (v.kind) {
    case "sanction":
      s += (45 - rT) / 2 + (aggressor ? 12 : 0) - (T.stats.gdp > 2000 ? 6 : 0) + (hasSanction(w, m, v.target) ? 10 : 0);
      reason = rT > 60 ? `Close ties with ${T.name}` : aggressor ? `${T.name} is an aggressor` : T.stats.gdp > 2000 ? "Fears economic retaliation" : `Relations with ${T.name}: ${Math.round(rT)}`;
      break;
    case "war": {
      const ms = militaryStrength(M.stats, false), mt = militaryStrength(T.stats, false);
      s += (25 - rT) / 1.5 + (hitsMember ? 30 : 0) + (aggressor ? 8 : 0) - (T.nuclear ? 35 : 0) - (M.stats.democracy > 60 && !hitsMember ? 18 : 0) - (mt > ms + 20 ? 8 : 0) - (isAtWar(w, m) && !hitsMember ? 10 : 0) - 10;
      reason = hitsMember ? `Treaty duty: ${T.name} attacked an ally` : T.nuclear ? `${T.name} is a nuclear power` : M.stats.democracy > 60 ? "No legal basis for a war of choice" : rT < 20 ? `Sees ${T.name} as a threat` : "Opposes military escalation";
      break;
    }
    case "invite":
      s += (getRelation(w, m, v.target) - 52) / 2 + 8 - Math.abs(M.alignment - T.alignment) * 10 - (isAtWar(w, v.target) ? 25 : 0);
      reason = isAtWar(w, v.target) ? `${T.name} is at war` : rT >= 60 ? `Welcomes ${T.name}` : `Doubts about ${T.name}`;
      break;
    case "expel":
      {
        const st = standing(w, w.treaties.find((x) => x.id === v.treatyId)!, v.target);
        // Beteendet väger tyngst: även vänner röstar för uteslutning av den som anfaller en medlem.
        s += (35 - rT) / 4 + (st.score - 35) / 2 + (T.credibility < 40 ? 5 : 0);
        reason = s > 4 ? st.reasons[0] ?? `Frustrated with ${T.name}` : rT > 55 ? `Defends ${T.name}` : "Not convinced";
      }
      break;
    case "exercise":
      s += 8 + (45 - rT) / 4;
      reason = "Supports deterrence";
      break;
    case "aid":
      s += (rT - 45) / 3 + 6 - (M.stats.budgetBalance < -5 ? 6 : 0);
      reason = M.stats.budgetBalance < -5 ? "Tight budget" : `Solidarity with ${T.name}`;
      break;
    case "condemn":
      s += (45 - rT) / 2 + 5 + (aggressor ? 10 : 0);
      reason = aggressor ? `${T.name} is an aggressor` : rT > 60 ? `Friendly with ${T.name}` : "Shares concerns";
      break;
    case "peace":
      s += 8 + (M.stats.democracy > 50 ? 4 : 0);
      reason = "Supports de-escalation";
      break;
  }
  return { choice: s > 4 ? "yes" : s < -4 ? "no" : "abstain", reason };
}

export function tally(w: WorldState, v: AllianceVote) {
  const t = w.treaties.find((x) => x.id === v.treatyId);
  const members = (t?.members ?? []).filter((m) => m !== v.target && alive(w, m));
  const yes = members.filter((m) => v.votes[m] === "yes").length;
  const no = members.filter((m) => v.votes[m] === "no").length;
  const abstain = members.filter((m) => v.votes[m] === "abstain").length;
  const pending = members.length - yes - no - abstain;
  const passes = v.rule === "consensus" ? no === 0 && yes >= Math.ceil(members.length / 2)
    : v.rule === "two_thirds" ? yes >= Math.ceil((members.length * 2) / 3) : yes > members.length / 2;
  return { members, yes, no, abstain, pending, passes };
}

/** Daglig: stäng förfallna omröstningar och verkställ beslut. */
export function processVotes(w: WorldState) {
  for (const v of w.votes ?? []) {
    if (v.status !== "open" || v.closes > w.date) continue;
    const t = w.treaties.find((x) => x.id === v.treatyId && x.active);
    if (!t || !alive(w, v.target)) { v.status = "failed"; v.outcome = "Vote cancelled"; continue; }
    for (const m of t.members) if (!v.votes[m] && m !== v.target) v.votes[m] = "abstain";
    const r = tally(w, v);
    v.status = r.passes ? "passed" : "failed";
    const counts = `${r.yes} yes, ${r.no} no, ${r.abstain} abstained`;
    if (!r.passes) {
      const blockers = r.members.filter((m) => v.votes[m] === "no").slice(0, 3).map((m) => nm(w, m));
      v.outcome = `Rejected (${counts})${blockers.length ? ` – blocked by ${blockers.join(", ")}` : ""}`;
      addNews(w, { headline: `${t.short} vote fails: ${VOTE_INFO[v.kind].label.toLowerCase()} against ${nm(w, v.target)}`, body: `${v.outcome}.`, countries: [v.proposer, v.target], category: "treaty", importance: 2 });
      continue;
    }
    v.outcome = `Adopted (${counts})`;
    execute(w, t, v, r.members.filter((m) => v.votes[m] === "yes"));
  }
}

function execute(w: WorldState, t: Treaty, v: AllianceVote, yes: CountryId[]) {
  const T = v.target;
  const acts: EngineAction[] = [];
  let body = "";
  let importance: 1 | 2 | 3 = 2;
  let headline = `${t.short} decides: ${VOTE_INFO[v.kind].label.toLowerCase()} – ${nm(w, T)}`;
  switch (v.kind) {
    case "sanction":
      for (const m of t.members) if (m !== T && !hasSanction(w, m, T)) acts.push({ type: "sanction", from: m, to: T, active: true });
      for (const m of t.members) acts.push({ type: "relation", from: T, to: m, delta: -5 });
      body = `All ${t.members.length} members of the ${t.short} will impose sanctions on ${nm(w, T)}.`;
      break;
    case "war": {
      importance = 3;
      const existing = w.wars.find((x) => sideOf(x, T) >= 0 && (sideOf(x, T) === 0 ? x.defenders : x.attackers).some((d) => t.members.includes(d)));
      if (existing) {
        const side = sideOf(existing, T) === 0 ? existing.defenders : existing.attackers;
        for (const m of yes) if (sideOf(existing, m) < 0) side.push(m);
        body = `${yes.map((m) => nm(w, m)).join(", ")} enter the ${existing.name} against ${nm(w, T)} under the ${t.short} banner.`;
      } else {
        const lead = yes.includes(v.proposer) ? v.proposer : yes[0];
        applyAll(w, [{ type: "war_declare", attacker: lead, defender: T }]);
        const war = w.wars.find((x) => x.attackers.includes(lead) && x.defenders.includes(T));
        if (war) { for (const m of yes) if (sideOf(war, m) < 0) war.attackers.push(m); war.name = `${t.short}–${nm(w, T)} War`; war.stance = { ...(war.stance ?? {}), [lead]: "offensive" }; }
        body = `The ${t.name} has declared war on ${nm(w, T)}. Forces from ${yes.slice(0, 5).map((m) => nm(w, m)).join(", ")}${yes.length > 5 ? " and others" : ""} are mobilizing.`;
      }
      for (const x of w.relationIds) if (!t.members.includes(x) && x !== T) acts.push({ type: "relation", from: x, to: v.proposer, delta: -2 });
      break;
    }
    case "invite":
      if (T === w.playerId) {
        inviteDilemma(w, t, v.proposer);
        body = `The ${t.short} has formally invited ${nm(w, T)} to become a member.`;
      } else {
        const avg = t.members.reduce((s, m) => s + getRelation(w, T, m), 0) / t.members.length;
        const ev = evaluateProposal(w, T, v.proposer, "alliance", { noise: false });
        if (avg >= 52 && ev.score > -10) { acts.push({ type: "treaty_join", treatyId: t.id, country: T }); body = `${nm(w, T)} accepted the invitation and joined the ${t.short}.`; importance = t.members.length >= 10 ? 3 : 2; headline = `${nm(w, T)} joins the ${t.short}`; }
        else { body = `${nm(w, T)} declined the invitation to join the ${t.short}.`; importance = 1; headline = `${nm(w, T)} declines ${t.short} membership`; }
      }
      break;
    case "expel":
      acts.push({ type: "treaty_leave", treatyId: t.id, country: T }, { type: "credibility", country: T, delta: -6 });
      for (const m of t.members) if (m !== T) acts.push({ type: "relation", from: T, to: m, delta: -10 });
      body = `${nm(w, T)} has been expelled from the ${t.name}.`;
      importance = 3;
      break;
    case "exercise":
      for (const m of yes) acts.push({ type: "stat", country: m, stat: "readiness", delta: 3 }, { type: "relation", from: T, to: m, delta: -3 });
      for (const a of yes) for (const b of yes) if (a !== b) acts.push({ type: "relation", from: a, to: b, delta: 1 });
      body = `${yes.length} ${t.short} members will hold large-scale military exercises near ${nm(w, T)}.`;
      break;
    case "aid":
      for (const m of yes) acts.push({ type: "relation", from: T, to: m, delta: 4, lasting: 0.6 }, { type: "spend", country: m, pct: 0.1, label: `Alliance aid to ${nm(w, T)}` });
      acts.push({ type: "stat", country: T, stat: "stability", delta: 2 }, { type: "stat", country: T, stat: "gdpGrowth", delta: 0.3 });
      body = `The ${t.short} approved a joint aid package for ${nm(w, T)}.`;
      break;
    case "condemn":
      for (const m of t.members) if (m !== T) acts.push({ type: "relation", from: T, to: m, delta: -3 });
      acts.push({ type: "credibility", country: T, delta: -3 });
      body = `The ${t.name} issued a joint statement condemning ${nm(w, T)}.`;
      break;
    case "peace": {
      const war = w.wars.find((x) => sideOf(x, T) >= 0);
      if (war) {
        war.intensity = Math.max(20, war.intensity * 0.8);
        const a = war.attackers[0], d = war.defenders[0];
        if (a !== w.playerId && d !== w.playerId && !w.negotiations.some((n) => n.kind === "peace" && n.status === "open" && [n.proposer, ...n.parties].includes(a)))
          startNegotiation(w, { kind: "peace", title: `${war.name} talks (${t.short} initiative)`, proposer: a, parties: [d] });
        body = `The ${t.short} demands an immediate ceasefire in the ${war.name} and offers to host talks.`;
      } else body = `The ${t.short} called on ${nm(w, T)} to show restraint.`;
      break;
    }
  }
  const res = applyAll(w, acts);
  addNews(w, { headline, body, countries: [v.proposer, T, ...yes.slice(0, 4)].filter((x, i, a) => a.indexOf(x) === i), category: v.kind === "war" ? "conflict" : "treaty", importance, breaking: importance === 3, consequences: res.effects.slice(0, 5) });
}

function inviteDilemma(w: WorldState, t: Treaty, by: CountryId) {
  const p = w.playerId;
  const defense = t.obligations.includes("mutual_defense");
  openDilemma(w, `invite_${t.id}`, `Invitation to join the ${t.name} (${t.short})`,
    `${nm(w, by)} and the other members (${t.members.slice(0, 6).map((m) => nm(w, m)).join(", ")}${t.members.length > 6 ? " …" : ""}) invite ${nm(w, p)} to become a member of the ${t.name}.${defense ? " Membership includes a mutual defense obligation." : ""}`, [
      { label: `Join the ${t.short}`, hint: defense ? "Collective protection – and a duty to defend the others" : "Closer cooperation with the members", actions: [
        { type: "treaty_join", treatyId: t.id, country: p },
        ...t.members.map((m) => ({ type: "relation", from: m, to: p, delta: 6, mutual: true, lasting: 0.8 })),
        { type: "news", headline: `${nm(w, p)} joins the ${t.short}`, body: `${nm(w, p)} accepted the invitation to join the ${t.name}.`, countries: [p, by], category: "treaty", importance: 3, breaking: true }] },
      { label: "Decline politely", hint: "Keeps our freedom of action", actions: [{ type: "relation", from: by, to: p, delta: -3 }] },
    ], 1, 30);
}

/** Avtal som inte utvidgas eller agerar som block (bilaterala, fasta grupper, ekonomiska klubbar). */
const CLOSED = new Set(["five_eyes", "aukus", "anzus", "usmca", "us_mnna", "cofa", "union_state", "opec", "brics", "eaeu", "mercosur", "ecowas", "sco", "alba"]);
const ENLARGING = new Set(["nato", "eu", "csto", "asean", "gcc", "aes"]);

/** Vilka beslutstyper ett avtal kan fatta (militära bara för försvarsallianser). */
export function kindsFor(t: Treaty): VoteKind[] {
  if (t.type === "defense") return ["sanction", "war", "invite", "expel", "exercise", "aid", "condemn", "peace"];
  if (t.type === "economic") return ["sanction", "invite", "expel", "aid"];
  if (t.type === "organization") return ["condemn", "aid", "peace", "sanction"];
  return ["sanction", "invite", "expel", "aid", "condemn", "peace"];
}

const majorityRegion = (w: WorldState, ids: CountryId[]) => {
  const n: Record<string, number> = {};
  for (const m of ids) { const r = w.countries[m]?.region; if (r) n[r] = (n[r] ?? 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0];
};

const recentlyVoted = (w: WorldState, t: Treaty, kind: VoteKind, target: string) =>
  (w.votes ?? []).some((v) => v.treatyId === t.id && v.target === target && (v.kind === kind || v.status === "open") && v.opened > addDays(w.date, -540));

/** Datorstyrda medlemmar föreslår omröstningar när läget kräver det. */
export function monthlyAllianceActivity(w: WorldState) {
  for (const t of w.treaties) {
    if (!t.active || t.hub || t.members.length < 3 || CLOSED.has(t.id) || !chance(w, 0.08)) continue;
    const ai = t.members.filter((m) => m !== w.playerId && alive(w, m));
    if (!ai.length) continue;
    const allowed = kindsFor(t);
    const proposer = t.leader && t.leader !== w.playerId && alive(w, t.leader) ? t.leader : ai.reduce((a, b) => (w.countries[b].stats.gdp > w.countries[a].stats.gdp ? b : a));
    // 1) En medlem angrips → sanktioner eller krig mot angriparen.
    const attacked = w.wars.find((x) => x.defenders.some((d) => t.members.includes(d)) && !x.attackers.some((a) => t.members.includes(a)));
    let kind: VoteKind | null = null, target: string | null = null;
    if (attacked) {
      target = attacked.attackers[0];
      const fewDefending = attacked.defenders.filter((d) => t.members.includes(d)).length < t.members.length / 2;
      kind = t.obligations.includes("mutual_defense") && fewDefending && chance(w, 0.5) ? "war" : "sanction";
      if (kind === "sanction" && t.members.every((m) => m === target || hasSanction(w, m, target!))) kind = "condemn";
      if (!allowed.includes(kind)) kind = allowed.includes("condemn") ? "condemn" : null;
    } else {
      const region = majorityRegion(w, t.members);
      const canEnlarge = (ENLARGING.has(t.id) || !!t.leader) && allowed.includes("invite");
      const cands = canEnlarge ? w.relationIds.filter((c) => !t.members.includes(c) && alive(w, c) && w.countries[c].region === region && !isAtWar(w, c)
        && !(t.leader && treatiesOf(w, c).some((x) => x.leader && x.obligations.includes("mutual_defense")))
        && t.members.reduce((s, m) => s + getRelation(w, m, c), 0) / t.members.length > 62) : [];
      const rivals = w.relationIds.filter((c) => !t.members.includes(c) && alive(w, c) && getRelation(w, proposer, c) < 20 && w.countries[c].stats.gdp > 50);
      const war = w.wars.find((x) => [...x.attackers, ...x.defenders].some((c) => w.countries[c]?.region === region) && sideOf(x, proposer) < 0);
      const opts: [VoteKind, string | undefined][] = [
        ["invite", cands.length ? pick(w, cands) : undefined],
        ["exercise", rivals.length ? pick(w, rivals) : undefined],
        ["condemn", rivals.length ? pick(w, rivals) : undefined],
        ["sanction", rivals.find((r) => getRelation(w, proposer, r) < 12 && !hasSanction(w, proposer, r))],
        ["peace", war && war.attackers[0] !== w.playerId ? war.attackers[0] : undefined],
      ];
      const valid = opts.filter(([k, x]) => x && allowed.includes(k) && !recentlyVoted(w, t, k, x));
      if (valid.length) [kind, target] = pick(w, valid) as [VoteKind, string];
    }
    if (kind && target && !recentlyVoted(w, t, kind, target) && !(kind === "invite" && target === w.playerId && w.dilemmas.some((d) => d.status === "open" && d.id.startsWith(`dl_invite_${t.id}`))))
      startVote(w, { treatyId: t.id, proposer, kind, target });
  }
}

// ---------- Uteslutning av spelaren ----------

export const STANDING_WARN = 40;
export const STANDING_EXPEL = 60;

/**
 * Hur missnöjda medlemmarna är med `id`: anfallskrig (värst mot en medlem), förslag som röstats ned,
 * medlemmar med dåliga relationer, låg trovärdighet och sanktioner mot medlemmar. 0 = inga problem.
 */
export function standing(w: WorldState, t: Treaty, id: CountryId): { score: number; level: "good" | "strained" | "at_risk"; reasons: string[] } {
  const others = t.members.filter((m) => m !== id && alive(w, m));
  const reasons: string[] = [];
  let score = 0;
  for (const war of w.wars) {
    if (war.attackers[0] !== id) continue;
    const vsMember = war.defenders.some((d) => t.members.includes(d));
    score += vsMember ? 60 : 25;
    reasons.push(vsMember ? `Attacked a fellow member (${nm(w, war.defenders[0])})` : `Started a war against ${nm(w, war.defenders[0])}`);
  }
  const failed = (w.votes ?? []).filter((v) => v.treatyId === t.id && v.proposer === id && v.status === "failed" && v.closes > addDays(w.date, -365)).length;
  if (failed >= 2) { score += (failed - 1) * 8; reasons.push(`${failed} of our motions were voted down this year`); }
  const hostile = others.filter((m) => getRelation(w, m, id) < 35).length;
  if (others.length && hostile) {
    score += Math.round((hostile / others.length) * 45);
    if (hostile / others.length >= 0.25) reasons.push(`${hostile} of ${others.length} members distrust us`);
  }
  const cred = w.countries[id]?.credibility ?? 50;
  if (cred < 40) { score += Math.round((40 - cred) / 2); reasons.push("Our credibility is low"); }
  const sanctioned = others.filter((m) => hasSanction(w, id, m)).length;
  if (sanctioned) { score += sanctioned * 10; reasons.push(`We sanction ${sanctioned} member${sanctioned === 1 ? "" : "s"}`); }
  return { score, level: score >= STANDING_EXPEL ? "at_risk" : score >= STANDING_WARN ? "strained" : "good", reasons };
}

/**
 * Månadsvis: missköter spelaren sig i en allians varnar medlemmarna först; fortsätter det tar den
 * minst vänliga medlemmen upp en omröstning om uteslutning (spelaren får inte rösta i den).
 */
export function monthlyExpulsionCheck(w: WorldState) {
  const p = w.playerId;
  for (const t of w.treaties) {
    if (!t.active || t.hub || !t.members.includes(p) || t.members.length < 3 || t.leader === p) continue;
    const st = standing(w, t, p);
    if (st.score < STANDING_WARN) continue;
    if ((w.votes ?? []).some((v) => v.treatyId === t.id && v.kind === "expel" && v.target === p && (v.status === "open" || v.closes > addDays(w.date, -180)))) continue;
    const warnKey = `warn:${t.id}`;
    const warned = w.aidAsked?.[warnKey];
    if (!warned || warned < addDays(w.date, -240)) {
      (w.aidAsked ??= {})[warnKey] = w.date;
      addNews(w, { headline: `${t.short} members lose patience with ${nm(w, p)}`, body: `Diplomats from several ${t.short} states warned ${nm(w, p)} in private that its membership is being questioned: ${st.reasons.slice(0, 2).join("; ").toLowerCase() || "its conduct worries the alliance"}.`, countries: [p], category: "treaty", importance: 2, consequences: ["Improve relations with the members, or face an expulsion vote"] });
      continue;
    }
    if (st.score < STANDING_EXPEL || warned > addDays(w.date, -30) || !chance(w, 0.5)) continue;
    const others = t.members.filter((m) => m !== p && alive(w, m));
    const proposer = others.reduce((a, b) => (getRelation(w, b, p) < getRelation(w, a, p) ? b : a));
    startVote(w, { treatyId: t.id, proposer, kind: "expel", target: p });
  }
}

// ---------- Nya allianser ----------

const ADJ: Record<string, string[]> = {
  "Northern Europe": ["Nordic-Baltic", "Northern European"], "Western Europe": ["Western European", "Atlantic"], "Southern Europe": ["Mediterranean", "Southern European"],
  "Eastern Europe": ["Eastern European", "Black Sea"], "Central Europe": ["Central European", "Visegrad"], "Southeast Europe": ["Balkan", "Adriatic"],
  "Western Asia": ["Middle Eastern", "Arab", "Gulf"], "Central Asia": ["Central Asian", "Steppe"], "Southern Asia": ["South Asian", "Indian Ocean"],
  "South-Eastern Asia": ["Southeast Asian", "Mekong", "Malacca"], "Eastern Asia": ["East Asian", "Pacific Rim"], "Northern Africa": ["North African", "Maghreb"],
  "Western Africa": ["West African", "Sahel"], "Middle Africa": ["Central African", "Congo Basin"], "Eastern Africa": ["East African", "Horn of Africa"],
  "Southern Africa": ["Southern African"], "South America": ["South American", "Andean", "Southern Cone"], "Central America": ["Central American"],
  Caribbean: ["Caribbean"], "North America": ["North American"], "Australia and New Zealand": ["South Pacific"], Melanesia: ["Pacific Islands"],
  Micronesia: ["Pacific Islands"], Polynesia: ["Pacific Islands"],
};
const DEFENSE_NAMES = ["Defence Alliance", "Security Pact", "Mutual Defence Treaty", "Collective Security Organization", "Security Compact", "Defence Union"];
const ECON_NAMES = ["Economic Community", "Free Trade Area", "Economic Partnership", "Customs and Trade Union"];

export function abbreviate(name: string): string {
  return name.split(/[\s-]+/).filter((x) => x && !/^(of|and|the|for|de|la)$/i.test(x)).map((x) => x[0].toUpperCase()).join("").slice(0, 6);
}

const REGION_ADJ: Record<string, string[]> = { Europe: ["European", "Pan-European"], Africa: ["African", "Pan-African"], Asia: ["Asian", "Asia-Pacific"], Americas: ["Inter-American", "Hemispheric"], Oceania: ["Pacific"] };
const GLOBAL_NAMES = ["Collective Security Treaty", "Strategic Defence Partnership", "Mutual Security Pact", "Defence Cooperation Treaty"];

export function allianceName(w: WorldState, founders: CountryId[], kind: "defense" | "economic", n = 0): { name: string; short: string } {
  const subs = new Set(founders.map((f) => w.countries[f]?.subregion));
  const regs = new Set(founders.map((f) => w.countries[f]?.region));
  const cap = w.countries[founders[0]]?.capital;
  const suffix = pick(w, kind === "defense" ? DEFENSE_NAMES : ECON_NAMES);
  const base = subs.size === 1 && ADJ[[...subs][0] ?? ""] ? (kind === "defense" && cap && chance(w, 0.2) ? `${cap} Pact` : `${pick(w, ADJ[[...subs][0]!])} ${suffix}`)
    : regs.size === 1 && REGION_ADJ[[...regs][0] ?? ""] ? `${pick(w, REGION_ADJ[[...regs][0]!])} ${suffix}`
    : cap && chance(w, 0.5) ? `${cap} Pact` : `${cap ?? "Grand"} ${pick(w, GLOBAL_NAMES)}`;
  const taken = (n: string) => w.treaties.some((t) => t.active && (t.name === n || t.short === abbreviate(n))) || !!w.countries[abbreviate(n)];
  if (taken(base) && founders.length && n < 6) return allianceName(w, founders, kind, n + 1);
  let short = abbreviate(base);
  for (let i = 2; taken(base) && w.treaties.some((t) => t.active && t.short === short); i++) short = abbreviate(base) + i;
  return { name: base, short };
}

/** Hotade stater med gemensam fiende bildar nya allianser; ibland bjuds spelaren in. */
export function monthlyAllianceFormation(w: WorldState) {
  if (!chance(w, 0.07)) return;
  const all = Object.values(w.countries).filter((c) => c.alive && c.id !== w.playerId);
  for (let tries = 0; tries < 12; tries++) {
    const a = pick(w, all);
    const rival = w.relationIds.filter((x) => x !== a.id && getRelation(w, a.id, x) < 22 && militaryStrength(w.countries[x].stats, false) > militaryStrength(a.stats, false) - 5)
      .sort((x, y) => w.countries[y].stats.gdp - w.countries[x].stats.gdp)[0];
    const protectedNow = treatiesOf(w, a.id).some((t) => t.obligations.includes("mutual_defense") && t.members.some((m) => m !== a.id && militaryStrength(w.countries[m].stats, false) > militaryStrength(a.stats, false) + 10));
    if (!rival || protectedNow) continue;
    if (treatiesOf(w, a.id).some((t) => t.leader)) continue;
    const pool = w.relationIds.filter((b) => b !== a.id && b !== rival && b !== w.playerId && alive(w, b)
      && getRelation(w, a.id, b) >= 58 && getRelation(w, b, a.id) >= 58 && getRelation(w, b, rival) < 45
      && Math.abs(w.countries[b].alignment - a.alignment) < 0.6 && !treatiesOf(w, b).some((t) => t.leader || (t.obligations.includes("mutual_defense") && t.members.includes(a.id))));
    const near = pool.filter((b) => w.countries[b].region === a.region);
    const partners = (near.length >= 2 ? near : pool).sort((x, y) => getRelation(w, a.id, y) - getRelation(w, a.id, x)).slice(0, 4);
    if (partners.length < 2) continue;
    const members = [a.id, ...partners];
    const { name, short } = allianceName(w, members, "defense");
    applyAll(w, [{ type: "treaty_create", name, short, treatyType: "defense", capTier: 1, members, obligations: ["mutual_defense", "military_coordination"], leader: a.id }]);
    const t = w.treaties[w.treaties.length - 1];
    const big = members.some((m) => w.countries[m].stats.gdp > 400);
    addNews(w, { headline: `New military alliance: ${members.map((m) => nm(w, m)).join(", ")} form the ${name} (${short})`, body: `Citing the threat posed by ${nm(w, rival)}, ${members.length} states signed a mutual defense treaty. ${nm(w, rival)} called the pact "a hostile provocation".`, countries: [...members, rival], category: "treaty", importance: big ? 3 : 2, breaking: !members.includes(w.playerId), consequences: ["New mutual defense bloc", `Tension with ${nm(w, rival)}`] });
    for (const m of members) applyAll(w, [{ type: "relation", from: rival, to: m, delta: -4 }]);
    // Spelaren bjuds in om hen delar hotbilden och har goda relationer.
    const p = w.playerId;
    const avg = members.reduce((s, m) => s + getRelation(w, m, p), 0) / members.length;
    if (alive(w, p) && avg >= 56 && getRelation(w, p, rival) < 45 && !isAtWar(w, p, a.id)) inviteDilemma(w, t, a.id);
    return;
  }
}

// ---------- Ultimatum ----------

/** En stark stat ställer krav på en svagare, fientlig granne. Spelaren får ett beslut. */
export function monthlyUltimatums(w: WorldState) {
  const p = w.countries[w.playerId];
  // Fientliga, starkare grannar kan rikta krav mot spelaren (vägen till krig mot spelaren).
  if (p?.alive && !isAtWar(w, p.id) && chance(w, 0.03)) {
    const hostile = w.relationIds.filter((x) => x !== p.id && alive(w, x) && w.countries[x].stats.democracy < 60 && !isAtWar(w, x)
      && ((BORDERS[x] ?? []).includes(p.id) || w.countries[x].subregion === p.subregion)
      && Math.min(getRelation(w, x, p.id), getRelation(w, p.id, x)) < 25 && !inTruce(w, x, p.id));
    if (hostile.length && ultimatum(w, w.countries[pick(w, hostile)], p)) return;
  }
  if (!chance(w, 0.12)) return;
  const all = Object.values(w.countries).filter((c) => c.alive && c.id !== w.playerId && c.stats.democracy < 60 && !isAtWar(w, c.id));
  for (let tries = 0; tries < 10; tries++) {
    const a = pick(w, all);
    const neighbors = (BORDERS[a.id] ?? []).filter((b) => alive(w, b) && b !== w.playerId && getRelation(w, a.id, b) < 25 && !inTruce(w, a.id, b) && !isAtWar(w, b));
    if (!neighbors.length) continue;
    if (ultimatum(w, a, w.countries[pick(w, neighbors)])) return;
  }
}

function ultimatum(w: WorldState, a: import("./types").CountryState, b: import("./types").CountryState): boolean {
  {
    const ratio = (militaryStrength(a.stats, a.nuclear) + 5) / (militaryStrength(b.stats, b.nuclear) + 5);
    if (ratio < 1.25) return false;
    // Krav: häva sanktioner, lämna allians eller avträda en gränsprovins.
    const t = treatiesOf(w, b.id).find((x) => x.obligations.includes("mutual_defense") && !x.members.includes(a.id) && getRelation(w, a.id, x.members[0]) < 35);
    const border = provincesOwnedBy(w, b.id).find((p) => PROVINCE[p].n.some((n) => w.provinceOwner[n] === a.id) && !PROVINCE[p].capital);
    const demand = hasSanction(w, b.id, a.id) ? { text: `lift all sanctions on ${a.name}`, actions: [{ type: "sanction", from: b.id, to: a.id, active: false }] as EngineAction[] }
      : t ? { text: `leave the ${t.short}`, actions: [{ type: "treaty_leave", treatyId: t.id, country: b.id }] as EngineAction[] }
      : border ? { text: `hand over ${PROVINCE[border].name}`, actions: [{ type: "province", province: border, to: a.id }] as EngineAction[] }
      : null;
    if (!demand) return false;
    const war: EngineAction = { type: "war_declare", attacker: a.id, defender: b.id };
    if (b.id === w.playerId) {
      openDilemma(w, `ultimatum_${a.id}`, `Ultimatum from ${a.name}`,
        `${a.name} demands that we ${demand.text} within 20 days, or face "all necessary measures". Their military is ${ratio.toFixed(1)}× stronger than ours.`, [
          { label: "Comply with the demand", hint: "Avoids war; humiliating at home", actions: [...demand.actions, { type: "relation", from: a.id, to: b.id, delta: 10 }, { type: "stat", country: b.id, stat: "approval", delta: -8 }, { type: "credibility", country: b.id, delta: -4 }] },
          { label: "Refuse and mobilize", hint: ratio > 2 ? "War is likely" : "They may back down", actions: [{ type: "stat", country: b.id, stat: "readiness", delta: 10 }, { type: "stat", country: b.id, stat: "approval", delta: 4 },
            { type: "schedule", days: 7, title: `${a.name} responds to our refusal`, actions: ratio > 1.6 || nextRandom(w) < 0.4 ? [war, { type: "news", headline: `${a.name} attacks ${b.name} after rejected ultimatum`, body: `${a.name} launched military operations after ${b.name} refused its demands.`, countries: [a.id, b.id], category: "conflict", importance: 3, breaking: true }] : [{ type: "news", headline: `${a.name} backs down after ${b.name} rejects ultimatum`, body: `${a.name} did not follow through on its threats.`, countries: [a.id, b.id], category: "diplomacy", importance: 2 }, { type: "credibility", country: a.id, delta: -5 }] }] },
          { label: "Appeal to our allies", hint: "Allies may deter them – or not", actions: [...treatiesOf(w, b.id).filter((x) => x.obligations.includes("mutual_defense")).flatMap((x) => x.members.filter((m) => m !== b.id).slice(0, 6).map((m) => ({ type: "relation" as const, from: m, to: a.id, delta: -5 }))), { type: "credibility", country: a.id, delta: -2 }] },
        ], 1, 20);
      addNews(w, { headline: `${a.name} issues ultimatum to ${b.name}`, body: `${a.name} demands that ${b.name} ${demand.text}.`, countries: [a.id, b.id], category: "conflict", importance: 3, breaking: true, consequences: ["Risk of war"] });
      return true;
    }
    const comply = ratio > 2.5 && b.stats.democracy < 50 && nextRandom(w) < 0.5;
    if (comply) applyAll(w, demand.actions);
    else if (ratio > 1.8 && nextRandom(w) < 0.5) applyAll(w, [war]);
    addNews(w, { headline: comply ? `${b.name} yields to ${a.name}'s ultimatum` : `${b.name} rejects ultimatum from ${a.name}`, body: `${a.name} had demanded that ${b.name} ${demand.text}. ${comply ? "The demand was met." : isAtWar(w, a.id, b.id) ? `${a.name} has now attacked.` : "Tensions remain high."}`, countries: [a.id, b.id], category: "conflict", importance: isAtWar(w, a.id, b.id) ? 3 : 2, breaking: isAtWar(w, a.id, b.id) });
    return true;
  }
}

// ---------- Förslag till spelaren ----------

/** Vänligt sinnade stater föreslår själva avtal med spelaren (försvarspakt eller frihandel). */
export function monthlyOffersToPlayer(w: WorldState) {
  const p = w.countries[w.playerId];
  if (!p?.alive || !chance(w, 0.05)) return;
  const shares = (x: string, ob: string) => w.treaties.some((t) => t.active && t.members.includes(x) && t.members.includes(p.id) && t.obligations.includes(ob));
  const friends = w.relationIds.filter((x) => x !== p.id && alive(w, x) && !isAtWar(w, x) && getRelation(w, x, p.id) >= 66 && getRelation(w, p.id, x) >= 60);
  if (!friends.length) return;
  const f = w.countries[pick(w, friends)];
  const threat = w.relationIds.find((x) => x !== f.id && getRelation(w, f.id, x) < 20 && getRelation(w, p.id, x) < 35 && militaryStrength(w.countries[x].stats, w.countries[x].nuclear) > militaryStrength(f.stats, f.nuclear));
  if (threat && !shares(f.id, "mutual_defense")) {
    const name = `${f.name}–${p.name} Mutual Defense Treaty`;
    openDilemma(w, `offer_def_${f.id}`, `${f.name} proposes a defense pact`,
      `Concerned about ${nm(w, threat)}, ${f.name} proposes a bilateral mutual defense treaty with ${p.name}. Accepting obliges us to defend ${f.name} if it is attacked.`, [
        { label: "Sign the treaty", hint: `Angers ${nm(w, threat)}`, actions: [
          { type: "treaty_create", name, short: abbreviate(name).slice(0, 6) || "MDT", treatyType: "defense", capTier: 1, members: [f.id, p.id], obligations: ["mutual_defense"], leader: f.id },
          { type: "relation", from: f.id, to: p.id, delta: 8, mutual: true, lasting: 0.8 }, { type: "relation", from: threat, to: p.id, delta: -6 },
          { type: "news", headline: `${p.name} and ${f.name} sign mutual defense treaty`, body: `The two governments pledged to defend each other against attack.`, countries: [p.id, f.id, threat], category: "treaty", importance: 2 }] },
        { label: "Decline", hint: "Keeps us out of their conflicts", actions: [{ type: "relation", from: f.id, to: p.id, delta: -2 }] },
      ], 1, 30);
  } else if (!shares(f.id, "free_trade") && !shares(f.id, "customs_union")) {
    openDilemma(w, `offer_fta_${f.id}`, `${f.name} proposes a free trade agreement`,
      `${f.name} offers to remove most tariffs on bilateral trade. Exporters welcome it; some domestic producers fear competition.`, [
        { label: "Sign the agreement", hint: "Small boost to long-term growth", actions: [
          { type: "treaty_create", name: `${f.name}–${p.name} Free Trade Agreement`, short: "FTA", treatyType: "economic", capTier: 1, members: [f.id, p.id], obligations: ["free_trade"], leader: f.id },
          { type: "stat", country: p.id, stat: "potentialGrowth", delta: 0.15 }, { type: "stat", country: p.id, stat: "tradeOpenness", delta: 3 },
          { type: "relation", from: f.id, to: p.id, delta: 5, mutual: true, lasting: 0.8 }] },
        { label: "Decline", hint: "Protects domestic producers", actions: [{ type: "relation", from: f.id, to: p.id, delta: -1 }] },
      ], 1, 30);
  }
}
