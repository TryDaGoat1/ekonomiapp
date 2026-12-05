/** Gemensamma hjälpfunktioner för den lokala rådgivaren. */
import type { CountryState, WorldState } from "@/engine/types";
import type { DecisionContext } from "../context";
import type { DecisionResponse } from "../types";
import { lastWithTargets } from "../memory";

export type R = DecisionResponse;
export interface Ctx { ctx: DecisionContext; w: Readonly<WorldState>; low: string; p: CountryState; t: CountryState[]; num: number | null }

export const base = (c: Ctx, intent: string, partial: Partial<R>): R => ({
  intent, interpretation: "", targets: c.t.map((x) => x.id), feasibility: 50, verdict: "executed",
  narrative: "", risks: [], advisors: [], actions: [], ...partial,
});
export const nm = (c: Ctx, id: string) => c.w.countries[id]?.name ?? id;
export const has = (c: Ctx, re: RegExp) => re.test(c.low);
export const pct = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v * 10) / 10}`;
export const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Saknat mål: fråga – och föreslå landet vi nyss pratade om. */
export function needTarget(c: Ctx, what: string): R | null {
  if (c.t.length) return null;
  const last = lastWithTargets(c.ctx.memory)?.targets.find((id) => c.w.countries[id]?.alive);
  return base(c, "clarify", { verdict: "clarify", feasibility: 0, interpretation: `You want to ${what}, but no country was identified.`,
    narrative: last ? `Which country do you mean – ${nm(c, last)}, which we were just discussing?` : `Which country do you mean? Name it explicitly, for example "${what} with Norway".`,
    choices: last ? [{ label: `Yes, ${nm(c, last)}`, command: `${c.ctx.input.replace(/[.!?]+$/, "")} ${nm(c, last)}` }] : undefined });
}

/** Kostsamt beslut: visa följderna och be om bekräftelse innan det genomförs (samma siffror som motorn drar). */
export function costly(c: Ctx, intent: string, terms: import("@/engine/costs").Terms, partial: Partial<R>): R {
  if (terms.blocked) return base(c, intent, { ...partial, verdict: "rejected", feasibility: 0, narrative: terms.blocked, actions: [] });
  const risks = terms.consequences.filter((x) => x.tone !== "info").map((x) => x.text);
  if (!c.ctx.confirmed) return base(c, intent, { ...partial, verdict: "confirm", risks, actions: [],
    narrative: `${terms.question} ${terms.warning ? terms.warning + " " : ""}${terms.consequences.filter((x) => x.tone === "info").map((x) => x.text).join(". ")}.`,
    choices: [{ label: "Confirm", command: `/confirm ${c.ctx.input}` }] });
  return base(c, intent, { ...partial, verdict: "executed", risks });
}
