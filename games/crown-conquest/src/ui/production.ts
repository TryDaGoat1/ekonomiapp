// Production: workshop lines with progress, a picture grid of everything that can be
// made (locked items stay visible and explain which research they need) and stockpiles.

import { fmt, signed } from "../core/format";
import { EQUIPMENT, EQUIP_INFO, PROD_NAME, RECIPES, RESOURCES, RES_INFO, type EquipId, type ProdItem, type ResId } from "../data/goods";
import { itemUnlocked, missingChain, unlockTech } from "../data/tech";
import type { Game } from "../game/game";
import { emblem, hasEmblem } from "../render/emblems";
import { icon } from "../render/icons";
import { WORKERS_PER_WORKSHOP, addOrder, cancelOrder, etaDays, expandWorkshops, labourPerDay, moveOrder, workshopCost } from "../sim/production";
import type { Kingdom } from "../sim/types";
import { esc } from "./dom";
import { listAnd } from "./research";
import type { Action } from "./ui";

export const PROD_GROUPS: { name: string; items: ProdItem[] }[] = [
  { name: "Melee", items: ["sword", "spear", "pike", "shield"] },
  { name: "Missile", items: ["bow", "arrows", "crossbow", "bolts", "handgun", "shot"] },
  { name: "Armour", items: ["lightArmour", "heavyArmour", "helmet"] },
  { name: "Cavalry", items: ["saddle", "cavalryKit"] },
  { name: "Artillery & siege", items: ["cannon", "cannonShot", "catapult", "trebuchet", "siegeKit"] },
  { name: "Supply & materials", items: ["wagon", "charcoal", "gunpowder"] },
];

export const pic = (name: string, size: number): string => (hasEmblem(name) ? emblem(name, size) : icon(name, Math.round(size * 0.7)));
const stockOf = (k: Kingdom, i: ProdItem): number => (i === "charcoal" || i === "gunpowder" ? k.stock[i] : k.equip[i as EquipId]);
const resName = (r: string) => RES_INFO[r as ResId]?.name.toLowerCase() ?? r;

/** One-line cost: gold first, then materials. */
function costLine(i: ProdItem): string {
  const r = RECIPES[i];
  return [`${r.gold} g`, ...Object.entries(r.res).map(([res, n]) => `${n} ${resName(res)}`)].join(" · ");
}

export function productionPanel(g: Game, k: Kingdom): string {
  const t = g.ui.tab["prod"] ?? "lines";
  const tabs = `<div class="tabs" role="tablist">${[["lines", "Workshops"], ["stock", "Stockpiles"]].map(([id, n]) => `<button role="tab" class="${t === id ? "on" : ""}" data-act="tab" data-arg="prod:${id}">${n}</button>`).join("")}</div>`;
  return tabs + (t === "stock" ? stockView(k) : linesView(g, k));
}

