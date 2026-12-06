// Workshop production queues: consume gold, resources and labour over time.

import { itemUnlocked, unlockTech } from "../data/tech";
import { PROD_NAME, RECIPES, RES_INFO, equipValue, type EquipId, type ProdItem, type ResId } from "../data/goods";
import { fmt } from "../core/format";
import { addLedger } from "./military";
import type { GameState, Kingdom, ProdOrder } from "./types";

export const WORKERS_PER_WORKSHOP = 50;

export function labourPerDay(k: Kingdom): number {
  const cap = k.workshops * WORKERS_PER_WORKSHOP;
  const avail = k.craftsmen * 0.25;
  const eff = (k.tech.includes("waterwheel") ? 1.2 : 1) * (0.7 + k.stability / 330);
  return Math.min(cap, avail) * eff;
}

export function missingFor(k: Kingdom, item: ProdItem): string {
  const r = RECIPES[item];
  if (!itemUnlocked(k.tech, item)) return `Requires research: ${unlockTech(item)?.name ?? "?"}`;
  const miss: string[] = [];
  if (k.gold < r.gold) miss.push(`${fmt(r.gold - k.gold, 1)} gold`);
  for (const [res, n] of Object.entries(r.res)) {
    const have = k.stock[res as ResId];
    if (have < (n ?? 0)) miss.push(`${fmt((n ?? 0) - have, 1)} ${RES_INFO[res as ResId].name.toLowerCase()}`);
  }
  return miss.length ? `Waiting for ${miss.join(", ")}` : "";
}

export function addOrder(st: GameState, k: Kingdom, item: ProdItem, qty: number, repeat = false): ProdOrder | string {
  if (!itemUnlocked(k.tech, item)) return `${PROD_NAME(item)} require the research "${unlockTech(item)?.name ?? "?"}".`;
  if (qty <= 0) return "Quantity must be at least 1.";
  const o: ProdOrder = { id: st.nextId++, item, qty: Math.floor(qty), done: 0, progress: 0, paid: false, paused: false, repeat, workers: 0, waiting: "" };
  k.production.push(o);
  return o;
}

/** Materials for the next item are consumed when work on it begins. */
function tryPay(k: Kingdom, o: ProdOrder): boolean {
  if (o.paid) return true;
  const r = RECIPES[o.item];
  const why = missingFor(k, o.item);
  if (why) { o.waiting = why; return false; }
  k.gold -= r.gold;
  addLedger(k, "expense", "Equipment production", r.gold);
  for (const [res, n] of Object.entries(r.res)) {
    k.stock[res as ResId] -= n ?? 0;
    k.flowNow[res] = (k.flowNow[res] ?? 0) - (n ?? 0);
  }
  o.paid = true;
  o.waiting = "";
  return true;
}

export function dailyProduction(st: GameState, k: Kingdom): void {
  let labour = labourPerDay(k);
  const active = k.production.filter((o) => !o.paused && o.done < o.qty);
  for (const o of k.production) o.workers = 0;
  if (!active.length) return;
  // equal shares in priority order; leftover flows to the next orders
  let remaining = active.length;
  for (const o of active) {
    const share = labour / remaining--;
    let use = share;
    const r = RECIPES[o.item];
    let guard = 0;
    while (use > 0.0001 && o.done < o.qty && guard++ < 10000) {
      if (!tryPay(k, o)) break;
      const need = r.labour - o.progress;
      const step = Math.min(need, use);
      o.progress += step;
      use -= step;
      o.workers += step;
      if (o.progress >= r.labour - 1e-6) {
        o.progress = 0;
        o.paid = false;
        o.done++;
        const batch = r.batch ?? 1;
        if (o.item === "charcoal" || o.item === "gunpowder") { k.stock[o.item] += batch; k.flowNow[o.item] = (k.flowNow[o.item] ?? 0) + batch; }
        else k.equip[o.item as EquipId] += batch;
      }
    }
    labour -= share - use;
    if (o.done >= o.qty) {
      if (k.player) st.notes.push({ id: st.nextId++, t: st.minute, pri: 1, cat: "production", text: `Production complete: ${fmt(o.qty)} ${PROD_NAME(o.item).toLowerCase()}.`, read: false });
      if (o.repeat) { o.done = 0; o.progress = 0; }
    }
  }
  k.production = k.production.filter((o) => o.done < o.qty || o.repeat);
}

