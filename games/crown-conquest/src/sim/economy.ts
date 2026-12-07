// Population, labour, production of raw resources, taxation, expenses and policies.

import { repairTownWall } from "./walls";
import { dayOf, dayOfYear, harvestWeight, yearOf } from "../core/calendar";
import { clamp, fmt } from "../core/format";
import { hash2 } from "../core/rng";
import type { World } from "../world/world";
import { addLedger, monthlyUpkeep } from "./military";
import type { GameState, Kingdom, Policy, Settlement } from "./types";

export const FOOD_PER_PERSON_DAY = 0.22 / 365; // tonnes

export const popOf = (s: Settlement) => s.children + s.adults + s.elderly;

export function ownedSettlements(st: GameState, kid: string): Settlement[] {
  return st.settlements.filter((s) => s.controller === kid);
}

export function soldiersOf(st: GameState, kid: string): number {
  let n = 0;
  for (const f of st.formations) if (f.owner === kid) n += f.men;
  return n;
}

export function kingdomPop(st: GameState, kid: string): number {
  let n = 0;
  for (const s of st.settlements) if (s.controller === kid) n += popOf(s);
  return n;
}

export function avgHappiness(st: GameState, kid: string): number {
  let a = 0, w = 0;
  for (const s of st.settlements) if (s.controller === kid) { const p = popOf(s); a += s.happiness * p; w += p; }
  return w ? a / w : 50;
}

const RATIONS = { reduced: 0.8, normal: 1, generous: 1.15 };

export function foodNeedPerDay(st: GameState, k: Kingdom): number {
  return kingdomPop(st, k.id) * FOOD_PER_PERSON_DAY * RATIONS[k.policy.rations];
}

function harvestQuality(st: GameState, s: Settlement, year: number): number {
  const n = hash2(Math.floor(s.x / 300), year, st.weatherSeed) * 0.6 + hash2(s.id, year, st.weatherSeed + 1) * 0.4;
  return 0.68 + n * 0.55; // 0.68..1.23
}

export function harvestOutlook(st: GameState, s: Settlement): number {
  return harvestQuality(st, s, yearOf(st.minute));
}

// ---------- manpower ----------
export function eligibleAdults(st: GameState, k: Kingdom, p: Policy = k.policy): number {
  let adults = 0;
  for (const s of st.settlements) if (s.controller === k.id && s.owner === k.id) adults += s.adults;
  const span = clamp((p.maxAge - p.minAge) / 45, 0, 1) * (p.minAge < 16 ? 1.08 : 1);
  return adults * span * (0.5 * p.malePct + 0.5 * p.femalePct) / 100;
}

export function serviceRateEff(p: Policy): number {
  const r = p.recruitMode === "voluntary" ? Math.min(p.serviceRate, 4) * (0.6 + 0.4 * Math.min(2, p.wage)) : p.recruitMode === "mandatory" ? Math.min(p.serviceRate, 15) : Math.min(p.serviceRate, 30);
  return r / 100;
}

export function manpowerCap(st: GameState, k: Kingdom, p: Policy = k.policy): number {
  return eligibleAdults(st, k, p) * serviceRateEff(p);
}

export function serving(st: GameState, k: Kingdom): number {
  return soldiersOf(st, k.id) + k.recruits + k.mustering.reduce((a, m) => a + m.n, 0);
}

// ---------- happiness and policy effects ----------
export function policyUnhappiness(p: Policy): { total: number; parts: [string, number][] } {
  const parts: [string, number][] = [];
  parts.push(["Taxation", -(p.tax - 10) * 1.5]);
  const cons = p.recruitMode === "voluntary" ? 0 : p.recruitMode === "mandatory" ? 5 + p.serviceRate * 0.6 : 16 + p.serviceRate * 0.5;
  parts.push(["Conscription", -(cons + p.femalePct * 0.06 + (p.minAge < 16 ? 4 : 0) + (p.maxAge > 45 ? 3 : 0) + Math.max(0, p.serviceYears - 5) * 1.5)]);
  parts.push(["Tariffs", -Math.max(0, p.tariff - 12) * 0.4]);
  parts.push(["Rations", p.rations === "reduced" ? -8 : p.rations === "generous" ? 5 : 0]);
  parts.push(["Military wages", (p.wage - 1) * 2]);
  const total = parts.reduce((a, [, v]) => a + v, 0);
  return { total, parts };
}

