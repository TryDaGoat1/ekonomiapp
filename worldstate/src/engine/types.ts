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
  /** Grundare/ledare (skapade allianser). */
  leader?: CountryId;
}

export type VoteKind = "sanction" | "war" | "invite" | "expel" | "exercise" | "aid" | "condemn" | "peace";
export type VoteChoice = "yes" | "no" | "abstain";

/** Omröstning inom en allians: kollektiva sanktioner, krig, inval, uteslutning … */
export interface AllianceVote {
  id: string;
  treatyId: string;
  proposer: CountryId;
  kind: VoteKind;
  target: CountryId;
  title: string;
  /** consensus = inga nej-röster och minst hälften ja; two_thirds; majority. */
  rule: "consensus" | "two_thirds" | "majority";
  votes: Record<CountryId, VoteChoice>;
  status: "open" | "passed" | "failed";
  opened: ISODate;
  closes: ISODate;
  /** Kort motivering per medlem (visas i alliansvyn). */
  reasons: Record<CountryId, string>;
  outcome?: string;
}

export interface War {
  id: string;
  name: string;
  attackers: CountryId[];
  defenders: CountryId[];
  started: ISODate;
  intensity: number;
  /** Krigströtthet 0–100 för anfallar- resp. försvarssidan. */
  exhaustion?: [number, number];
  /** Hållning per land: offensiv ger snabbare framryckning men högre förluster. */
  stance?: Record<CountryId, "offensive" | "defensive" | "normal">;
  /** Antal erövrade provinser (statistik för nyheter och rådgivare). */
  captures?: number;
  /** Uppskattade stupade totalt (tusental, simulerat). */
  casualties?: number;
  /** Länder som stöder en sida med vapen och pengar utan att delta (land → 0 anfallare, 1 försvarare). */
  support?: Record<CountryId, 0 | 1>;
  /** Provinser vunna/förlorade sedan senaste lägesrapport [anfallare, försvarare]. */
  recent?: [number, number];
}

/** Armé på kartan. Står i en provins (vid en stad) och kan förflyttas längs provinsgrannar. */
export type Tactic = "balanced" | "assault" | "cautious" | "blitz" | "siege" | "hold" | "fortify" | "elastic";

export interface Army {
  id: string;
  owner: CountryId;
  name: string;
  /** Soldater, tusental. */
  size: number;
  /** Moral 0–100 (sjunker i strid och vid reträtt, återhämtar sig i vila). */
  morale: number;
  /** Erfarenhet 0–100 (ökar i strid). */
  experience: number;
  /** Provins där armén står. */
  location: string;
  /** Återstående väg (provins-id). Tom = står still. */
  path?: string[];
  /** Dagar på nuvarande förflyttningssteg. */
  progress?: number;
  /** Order: försvara (gräver ned sig), anfalla (går in i fiendeland), hålla (står still). */
  stance: "defend" | "attack" | "hold";
  /** Styrs av generalstaben (AI) i stället för spelaren. */
  auto: boolean;
  /** Dagar på samma plats (ger förskansning). */
  dug?: number;
  /** Mål som spelaren gav (för visning). */
  target?: string;
  created: ISODate;
  /** Strider vunna/förlorade. */
  record?: [number, number];
  /** Dolda värden (visas inte som siffror): utbildning 0–100, befälets skicklighet 0–100, trötthet 0–100, vapenhjälp 0–30. */
  training?: number;
  cmd?: number;
  fatigue?: number;
  aid?: number;
  /** Gemensam operation på begäran av spelaren (allierade arméer). */
  op?: { kind: "attack" | "defend"; pid: string; until: ISODate };
  /** Pågående slag: provinsen armén anfaller, antal stridsdagar och storlek när slaget började. */
  battle?: { pid: string; day: number; start?: number };
  /** Utrustningsgrad 0–100 % (se forces.ts). */
  equip?: number;
  /** Momentum 0–100: segrar ger fart, nederlag tar den (standard 50). */
  momentum?: number;
  /** Taktik i strid (se combat.ts). */
  tactic?: Tactic;
}

/** Självständighetsrörelse (se data/generated/separatists.json). */
export interface MovementState {
  status: "dormant" | "referendum" | "independent" | "suppressed";
  /** Stöd 0–100 för självständighet. */
  support: number;
  due?: ISODate;
  /** Land som skapades vid självständighet. */
  countryId?: CountryId;
  /** Utländskt stöd (land → styrka). */
  backers?: CountryId[];
}

