/** Spelmotorns tidssteg. Allt tidsberoende sker här och bara när tiden går. */
import { addDays, dayOfMonth } from "./date";
import { monthlyEconomy, monthlyRelationDrift } from "./economy";
import { dailyWorldEvents, processScheduled } from "./events";
import { processNegotiations, type NegotiationOutcome } from "./negotiations";
import type { NewsItem, WorldState } from "./types";

export interface TickReport {
  news: NewsItem[];
  negotiations: NegotiationOutcome[];
  scheduled: string[];
  /** Sant om något bör pausa spelet enligt inställningarna. */
  shouldPause: boolean;
}

export function advanceDay(w: WorldState): TickReport {
  w.date = addDays(w.date, 1);
  const firstNews = w.news[0]?.id;
  const scheduled = processScheduled(w);
  const negotiations = processNegotiations(w);
  if (dayOfMonth(w.date) === 1) {
    monthlyEconomy(w);
    monthlyRelationDrift(w);
  }
  dailyWorldEvents(w);
  const idx = firstNews ? w.news.findIndex((n) => n.id === firstNews) : w.news.length;
  const news = w.news.slice(0, idx < 0 ? w.news.length : idx);
  const threshold = w.settings.autoPauseImportance;
  const shouldPause =
    negotiations.some((n) => n.negotiation.proposer === w.playerId) ||
    (threshold > 0 && news.some((n) => n.importance >= threshold || (n.countries.includes(w.playerId) && n.importance >= 2)));
  return { news, negotiations, scheduled, shouldPause };
}