function linesView(g: Game, k: Kingdom): string {
  const lab = labourPerDay(k);
  const wc = workshopCost(k);
  const used = k.production.filter((o) => !o.paused).reduce((a, o) => a + o.workers, 0);
  const sel = (g.ui.form["prod.item"] ?? "") as ProdItem | "";
  const stats = `<div class="stats">
    <div class="stat">${emblem("anvil", 30)}<span><small>Workshops</small><b>${k.workshops}</b></span></div>
    <div class="stat">${emblem("people", 30)}<span><small>Labour / day</small><b>${fmt(lab, 0)}</b></span></div>
    <div class="stat">${emblem("gear", 30)}<span><small>In use</small><b>${lab ? Math.round((used / lab) * 100) : 0}%</b></span></div>
  </div>
  <div class="row" style="margin:6px 0"><button class="btn small" data-act="expandWorkshops" data-tip="${k.workshops * WORKERS_PER_WORKSHOP} worker places now. Each workshop adds ${WORKERS_PER_WORKSHOP}.">${icon("plus", 14)} Build workshop · ${fmt(wc.gold)} g, ${wc.wood} wood, ${wc.stone} stone</button></div>`;

  const lines = k.production.length ? k.production.map((o, i) => {
    const r = RECIPES[o.item];
    const frac = (o.done + (r.labour ? o.progress / r.labour : 0)) / o.qty;
    const eta = etaDays(k, o);
    const status = o.paused ? `<span class="note">Paused</span>` : o.waiting ? `<span class="warn">${icon("warning", 12)} ${esc(o.waiting)}</span>` : `<span class="note">${fmt(o.workers, 0)} workers · ${isFinite(eta) ? `${Math.ceil(eta)} days left` : "–"}</span>`;
    return `<div class="pline ${o.paused ? "paused" : ""} ${o.waiting ? "wait" : ""}">
      ${emblem(o.item, 38)}
      <div class="grow"><div class="row" style="flex-wrap:nowrap"><b class="grow">${PROD_NAME(o.item)}</b><span class="num">${fmt(o.done)} / ${fmt(o.qty)}${o.repeat ? ` ${icon("patrol", 12)}` : ""}</span></div>
        <div class="bar"><i style="width:${Math.min(100, frac * 100)}%"></i></div>${status}</div>
      <div class="pbtns">
        <button class="btn icon small" data-act="prodUp" data-arg="${o.id}" ${i === 0 ? "disabled" : ""} aria-label="Raise priority" data-tip="Raise priority">${icon("up", 14)}</button>
        <button class="btn icon small" data-act="prodPause" data-arg="${o.id}" aria-label="${o.paused ? "Resume" : "Pause"}" data-tip="${o.paused ? "Resume" : "Pause"}">${icon(o.paused ? "play" : "pause", 14)}</button>
        <button class="btn icon small ${o.repeat ? "on" : ""}" data-act="prodRepeat" data-arg="${o.id}" aria-label="Repeat" data-tip="Repeat when finished">${icon("patrol", 14)}</button>
        <button class="btn icon small danger" data-act="prodCancel" data-arg="${o.id}" aria-label="Cancel" data-tip="Cancel (materials refunded)">${icon("trash", 14)}</button>
      </div></div>`;
  }).join("") : `<div class="empty">${icon("anvil", 20)} No production lines. Pick an item below to start one.</div>`;

  const grid = PROD_GROUPS.map((gr) => `<h3>${gr.name}</h3><div class="tiles">${gr.items.map((i) => {
    const open = itemUnlocked(k.tech, i);
    const tech = unlockTech(i);
    return `<button class="tile ${open ? "" : "locked"} ${sel === i ? "sel" : ""}" data-act="prodSel" data-arg="${i}" aria-label="${esc(PROD_NAME(i))}${open ? "" : " (locked)"}">
      ${emblem(i, 40)}<b>${PROD_NAME(i)}</b><small>${open ? `Stock ${fmt(stockOf(k, i))}` : `${icon("lock", 11)} ${esc(tech?.name ?? "")}`}</small>${open ? "" : `<span class="lockb">${icon("lock", 14)}</span>`}</button>`;
  }).join("")}</div>`).join("");

  return `${stats}<h3>Production lines</h3>${lines}<h3 class="sec">Add production</h3><p class="note">Tap an item. Greyed items need research first.</p>${grid}${sel ? prodDock(g, k, sel) : ""}`;
}

