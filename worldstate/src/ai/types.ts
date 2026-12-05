/**
 * Leverantörsoberoende AI-kontrakt. Alla leverantörer (mock, Anthropic, OpenAI, Gemini …)
 * returnerar ett DecisionResponse som valideras med Zod innan spelmotorn får se det.
 * AI:n ändrar aldrig världen direkt – den föreslår motoråtgärder som motorn validerar.
 */
import { z } from "zod";
import type { WorldState } from "@/engine/types";
import type { DecisionContext } from "./context";

export const VERDICTS = ["executed", "scheduled", "negotiating", "rejected", "clarify", "briefing", "confirm"] as const;

export const DecisionResponseSchema = z.object({
  intent: z.string().max(40),
  interpretation: z.string().max(400),
  targets: z.array(z.string()).max(20),
  feasibility: z.number().min(0).max(100),
  verdict: z.enum(VERDICTS),
  narrative: z.string().max(2000),
  risks: z.array(z.string().max(240)).max(8),
  advisors: z.array(z.object({ role: z.string().max(40), view: z.string().max(400) })).max(5),
  actions: z.array(z.unknown()).max(200),
  negotiation: z.object({
    kind: z.enum(["alliance", "trade", "union", "peace", "join_treaty", "custom"]),
    title: z.string().max(120),
    parties: z.array(z.string()).min(1).max(60),
    proposer: z.string().optional(),
    terms: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])).optional(),
  }).optional(),
  reactions: z.array(z.object({ country: z.string(), text: z.string().max(300) })).max(6).optional(),
  choices: z.array(z.object({ label: z.string().max(80), command: z.string().max(300) })).max(5).optional(),
  /** Gränssnittsvy som bör öppnas efter svaret (t.ex. alliansfliken). */
  open: z.enum(["alliances", "treasury", "budget", "peace", "trade", "recruit"]).optional(),
  /** Vara att visa när handelsfönstret öppnas. */
  good: z.string().optional(),
});
export type DecisionResponse = z.infer<typeof DecisionResponseSchema>;

/** Läsverktyg som en leverantör får använda (motsvarar "tool calls" för en riktig modell). */
export interface AITools {
  world: Readonly<WorldState>;
}

export interface AIProvider {
  id: string;
  label: string;
  /** "local" = gratis och offline; "remote" = kräver serverroute och API-nyckel. */
  kind: "local" | "remote";
  decide(ctx: DecisionContext, tools: AITools): Promise<unknown>;
}
