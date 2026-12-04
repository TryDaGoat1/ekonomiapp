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

export interface DecisionResult { messages: ChatMessage[] }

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
    w.decisions.push({ id: newId(w, "d"), date: w.date, input: ctx.input, summary: r.interpretation, verdict: r.verdict, feasibility: r.feasibility });
  out.push(msg(w, "advisor", r.narrative, {
    speaker: "Chief Advisor", feasibility: r.verdict === "briefing" ? undefined : r.feasibility, verdict: r.verdict,
    risks: r.risks, advisors: r.advisors, effects: [...effects, ...errors.map((e) => `Rejected by engine: ${e}`)], choices: r.choices,
  }));
  for (const re of r.reactions ?? []) if (w.countries[re.country]) out.push(msg(w, "foreign", re.text, { speaker: w.countries[re.country].name }));
  return finish(w, out, r.interpretation);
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
