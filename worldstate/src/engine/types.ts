/** Spelmotorns datamodell. Ren data (JSON-serialiserbar) – sparas direkt i sparfiler. */
import type { GovernmentType, TreatyType } from "@/data/curated";

export type CountryId = string;
export type ISODate = string; // "YYYY-MM-DD"

export interface CountryState {
  id: CountryId;
  name: string;
  officialName: string;
  /** ISO 3166-1 alpha-2 för flagga, null för nya länder. */
  flag: string | null;
  capital: string;
  languages: string[];
  currency: { code: string; name: string } | null;
  region: string;
  subregion: string;
  government: GovernmentType;
  /** Fria numeriska egenskaper enligt stat-registret (se stats.ts). */
  stats: Record<string, number>;
  /** Geopolitisk orientering −1..1 mot västblocket (används av relationsdrift och intressemodell). */
  alignment: number;
  nuclear: boolean;
  mapColor: number;
  nextElection: ISODate | null;
  /** "curated" = uppdaterade 2024-värden, "baseline" = Natural Earth 2019 + uppskattningar. */
  dataQuality: "curated" | "baseline";
  /** Trovärdighet 0–100: sjunker när landet bryter avtal. */
  credibility: number;
  /** Ytterligare anteckningar (t.ex. "Formed by union of X and Y"). */
  notes: string[];
  alive: boolean;
}

export interface Territory {
  id: string;
  name: string;
  owner: CountryId | null;
  disputedBy: CountryId | null;
}

export interface Treaty {
  id: string;
  name: string;
  short: string;
  type: TreatyType;
  capTier: 0 | 1 | 2 | 3;
  members: CountryId[];
  hub?: CountryId;
  obligations: string[];
  founded: ISODate;
  active: boolean;
}

export interface War {
  id: string;
  name: string;
  attackers: CountryId[];
  defenders: CountryId[];
  started: ISODate;
  intensity: number;
}

export type NewsCategory =
  | "diplomacy" | "economy" | "politics" | "military" | "conflict" | "disaster"
  | "technology" | "treaty" | "player" | "election" | "society";

export interface NewsItem {
  id: string;
  date: ISODate;
  headline: string;
  body: string;
  countries: CountryId[];
  category: NewsCategory;
  /** 1 = mindre, 2 = viktig, 3 = större världshändelse */
  importance: 1 | 2 | 3;
  consequences: string[];
}

export type NegotiationKind = "alliance" | "trade" | "union" | "peace" | "join_treaty" | "custom";
export type NegotiationStatus = "open" | "countered" | "accepted" | "rejected" | "withdrawn";

export interface NegotiationEntry { date: ISODate; party: CountryId; text: string }

export interface Negotiation {
  id: string;
  kind: NegotiationKind;
  title: string;
  proposer: CountryId;
  parties: CountryId[];
  /** Svar per motpart: undefined = inte svarat än. */
  responses: Record<CountryId, "accept" | "reject" | "counter" | undefined>;
  terms: Record<string, string | number | boolean | string[]>;
  counterTerms?: { description: string; cost: { stat: string; delta: number }[] };
  history: NegotiationEntry[];
  status: NegotiationStatus;
  nextMeeting: ISODate | null;
  opened: ISODate;
}

/** Schemalagd händelse: en uppsättning motoråtgärder som körs på ett datum, om villkoret håller. */
export interface ScheduledEvent {
  id: string;
  due: ISODate;
  title: string;
  /** Villkor som utvärderas när händelsen förfaller (se events.ts). */
  condition?: { kind: "country_alive" | "not_at_war" | "negotiation_open"; ref: string; ref2?: string };
  actions: unknown[]; // valideras som EngineAction vid körning
  status: "pending" | "done" | "cancelled";
  source: "player" | "world" | "negotiation";
}

export interface DecisionRecord {
  id: string;
  date: ISODate;
  input: string;
  summary: string;
  verdict: string;
  feasibility: number;
}

export interface ChatMessage {
  id: string;
  date: ISODate;
  role: "player" | "advisor" | "system" | "foreign";
  text: string;
  /** Strukturerat innehåll för rendering (rådgivarperspektiv, risker, knappar). */
  meta?: {
    speaker?: string;
    feasibility?: number;
    verdict?: string;
    risks?: string[];
    advisors?: { role: string; view: string }[];
    effects?: string[];
    choices?: { label: string; command: string }[];
    newsId?: string;
  };
}

export interface WorldSettings {
  autoPauseImportance: 0 | 2 | 3; // 0 = av
  difficulty: "standard";
}

export interface WorldState {
  schemaVersion: number;
  scenarioId: string;
  seed: number;
  rngState: number;
  date: ISODate;
  startDate: ISODate;
  playerId: CountryId;
  countries: Record<CountryId, CountryState>;
  territories: Record<string, Territory>;
  /** Ordningen för relationsmatrisen. */
  relationIds: CountryId[];
  /** Platt riktad matris: relations[i * n + j] = i:s syn på j (0–100). Diagonal = 100. */
  relations: number[];
  /** Strukturellt "jämviktsvärde" per par som relationer driver mot (0–100). */
  relationBaseline: number[];
  treaties: Treaty[];
  wars: War[];
  /** Sanktioner som "AAA>BBB". */
  sanctions: string[];
  negotiations: Negotiation[];
  scheduled: ScheduledEvent[];
  news: NewsItem[];
  decisions: DecisionRecord[];
  chat: ChatMessage[];
  /** Komprimerade sammanfattningar av äldre historik (AI-kontext utan full historik). */
  summaries: string[];
  settings: WorldSettings;
  nextId: number;
}