export function happinessTarget(st: GameState, k: Kingdom, s: Settlement): { total: number; parts: [string, number][] } {
  const parts: [string, number][] = [["Base contentment", 62]];
  parts.push(...policyUnhappiness(k.policy).parts);
  const pop = popOf(s);
  const foodDays = k.stock.food / Math.max(1, foodNeedPerDay(st, k));
  parts.push(["Food supply", foodDays <= 0 ? -35 : foodDays < 30 ? -12 : foodDays > 200 ? 3 : 0]);
  const kpop = Math.max(1, kingdomPop(st, k.id));
  parts.push(["Public spending", Math.min(12, (k.policy.publicSpending / (kpop / 1000)) * 3)]);
  parts.push(["War exhaustion", -k.warExhaustion * 0.25]);
  if (s.controller !== s.owner) parts.push(["Foreign occupation", -25]);
  else if (s.core !== s.owner) parts.push([s.autonomy === "autonomous" ? "Autonomy (conquered)" : "Conquered people", s.autonomy === "autonomous" ? -2 : -10]);
  const work = s.jobs.farmers + s.jobs.labourers + s.jobs.craftsmen + s.jobs.merchants + s.jobs.unemployed;
  parts.push(["Unemployment", -(work ? s.jobs.unemployed / work : 0) * 60]);
  parts.push(["Housing", pop > s.dev.housing ? -Math.min(25, (pop / s.dev.housing - 1) * 80) : 2]);
  if (s.disease > 0) parts.push(["Disease", -s.disease * 30]);
  if (s.siegeBy) parts.push(["Under siege", -15]);
  parts.push(["Political stability", (k.stability - 50) * 0.2]);
  if (k.unpaid > 7) parts.push(["Unpaid soldiers", -6]);
  return { total: parts.reduce((a, [, v]) => a + v, 0), parts };
}

const POLICY_DELAY: Partial<Record<keyof Policy, number>> = {
  tax: 30, tariff: 30, wage: 7, recruitMode: 21, serviceRate: 21, minAge: 30, maxAge: 30, malePct: 30, femalePct: 30, serviceYears: 60, rations: 3,
};

export function policyDelay(key: keyof Policy, value: unknown): number {
  if (key === "recruitMode" && value === "emergency") return 3;
  return POLICY_DELAY[key] ?? 0;
}

/** Schedules a policy change. Unpopular changes cost stability immediately; it is not refunded when reverted. */
export function setPolicy(st: GameState, k: Kingdom, key: keyof Policy, value: Policy[keyof Policy]): number {
  const delay = policyDelay(key, value);
  k.pending = k.pending.filter((p) => p.key !== key);
  const cur = k.policy[key];
  if (cur === value) return 0;
  const before = policyUnhappiness(k.policy).total;
  const after = policyUnhappiness({ ...k.policy, [key]: value }).total;
  if (after < before) k.stability = clamp(k.stability - (before - after) * 0.35, 0, 100);
  if (key === "recruitMode" && cur === "emergency") k.stability = clamp(k.stability - 3, 0, 100); // demobilising angers the levies
  if (delay === 0) (k.policy as unknown as Record<string, unknown>)[key] = value;
  else k.pending.push({ key, value, day: dayOf(st.minute) + delay });
  return delay;
}

