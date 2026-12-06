// New campaign setup from the historical scenario.

import { START_TECHS } from "../data/tech";
import { RESOURCES, EQUIPMENT, type EquipId, type ResId } from "../data/goods";
import { KINGDOMS, type FlagDesign } from "../data/kingdoms";
import { commanderName } from "../data/names";
import { Rng } from "../core/rng";
import type { World } from "../world/world";
import type { Commander, Difficulty, GameState, Kingdom, Policy, Settlement } from "./types";
import { MIN_PER_DAY } from "../core/calendar";
import { makeFormation } from "./military";

export interface CustomKingdom {
  name: string;
  ruler: string;
  color: string;
  flag: FlagDesign;
  settlement: number; // starting settlement id
}

export interface NewGameOptions {
  seed: number;
  player: string | null; // existing kingdom id
  custom: CustomKingdom | null;
  difficulty: Difficulty;
  campaignName: string;
}

export const CURRENT_VERSION = 1;

/**
 * What a realm knows in 1450: the basics everyone shares, plus a few historically
 * fitting head starts (French and Burgundian artillery trains, English longbows,
 * Hussite wagon forts, Ottoman guns, Swiss pikes, Italian and Hanseatic shipwrights).
 */
const HEAD_START: Record<string, string[]> = {
  england: ["yew", "lances"], france: ["corning", "bombards", "lances"], burgundy: ["corning", "bombards", "plate"],
  ottoman: ["corning", "bombards"], bohemia: ["wagonFort", "corning", "handgonnes"], swiss: ["pikes", "drill"],
  venice: ["carrack", "bookkeeping"], genoa: ["carrack", "crossbows"], florence: ["bookkeeping"], milan: ["plate", "crossbows"],
  castile: ["lances", "crossbows"], aragon: ["crossbows"], portugal: ["carrack"], hansa: ["bookkeeping", "carrack"],
  austria: ["plate"], hungary: ["lances", "wagonFort"], teutonic: ["crossbows", "lances"], poland: ["lances"],
  mamluk: ["lances"], horde: ["lances"], crimea: ["lances"], muscovy: ["torsion"],
};
export const startTechs = (id: string): string[] => [...START_TECHS, ...(HEAD_START[id] ?? [])];

export function defaultPolicy(): Policy {
  return {
    tax: 12, tariff: 8, wage: 1, recruitMode: "voluntary", serviceRate: 3, minAge: 17, maxAge: 40, malePct: 100, femalePct: 0,
    serviceYears: 4, agriInvest: 0, miningInvest: 0, infraInvest: 0, publicSpending: 0, rations: "normal",
  };
}

const zeroRes = (): Record<ResId, number> => Object.fromEntries(RESOURCES.map((r) => [r, 0])) as Record<ResId, number>;
const zeroEq = (): Record<EquipId, number> => Object.fromEntries(EQUIPMENT.map((e) => [e, 0])) as Record<EquipId, number>;

function newKingdom(id: string, name: string, ruler: string, color: string, flag: FlagDesign, personality: Kingdom["personality"], capital: number): Kingdom {
  return {
    id, name, ruler, color, flag, personality, player: false, alive: true, capital,
    gold: 0, debt: 0, stock: zeroRes(), equip: zeroEq(), manpower: 0, recruits: 0, mustering: [], demob: [],
    policy: defaultPolicy(), pending: [], stability: 65, warExhaustion: 0, production: [], workshops: 4, craftsmen: 0,
    tech: startTechs(id), research: null, researchQueue: [], researchProgress: 0, researchBudget: 300,
    relations: {}, intel: {}, ledgerNow: { income: {}, expense: {} }, ledgerLast: { income: {}, expense: {} },
    flowNow: {}, flowLast: {},
    history: { pop: [], gold: [], mil: [], land: [], happy: [], food: [] }, unpaid: 0, prisoners: {},
    ai: { nextThink: 0, target: null, stance: "build", rally: null, lastWarCheck: 0 },
    stats: { battlesWon: 0, battlesLost: 0, killed: 0, lost: 0, captured: 0, peakLand: 0 },
  };
}

