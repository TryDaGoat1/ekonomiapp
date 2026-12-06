/** Spelmotorns tidssteg. Allt tidsberoende sker här och bara när tiden går. */
import { monthlyForeignDebt, monthlyHistory } from "./history";
import { monthlyTrade } from "./trade";
import { monthlyUpkeep } from "./forces";
import { checkCampaign, monthlyProtests } from "./domestic";
import { playerWarAny, wavering } from "./coalition";
import { leaveWar } from "./war";
import { processArmies } from "./armies";
import { monthlyCovertOps } from "./ops";
import { addDays, dayOfMonth, daysBetween } from "./date";
import { monthlyEconomy, monthlyRelationDrift } from "./economy";
import { dailyWorldEvents, processScheduled } from "./events";
import { processNegotiations, type NegotiationOutcome } from "./negotiations";
import { processWars } from "./war";
import { monthlyMovements } from "./separatism";
import { processDilemmas } from "./dilemmas";
import { yearInReview } from "./review";
import { monthlyCrisisEffects, processCrises, type Crisis } from "./crises";
import { monthlyTreasury, type DebtCrisis } from "./treasury";
import { monthlyAllianceActivity, monthlyAllianceFormation, monthlyExpulsionCheck, monthlyOffersToPlayer, monthlyUltimatums, processVotes } from "./alliances";
import type { NewsItem, WorldState } from "./types";

/** Minsta antal dagar mellan två världsnyhetsrutor. */
export const HEADLINE_GAP = 35;

export interface TickReport {
  news: NewsItem[];
  negotiations: NegotiationOutcome[];
  scheduled: string[];
  /** Nya beslut som spelaren måste ta ställning till. */
  dilemmas: import("./types").Dilemma[];
  /** Stora världshändelser (visas som extra nyhetsruta). */
  breaking: NewsItem[];
  /** Stor världsnyhet som inte rör oss: visas som en ruta utan paus, högst en per HEADLINE_GAP dagar. */
  headline: NewsItem | null;
  /** Ny stor försörjningskris: spelaren måste välja (pausar alltid). */
  crisis: Crisis | null;
  /** Ny valrörelse eller protest för spelaren (pausar). */
  domestic: "campaign" | "protest" | null;
  /** Ny skuldkris för spelaren (pausar alltid). */
  debtCrisis: DebtCrisis | null;
  /** Sant om något bör pausa spelet enligt inställningarna. */
  shouldPause: boolean;
}

export function advanceDay(w: WorldState): TickReport {
  w.date = addDays(w.date, 1);
  const firstNews = w.news[0]?.id;
  const openBefore = new Set(w.dilemmas.filter((d) => d.status === "open").map((d) => d.id));
  const scheduled = processScheduled(w);
  const negotiations = processNegotiations(w);
  let debtCrisis: DebtCrisis | null = null;
  let domestic: TickReport["domestic"] = null;
  if (dayOfMonth(w.date) === 1) {
    monthlyEconomy(w);
    debtCrisis = monthlyTreasury(w) ?? null;
    if (monthlyProtests(w)) domestic = "protest";
    monthlyForeignDebt(w);
    monthlyTrade(w);
    monthlyUpkeep(w);
    monthlyHistory(w);
    const pw = playerWarAny(w);
    const quitter = pw ? wavering(w, pw) : null;
    if (pw && quitter) leaveWar(w, pw, quitter);
    monthlyCrisisEffects(w);
    monthlyRelationDrift(w);
    monthlyMovements(w);
    monthlyAllianceFormation(w);
    monthlyAllianceActivity(w);
    monthlyExpulsionCheck(w);
    monthlyUltimatums(w);
    monthlyOffersToPlayer(w);
    monthlyCovertOps(w);
  }
  processVotes(w);
  processArmies(w);
  processWars(w);
  dailyWorldEvents(w);
  const crisis = processCrises(w);
  if (checkCampaign(w)) domestic = "campaign";
  yearInReview(w);
  processDilemmas(w);
  const dilemmas = w.dilemmas.filter((d) => d.status === "open" && !openBefore.has(d.id));
  const idx = firstNews ? w.news.findIndex((n) => n.id === firstNews) : w.news.length;
  const news = w.news.slice(0, idx < 0 ? w.news.length : idx);
  const threshold = w.settings.autoPauseImportance;
  const breaking = news.filter((n) => n.breaking);
  // Bara det som verkligen rör spelaren pausar: krig mot oss, vår huvudstad, kapitulation (stora nyheter med oss).
  // Strider, beslut och förhandlingar pausar inte – spelaren pausar själv.
  const ours = (n: { countries: string[] }) => n.countries.includes(w.playerId);
  const alerts = threshold > 0 ? breaking.filter(ours) : [];
  const shouldPause = !!crisis || !!debtCrisis || !!domestic || alerts.length > 0 || (threshold === 2 && news.some((n) => n.importance >= 3 && ours(n) && n.category !== "conflict"));
  let headline: NewsItem | null = null;
  const world = breaking.filter((n) => !ours(n));
  if (world.length && (!w.lastHeadline || daysBetween(w.lastHeadline, w.date) >= HEADLINE_GAP)) {
    headline = world.find((n) => n.category === "conflict" || n.category === "treaty") ?? world[0];
    w.lastHeadline = w.date;
  }
  return { news, negotiations, scheduled, dilemmas, breaking: alerts, headline, crisis, debtCrisis, domestic, shouldPause };
}