// ---------- daily ----------
export function dailyEconomy(st: GameState, world: World, k: Kingdom): void {
  const day = dayOf(st.minute);
  for (const p of k.pending.filter((q) => q.day <= day)) (k.policy as unknown as Record<string, unknown>)[p.key] = p.value;
  k.pending = k.pending.filter((q) => q.day > day);
  for (const m of k.mustering.filter((q) => q.day <= day)) k.recruits += m.n;
  k.mustering = k.mustering.filter((q) => q.day > day);
  const cap = st.settlements[k.capital];
  for (const m of k.demob.filter((q) => q.day <= day)) if (cap && cap.controller === k.id) cap.adults += m.n;
  k.demob = k.demob.filter((q) => q.day > day);

  const mine = ownedSettlements(st, k.id);
  const doy = dayOfYear(st.minute);
  const year = yearOf(st.minute);
  const p = k.policy;
  const agriTech = 1 + (k.tech.includes("heavyPlough") ? 0.08 : 0) + (k.tech.includes("rotation") ? 0.1 : 0) + (k.tech.includes("drainage") ? 0.08 : 0);
  const ironTech = k.tech.includes("blastFurnace") ? 1.25 : 1;
  const emergency = p.recruitMode === "emergency" ? 0.9 : 1;
  const effTax = (0.55 + k.stability / 200) * (k.tech.includes("bookkeeping") ? 1.05 : 1) * emergency;
  const flow = (key: string, v: number) => { k.flowNow[key] = (k.flowNow[key] ?? 0) + v; };
  let popTotal = 0, craftsTotal = 0;
  const needPerDay = foodNeedPerDay(st, k);

  for (const s of mine) {
    const rs = world.regionStats[s.id];
    const occ = s.controller !== s.owner ? 0.35 : 1;
    const working = s.adults * 0.94;
    const j = s.jobs;
    j.farmers = Math.min(s.dev.agriculture, working);
    let rest = working - j.farmers;
    j.labourers = Math.min(s.dev.mining + s.dev.forestry, rest); rest -= j.labourers;
    j.craftsmen = Math.min(s.dev.crafts, rest); rest -= j.craftsmen;
    j.merchants = Math.min(s.dev.trade, rest); rest -= j.merchants;
    j.unemployed = rest;
    craftsTotal += j.craftsmen;
    const happyEff = 0.7 + s.happiness / 200;
    const prodEff = occ * happyEff * (s.siegeBy ? 0.3 : 1) * (1 - s.disease * 0.5);
    const cells = Math.max(1, rs.cells);
    const fert = clamp(0.75 + 0.6 * (rs.fertile / cells), 0.6, 1.3);
    const steppe = rs.steppe / cells, mount = (rs.hills + rs.mountains) / cells, forest = rs.forest / cells;
    const hq = harvestQuality(st, s, year);
    const food = j.farmers * 0.62 * fert * agriTech * prodEff * (0.15 / 365 + 0.85 * harvestWeight(doy) * hq);
    s.foodOut = food;
    const lab = j.labourers * prodEff;
    const miningShare = s.dev.mining / Math.max(1, s.dev.mining + s.dev.forestry);
    const miners = lab * miningShare, woodcutters = lab - miners;
    const add = (r: keyof Kingdom["stock"], v: number) => { k.stock[r] += v; flow(r, v); };
    add("food", food);
    add("wood", (woodcutters * 7 * (0.6 + forest)) / 365);
    add("iron", (miners * (0.25 + 0.5 * mount) * 1.4 * ironTech) / 365);
    add("stone", (miners * (0.7 - 0.3 * mount) * 6) / 365);
    add("leather", (j.farmers * 0.004 * (1 + steppe * 2) * prodEff) / 365);
    add("horses", (j.farmers * 0.0012 * (1 + steppe * 4) * prodEff) / 365);
    add("cloth", (j.craftsmen * 0.15 * prodEff) / 365);
    add("saltpetre", (j.farmers * 0.0003 * prodEff) / 365);
    const sulphurRich = /Palermo|Syracuse|Naples|Reggio|Cagliari/.test(s.name) ? 12 : 1;
    add("sulphur", (miners * 0.003 * sulphurRich) / 365);

    // taxes
    const taxable = (j.farmers * 1.6 + j.labourers * 2.2 + j.craftsmen * 3.5 + j.merchants * 6) * prodEff;
    const tax = (taxable * p.tax) / 100 / 365 * effTax;
    k.gold += tax; addLedger(k, "income", j.farmers > j.craftsmen * 4 ? "Land & poll taxes" : "Land & poll taxes", tax);
    const tradeMult = (s.port ? 1.4 : 1) * (0.8 + s.dev.roads * 0.4) * (1 + tradePartners(st, k.id) * 0.06);
    const tariffs = (j.merchants * 6 * tradeMult * p.tariff) / 100 / 365 * effTax;
    k.gold += tariffs; addLedger(k, "income", "Trade tariffs", tariffs);
    const market = (j.merchants * 0.6 * tradeMult) / 365;
    k.gold += market; addLedger(k, "income", "Market dues", market);

    // population
    const pop = popOf(s);
    popTotal += pop;
    const foodOk = k.stock.food > needPerDay * 2 ? 1 : 0.35;
    const housingF = clamp((s.dev.housing / Math.max(1, pop) - 0.95) * 5 + 0.5, 0.2, 1.1);
    const births = (s.adults * 0.047 * foodOk * (0.75 + s.happiness / 200) * housingF) / 365;
    const starve = foodOk < 1 ? 0.03 / 30 : 0;
    const dis = s.disease * (k.tech.includes("quarantine") ? 0.5 : 1);
    const cToA = s.children / 15 / 365, aToE = s.adults / 33 / 365;
    s.children += births - cToA - s.children * (0.03 / 365 + starve + dis * 0.08 / 30);
    s.adults += cToA - aToE - s.adults * (0.004 / 365 + starve * 0.6 + dis * 0.05 / 30);
    s.elderly += aToE - s.elderly * (1 / 9 / 365 + starve * 1.5 + dis * 0.12 / 30);
    if (s.disease > 0) s.disease = Math.max(0, s.disease - 0.004);

    // happiness and unrest
    const ht = happinessTarget(st, k, s).total;
    s.happiness = clamp(s.happiness + (ht - s.happiness) * 0.03, 0, 100);
    if (s.happiness < 35) s.unrest = Math.min(120, s.unrest + (35 - s.happiness) * 0.05);
    else s.unrest = Math.max(0, s.unrest - 0.3);

    // fortification upkeep and garrison wages
    const fortCost = [0, 0.4, 1.5, 3][s.fort] + s.garrison * (0.5 / 30) * p.wage;
    payOrDebt(k, "Fortifications & garrisons", fortCost);
    if (s.wallHp < s.wallMax && !s.siegeBy) s.wallHp = Math.min(s.wallMax, s.wallHp + s.wallMax * 0.004);
    repairTownWall(s);
    if (s.garrisonFood < 120 && !s.siegeBy) s.garrisonFood = Math.min(120, s.garrisonFood + 2);
  }

  // consumption
  const eaten = Math.min(k.stock.food, needPerDay);
  k.stock.food -= eaten; flow("food", -eaten);
  const storage = mine.reduce((a, s) => a + s.dev.storage, 0);
  if (k.stock.food > storage) { flow("food", -(k.stock.food - storage)); k.stock.food = storage; }
  k.stock.food *= 1 - 0.004 / 30;

  // kingdom expenses
  const admin = (popTotal * 0.016 / 365) * (1 + mine.length / 25) * (k.tech.includes("bookkeeping") ? 0.8 : 1);
  payOrDebt(k, "Administration", admin);
  payOrDebt(k, "Public spending", p.publicSpending / 30);
  payOrDebt(k, "Agricultural investment", p.agriInvest / 30);
  payOrDebt(k, "Mining investment", p.miningInvest / 30);
  payOrDebt(k, "Infrastructure", p.infraInvest / 30);
  payOrDebt(k, "Research", k.researchBudget / 30);
  if (k.debt > 0) payOrDebt(k, "Debt interest", (k.debt * 0.015) / 30);
  let wages = 0;
  for (const f of st.formations) if (f.owner === k.id) wages += monthlyUpkeep(f, k) / 30;
  wages += (k.recruits * 0.5 * p.wage) / 30;
  if (!payOrDebt(k, "Military wages", wages, true)) k.unpaid++;
  else k.unpaid = Math.max(0, k.unpaid - 1);
  if (k.debt > 0 && k.gold > 2000) { const r = Math.min(k.debt, (k.gold - 2000) * 0.1); k.debt -= r; k.gold -= r; addLedger(k, "expense", "Debt repayment", r); }

  // manpower regeneration
  const capMp = manpowerCap(st, k);
  const room = Math.max(0, capMp - serving(st, k));
  const regen = p.recruitMode === "voluntary" ? 0.06 * Math.min(2, p.wage) : p.recruitMode === "mandatory" ? 0.15 : 0.45;
  k.manpower += (room - k.manpower) * (regen / 30);
  if (k.manpower > room) k.manpower = room;
  if (p.recruitMode === "emergency") k.stability = Math.max(0, k.stability - 0.08);

  // research
  if (k.research) {
    const pts = researchPerDay(k, craftsTotal);
    k.researchProgress += pts;
  }
  k.craftsmen = craftsTotal;
}