export function createGame(world: World, opt: NewGameOptions): GameState {
  const rng = new Rng(opt.seed ^ 0x5eed);
  const st: GameState = {
    version: CURRENT_VERSION, seed: opt.seed, rng: opt.seed, minute: (59 + 14) * MIN_PER_DAY + 8 * 60, // 15 March 1450, 08:00
    player: opt.player ?? "custom", difficulty: opt.difficulty, kingdoms: {}, order: [], settlements: [], formations: [],
    commanders: [], structures: [], fleets: [], shipOrders: [], battles: [], wars: [], treaties: [], shipments: [], events: [], notes: [],
    chronicle: [], market: {}, nextId: 1, weatherSeed: opt.seed * 7 + 3,
    settings: { pauseOnBattle: true, autosaveDays: 30, notify: { war: true, military: true, economy: true, production: true, diplomacy: true, population: true, construction: true, event: true } },
    tutorial: { step: 0, done: false }, campaignName: opt.campaignName,
  };

  // Settlements and their populations
  for (const site of world.sites) {
    const def = KINGDOMS.find((k) => k.id === site.kingdom)!;
    const rs = world.regionStats[site.idx];
    const density = def.density;
    const rural = rs.fertile * 25 * 21 * density;
    const urban = (site.capital ? 1.6 : 1) * (site.kind === "city" ? 38000 : site.kind === "town" ? 12000 : 3500) * Math.max(0.5, density);
    const pop = Math.round(rural + urban);
    const adults = Math.round(pop * 0.55);
    const fertRatio = rs.cells ? rs.fertile / rs.cells : 0.5;
    const s: Settlement = {
      id: site.idx, name: site.name, kind: site.kind, x: site.x, y: site.y, owner: site.kingdom, controller: site.kingdom, core: site.kingdom,
      port: site.port, children: Math.round(pop * 0.34), adults, elderly: Math.round(pop * 0.11),
      dev: {
        agriculture: Math.round(adults * 0.74),
        mining: Math.round(adults * (0.015 + 0.06 * ((rs.hills + rs.mountains * 1.5) / Math.max(1, rs.cells)))),
        forestry: Math.round(adults * (0.01 + 0.06 * (rs.forest / Math.max(1, rs.cells)))),
        crafts: Math.round(adults * 0.05 + urban * 0.18),
        trade: Math.round(adults * 0.015 + urban * 0.12 * (site.port ? 1.5 : 1)),
        housing: Math.round(pop * 1.06),
        roads: 0.3 + (world.roadLines.length ? 0.2 : 0),
        storage: Math.round(pop * 0.35),
      },
      focus: "balanced", happiness: 58 + fertRatio * 6, unrest: 0,
      fort: site.kind === "castle" ? 3 : site.kind === "city" ? 2 : 1, wallHp: 0, wallMax: 0,
      garrison: Math.round(site.kind === "castle" ? 600 : site.kind === "city" ? 900 : 300), garrisonFood: 120,
      siegeBy: null, siegeDays: 0, occupation: 0, occupier: null,
      jobs: { farmers: 0, labourers: 0, craftsmen: 0, merchants: 0, unemployed: 0 }, foodOut: 0, disease: 0, autonomy: "direct",
    };
    s.wallMax = s.wallHp = [0, 400, 1500, 3000][s.fort];
    st.settlements.push(s);
  }

  // Kingdoms
  for (const def of KINGDOMS) {
    const sites = world.sites.filter((s) => s.kingdom === def.id);
    const k = newKingdom(def.id, def.name, def.ruler, def.color, def.flag, def.personality, sites[0].idx);
    st.kingdoms[def.id] = k;
    st.order.push(def.id);
  }

  if (opt.custom) {
    const c = opt.custom;
    const start = st.settlements[c.settlement];
    const prevOwner = start.owner;
    const k = newKingdom("custom", c.name, c.ruler, c.color, c.flag, "defensive", start.id);
    st.kingdoms.custom = k;
    st.order.unshift("custom");
    // take the chosen settlement and up to one neighbour of the same former owner
    const near = st.settlements.filter((s) => s.owner === prevOwner && s.id !== start.id).sort((a, b) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(b.x - start.x, b.y - start.y));
    const taken = [start, ...near.slice(0, 1).filter((s) => Math.hypot(s.x - start.x, s.y - start.y) < 300)];
    for (const s of taken) { s.owner = s.controller = s.core = "custom"; }
    const prev = st.kingdoms[prevOwner];
    const left = st.settlements.filter((s) => s.owner === prevOwner);
    if (left.length === 0) prev.alive = false;
    else if (taken.some((s) => s.id === prev.capital)) prev.capital = left.sort((a, b) => b.adults - a.adults)[0].id;
  }
  // pseudo-realm for popular uprisings; always hostile, never simulated as a state
  st.kingdoms.rebels = newKingdom("rebels", "Rebels", "Peasant captains", "#5a4a3a", { div: "plain", t1: "sable", t2: "sable", charge: "sword", tc: "argent" }, "aggressive", 0);
  st.player = opt.custom ? "custom" : opt.player!;
  st.kingdoms[st.player].player = true;

  const diffGold = opt.difficulty === "easy" ? 1.5 : opt.difficulty === "hard" ? 0.75 : 1;
  for (const id of st.order) {
    const k = st.kingdoms[id];
    if (!k.alive) continue;
    const def = KINGDOMS.find((d) => d.id === id);
    const mine = st.settlements.filter((s) => s.owner === id);
    const pop = mine.reduce((a, s) => a + s.adults + s.children + s.elderly, 0);
    const adults = mine.reduce((a, s) => a + s.adults, 0);
    const wealth = def?.wealth ?? 0.8;
    k.gold = Math.round((4000 + adults * 0.045) * wealth * (k.player ? diffGold : 1));
    k.stock.food = Math.round(pop * 0.22 * 0.55);
    k.stock.wood = Math.round(800 + adults * 0.002);
    k.stock.iron = Math.round(150 + adults * 0.0004 * wealth);
    k.stock.stone = Math.round(400 + adults * 0.001);
    k.stock.charcoal = Math.round(120 + adults * 0.0002);
    k.stock.leather = Math.round(100 + adults * 0.0003);
    k.stock.horses = Math.round(150 + adults * 0.0004);
    k.stock.cloth = Math.round(100 + adults * 0.0004);
    k.stock.saltpetre = 20; k.stock.sulphur = 10; k.stock.gunpowder = 30;
    k.workshops = Math.max(3, Math.round(adults / 120000));
    k.equip.spear = Math.round(adults * 0.0015); k.equip.bow = Math.round(adults * 0.0006); k.equip.arrows = k.equip.bow * 2;
    k.equip.sword = Math.round(adults * 0.0004); k.equip.shield = Math.round(adults * 0.0006); k.equip.lightArmour = Math.round(adults * 0.0005);
    k.equip.helmet = Math.round(adults * 0.0005); k.equip.saddle = Math.round(adults * 0.0001);
    k.equip.wagon = 6;
    k.manpower = Math.round(adults * 0.5 * 0.75 * 0.012);
    k.recruits = Math.min(400, Math.round(k.manpower * 0.1)); // a mustered company awaiting equipment
    k.manpower -= k.recruits;
    if (k.player && opt.difficulty === "easy") k.manpower = Math.round(k.manpower * 1.5);
    for (const other of st.order) if (other !== id) k.relations[other] = 0;

    // starting commanders
    const nCmd = 1 + Math.min(3, Math.floor(mine.length / 3));
    for (let i = 0; i < nCmd; i++) st.commanders.push(newCommander(st, id, rng));

    // starting army, sized by population: the guard stays in the capital, the other companies are
    // quartered in different towns, frontier strongholds first
    const cap = st.settlements[k.capital];
    const foreign = st.settlements.filter((s) => s.owner !== id);
    const frontier = (s: Settlement) => Math.min(1e9, ...foreign.map((o) => Math.hypot(o.x - s.x, o.y - s.y)));
    const posts = mine.filter((s) => s.id !== cap.id)
      .map((s) => ({ s, d: frontier(s) - (s.kind === "castle" ? 40 : s.kind === "city" ? 20 : 0) }))
      .sort((a, b) => a.d - b.d).map((x) => x.s);
    let post = 0;
    const scale = Math.max(0.25, Math.min(3.5, adults / 900000));
    const add = (name: string, men: number, kit: Partial<import("../data/units").Kit>, training: number) => {
      const f = makeFormation(st, id, name, Math.round(men * scale / 50) * 50 || 50, { weapon: "none", shield: false, armour: "none", helmet: false, mounted: false, lance: false, ...kit }, 0, null, 0);
      const at = name === "Household Guard" || !posts.length ? cap : posts[post++ % posts.length];
      f.training = training; f.exp = 10; f.morale = 70; f.base = at.id; f.x = at.x + rng.range(-1.5, 1.5); f.y = at.y + rng.range(-1.5, 1.5);
      f.ammo = f.ammoMax; f.supply = 30;
    };
    add("Household Guard", 400, { weapon: "sword", shield: true, armour: "heavy", helmet: true }, 70);
    add("Royal Spearmen", 900, { weapon: "spear", shield: true, armour: "light", helmet: true }, 50);
    add("Royal Archers", 600, { weapon: def?.personality === "aggressive" || id === "england" ? "bow" : "crossbow", armour: "light", helmet: true }, 50);
    add("Mounted Retinue", 250, { weapon: "sword", mounted: true, lance: true, armour: "heavy", helmet: true, shield: true }, 65);
    if (adults > 1200000) add("Second Spear Company", 800, { weapon: "spear", armour: "light", shield: true }, 40);
  }

  // Historical relations
  const rel = (a: string, b: string, v: number) => {
    if (st.kingdoms[a] && st.kingdoms[b]) { st.kingdoms[a].relations[b] = v; st.kingdoms[b].relations[a] = v; }
  };
  rel("england", "france", -70); rel("england", "scotland", -45); rel("france", "scotland", 50); rel("burgundy", "france", -20);
  rel("england", "burgundy", 20); rel("aragon", "naples", 70); rel("poland", "lithuania", 70); rel("poland", "teutonic", -60);
  rel("ottoman", "byzantium", -80); rel("ottoman", "hungary", -60); rel("ottoman", "albania", -70); rel("ottoman", "karaman", -40);
  rel("hungary", "serbia", 20); rel("venice", "milan", -40); rel("florence", "milan", 30); rel("castile", "granada", -60);
  rel("castile", "aragon", 10); rel("castile", "portugal", 10); rel("muscovy", "novgorod", -40); rel("lithuania", "muscovy", -20);
  rel("denmark", "sweden", -50); rel("hansa", "denmark", -20); rel("teutonic", "lithuania", -40); rel("crimea", "horde", -60);
  rel("venice", "ottoman", -20); rel("genoa", "venice", -40); rel("papal", "naples", 10); rel("savoy", "france", 20);
  if (!opt.custom) {
    const t = (type: "alliance" | "defensive" | "truce", a: string, b: string) => st.treaties.push({ id: st.nextId++, type, a, b, until: 0 });
    t("alliance", "france", "scotland"); t("alliance", "aragon", "naples"); t("alliance", "poland", "lithuania"); t("defensive", "england", "burgundy");
    t("defensive", "florence", "milan");
    // Ongoing conflicts of 1450
    st.wars.push({ id: st.nextId++, attackers: ["france"], defenders: ["england"], start: st.minute, score: { france: 10, england: -10 }, name: "The Hundred Years' War" });
    st.wars.push({ id: st.nextId++, attackers: ["castile"], defenders: ["granada"], start: st.minute, score: {}, name: "The Granada Frontier War" });
  }
  for (const id of st.order) st.kingdoms[id].ai.nextThink = st.minute + (st.nextId % 7) * 120;
  st.chronicle.push({ t: st.minute, text: `The chronicle of ${st.kingdoms[st.player].name} begins under ${st.kingdoms[st.player].ruler}.` });
  st.rng = rng.s;
  return st;
}

export function newCommander(st: GameState, owner: string, rng: Rng): Commander {
  const traits: Commander["traits"] = [];
  const all: Commander["traits"] = ["defensive", "cavalry", "strategist", "logistics", "siege", "inspiring", "reckless", "cautious"];
  traits.push(rng.pick(all));
  if (rng.chance(0.4)) { const t = rng.pick(all); if (!traits.includes(t)) traits.push(t); }
  return { id: st.nextId++, owner, name: commanderName(owner, () => rng.next()), age: rng.int(24, 55), skill: rng.int(2, 7), exp: rng.int(0, 30), traits, status: "active", formation: null, recoverDay: 0 };
}