export function etaDays(k: Kingdom, o: ProdOrder): number {
  const r = RECIPES[o.item];
  const left = (o.qty - o.done) * r.labour - o.progress;
  const rate = o.workers > 0 ? o.workers : labourPerDay(k) / Math.max(1, k.production.filter((x) => !x.paused).length);
  return rate > 0 ? left / rate : Infinity;
}

export function moveOrder(k: Kingdom, id: number, dir: -1 | 1): void {
  const i = k.production.findIndex((o) => o.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= k.production.length) return;
  [k.production[i], k.production[j]] = [k.production[j], k.production[i]];
}

/** Cancelling refunds the materials of the item in progress. */
export function cancelOrder(k: Kingdom, id: number): void {
  const o = k.production.find((x) => x.id === id);
  if (!o) return;
  if (o.paid) {
    const r = RECIPES[o.item];
    k.gold += r.gold;
    for (const [res, n] of Object.entries(r.res)) k.stock[res as ResId] += n ?? 0;
  }
  k.production = k.production.filter((x) => x !== o);
}

export function expandWorkshops(k: Kingdom): string | null {
  const cost = workshopCost(k);
  if (k.gold < cost.gold) return `Not enough gold: need ${fmt(cost.gold)}.`;
  if (k.stock.wood < cost.wood) return `Insufficient wood: need ${fmt(cost.wood)}.`;
  if (k.stock.stone < cost.stone) return `Insufficient stone: need ${fmt(cost.stone)}.`;
  k.gold -= cost.gold; k.stock.wood -= cost.wood; k.stock.stone -= cost.stone;
  addLedger(k, "expense", "Construction", cost.gold);
  k.workshops++;
  return null;
}

export const workshopCost = (k: Kingdom) => ({ gold: 300 + k.workshops * 40, wood: 60, stone: 40 });

// ---------- market ----------
export type Good = ResId | EquipId;
export const basePrice = (g: Good): number => (g in RES_INFO ? RES_INFO[g as ResId].price : equipValue(g as EquipId));
export const priceOf = (st: GameState, g: Good, k?: Kingdom): number => basePrice(g) * (st.market[g] ?? 1) * (g === "horses" && k?.tech.includes("studs") ? 0.75 : 1);
export const isRes = (g: Good): g is ResId => g in RES_INFO;

export function sellGoods(st: GameState, k: Kingdom, g: Good, n: number): string | null {
  n = Math.floor(n);
  const have = isRes(g) ? k.stock[g] : k.equip[g];
  if (n <= 0) return "Choose an amount.";
  if (n > have) return `You only have ${fmt(have)}.`;
  const unit = priceOf(st, g) * 0.85 * (1 - k.policy.tariff / 400);
  const gold = unit * n;
  if (isRes(g)) k.stock[g] -= n; else k.equip[g] -= n;
  k.gold += gold;
  addLedger(k, "income", "Resource exports", gold);
  st.market[g] = Math.max(0.4, (st.market[g] ?? 1) - n / depth(g));
  return null;
}

export function buyGoods(st: GameState, k: Kingdom, g: Good, n: number): string | null {
  n = Math.floor(n);
  if (n <= 0) return "Choose an amount.";
  const gold = priceOf(st, g, k) * 1.15 * n;
  if (k.gold < gold) return `Not enough gold: need ${fmt(gold)}.`;
  k.gold -= gold;
  addLedger(k, "expense", "Imports", gold);
  const cap = st.settlements[k.capital];
  const days = cap?.port ? 8 : 16;
  st.shipments.push({ to: k.id, res: g, amount: n, arrive: st.minute + days * 1440, from: "market" });
  st.market[g] = Math.min(3, (st.market[g] ?? 1) + n / depth(g));
  return null;
}

const depth = (g: Good) => (g === "food" ? 40000 : g === "wood" || g === "stone" ? 20000 : isRes(g) ? 4000 : basePrice(g) > 50 ? 60 : 3000);

export function dailyMarket(st: GameState): void {
  for (const g of Object.keys(st.market)) st.market[g] += (1 - st.market[g]) * 0.02;
  const now = st.minute;
  for (const s of st.shipments.filter((x) => x.arrive <= now)) {
    const k = st.kingdoms[s.to];
    if (!k?.alive) continue;
    if (s.res in RES_INFO) k.stock[s.res as ResId] += s.amount; else k.equip[s.res as EquipId] += s.amount;
    if (k.player) st.notes.push({ id: st.nextId++, t: now, pri: 1, cat: "economy", text: `Delivery arrived: ${fmt(s.amount)} ${s.res}.`, read: false });
  }
  st.shipments = st.shipments.filter((x) => x.arrive > now);
}