/** Pays from the treasury, borrowing up to a limit. Returns false if it could not be paid. */
export function payOrDebt(k: Kingdom, key: string, amount: number, critical = false): boolean {
  if (amount <= 0) return true;
  if (k.gold >= amount) { k.gold -= amount; addLedger(k, "expense", key, amount); return true; }
  const limit = debtLimit(k);
  const short = amount - Math.max(0, k.gold);
  if (k.debt + short <= limit) {
    k.debt += short; k.gold = Math.max(0, k.gold) - (amount - short);
    if (k.gold < 0) k.gold = 0;
    addLedger(k, "expense", key, amount);
    return true;
  }
  if (!critical) return false;
  const part = Math.max(0, k.gold);
  k.gold = 0;
  addLedger(k, "expense", key, part);
  return false;
}

export function debtLimit(k: Kingdom): number {
  const inc = Object.values(k.ledgerLast.income).reduce((a, b) => a + b, 0);
  return Math.max(2000, inc * 4);
}

export function tradePartners(st: GameState, kid: string): number {
  return st.treaties.filter((t) => t.type === "trade" && (t.a === kid || t.b === kid)).length;
}

export function atWar(st: GameState, a: string, b: string): boolean {
  if (a === b) return false;
  if (a === "rebels" || b === "rebels") return true;
  for (const w of st.wars) {
    if ((w.attackers.includes(a) && w.defenders.includes(b)) || (w.attackers.includes(b) && w.defenders.includes(a))) return true;
  }
  return false;
}