function prodDock(g: Game, k: Kingdom, i: ProdItem): string {
  const open = itemUnlocked(k.tech, i);
  const r = RECIPES[i];
  const desc = i === "charcoal" ? "Fuel for forges and powder mills." : i === "gunpowder" ? "Needed for handgonne shot and round shot." : EQUIP_INFO[i as EquipId].desc;
  const head = `<div class="row" style="flex-wrap:nowrap;align-items:flex-start">${emblem(i, 46)}<div class="grow"><b class="dt">${PROD_NAME(i)}</b><div class="note">${esc(desc)}</div></div>
    <button class="btn icon small" data-act="prodSel" data-arg="" aria-label="Close">${icon("close", 14)}</button></div>`;
  if (!open) {
    const tech = unlockTech(i)!;
    const chain = missingChain(k.tech, tech.id);
    return `<div class="dock">${head}<div class="locked-msg">${icon("lock", 15)} You need to research ${listAnd(chain.map((c) => `<b>${esc(c.name)}</b>`))} first.</div>
      <div class="row" style="margin-top:6px"><button class="btn primary" data-act="techGoto" data-arg="${tech.id}">${icon("book", 15)} Open in research</button></div></div>`;
  }
  const qty = g.ui.form["prod.qty"] ?? "100";
  const mats = [`<span class="uchip ${k.gold >= r.gold ? "" : "no"}">${pic("coin", 20)}${r.gold} gold</span>`, ...Object.entries(r.res).map(([res, n]) =>
    `<span class="uchip ${k.stock[res as ResId] >= (n ?? 0) ? "" : "no"}" data-tip="In store: ${fmt(k.stock[res as ResId])}">${pic(res, 20)}${n} ${resName(res)}</span>`)].join("");
  return `<div class="dock">${head}
    <div class="dl"><span class="lbl">Each${r.batch ? ` (batch of ${r.batch})` : ""}</span>${mats}<span class="uchip">${pic("people", 20)}${r.labour} worker-days</span></div>
    <div class="row" style="margin-top:6px"><input type="number" min="1" data-k="prod.qty" value="${esc(qty)}" style="width:84px" aria-label="Quantity">
      ${[10, 100, 500].map((n) => `<button class="btn small" data-act="prodQty" data-arg="${n}">${n}</button>`).join("")}
      <label class="chip"><input type="checkbox" data-k="prod.repeat" ${g.ui.form["prod.repeat"] ? "checked" : ""}> Repeat</label>
      <button class="btn primary" data-act="addOrder">${icon("plus", 14)} Add line · ${costLine(i).split(" · ")[0]} each</button></div>
  </div>`;
}

function stockView(k: Kingdom): string {
  const eq = EQUIPMENT.map((e) => `<div class="tile static ${k.equip[e] > 0 ? "" : "zero"}">${emblem(e, 36)}<b>${EQUIP_INFO[e].plural}</b><small class="num">${fmt(k.equip[e])}</small></div>`).join("");
  const rs = RESOURCES.map((r) => { const f = k.flowLast[r] ?? 0; return `<div class="tile static">${pic(r, 36)}<b>${RES_INFO[r].name}</b><small class="num">${fmt(k.stock[r])} <span class="${f < 0 ? "bad" : "good"}">${signed(f)}</span></small></div>`; }).join("");
  return `<h3>Equipment</h3><div class="tiles">${eq}</div><h3>Resources</h3><p class="note">Change last month after the amount.</p><div class="tiles">${rs}</div>`;
}

export const productionActions: Record<string, Action> = {
  prodSel: (g, a) => { g.ui.form["prod.item"] = a; },
  prodQty: (g, a) => { g.ui.form["prod.qty"] = a; },
  expandWorkshops: (g) => { const e = expandWorkshops(g.me); if (e) g.note(e, 2); },
  addOrder: (g) => {
    const item = (g.ui.form["prod.item"] ?? "spear") as ProdItem;
    const r = addOrder(g.st, g.me, item, Number(g.ui.form["prod.qty"] ?? 100), !!g.ui.form["prod.repeat"]);
    if (typeof r === "string") g.note(r, 2);
    else { g.note(`Production line added: ${fmt(r.qty)} ${PROD_NAME(item).toLowerCase()}.`); g.ui.form["prod.item"] = ""; }
  },
  /** "Produce missing" from the formation planner: item:count */
  produce: (g, a) => {
    const [item, n] = a.split(":");
    const r = addOrder(g.st, g.me, item as ProdItem, Math.ceil(Number(n)));
    if (typeof r === "string") g.note(r, 2); else g.note(`Production line added: ${fmt(r.qty)} ${PROD_NAME(item as ProdItem).toLowerCase()}.`);
  },
  prodUp: (g, a) => moveOrder(g.me, Number(a), -1),
  prodDown: (g, a) => moveOrder(g.me, Number(a), 1),
  prodPause: (g, a) => { const o = g.me.production.find((x) => x.id === Number(a)); if (o) o.paused = !o.paused; },
  prodRepeat: (g, a) => { const o = g.me.production.find((x) => x.id === Number(a)); if (o) o.repeat = !o.repeat; },
  prodCancel: (g, a) => cancelOrder(g.me, Number(a)),
};
