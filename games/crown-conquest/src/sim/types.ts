// Complete dynamic game state. Everything here is saved; the World is regenerated from the seed.

import type { EquipId, ProdItem, ResId } from "../data/goods";
import type { FlagDesign, Personality, SettlementKind } from "../data/kingdoms";
import type { GunType, Kit, Role, Shape } from "../data/units";

export type Difficulty = "easy" | "normal" | "hard";
export type RecruitMode = "voluntary" | "mandatory" | "emergency";
export type DevFocus = "balanced" | "agriculture" | "mining" | "housing" | "trade" | "industry" | "roads" | "storage";

export interface Policy {
  tax: number; // % of production taken as tax, 0..40
  tariff: number; // % on trade, 0..30
  wage: number; // military wage multiplier 0.5..2
  recruitMode: RecruitMode;
  serviceRate: number; // % of eligible adults expected to serve
  minAge: number;
  maxAge: number;
  malePct: number;
  femalePct: number;
  serviceYears: number;
  agriInvest: number; // gold per month
  miningInvest: number;
  infraInvest: number;
  publicSpending: number; // gold per month on alms, festivals, order
  rations: "reduced" | "normal" | "generous";
}

export interface PendingPolicy { key: keyof Policy; value: Policy[keyof Policy]; day: number }

export interface Ledger { income: Record<string, number>; expense: Record<string, number> }

export interface ProdOrder {
  id: number;
  item: ProdItem;
  qty: number;
  done: number;
  progress: number; // labour accumulated on the current item
  paid: boolean; // materials for the current item consumed
  paused: boolean;
  repeat: boolean;
  workers: number; // assigned last day
  waiting: string; // reason, empty if working
}

export interface IntelEntry {
  id: number;
  owner: string;
  x: number;
  y: number;
  est: number; // estimated men
  err: number; // +- fraction
  role: Role;
  seen: number; // minute last seen
  visible: boolean;
}

export interface Kingdom {
  id: string;
  name: string;
  ruler: string;
  color: string;
  flag: FlagDesign;
  personality: Personality;
  player: boolean;
  alive: boolean;
  capital: number;
  gold: number;
  debt: number;
  stock: Record<ResId, number>;
  equip: Record<EquipId, number>;
  manpower: number; // available, recruitable now
  recruits: number; // recruited, not yet in a formation
  mustering: { n: number; day: number }[];
  demob: { n: number; day: number }[];
  policy: Policy;
  pending: PendingPolicy[];
  stability: number;
  warExhaustion: number;
  production: ProdOrder[];
  workshops: number; // military workshops (50 craftsmen each)
  craftsmen: number; // civilian craftsmen last day
  tech: string[];
  research: string | null;
  researchQueue?: string[]; // next subjects, researched in order
  researchProgress: number;
  researchBudget: number; // gold per month
  relations: Record<string, number>;
  intel: Record<number, IntelEntry>;
  ledgerNow: Ledger;
  ledgerLast: Ledger;
  flowNow: Record<string, number>; // resources produced (+) and consumed (-) this month
  flowLast: Record<string, number>;
  history: { pop: number[]; gold: number[]; mil: number[]; land: number[]; happy: number[]; food: number[] };
  unpaid: number; // consecutive days soldiers went unpaid
  prisoners: Record<string, number>;
  ai: { nextThink: number; target: number | null; stance: "build" | "attack" | "defend"; rally: number | null; lastWarCheck: number };
  stats: { battlesWon: number; battlesLost: number; killed: number; lost: number; captured: number; peakLand: number };
}

export interface Settlement {
  id: number;
  name: string;
  kind: SettlementKind;
  x: number;
  y: number;
  owner: string; // legal owner
  controller: string; // military controller
  core: string; // original culture
  port: boolean;
  children: number;
  adults: number;
  elderly: number;
  dev: Record<"agriculture" | "mining" | "forestry" | "crafts" | "trade" | "housing" | "roads" | "storage", number>;
  focus: DevFocus;
  happiness: number;
  unrest: number;
  fort: number; // 0 none, 1 palisade, 2 walls, 3 castle
  wallHp: number;
  wallMax: number;
  garrison: number;
  garrisonFood: number; // days
  siegeBy: string | null;
  siegeDays: number;
  occupation: number; // 0..100 progress toward a controller change
  occupier: string | null;
  jobs: { farmers: number; labourers: number; craftsmen: number; merchants: number; unemployed: number };
  foodOut: number; // last daily food production (t)
  disease: number; // 0..1 active outbreak severity
  autonomy: "direct" | "occupied" | "autonomous";
  /** Occupation policy of the current controller (war levy, sack, burning). */
  levy?: boolean;
  sackedAt?: number; // minute of the last plundering
  burnedAt?: number; // minute the town was burned
  stormBy?: string | null; // a storm of the walls has been ordered by this realm
  stormUntil?: number;
  parleyAt?: number; // day a surrender was last demanded
  /** Damage per stretch of town wall (0..1+); 1 or more is an open hole. */
  wallDmg?: number[];
}

export type OrderType =
  | "hold" | "move" | "attack" | "defend" | "guard" | "patrol" | "retreat" | "pursue" | "charge" | "follow"
  | "regroup" | "escort" | "fortify" | "siege" | "garrison";

export interface Order {
  type: OrderType;
  x?: number;
  y?: number;
  facing?: number;
  target?: number; // formation or settlement id
  points?: [number, number][];
  patrolIdx?: number;
  offset?: [number, number];
}