export function anyWar(st: GameState, a: string): boolean {
  return st.wars.some((w) => w.attackers.includes(a) || w.defenders.includes(a));
}

// ---------- monthly ----------
export function monthlyEconomy(st: GameState, world: World, k: Kingdom): void {
  k.ledgerLast = k.ledgerNow;
  k.ledgerNow = { income: {}, expense: {} };
  k.flowLast = k.flowNow;
  k.flowNow = {};
  const mine = ownedSettlements(st, k.id);
  const pop = mine.reduce((a, s) => a + popOf(s), 0);
  const h = k.history;
  const push = (arr: number[], v: number) => { arr.push(Math.round(v)); if (arr.length > 240) arr.shift(); };
  push(h.pop, pop); push(h.gold, k.gold - k.debt); push(h.mil, soldiersOf(st, k.id)); push(h.land, mine.length);
  push(h.happy, avgHappiness(st, k.id)); push(h.food, k.flowLast.food ?? 0);
  k.stats.peakLand = Math.max(k.stats.peakLand, mine.length);

  // stability
  const avgH = avgHappiness(st, k.id);
  const inc = Object.values(k.ledgerLast.income).reduce((a, b) => a + b, 0);
  const target = 38 + avgH * 0.45 - Math.min(15, (k.debt / Math.max(1, inc)) * 4) - Math.min(15, k.unpaid * 0.5) - k.warExhaustion * 0.3
    - (k.policy.recruitMode === "emergency" ? 10 : 0) + (k.tech.includes("printing") ? 3 : 0) - Math.max(0, mine.length - 12) * 0.6;
  k.stability = clamp(k.stability + (target - k.stability) * 0.15, 0, 100);
  if (!anyWar(st, k.id)) k.warExhaustion = Math.max(0, k.warExhaustion - 2);

  // migration
  for (const s of mine) {
    const p = popOf(s);
    const room = s.dev.housing - p;
    const net = ((s.happiness - 55) / 100) * 0.004 * p;
    if (net > 0 && room > 0) { s.adults += Math.min(net, room) * 0.7; s.children += Math.min(net, room) * 0.3; }
    else if (net < 0) { s.adults += net * 0.7; s.children += net * 0.3; }
  }

  developSettlements(st, world, k, mine);
  if (k.research && k.researchProgress >= (techCost(k.research))) completeResearch(st, k);
}

