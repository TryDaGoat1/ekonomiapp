/**
 * Beslutsflödet: tolka → identifiera → hämta kontext → AI-förslag → validera → applicera → presentera.
 * Spelet fungerar även när en extern AI är otillgänglig: då används den lokala simuleringen.
 */
import { applyAll } from "@/engine/actions";
import { acceptCounter, rejectCounter, startNegotiation } from "@/engine/negotiations";
import { newId } from "@/engine/scenario";
import { resolveDilemma } from "@/engine/dilemmas";
import type { ChatMessage, WorldState } from "@/engine/types";
import { buildContext } from "./context";
import { mockProvider } from "./mock/provider";
import { DecisionResponseSchema, type AIProvider } from "./types";

export interface DecisionResult { messages: ChatMessage[]; open?: "alliances" | "treasury" | "budget" | "peace" | "trade" | "recruit"; good?: string }

let provider: AIProvider = mockProvider;
export const setProvider = (p: AIProvider) => { provider = p; };
export const getProvider = () => provider;

const msg = (w: WorldState, role: ChatMessage["role"], text: string, meta?: ChatMessage["meta"]): ChatMessage =>
  ({ id: newId(w, "m"), date: w.date, role, text, meta });

export async function runDecision(w: WorldState, input: string): Promise<DecisionResult> {
  const text = input.trim();
  const out: ChatMessage[] = [msg(w, "player", text.replace(/^\/confirm\s+/, ""))];
  const cmd = text.match(/^\/(accept-counter|reject-counter)\s+(\S+)/);
  if (cmd) {
    const n = w.negotiations.find((x) => x.id === cmd[2]);
    if (!n || n.status !== "countered") out.push(msg(w, "system", "That proposal is no longer on the table."));
    else {
      const r = cmd[1] === "accept-counter" ? acceptCounter(w, n) : rejectCounter(w, n);
      out.push(msg(w, "advisor", r.message, { speaker: "Foreign Ministry" }));
    }
    return finish(w, out);
  }

  const choose = text.match(/^\/choose\s+(\S+)\s+(\d+)/);
  if (choose) {
    const d = w.dilemmas.find((x) => x.id === choose[1]);
    out[0].text = d?.options[Number(choose[2])]?.label ?? "Decision";
    const r = resolveDilemma(w, choose[1], Number(choose[2]));
    out.push(msg(w, r.ok ? "advisor" : "system", r.message, { speaker: "Cabinet Office" }));
    return finish(w, out);
  }

  const vote = text.match(/^\/vote\s+(\S+)\s+(yes|no|abstain)/);
  if (vote) {
    const v = w.votes?.find((x) => x.id === vote[1]);
    out[0].text = `Vote ${vote[2]}${v ? ` – ${v.title}` : ""}`;
    const r = applyAll(w, [{ type: "vote_cast", voteId: vote[1], member: w.playerId, choice: vote[2] }]);
    out.push(msg(w, r.errors.length ? "system" : "advisor", r.errors[0] ?? `Our vote is recorded: ${vote[2]}. The result is announced when the vote closes${v ? ` on ${v.closes}` : ""}.`, { speaker: "Alliance Envoy" }));
    return { ...finish(w, out), open: "alliances" };
  }
  const propose = text.match(/^\/vote-propose\s+(\S+)\s+(\w+)\s+(\S+)/);
  if (propose) {
    const t = w.treaties.find((x) => x.id === propose[1]);
    out[0].text = `Propose ${t?.short ?? "alliance"} vote: ${propose[2]} – ${w.countries[propose[3]]?.name ?? propose[3]}`;
    const r = applyAll(w, [{ type: "alliance_vote", treatyId: propose[1], proposer: w.playerId, kind: propose[2], target: propose[3] }]);
    out.push(msg(w, r.errors.length ? "system" : "advisor", r.errors.length ? `The motion could not be tabled: ${r.errors[0]}` : `${r.effects[0]}. Members will vote over the next ten days.`, { speaker: "Alliance Envoy" }));
    return { ...finish(w, out), open: "alliances" };
  }
  // Direkta åtgärder från gränssnittet (krigssidan, arméfönstret). Bara spelarens egna, vitlistade åtgärder.
  const act = text.match(/^\/act\s+(\{.*\})\s*$/s);
  if (act) {
    let spec: { label?: unknown; action?: Record<string, unknown>; actions?: Record<string, unknown>[] } = {};
    try { spec = JSON.parse(act[1]); } catch { /* ogiltig */ }
    const list = (Array.isArray(spec.actions) ? spec.actions : [spec.action ?? {}]).slice(0, 30);
    const p = w.playerId;
    const ownArmy = (id: unknown) => w.armies.some((x) => x.id === id && x.owner === p);
    const ok = (a: Record<string, unknown>) =>
      (["spy_op", "air_strike", "peace_offer", "request_aid", "request_intel"].includes(String(a.type)) && a.from === p) ||
      ((a.type === "army_recruit" || a.type === "mobilize") && a.country === p) ||
      (["army_move", "army_order", "army_split", "army_disband"].includes(String(a.type)) && ownArmy(a.army)) ||
      (a.type === "army_merge" && ownArmy(a.army) && ownArmy(a.into)) ||
      (a.type === "war_stance" && a.country === p) || (a.type === "alliance_vote" && a.proposer === p);
    out[0].text = typeof spec.label === "string" ? spec.label.slice(0, 120) : "Order";
    if (!list.every(ok)) { out.push(msg(w, "system", "That order is not available.")); return finish(w, out); }
    const r = applyAll(w, list);
    const t0 = String(list[0]?.type);
    out.push(msg(w, r.errors.length && !r.effects.length ? "system" : "advisor", r.effects.length ? r.effects.join(". ") + "." : `Not possible: ${r.errors[0]}`, { speaker: t0 === "spy_op" ? "Intelligence Service" : ["peace_offer", "request_aid", "request_intel"].includes(t0) ? "Foreign Ministry" : "General Staff", effects: r.effects }));
    return finish(w, out);
  }
  const create = text.match(/^\/alliance-create\s+(\{.*\})\s*$/s);
  if (create) {
    let spec: { name?: unknown; short?: unknown; type?: unknown; members?: unknown } = {};
    try { spec = JSON.parse(create[1]); } catch { /* ogiltig */ }
    const name = typeof spec.name === "string" ? spec.name.trim().slice(0, 70) : "";
    const short = typeof spec.short === "string" ? spec.short.trim().toUpperCase().slice(0, 8) : "";
    const type = spec.type === "economic" || spec.type === "political" ? spec.type : "defense";
    const parties = (Array.isArray(spec.members) ? spec.members : []).filter((m): m is string => typeof m === "string" && !!w.countries[m]?.alive && m !== w.playerId).slice(0, 30);
    out[0].text = `Found the ${name || "new alliance"}${short ? ` (${short})` : ""}`;
    if (name.length < 3 || !short || !parties.length) {
      out.push(msg(w, "system", "An alliance needs a name, an abbreviation and at least one invited founding member."));
      return { ...finish(w, out), open: "alliances" };
    }
    const n = startNegotiation(w, { kind: "alliance", title: `${name} (${short})`, proposer: w.playerId, parties, terms: { name, short, treatyType: type } });
    out.push(msg(w, "advisor", `Invitations to found the ${name} (${short}) have been sent to ${parties.map((p) => w.countries[p].name).join(", ")}. First meeting ${n.nextMeeting}. Founders who accept will sign; the alliance is formed if at least one does.`, { speaker: "Foreign Ministry" }));
    return { ...finish(w, out), open: "alliances" };
  }

  const confirmed = text.startsWith("/confirm ");
  const ctx = buildContext(w, text.replace(/^\/confirm\s+/, ""), confirmed);
  let raw: unknown;
  try {
    raw = await provider.decide(ctx, { world: w });
  } catch {
    raw = await mockProvider.decide(ctx, { world: w });
  }
  const parsed = DecisionResponseSchema.safeParse(raw);
  if (!parsed.success) {
    out.push(msg(w, "system", "The advisor returned an invalid response. No changes were made."));
    return finish(w, out);
  }
  const r = parsed.data;
  const { effects, errors } = applyAll(w, r.actions);
  if (r.negotiation) {
    const proposer = r.negotiation.proposer ?? w.playerId;
    const parties = r.negotiation.parties.filter((p) => w.countries[p]?.alive && p !== proposer);
    if (parties.length) {
      const n = startNegotiation(w, { kind: r.negotiation.kind, title: r.negotiation.title, proposer, parties, terms: r.negotiation.terms });
      effects.push(`Negotiation opened: ${n.title} (first meeting ${n.nextMeeting})`);
    }
  }
  if (r.verdict !== "clarify" && r.verdict !== "briefing" && r.verdict !== "confirm")
    w.decisions.push({ id: newId(w, "d"), date: w.date, input: ctx.input, summary: r.interpretation, verdict: r.verdict, feasibility: r.feasibility, intent: r.intent, targets: r.targets });
  out.push(msg(w, "advisor", r.narrative, {
    speaker: "Chief Advisor", feasibility: r.verdict === "briefing" ? undefined : r.feasibility, verdict: r.verdict,
    risks: r.risks, advisors: r.advisors, effects: [...effects, ...errors.map((e) => `Rejected by engine: ${e}`)], choices: r.choices,
  }));
  for (const re of r.reactions ?? []) if (w.countries[re.country]) out.push(msg(w, "foreign", re.text, { speaker: w.countries[re.country].name }));
  return { ...finish(w, out, r.interpretation), open: r.open, good: r.good };
}

function finish(w: WorldState, out: ChatMessage[], interpretation?: string): DecisionResult {
  if (interpretation) out.splice(1, 0, msg(w, "system", interpretation));
  w.chat.push(...out);
  if (w.chat.length > 300) w.chat = w.chat.slice(-300);
  compressHistory(w);
  return { messages: out };
}

/** Komprimerar äldre beslut till korta sammanfattningar för AI-kontext. */
function compressHistory(w: WorldState) {
  if (w.decisions.length <= 60) return;
  const old = w.decisions.splice(0, 30);
  w.summaries.push(`${old[0].date}–${old[old.length - 1].date}: ${old.map((d) => d.summary).join(" | ").slice(0, 800)}`);
  if (w.summaries.length > 20) w.summaries.shift();
}