export interface Formation {
  id: number;
  owner: string;
  name: string;
  role: Role;
  men: number;
  kit: Kit;
  guns: number;
  gunType: GunType | null;
  wagons: number;
  ammo: number; // ammunition units (sheaves, cases, packs or rounds of 10)
  ammoMax: number;
  quality: number; // 0.6..1.3
  training: number; // 0..100
  exp: number; // 0..100
  morale: number; // 0..100
  fatigue: number; // 0..100
  supply: number; // days of food carried
  health: number; // 0..100 readiness
  x: number;
  y: number;
  facing: number; // radians, 0 = east
  shape: Shape;
  order: Order;
  path: [number, number][] | null;
  fire: "atWill" | "hold" | "target";
  /** Area fire: arrows or shot rain on this circle or line until the order changes or ammunition runs out. */
  barrage?: Barrage | null;
  fireTarget: number | null;
  drilling: boolean;
  routing: boolean;
  dugIn: number; // 0..1 entrenchment
  /** AI raid: a detached group sent into enemy land, by road or cross-country. */
  raid?: { target: number; route: "road" | "wild"; until: number };
  spotted?: number; // minute a hostile watchtower last reported this formation
  commander: number | null;
  base: number | null; // settlement it is quartered in (not deployed)
  embarked: number | null; // fleet id
  kills: number;
  battles: number;
  lastCombat: number;
  startMen: number;
  battleId: number | null;
  unpaidDays: number;
}

export type Trait = "defensive" | "cavalry" | "strategist" | "logistics" | "siege" | "inspiring" | "reckless" | "cautious";

export interface Barrage { x: number; y: number; shape: "circle" | "line"; ang: number }

export interface Commander {
  id: number;
  owner: string;
  name: string;
  age: number;
  skill: number; // 1..10
  exp: number;
  traits: Trait[];
  status: "active" | "wounded" | "captured" | "dead" | "retired";
  formation: number | null;
  recoverDay: number;
}

export interface Structure {
  id: number;
  owner: string;
  type: StructureType;
  x: number;
  y: number;
  x2: number;
  y2: number;
  hp: number;
  maxHp: number;
  progress: number; // 0..1
  labour: number; // worker-days still required
  /** Damaged spots along a wall: [position 0..1 along it, damage]; damage 1 or more is a hole. */
  holes?: [number, number][];
}
export type StructureType = "palisade" | "stoneWall" | "gate" | "watchtower" | "tower" | "fort" | "castle" | "trench" | "depot" | "camp" | "barracks" | "trainingGround" | "bridge" | "port" | "shipyard";

export interface Ship { type: ShipType; hp: number }
export interface ShipOrder { id: number; owner: string; type: ShipType; shipyard: number; daysLeft: number }
export type ShipType = "cog" | "merchant" | "galley" | "carrack" | "caravel";
export interface Fleet {
  id: number;
  owner: string;
  name: string;
  ships: Ship[];
  crew: number;
  exp: number;
  morale: number;
  x: number;
  y: number;
  path: [number, number][] | null;
  order: "hold" | "move" | "patrol" | "blockade";
  target: number | null; // settlement for blockade
  cargo: number[]; // embarked formation ids
  battleCooldown: number;
}

export interface BattleSide { kingdom: string; units: { id: number; name: string; role: Role; start: number; end: number; kills: number; captured: number; routed: boolean }[] }
export interface Battle {
  id: number;
  name: string;
  start: number;
  end: number | null;
  last: number;
  x: number;
  y: number;
  sides: BattleSide[];
  snaps: { t: number; u: [number, number, number, number, number][] }[]; // id, x, y, men, routing
  winner: string | null;
  factors: string[];
  ammoUsed: Record<string, number>;
  commanders: Record<string, string>;
  playerSeen: boolean;
}

export interface War {
  id: number;
  attackers: string[];
  defenders: string[];
  start: number;
  score: Record<string, number>; // per primary participant
  name: string;
  /** Capitals at the start of the war; holding the enemy's original capital forces peace talks. */
  capitals?: Record<string, number>;
}

export type TreatyType = "alliance" | "defensive" | "nonAggression" | "access" | "trade" | "truce" | "vassal" | "tribute";
export interface Treaty {
  id: number;
  type: TreatyType;
  a: string;
  b: string;
  until: number; // minute, 0 = indefinite
  terms?: { res?: ResId; amount?: number; gold?: number }; // trade: a sends res to b for gold per month
}

export interface Shipment { to: string; res: ResId | EquipId; amount: number; arrive: number; from: string }

export interface GameEvent {
  id: number;
  kingdom: string;
  kind: string;
  title: string;
  text: string;
  options: { label: string; effect: string; tip: string }[];
  settlement?: number;
  expires: number;
  data?: Record<string, number | string>;
}

export type NotePriority = 1 | 2 | 3; // 3 = critical
export interface Note { id: number; t: number; pri: NotePriority; cat: NoteCat; text: string; x?: number; y?: number; read: boolean }
export type NoteCat = "war" | "military" | "economy" | "production" | "diplomacy" | "population" | "construction" | "event";

export interface Chronicle { t: number; text: string; kingdom?: string }

export interface GameState {
  version: number;
  seed: number;
  rng: number;
  minute: number;
  player: string;
  difficulty: Difficulty;
  kingdoms: Record<string, Kingdom>;
  order: string[]; // kingdom iteration order
  settlements: Settlement[];
  formations: Formation[];
  commanders: Commander[];
  structures: Structure[];
  fleets: Fleet[];
  shipOrders: ShipOrder[];
  battles: Battle[];
  wars: War[];
  treaties: Treaty[];
  shipments: Shipment[];
  events: GameEvent[];
  notes: Note[];
  chronicle: Chronicle[];
  market: Record<string, number>; // price multiplier per good
  nextId: number;
  weatherSeed: number;
  settings: { pauseOnBattle: boolean; autosaveDays: number; notify: Record<NoteCat, boolean> };
  tutorial: { step: number; done: boolean };
  campaignName: string;
}