import { TECH_BY_ID } from "../data/tech";
export const techCost = (id: string): number => TECH_BY_ID[id]?.cost ?? 1e9;

/** Research points per day: scholars in the workshops, plus what the crown pays for. */
export const researchPerDay = (k: Kingdom, crafts = k.craftsmen): number =>
  (2 + crafts / 20000 + k.researchBudget / 30) * (k.tech.includes("printing") ? 1.2 : 1);

/** Starts the next queued subject whose prerequisites are known. */
export function nextResearch(k: Kingdom): void {
  if (k.research) return;
  // drop what is already known, then start the first subject whose prerequisites are met;
  // the rest keep their place in the queue
  const q = (k.researchQueue ?? []).filter((id) => TECH_BY_ID[id] && !k.tech.includes(id));
  const i = q.findIndex((id) => TECH_BY_ID[id].req.every((r) => k.tech.includes(r)));
  if (i >= 0) { k.research = q[i]; k.researchProgress = 0; q.splice(i, 1); }
  k.researchQueue = q;
}

function completeResearch(st: GameState, k: Kingdom): void {
  const t = TECH_BY_ID[k.research!];
  k.tech.push(t.id);
  k.research = null;
  k.researchProgress = 0;
  nextResearch(k);
  if (k.player) {
    st.notes.push({ id: st.nextId++, t: st.minute, pri: 2, cat: "economy", text: `Research complete: ${t.name}. ${t.desc}`, read: false });
    st.chronicle.push({ t: st.minute, text: `Scholars of ${k.name} perfected ${t.name}.`, kingdom: k.id });
  }
}

const DEV_COST = { wood: 0.012, stone: 0.006, gold: 0.02 }; // per new job