/** Ett val som spelaren måste ta ställning till (händelse med alternativ). */
export interface Dilemma {
  id: string;
  date: ISODate;
  title: string;
  text: string;
  options: { label: string; hint: string; actions: unknown[] }[];
  status: "open" | "resolved" | "expired";
  expires: ISODate;
  /** Standardval om spelaren inte svarar i tid. */
  defaultOption: number;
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
  /** Stor världshändelse som visas som extra nyhetsruta (nytt land, storkrig, kapitulation …). */
  breaking?: boolean;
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
  /** Tolkad avsikt och mål (rådgivarens minne). */
  intent?: string;
  targets?: CountryId[];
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
  /** Provinsernas legala ägare (källan för kartan och territoriell kontroll). */
  provinceOwner: Record<string, CountryId | null>;
  /** Ockuperade provinser: provins → kontrollerande land. */
  occupied: Record<string, CountryId>;
  movements: Record<string, MovementState>;
  dilemmas: Dilemma[];
  /** Omröstningar i allianser. */
  votes?: AllianceVote[];
  /** Arméer på kartan. */
  armies: Army[];
  /** Hemvärnets/ockupationsstyrkans moral i provinser där slag pågår. */
  garrisons?: Record<string, number>;
  /** Senaste hjälpförfrågningar ("A>B" hjälp, "A?B" arméinsyn) → datum då man kan fråga igen utan avdrag. */
  aidAsked?: Record<string, ISODate>;
  /** Senaste militära beslut per "land:typ[:mål]" (för stigande kostnader, se costs.ts). */
  usage?: Record<string, ISODate[]>;
  /** Datum då en stor världsnyhet senast visades som ruta (för att glesa ut dem). */
  lastHeadline?: ISODate;
  /** Spelarens försörjningslinjer per resurs (se supply.ts). */
  supply?: Partial<Record<import("./supply").Resource, import("./supply").SupplyLine[]>>;
  /** Leveransavtal "resurs:land" från förhandlingar. */
  deals?: Record<string, import("./supply").SupplyDeal>;
  /** Importerad modern utrustning i lager, tusental soldaters uppsättningar (se forces.ts). */
  arsenal?: Record<CountryId, number>;
  /** Egen industris leveranser i år (enheter). */
  production?: Record<CountryId, { year: string; units: number }>;
  /** Import av utrustning i år, nyckel "säljare>köpare". */
  imports?: Record<string, { year: string; units: number }>;
  /** Andel av försvarsbudgeten som går till arméernas underhåll (kalibreras vid start). */
  upkeepShare?: Record<CountryId, number>;
  /** Handelsavtal där spelaren säljer (se trade.ts). */
  contracts?: import("./trade").Contract[];
  /** Pågående handelsförhandling och köpare som tackat nej nyligen. */
  trade?: { talk?: import("./trade").TradeTalk; cooldown?: Record<CountryId, ISODate> };
  /** Stora försörjningskriser (se crises.ts). */
  crises?: import("./crises").Crisis[];
  /** Statskassan (se treasury.ts): spelarens kostnadslogg, skuld vid start, årsbudget och skuldkris. */
  ledger?: import("./treasury").LedgerEntry[];
  debtBase?: Record<CountryId, number>;
  budget?: { passed?: ISODate; failed?: ISODate; last?: import("./treasury").BudgetPlan };
  debtCrisis?: import("./treasury").DebtCrisis;
  lowRoomMonths?: number;
  /** Fredskonferens som spelaren deltar i (se peace.ts). */
  conference?: import("./peace").Conference;
  /** Allierade som fått stöd av spelaren → datum då stödet slutar verka. */
  allyBoost?: Record<CountryId, ISODate>;
  /** Spelarens valrörelse och protester (se domestic.ts). */
  campaign?: import("./domestic").Campaign;
  rallyDate?: ISODate;
  protests?: import("./domestic").Protest[];
  /** Månatliga ögonblicksbilder av spelarens land. */
  history?: import("./history").Snapshot[];
  /** Datorstyrda länders senaste skuldkris → datum då en ny är möjlig. */
  foreignDebt?: Record<CountryId, ISODate>;
  /** Demilitariserade provinser → datum då zonen upphör. */
  dmz?: Record<string, ISODate>;
  /** Spelarens läge vid årets början (för årskrönikan). */
  yearStart?: import("./review").YearSnapshot;
  /** Underrättelser: "A>B" → datum då A:s kunskap om B:s arméer upphör. */
  intel?: Record<string, ISODate>;
  /** Självständighetsrörelser som uppstått under spelet (utöver de fördefinierade). */
  customMovements?: { id: string; name: string; parent: CountryId; flag: string | null; provinces: string[] }[];
  /** Vapenstillestånd: "A|B" → datum då nya krig mellan paret åter blir möjliga. */
  truces?: Record<string, ISODate>;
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