/** Organic growth of farms, mines, workshops, markets and housing, steered by focus and investment. */
export function developSettlements(st: GameState, world: World, k: Kingdom, mine: Settlement[]): void {
  const p = k.policy;
  const totalAdults = Math.max(1, mine.reduce((a, s) => a + s.adults, 0));
  for (const s of mine) {
    if (s.controller !== s.owner) continue;
    const rs = world.regionStats[s.id];
    const cells = Math.max(1, rs.cells);
    const share = s.adults / totalAdults;
    const mount = (rs.hills + rs.mountains) / cells, forest = rs.forest / cells;
    const urban = s.kind === "city" ? 1.6 : s.kind === "town" ? 1.1 : 0.6;
    const max = {
      agriculture: rs.fertile * 25 * 18 * (k.tech.includes("drainage") ? 1.1 : 1),
      mining: s.adults * (0.02 + 0.12 * mount),
      forestry: s.adults * (0.02 + 0.1 * forest),
      crafts: s.adults * 0.05 * urban + 6000 * urban,
      trade: s.adults * 0.025 * urban * (s.port ? 1.5 : 1) * (0.8 + s.dev.roads * 0.4),
    };
    const unemployed = s.jobs.unemployed;
    const focus = s.focus;
    const boost = (cat: string) => (focus === cat ? 3 : 1);
    const invest: Record<string, number> = {
      agriculture: (p.agriInvest * share) * 10,
      mining: (p.miningInvest * share) * 10,
    };
    let labourPool = unemployed * 0.6 + s.adults * 0.002;
    const grow = (key: "agriculture" | "mining" | "forestry" | "crafts" | "trade", focusKey: string, rate: number) => {
      const room = max[key] - s.dev[key];
      if (room <= 0) { s.dev[key] = Math.max(0, s.dev[key] + room * 0.05); return; }
      let add = Math.min(room, room * rate * boost(focusKey) + (invest[key] ?? 0));
      add = Math.min(add, labourPool);
      if (add <= 0) return;
      const wood = add * DEV_COST.wood, stone = add * DEV_COST.stone;
      if (k.stock.wood < wood || k.stock.stone < stone) add *= 0.3;
      k.stock.wood -= add * DEV_COST.wood; k.stock.stone -= add * DEV_COST.stone;
      k.stock.wood = Math.max(0, k.stock.wood); k.stock.stone = Math.max(0, k.stock.stone);
      s.dev[key] += add;
      labourPool -= add;
    };
    grow("agriculture", "agriculture", 0.02);
    grow("mining", "mining", 0.015);
    grow("forestry", "industry", 0.015);
    grow("crafts", "industry", 0.012);
    grow("trade", "trade", 0.012);
    const pop = popOf(s);
    const hTarget = pop * (focus === "housing" ? 1.2 : 1.08);
    if (s.dev.housing < hTarget) s.dev.housing += (hTarget - s.dev.housing) * (focus === "housing" ? 0.08 : 0.03) + p.infraInvest * share * 3;
    const roadT = focus === "roads" ? 1 : 0.6;
    if (s.dev.roads < roadT) s.dev.roads = Math.min(1, s.dev.roads + 0.004 * (focus === "roads" ? 3 : 1) + p.infraInvest * share * 0.00002);
    const sTarget = pop * (focus === "storage" ? 0.6 : 0.35);
    if (s.dev.storage < sTarget) s.dev.storage += (sTarget - s.dev.storage) * (focus === "storage" ? 0.1 : 0.03);
  }
}

/** Expected effects of a hypothetical policy, for previews. */
export function previewPolicy(st: GameState, k: Kingdom, change: Partial<Policy>): { incomeDelta: number; happyDelta: number; manpowerCap: number; manpowerNow: number; labourDelta: number } {
  const p2 = { ...k.policy, ...change };
  const mine = ownedSettlements(st, k.id);
  let base = 0;
  for (const s of mine) {
    const j = s.jobs;
    base += (j.farmers * 1.6 + j.labourers * 2.2 + j.craftsmen * 3.5 + j.merchants * 6) * (0.7 + s.happiness / 200) / 365 * 30 * (0.55 + k.stability / 200);
  }
  const happyDelta = policyUnhappiness(p2).total - policyUnhappiness(k.policy).total;
  const incomeDelta = base * (p2.tax - k.policy.tax) / 100 + (p2.publicSpending - k.policy.publicSpending) * -1;
  const capNow = manpowerCap(st, k), cap2 = manpowerCap(st, k, p2);
  return { incomeDelta, happyDelta, manpowerCap: cap2, manpowerNow: capNow, labourDelta: -(cap2 - capNow) };
}

export function describeMoney(n: number): string {
  return `${fmt(n)} gold`;
}
