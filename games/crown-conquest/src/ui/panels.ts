// Section panels. Each renders an HTML string from the state; buttons carry data-act
// names handled by sectionActions. Form values persist in ui.form between refreshes.

import { fmtAge, fmtDate } from "../core/calendar";
import { fmt, pct, signed } from "../core/format";
import { EQUIPMENT, EQUIP_INFO, RESOURCES, RES_INFO, type EquipId, type ResId } from "../data/goods";
import { PERSONALITY_LABEL } from "../data/kingdoms";
import { TECH_BY_ID, itemUnlocked, missingChain, unlockTech } from "../data/tech";
import { CREW_PER_GUN, ROLE_INFO, deriveRole, type Armour, type GunType, type Kit, type Weapon } from "../data/units";
import type { Game } from "../game/game";
import { emblem } from "../render/emblems";
import { flagSvg } from "../render/flags";
import { icon } from "../render/icons";
import { AUTOSAVE, deleteSave, listSaves, saveGame, newSlotId, getPrefs, setPrefs } from "../save/save";
import { STRUCTS, structureCost } from "../sim/construction";
import { allied } from "../sim/control";
import { PROPOSAL_NAME, canDeclareWar, declareWar, evaluate, kingdomSummary, propose, relationLabel, strength, warBetween, warScore, type Proposal } from "../sim/diplomacy";
import { capitalHeld, peaceCost, peaceLeverage, type PeaceTerms } from "../sim/war";
import { atWar, avgHappiness, debtLimit, eligibleAdults, foodNeedPerDay, happinessTarget, kingdomPop, manpowerCap, ownedSettlements, policyDelay, popOf, previewPolicy, serving, setPolicy, soldiersOf } from "../sim/economy";
import { checkFormation, createFormation, equipmentNeeds, monthlyUpkeep, recruit, trainingCap, type FormationRequest } from "../sim/military";
import { SHIPS, orderShip } from "../sim/naval";
import { buyGoods, priceOf, sellGoods, type Good } from "../sim/production";
import type { DevFocus, Kingdom, NoteCat, Policy, ShipType, StructureType } from "../sim/types";
import { lineChart, bar } from "./charts";
import { confirmBox, esc, modal } from "./dom";
import { pic, productionActions, productionPanel } from "./production";
import { showBattleReport } from "./reports";
import { listAnd, researchActions, researchPanel } from "./research";
import type { Action } from "./ui";

export type SectionId = "kingdom" | "military" | "production" | "population" | "economy" | "trade" | "diplomacy" | "construction" | "research" | "intelligence" | "actions" | "reports" | "game" | "more";

export const SECTIONS: { id: SectionId; name: string; icon: string; em?: string; group: string }[] = [
  { id: "kingdom", name: "Kingdom", icon: "crown", em: "castle", group: "Realm" },
  { id: "population", name: "Population", icon: "people", em: "people", group: "Realm" },
  { id: "economy", name: "Economy", icon: "coin", em: "coin", group: "Realm" },
  { id: "trade", name: "Trade", icon: "scales", em: "ship", group: "Realm" },
  { id: "actions", name: "Laws & Decrees", icon: "flag", group: "Realm" },
  { id: "military", name: "Military", icon: "swords", em: "shieldInfantry", group: "War" },
  { id: "production", name: "Production", icon: "anvil", em: "anvil", group: "War" },
  { id: "construction", name: "Construction", icon: "hammer", em: "wall", group: "War" },
  { id: "intelligence", name: "Intelligence", icon: "spy", em: "eye", group: "War" },
  { id: "research", name: "Research", icon: "book", em: "book", group: "Crown" },
  { id: "diplomacy", name: "Diplomacy", icon: "dove", group: "Crown" },
  { id: "reports", name: "Reports", icon: "scroll", group: "Crown" },
];

/** Section picture: emblem where one exists, else the line icon. */
export const secPic = (s: { icon: string; em?: string }, size: number): string => (s.em ? emblem(s.em, size) : `<span class="secic" style="width:${size}px;height:${size}px">${icon(s.icon, Math.round(size * 0.72))}</span>`);

const tabs = (g: Game, sec: string, list: [string, string][]): string => {
  const cur = g.ui.tab[sec] ?? list[0][0];
  return `<div class="tabs" role="tablist">${list.map(([id, name]) => `<button role="tab" class="${cur === id ? "on" : ""}" data-act="tab" data-arg="${sec}:${id}">${name}</button>`).join("")}</div>`;
};
const curTab = (g: Game, sec: string, def: string) => g.ui.tab[sec] ?? def;
const F = (g: Game, key: string, def: string) => g.ui.form[key] ?? def;
const opt = (v: string, label: string, cur: string) => `<option value="${v}" ${v === cur ? "selected" : ""}>${label}</option>`;
const kname = (g: Game, id: string) => g.st.kingdoms[id]?.name ?? (id === "rebels" ? "Rebels" : id);
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

export function renderSection(g: Game, id: SectionId): string {
  const k = g.me;
  if (!k) return "";
  switch (id) {
    case "kingdom": return kingdomPanel(g, k);
    case "military": return militaryPanel(g, k);
    case "production": return productionPanel(g, k);
    case "population": return populationPanel(g, k);
    case "economy": return economyPanel(g, k);
    case "trade": return tradePanel(g, k);
    case "diplomacy": return diplomacyPanel(g, k);
    case "construction": return constructionPanel(g, k);
    case "research": return researchPanel(g, k);
    case "intelligence": return intelligencePanel(g, k);
    case "actions": return actionsPanel(g, k);
    case "reports": return reportsPanel(g, k);
    case "game": return gameMenuPanel(g);
    case "more": return [...new Set(SECTIONS.map((s) => s.group))].map((gr) => `<h3>${gr}</h3><div class="tiles big">${SECTIONS.filter((s) => s.group === gr).map((s) => `<button class="tile" data-act="section" data-arg="${s.id}" data-sec="${s.id}">${secPic(s, 40)}<b>${s.name}</b><span class="badge hidden"></span></button>`).join("")}</div>`).join("") +
      `<h3>Game</h3><div class="tiles big"><button class="tile" data-act="section" data-arg="game">${secPic({ icon: "settings" }, 40)}<b>Save & settings</b></button></div>`;
  }
}

// ------------------------------------------------------------------ Kingdom
function kingdomPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const mine = ownedSettlements(st, k.id).sort((a, b) => popOf(b) - popOf(a));
  const cap = st.settlements[k.capital];
  const wars = st.wars.filter((w) => w.attackers.includes(k.id) || w.defenders.includes(k.id));
  const events = st.events.filter((e) => e.kingdom === k.id);
  const income = sum(k.ledgerLast.income), expense = sum(k.ledgerLast.expense);
  return `
  <div class="row" style="align-items:flex-start">${flagSvg(k.flag, 64, 61, "shield")}
    <div class="grow"><h2>${esc(k.name)}</h2><div class="note">${esc(k.ruler)} · Capital: <a href="#" data-act="fly" data-arg="${cap?.x},${cap?.y},3">${esc(cap?.name ?? "none")}</a></div>
    <div class="note">${esc(st.campaignName)} · ${fmtDate(st.minute)}</div></div></div>
  ${events.length ? `<h3>Matters awaiting your decision</h3>${events.map((e) => `<div class="card row"><span class="grow"><b>${esc(e.title)}</b></span><button class="btn small primary" data-act="openEvent" data-arg="${e.id}">Decide</button></div>`).join("")}` : ""}
  <h3>State of the realm</h3>
  <div class="kv">
    <span>Population</span><span>${fmt(kingdomPop(st, k.id))}</span>
    <span>Settlements</span><span>${mine.length}</span>
    <span>Stability</span><span>${Math.round(k.stability)} / 100</span>
    <span>Average happiness</span><span>${Math.round(avgHappiness(st, k.id))}</span>
    <span>War exhaustion</span><span>${Math.round(k.warExhaustion)}</span>
    <span>Soldiers in formations</span><span>${fmt(soldiersOf(st, k.id))}</span>
    <span>Monthly balance</span><span class="${income - expense >= 0 ? "good" : "bad"}">${signed(income - expense)}</span>
    <span>Treasury / debt</span><span>${fmt(k.gold)} / ${fmt(k.debt)}</span>
  </div>
  ${wars.length ? `<h3>Wars</h3>${wars.map((w) => { const foes = (w.attackers.includes(k.id) ? w.defenders : w.attackers); return `<div class="card"><b>${esc(w.name)}</b><div class="note">Against ${foes.map((f) => esc(kname(g, f))).join(", ")} since ${fmtDate(w.start)}. War score ${signed(warScore(st, k.id, foes[0]))}.</div></div>`; }).join("")}` : `<p class="note">The realm is at peace.</p>`}
  <h3>History</h3>
  ${lineChart([{ name: "Population", data: k.history.pop, color: "#3e6a8a" }])}
  ${lineChart([{ name: "Soldiers", data: k.history.mil, color: "#a5281f" }, { name: "Treasury − debt", data: k.history.gold, color: "#b0904a" }])}
  <h3>Settlements</h3>
  <table><tr><th>Name</th><th class="r">People</th><th class="r">Happy</th><th class="r">Walls</th></tr>
  ${mine.map((s) => `<tr class="list-item" data-act="selSettlement" data-arg="${s.id}"><td>${esc(s.name)}${s.id === k.capital ? " ★" : ""}${s.owner !== k.id ? ` <span class="chip">occupied</span>` : ""}${s.siegeBy ? ` <span class="chip bad">siege</span>` : ""}</td><td class="r">${fmt(popOf(s))}</td><td class="r">${Math.round(s.happiness)}</td><td class="r">${["–", "Palisade", "Walls", "Castle"][s.fort]}</td></tr>`).join("")}</table>
  ${(() => { const lost = st.settlements.filter((s) => s.owner === k.id && s.controller !== k.id); return lost.length ? `<h3>Occupied by the enemy</h3>${lost.map((s) => `<div class="list-item" data-act="selSettlement" data-arg="${s.id}">${esc(s.name)} <span class="chip">${esc(kname(g, s.controller))}</span></div>`).join("")}` : ""; })()}
  `;
}

// ------------------------------------------------------------------ Military
const TEMPLATES: { id: string; name: string; kit: Kit; guns?: number; gunType?: GunType; wagons?: number }[] = [
  { id: "spear", name: "Spearmen", kit: { weapon: "spear", shield: true, armour: "light", helmet: true, mounted: false, lance: false } },
  { id: "pike", name: "Pikemen", kit: { weapon: "pike", shield: false, armour: "light", helmet: true, mounted: false, lance: false } },
  { id: "sword", name: "Sword & shield", kit: { weapon: "sword", shield: true, armour: "light", helmet: true, mounted: false, lance: false } },
  { id: "menAtArms", name: "Men-at-arms", kit: { weapon: "sword", shield: true, armour: "heavy", helmet: true, mounted: false, lance: false } },
  { id: "archers", name: "Longbowmen", kit: { weapon: "bow", shield: false, armour: "light", helmet: false, mounted: false, lance: false } },
  { id: "xbow", name: "Crossbowmen", kit: { weapon: "crossbow", shield: true, armour: "light", helmet: true, mounted: false, lance: false } },
  { id: "gun", name: "Handgunners", kit: { weapon: "handgun", shield: false, armour: "light", helmet: true, mounted: false, lance: false } },
  { id: "light", name: "Light cavalry", kit: { weapon: "sword", shield: false, armour: "light", helmet: true, mounted: true, lance: false } },
  { id: "knights", name: "Knights", kit: { weapon: "sword", shield: true, armour: "heavy", helmet: true, mounted: true, lance: true } },
  { id: "horsebow", name: "Mounted archers", kit: { weapon: "bow", shield: false, armour: "light", helmet: false, mounted: true, lance: false } },
  { id: "scouts", name: "Scouts", kit: { weapon: "none", shield: false, armour: "none", helmet: false, mounted: true, lance: false } },
  { id: "cannon", name: "Bombard battery", kit: { weapon: "none", shield: false, armour: "none", helmet: false, mounted: false, lance: false }, guns: 2, gunType: "cannon" },
  { id: "treb", name: "Siege train", kit: { weapon: "none", shield: false, armour: "none", helmet: false, mounted: false, lance: false }, guns: 2, gunType: "trebuchet" },
  { id: "wagons", name: "Supply train", kit: { weapon: "none", shield: false, armour: "none", helmet: false, mounted: false, lance: false }, wagons: 10 },
];

function formRequest(g: Game, k: Kingdom): FormationRequest {
  const mine = ownedSettlements(g.st, k.id);
  const guns = Number(F(g, "cf.guns", "0")) || 0;
  return {
    name: F(g, "cf.name", "New Company"),
    men: Math.max(0, Math.floor(Number(F(g, "cf.men", "200")) || 0)),
    kit: {
      weapon: F(g, "cf.weapon", "spear") as Weapon,
      shield: F(g, "cf.shield", "1") === "1",
      armour: F(g, "cf.armour", "light") as Armour,
      helmet: F(g, "cf.helmet", "1") === "1",
      mounted: F(g, "cf.mounted", "") === "1",
      lance: F(g, "cf.lance", "") === "1",
    },
    guns,
    gunType: guns > 0 ? (F(g, "cf.gunType", "cannon") as GunType) : null,
    wagons: Math.max(0, Number(F(g, "cf.wagons", "0")) || 0),
    ammoLoads: Number(F(g, "cf.ammo", "2")),
    base: Number(F(g, "cf.base", String(mine.find((s) => s.id === k.capital)?.id ?? mine[0]?.id ?? 0))),
    commander: F(g, "cf.cmd", "") === "" ? null : Number(F(g, "cf.cmd", "")),
  };
}

function militaryPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const t = curTab(g, "mil", "forces");
  let body = "";
  if (t === "forces") {
    const fs = st.formations.filter((f) => f.owner === k.id);
    const upkeep = fs.reduce((a, f) => a + monthlyUpkeep(f, k), 0);
    body = `<div class="stats">
      <div class="stat">${emblem("shieldInfantry", 30)}<span><small>Formations</small><b>${fs.length}</b></span></div>
      <div class="stat">${emblem("people", 30)}<span><small>Soldiers</small><b>${fmt(soldiersOf(st, k.id))}</b></span></div>
      <div class="stat">${emblem("coin", 30)}<span><small>Upkeep / month</small><b>${fmt(upkeep)}</b></span></div></div>
    ${fs.map((f) => {
      const status = f.routing ? `<span class="bad">Routing</span>` : f.embarked != null ? "At sea" : f.base != null ? (f.drilling ? "Drilling in " : "Quartered in ") + esc(st.settlements[f.base]?.name ?? "") : f.path ? `${f.order.type === "attack" ? "Attacking" : "Marching"}` : f.order.type === "siege" ? "Besieging" : "In the field";
      return `<button class="fcard ${g.view.selected.has(f.id) ? "sel" : ""}" data-act="selFormation" data-arg="${f.id}">${emblem(f.role, 38)}
        <span class="grow"><span class="row" style="flex-wrap:nowrap"><b class="grow">${esc(f.name)}</b><span class="num">${fmt(f.men)}</span></span>
        <span class="note">${ROLE_INFO[f.role].name} · ${status}</span>
        <span class="mbars"><span data-tip="Morale ${Math.round(f.morale)}"><i class="${f.morale < 30 ? "bad" : ""}" style="width:${f.morale}%"></i></span><span data-tip="Training ${Math.round(f.training)}"><i class="tr" style="width:${f.training}%"></i></span></span></span></button>`;
    }).join("")}
    ${fs.length ? `<p class="note">Green bar: morale. Blue bar: training.</p>` : `<div class="empty">You have no formations. Recruit soldiers, then create a formation.</div>`}
    <div class="row"><button class="btn primary" data-act="tab" data-arg="mil:create">${icon("plus", 14)} Create formation</button><button class="btn" data-act="tab" data-arg="mil:recruit">${icon("manpower", 14)} Recruit</button></div>`;
  } else if (t === "recruit") {
    const cap = manpowerCap(st, k), serv = serving(st, k);
    const n = F(g, "rec.n", "500");
    body = `<div class="kv">
      <span>Available manpower</span><span>${fmt(k.manpower)}</span>
      <span>Recruits awaiting equipment</span><span>${fmt(k.recruits)}</span>
      <span>Mustering</span><span>${fmt(k.mustering.reduce((a, m) => a + m.n, 0))}</span>
      <span>Serving / allowed by policy</span><span>${fmt(serv)} / ${fmt(cap)}</span>
      <span>Eligible adults</span><span>${fmt(eligibleAdults(st, k))}</span>
      <span>Recruitment mode</span><span>${k.policy.recruitMode}</span>
    </div>
    <p class="note">Recruitment takes men out of the workforce. Recruits muster for 7 days, then wait in Recruits until you equip them into a formation. Bounty: 0.5 gold per man.</p>
    <div class="row"><input type="number" min="1" step="50" data-k="rec.n" value="${esc(n)}" style="width:110px" aria-label="Men to recruit"><button class="btn primary" data-act="recruit">Recruit</button>
      <button class="btn small" data-act="recruitN" data-arg="100">100</button><button class="btn small" data-act="recruitN" data-arg="500">500</button><button class="btn small" data-act="recruitN" data-arg="1000">1000</button></div>
    ${k.mustering.length ? `<h3>Mustering</h3>${k.mustering.map((m) => `<div class="note">${fmt(m.n)} men ready in ${Math.max(0, m.day - Math.floor(st.minute / 1440))} days</div>`).join("")}` : ""}
    <p class="note">To raise more manpower, change the recruitment policy under Actions.</p>`;
  } else if (t === "create") {
    body = createFormationForm(g, k);
  } else if (t === "commanders") {
    const cs = st.commanders.filter((c) => c.owner === k.id && c.status !== "dead");
    body = `<table><tr><th>Commander</th><th class="r">Skill</th><th>Traits</th><th>Leads</th></tr>${cs.map((c) => {
      const f = st.formations.find((x) => x.id === c.formation);
      return `<tr><td>${esc(c.name)}<div class="note">Age ${c.age} · ${c.status}</div></td><td class="r">${c.skill}</td><td class="note">${c.traits.join(", ") || "–"}</td><td class="note">${f ? `<a href="#" data-act="selFormation" data-arg="${f.id}">${esc(f.name)}</a>` : "–"}</td></tr>`;
    }).join("")}</table><p class="note">Assign a commander from the formation's panel. Skill improves discipline, morale and, with traits, specific tasks.</p>`;
  } else if (t === "fleets") {
    const fl = st.fleets.filter((f) => f.owner === k.id);
    const yards = st.structures.filter((s) => s.owner === k.id && s.type === "shipyard" && s.progress >= 1);
    const q = st.shipOrders.filter((o) => o.owner === k.id);
    body = `${fl.map((f) => `<div class="list-item" data-act="selFleet" data-arg="${f.id}">${icon("ship", 14)} <b>${esc(f.name)}</b> <span class="note">${f.ships.length} ships · ${fmt(f.crew)} crew · ${f.cargo.length} formations aboard</span></div>`).join("") || `<p class="note">No fleets.</p>`}
    <h3>Shipbuilding</h3>
    ${yards.length ? `<div class="row"><select data-k="ship.type">${(Object.keys(SHIPS) as ShipType[]).map((s) => opt(s, `${SHIPS[s].name} (${fmt(SHIPS[s].gold)}g, ${SHIPS[s].wood} wood, ${SHIPS[s].crew} crew)`, F(g, "ship.type", "cog"))).join("")}</select>
      <select data-k="ship.yard">${yards.map((y) => opt(String(y.id), `Shipyard #${y.id}`, F(g, "ship.yard", String(yards[0].id)))).join("")}</select>
      <button class="btn primary" data-act="buildShip">Order ship</button></div>` : `<p class="note">Build a shipyard on your coast (Construction) to build ships.</p>`}
    ${q.map((o) => `<div class="note">${SHIPS[o.type].name}: ${o.daysLeft} days left</div>`).join("")}`;
  }
  return tabs(g, "mil", [["forces", "Formations"], ["recruit", "Recruitment"], ["create", "Create formation"], ["commanders", "Commanders"], ["fleets", "Fleets"]]) + body;
}

/** Technologies still needed before a template can be equipped (items neither unlocked nor in stock). */
function templateLocks(k: Kingdom, t: (typeof TEMPLATES)[number]): string[] {
  const need = equipmentNeeds({ men: 1, kit: t.kit, guns: t.guns ?? 0, gunType: t.gunType ?? null, wagons: t.wagons ?? 0, ammoLoads: 1 });
  const techs = new Set<string>();
  for (const item of Object.keys(need)) {
    if (!(item in EQUIP_INFO)) continue;
    if (!itemUnlocked(k.tech, item) && k.equip[item as EquipId] <= 0) for (const c of missingChain(k.tech, unlockTech(item)!.id)) techs.add(c.id);
  }
  return [...techs];
}

const TEMPLATE_GROUPS: [string, string[]][] = [
  ["Infantry", ["spear", "sword", "pike", "menAtArms"]],
  ["Missile", ["archers", "xbow", "gun"]],
  ["Cavalry", ["light", "knights", "horsebow", "scouts"]],
  ["Support", ["cannon", "treb", "wagons"]],
];

function createFormationForm(g: Game, k: Kingdom): string {
  const st = g.st;
  const tplId = F(g, "cf.tpl", "");
  const tpl = TEMPLATES.find((x) => x.id === tplId);
  const cards = TEMPLATE_GROUPS.map(([name, ids]) => `<h3>${name}</h3><div class="tiles">${ids.map((id) => {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const locks = templateLocks(k, t);
    const role = deriveRole(t.kit, t.guns ?? 0, t.gunType ?? null, t.wagons ?? 0);
    return `<button class="tile ${locks.length ? "locked" : ""} ${tplId === id ? "sel" : ""}" data-act="template" data-arg="${id}">${emblem(role, 40)}<b>${t.name}</b><small>${locks.length ? `${icon("lock", 11)} ${esc(TECH_BY_ID[locks[locks.length - 1]].name)}` : ROLE_INFO[role].name}</small>${locks.length ? `<span class="lockb">${icon("lock", 14)}</span>` : ""}</button>`;
  }).join("")}</div>`).join("");
  const head = `<div class="stats">
    <div class="stat">${emblem("people", 30)}<span><small>Recruits ready</small><b>${fmt(k.recruits)}</b></span></div>
    <div class="stat">${emblem("drill", 30)}<span><small>Mustering</small><b>${fmt(k.mustering.reduce((a, m) => a + m.n, 0))}</b></span></div>
  </div>${k.recruits < 50 ? `<div class="locked-msg">${icon("warning", 14)} Few recruits. Raise men under <a href="#" data-act="tab" data-arg="mil:recruit">Recruitment</a> first.</div>` : ""}
  <h3 class="sec">1 · Choose unit type</h3>${cards}`;
  if (!tpl && F(g, "cf.adv", "") !== "1") return `${head}<p class="note">Or <a href="#" data-act="cfAdv">compose custom equipment</a>.</p>`;
  if (tpl) {
    const locks = templateLocks(k, tpl);
    if (locks.length) return `${head}<div class="dock"><div class="row" style="flex-wrap:nowrap">${emblem(deriveRole(tpl.kit, tpl.guns ?? 0, tpl.gunType ?? null, tpl.wagons ?? 0), 46)}<div class="grow"><b class="dt">${tpl.name}</b></div></div>
      <div class="locked-msg">${icon("lock", 15)} You need to research ${listAnd(locks.map((id) => `<b>${esc(TECH_BY_ID[id].name)}</b>`))} first.</div>
      <div class="row" style="margin-top:6px"><button class="btn primary" data-act="techGoto" data-arg="${locks[locks.length - 1]}">${icon("book", 15)} Open in research</button></div></div>`;
  }

  const r = formRequest(g, k);
  const errs = checkFormation(st, k, r).filter((e) => !e.startsWith("Insufficient") && !e.startsWith("Not enough recruits"));
  const need = equipmentNeeds(r);
  const role = deriveRole(r.kit, r.guns, r.gunType, r.wagons);
  const mine = ownedSettlements(st, k.id);
  const cmds = st.commanders.filter((c) => c.owner === k.id && c.status === "active" && c.formation == null);
  const have = (item: string) => (item === "horses" || item === "stone" ? k.stock[item as "horses" | "stone"] : k.equip[item as EquipId] ?? 0);
  const nm = (item: string) => (item in EQUIP_INFO ? EQUIP_INFO[item as EquipId].plural : item[0].toUpperCase() + item.slice(1));
  const rows = [["men", r.men, k.recruits] as [string, number, number], ...Object.entries(need).map(([i, n]) => [i, n, have(i)] as [string, number, number])];
  const missing = rows.filter(([, n, h]) => h < n);
  const check = `<div class="checklist">${rows.map(([i, n, h]) => {
    const ok = h >= n;
    const fix = ok ? "" : i === "men" ? `<button class="btn small" data-act="tab" data-arg="mil:recruit">Recruit</button>`
      : i in EQUIP_INFO && itemUnlocked(k.tech, i) ? `<button class="btn small" data-act="produce" data-arg="${i}:${Math.ceil(n - h)}">Produce ${fmt(n - h)}</button>`
      : i in EQUIP_INFO ? `<button class="btn small" data-act="techGoto" data-arg="${unlockTech(i)!.id}">${icon("lock", 12)} Research</button>`
      : `<button class="btn small" data-act="section" data-arg="trade">Buy</button>`;
    return `<div class="ck ${ok ? "ok" : "no"}">${i === "men" ? emblem("people", 26) : pic(i, 26)}<span class="grow">${i === "men" ? "Recruits" : nm(i)}</span><span class="num">${fmt(Math.floor(h))} / ${fmt(n)}</span>${ok ? `<span class="good">${icon("check", 14)}</span>` : fix}</div>`;
  }).join("")}</div>`;
  const chk = (key: string, label: string, def: string) => `<label class="chip"><input type="checkbox" data-k="${key}" ${F(g, key, def) === "1" ? "checked" : ""}> ${label}</label>`;
  const adv = F(g, "cf.adv", "") === "1";
  const custom = adv ? `<div class="card">
    <div class="row"><label>Weapon<br><select data-k="cf.weapon">${(["none", "sword", "spear", "pike", "bow", "crossbow", "handgun"] as Weapon[]).map((w) => opt(w, w === "none" ? "None" : EQUIP_INFO[w].name, r.kit.weapon)).join("")}</select></label>
      <label>Armour<br><select data-k="cf.armour">${opt("none", "None", r.kit.armour)}${opt("light", "Light", r.kit.armour)}${opt("heavy", "Plate", r.kit.armour)}</select></label>
      <label>Ammunition<br><select data-k="cf.ammo">${["0", "1", "2", "3"].map((v) => opt(v, v === "0" ? "None" : `${v} load${v === "1" ? "" : "s"}`, String(r.ammoLoads))).join("")}</select></label></div>
    <div class="row" style="margin-top:6px">${chk("cf.shield", "Shield", "1")}${chk("cf.helmet", "Helmet", "1")}${chk("cf.mounted", "Horse & saddle", "")}${chk("cf.lance", "Lance & barding", "")}</div>
    <div class="row" style="margin-top:6px"><label>Guns<br><input type="number" min="0" max="40" data-k="cf.guns" value="${r.guns}" style="width:70px"></label>
      <label>Type<br><select data-k="cf.gunType">${opt("cannon", "Bombard", F(g, "cf.gunType", "cannon"))}${opt("catapult", "Mangonel", F(g, "cf.gunType", "cannon"))}${opt("trebuchet", "Trebuchet", F(g, "cf.gunType", "cannon"))}</select></label>
      <label>Wagons<br><input type="number" min="0" max="200" data-k="cf.wagons" value="${r.wagons}" style="width:70px"></label></div></div>` : "";
  const sizes = r.guns || r.wagons ? [] : [100, 250, 500, 1000];
  return `${head}
  <h3 class="sec">2 · Size and quarters</h3>
  <div class="row"><label class="grow">Name<br><input type="text" data-k="cf.name" value="${esc(r.name)}" maxlength="40" style="width:100%"></label>
    <label>Men<br><input type="number" min="1" step="10" data-k="cf.men" value="${r.men}" style="width:90px"></label></div>
  ${sizes.length ? `<div class="row" style="margin-top:4px">${sizes.map((n) => `<button class="btn small ${r.men === n ? "on" : ""}" data-act="cfMen" data-arg="${n}">${n}</button>`).join("")}<button class="btn small" data-act="cfMen" data-arg="max">All ready</button></div>` : ""}
  <div class="row" style="margin-top:6px">
    <label class="grow">Quarters<br><select data-k="cf.base" style="width:100%">${mine.map((s) => opt(String(s.id), s.name, String(r.base))).join("")}</select></label>
    <label class="grow">Commander<br><select data-k="cf.cmd" style="width:100%">${opt("", "None", F(g, "cf.cmd", ""))}${cmds.map((c) => opt(String(c.id), `${c.name} (skill ${c.skill})`, F(g, "cf.cmd", ""))).join("")}</select></label>
  </div>
  <h3 class="sec">3 · Equipment</h3>
  <div class="row" style="flex-wrap:nowrap">${emblem(role, 34)}<div class="grow"><b>${ROLE_INFO[role].name}</b><div class="note">Upkeep about ${fmt(r.men * k.policy.wage + r.guns * 15 + r.wagons * 2)} gold/month${r.guns && r.gunType ? ` · ${r.guns * CREW_PER_GUN[r.gunType]} crew` : ""}</div></div>
    <button class="btn small ${adv ? "on" : ""}" data-act="cfAdv">${icon("settings", 14)} Custom</button></div>
  ${custom}${check}
  ${errs.map((e) => `<div class="err">${esc(e)}</div>`).join("")}
  <button class="btn primary wide" data-act="createFormation" ${errs.length || missing.length ? "disabled" : ""}>${icon("flag", 15)} ${missing.length ? `Missing ${missing.length} item${missing.length > 1 ? "s" : ""}` : "Raise formation"}</button>
  <p class="note">New formations start with little training. They drill while quartered until you deploy them.</p>`;
}


// ------------------------------------------------------------------ Population
function populationPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const mine = ownedSettlements(st, k.id);
  let ch = 0, ad = 0, el = 0;
  const jobs = { farmers: 0, labourers: 0, craftsmen: 0, merchants: 0, unemployed: 0 };
  for (const s of mine) { ch += s.children; ad += s.adults; el += s.elderly; for (const j of Object.keys(jobs) as (keyof typeof jobs)[]) jobs[j] += s.jobs[j]; }
  const cap = st.settlements[k.capital] ?? mine[0];
  const ht = cap ? happinessTarget(st, k, cap) : { total: 0, parts: [] };
  const sel = Number(F(g, "pop.sel", String(cap?.id ?? 0)));
  const s = st.settlements[sel];
  return `
  <div class="kv"><span>Children</span><span>${fmt(ch)}</span><span>Adults</span><span>${fmt(ad)}</span><span>Elderly</span><span>${fmt(el)}</span><span>Serving in the army</span><span>${fmt(serving(st, k))}</span></div>
  <h3>Occupations</h3>
  <div class="kv"><span>Farmers</span><span>${fmt(jobs.farmers)}</span><span>Labourers (mines, forests)</span><span>${fmt(jobs.labourers)}</span><span>Craftsmen</span><span>${fmt(jobs.craftsmen)}</span><span>Merchants</span><span>${fmt(jobs.merchants)}</span><span>Without work</span><span class="${jobs.unemployed > ad * 0.1 ? "bad" : ""}">${fmt(jobs.unemployed)}</span></div>
  <p class="note">Jobs come from development: farms, mines, workshops and markets grow over time with investment and the settlement's focus.</p>
  <h3>Happiness in ${esc(cap?.name ?? "")}</h3>
  <div class="kv">${ht.parts.map(([n, v]) => `<span>${esc(n)}</span><span class="${v < 0 ? "bad" : v > 0 ? "good" : ""}">${signed(v, 1)}</span>`).join("")}<span><b>Target</b></span><span><b>${Math.round(ht.total)}</b></span></div>
  <h3>History</h3>
  ${lineChart([{ name: "Happiness", data: k.history.happy, color: "#4f7a32" }])}
  <h3>Settlement</h3>
  <select data-k="pop.sel">${mine.map((x) => opt(String(x.id), x.name, String(sel))).join("")}</select>
  ${s && s.controller === k.id ? `<div class="kv" style="margin-top:6px">
    <span>People</span><span>${fmt(popOf(s))}</span><span>Housing</span><span>${fmt(s.dev.housing)}</span><span>Happiness / unrest</span><span>${Math.round(s.happiness)} / ${Math.round(s.unrest)}</span>
    <span>Farms (jobs)</span><span>${fmt(s.dev.agriculture)}</span><span>Mines</span><span>${fmt(s.dev.mining)}</span><span>Forestry</span><span>${fmt(s.dev.forestry)}</span><span>Workshops</span><span>${fmt(s.dev.crafts)}</span><span>Markets</span><span>${fmt(s.dev.trade)}</span>
    <span>Food produced per day</span><span>${fmt(s.foodOut, 1)} t</span>${s.disease > 0.01 ? `<span>Disease</span><span class="bad">${pct(s.disease)}</span>` : ""}</div>
    <label>Development focus<br><select data-change="focus" data-arg="${s.id}" data-k="focus.${s.id}">${(["balanced", "agriculture", "mining", "housing", "trade", "industry", "roads", "storage"] as DevFocus[]).map((f) => opt(f, f[0].toUpperCase() + f.slice(1), s.focus)).join("")}</select></label>` : ""}`;
}

// ------------------------------------------------------------------ Economy
function economyPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const inc = Object.entries(k.ledgerLast.income).sort((a, b) => b[1] - a[1]);
  const exp = Object.entries(k.ledgerLast.expense).sort((a, b) => b[1] - a[1]);
  const ti = sum(k.ledgerLast.income), te = sum(k.ledgerLast.expense);
  const now = sum(k.ledgerNow.income) - sum(k.ledgerNow.expense);
  const slider = (key: keyof Policy, label: string, min: number, max: number, step: number, unit: string) => {
    const pend = k.pending.find((p) => p.key === key);
    const v = Number(F(g, `pol.${key}`, String(k.policy[key])));
    const prev = v !== k.policy[key] ? previewPolicy(st, k, { [key]: v }) : null;
    return `<div class="card"><div class="row"><b class="grow">${label}</b><span class="num">${v}${unit}</span></div>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-k="pol.${key}" aria-label="${label}">
      ${prev ? `<div class="note">Income ${signed(prev.incomeDelta)} /month · happiness ${signed(-prev.happyDelta * -1, 1)}${policyDelay(key, v) ? ` · takes effect after ${policyDelay(key, v)} days` : ""}</div><button class="btn small primary" data-act="applyPolicy" data-arg="${key}">Apply</button>` : ""}
      ${pend ? `<div class="note warn">Changing to ${pend.value} on day ${pend.day - Math.floor(st.minute / 1440)} from now.</div>` : ""}</div>`;
  };
  return `
  <div class="kv"><span>Treasury</span><span>${fmt(k.gold)}</span><span>Debt</span><span class="${k.debt > 0 ? "bad" : ""}">${fmt(k.debt)}</span><span>Credit limit</span><span>${fmt(debtLimit(k))}</span><span>This month so far</span><span class="${now >= 0 ? "good" : "bad"}">${signed(now)}</span></div>
  <p class="note">There is no bankruptcy: the crown borrows at 1.5% a month up to its credit limit, then wages and orders go unpaid, which hurts morale and stability. Debt is repaid automatically when the treasury exceeds 2,000.</p>
  <h3>Last month</h3>
  <table><tr><th>Income</th><th class="r">${fmt(ti)}</th></tr>${inc.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="r">${fmt(v)}</td></tr>`).join("")}</table>
  <table style="margin-top:8px"><tr><th>Expenses</th><th class="r">${fmt(te)}</th></tr>${exp.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="r">${fmt(v)}</td></tr>`).join("")}</table>
  ${lineChart([{ name: "Treasury − debt", data: k.history.gold, color: "#b0904a" }])}
  <h3>Policies</h3>
  ${slider("tax", "Taxation", 0, 40, 1, "%")}
  ${slider("publicSpending", "Public spending (alms, festivals, order)", 0, 3000, 50, " g/mo")}
  ${slider("agriInvest", "Investment in agriculture", 0, 3000, 50, " g/mo")}
  ${slider("miningInvest", "Investment in mines and forests", 0, 3000, 50, " g/mo")}
  ${slider("infraInvest", "Investment in roads, housing and storage", 0, 3000, 50, " g/mo")}
  ${slider("wage", "Military wages (× base)", 0.5, 2, 0.1, "×")}
  <div class="card"><b>Rations</b> <select data-change="rations">${opt("reduced", "Reduced (saves food, unhappy)", k.policy.rations)}${opt("normal", "Normal", k.policy.rations)}${opt("generous", "Generous (more food, happier)", k.policy.rations)}</select></div>`;
}

// ------------------------------------------------------------------ Trade
function tradePanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const goods: Good[] = [...RESOURCES, ...EQUIPMENT];
  const gsel = F(g, "trade.good", "food") as Good;
  const n = Number(F(g, "trade.n", "100")) || 0;
  const price = priceOf(st, gsel);
  const deals = st.treaties.filter((t) => t.type === "trade" && (t.a === k.id || t.b === k.id));
  const ships = st.shipments.filter((s) => s.to === k.id);
  return `
  <p class="note">Buy and sell on the open market. Large trades move prices. Purchases are delivered in 8–16 days. Your tariff (${k.policy.tariff}%) reduces what you get for exports but raises customs income.</p>
  <div class="row"><select data-k="trade.good">${goods.map((x) => opt(x, x in RES_INFO ? RES_INFO[x as ResId].name : EQUIP_INFO[x as EquipId].plural, gsel)).join("")}</select>
  <input type="number" min="1" data-k="trade.n" value="${n}" style="width:90px" aria-label="Amount"></div>
  <div class="note">Market price ${fmt(price, 2)} · buy ${fmt(price * 1.15 * n)} gold · sell ${fmt(price * 0.85 * (1 - k.policy.tariff / 400) * n)} gold · you have ${fmt(gsel in RES_INFO ? k.stock[gsel as ResId] : k.equip[gsel as EquipId])}</div>
  <div class="row" style="margin-top:6px"><button class="btn primary" data-act="buy">Buy</button><button class="btn" data-act="sell">Sell</button></div>
  ${ships.length ? `<h3>Deliveries on the way</h3>${ships.map((s) => `<div class="note">${fmt(s.amount)} ${s.res} — ${Math.ceil((s.arrive - st.minute) / 1440)} days</div>`).join("")}` : ""}
  <h3>Market prices</h3>
  <table><tr><th>Good</th><th class="r">Price</th><th class="r">Trend</th></tr>${RESOURCES.map((r) => `<tr><td>${RES_INFO[r].name}</td><td class="r">${fmt(priceOf(st, r), 2)}</td><td class="r ${(st.market[r] ?? 1) > 1.05 ? "bad" : (st.market[r] ?? 1) < 0.95 ? "good" : ""}">${pct((st.market[r] ?? 1) - 1)}</td></tr>`).join("")}</table>
  <h3>Trade agreements</h3>
  ${deals.length ? deals.map((d) => `<div class="card">${esc(kname(g, d.a))} sends ${d.terms?.amount ?? "?"} ${d.terms?.res ?? ""} per month to ${esc(kname(g, d.b))} for ${fmt(d.terms?.gold ?? 0)} gold.</div>`).join("") : `<p class="note">None. Propose agreements under Diplomacy.</p>`}
  <div class="card"><div class="row"><b class="grow">Tariff</b><span>${F(g, "pol.tariff", String(k.policy.tariff))}%</span></div>
  <input type="range" min="0" max="30" step="1" value="${F(g, "pol.tariff", String(k.policy.tariff))}" data-k="pol.tariff" aria-label="Tariff">
  ${Number(F(g, "pol.tariff", String(k.policy.tariff))) !== k.policy.tariff ? `<button class="btn small primary" data-act="applyPolicy" data-arg="tariff">Apply (30 days)</button>` : ""}</div>`;
}

// ------------------------------------------------------------------ Diplomacy
function diplomacyPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const others = st.order.filter((id) => id !== k.id && st.kingdoms[id].alive);
  const sel = F(g, "dip.sel", "");
  const sorted = [...others].sort((a, b) => {
    const wa = atWar(st, k.id, a) ? 0 : allied(st, k.id, a) ? 1 : 2, wb = atWar(st, k.id, b) ? 0 : allied(st, k.id, b) ? 1 : 2;
    return wa - wb || (k.relations[b] ?? 0) - (k.relations[a] ?? 0);
  });
  if (!sel || !st.kingdoms[sel]) {
    return `<p class="note">Select a realm. Wars and allies are listed first.</p>${sorted.map((id) => {
      const o = st.kingdoms[id];
      const rel = o.relations[k.id] ?? 0;
      return `<div class="list-item" data-act="dipSel" data-arg="${id}">${flagSvg(o.flag, 26, 25, "shield")}<span class="grow"><b>${esc(o.name)}</b><div class="note">${relationLabel(rel)} (${Math.round(rel)})${atWar(st, k.id, id) ? ` · <span class="bad">at war</span>` : ""}${allied(st, k.id, id) ? " · ally" : ""}</div></span></div>`;
    }).join("")}`;
  }
  const o = st.kingdoms[sel];
  const sm = kingdomSummary(st, sel);
  const war = warBetween(st, k.id, sel);
  const treaties = st.treaties.filter((t) => (t.a === k.id && t.b === sel) || (t.b === k.id && t.a === sel));
  const kind = F(g, "dip.kind", war ? "peace" : "nonAggression") as Proposal["kind"];
  const p = buildProposal(g, kind, sel);
  const v = evaluate(st, k.id, sel, p);
  return `
  <button class="btn small" data-act="dipSel" data-arg="">${icon("retreat", 14)} All realms</button>
  <div class="row" style="margin-top:8px">${flagSvg(o.flag, 54, 51, "shield")}<div class="grow"><h2>${esc(o.name)}</h2><div class="note">${esc(o.ruler)} · ${PERSONALITY_LABEL[o.personality]}</div></div></div>
  <div class="kv"><span>Their view of you</span><span>${relationLabel(o.relations[k.id] ?? 0)} (${Math.round(o.relations[k.id] ?? 0)})</span><span>Population</span><span>${fmt(sm.pop)}</span><span>Settlements</span><span>${sm.settlements}</span><span>Known soldiers</span><span>${fmt(Object.values(k.intel).filter((e) => e.owner === sel).reduce((a, e) => a + e.est, 0))}</span>
  ${war ? `<span>War score</span><span>${signed(warScore(st, k.id, sel))}</span>` : ""}</div>
  ${treaties.length ? `<h3>Treaties</h3>${treaties.map((t) => `<span class="chip">${PROPOSAL_NAME[t.type as Proposal["kind"]] ?? t.type}${t.until ? ` until ${fmtDate(t.until)}` : ""}</span> `).join("")}` : ""}
  <h3>Proposal</h3>
  <select data-k="dip.kind">${(war ? ["peace", "ceasefire", "prisoners"] : ["nonAggression", "access", "defensive", "alliance", "trade", "buy", "sell", "tribute", "vassal"]).map((x) => opt(x, PROPOSAL_NAME[x as Proposal["kind"]], kind)).join("")}</select>
  ${kind === "trade" || kind === "buy" || kind === "sell" ? `<div class="row" style="margin-top:6px"><select data-k="dip.res">${RESOURCES.map((r) => opt(r, RES_INFO[r].name, F(g, "dip.res", "food"))).join("")}</select><input type="number" min="1" data-k="dip.amount" value="${F(g, "dip.amount", "200")}" style="width:80px" aria-label="Amount"><input type="number" min="0" data-k="dip.gold" value="${F(g, "dip.gold", "500")}" style="width:80px" aria-label="Gold"> gold</div>` : ""}
  ${kind === "tribute" ? `<div class="row" style="margin-top:6px"><input type="number" min="1" data-k="dip.gold" value="${F(g, "dip.gold", "200")}" style="width:90px" aria-label="Gold per month"> gold per month</div>` : ""}
  ${kind === "peace" ? peaceTable(g, sel, p as PeaceTerms, strength(st, k.id) / Math.max(1, strength(st, sel))) : ""}
  <div class="card"><b class="${v.accept ? "good" : "bad"}">${v.accept ? "They are likely to accept." : "They will refuse."}</b>${v.reasons.map((r) => `<div class="note">${esc(r)}</div>`).join("")}</div>
  <button class="btn primary" data-act="propose">Send envoy</button>
  ${!war ? `<hr><button class="btn danger" data-act="declareWar" ${canDeclareWar(st, k.id, sel) ? "disabled" : ""}>${icon("swords", 15)} Declare war</button><div class="note">${esc(canDeclareWar(st, k.id, sel) ?? "Their allies will join them.")}</div>` : ""}`;
}

/** The peace table: what to demand, what it costs in treaty points and how much leverage you have. */
function peaceTable(g: Game, target: string, p: PeaceTerms, ratio: number): string {
  const st = g.st, me = st.player;
  const theirs = st.settlements.filter((s) => s.owner === target).sort((a, b) => (a.controller === me ? 0 : 1) - (b.controller === me ? 0 : 1) || popOf(b) - popOf(a));
  const held = capitalHeld(st, me, target);
  const cost = peaceCost(st, me, target, p), lev = peaceLeverage(st, me, target, ratio);
  const pctW = (v: number) => Math.max(0, Math.min(100, (v / Math.max(1, cost.total, lev.total)) * 100));
  const chip = (s: (typeof theirs)[number]) => {
    const c = peaceCost(st, me, target, { kind: "peace", cede: [s.id], gold: 0, vassal: false }).total;
    const on = !!F(g, `dip.cede.${s.id}`, "");
    return `<label class="chip ${on ? "on" : ""}"><input type="checkbox" data-k="dip.cede.${s.id}" ${on ? "checked" : ""} ${p.annex ? "disabled" : ""}> ${esc(s.name)}${s.id === st.kingdoms[target].capital ? " ★" : ""} <small>${Math.round(c)}</small></label>`;
  };
  const mine = theirs.filter((s) => s.controller === me), rest = theirs.filter((s) => s.controller !== me);
  return `<div class="treaty">
    ${held ? `<div class="card good-card">${icon("crown", 15)} <b>You hold their capital.</b> They cannot refuse annexation: the whole realm, its towns, castles and treasury can become yours.</div>` : `<p class="note">Take their capital and they must accept almost any terms, including annexation. Until then, demands are paid for with war score.</p>`}
    <label class="ck"><input type="checkbox" data-k="dip.annex" value="1" ${p.annex ? "checked" : ""}> <b>Annex the whole realm</b> <small>${theirs.length} settlements</small></label>
    ${!p.annex ? `
    <div class="lbl" style="margin-top:8px">Towns and castles you occupy <small>(cheap to demand)</small></div>
    <div class="row">${mine.length ? mine.map(chip).join("") : `<span class="note">None yet.</span>`}${mine.length ? `<button class="btn small ghost" data-act="dipCedeOcc">All occupied</button>` : ""}</div>
    <div class="lbl" style="margin-top:6px">Still theirs <small>(costly)</small></div>
    <div class="row">${rest.map(chip).join("")}</div>
    <label class="ck" style="margin-top:6px"><input type="checkbox" data-k="dip.vassal" value="1" ${p.vassal ? "checked" : ""}> Make them a vassal (10% of their income each month)</label>` : ""}
    <div class="row" style="margin-top:6px"><label class="grow">Reparations now <input type="number" data-k="dip.gold" value="${F(g, "dip.gold", "0")}" style="width:90px"> gold</label>
    ${!p.annex ? `<label class="grow">Tribute <input type="number" min="0" data-k="dip.rep" value="${F(g, "dip.rep", "0")}" style="width:80px"> /month, 5 years</label>` : ""}</div>
    <div class="balance">
      <div class="bl"><span>Your demands</span><b>${Math.round(cost.total)}</b></div><div class="bar bad"><i style="width:${pctW(cost.total)}%"></i></div>
      <div class="bl"><span>Your leverage</span><b>${Math.round(lev.total)}</b></div><div class="bar"><i style="width:${pctW(lev.total)}%"></i></div>
      <div class="note">${cost.parts.map(([n, v]) => `${esc(n)} ${Math.round(v)}`).join(" · ") || "No demands: a white peace."}</div>
    </div>
  </div>`;
}

function buildProposal(g: Game, kind: Proposal["kind"], target: string): Proposal {
  const res = F(g, "dip.res", "food") as ResId;
  const amount = Number(F(g, "dip.amount", "200")) || 0;
  const gold = Number(F(g, "dip.gold", kind === "peace" ? "0" : "500")) || 0;
  switch (kind) {
    case "trade": case "buy": case "sell": return { kind, res, amount, gold };
    case "peace": return {
      kind, cede: g.st.settlements.filter((s) => s.owner === target && F(g, `dip.cede.${s.id}`, "")).map((s) => s.id), gold,
      vassal: F(g, "dip.vassal", "") === "1", annex: F(g, "dip.annex", "") === "1", reparations: Math.max(0, Number(F(g, "dip.rep", "0")) || 0),
    };
    case "tribute": return { kind, gold };
    default: return { kind } as Proposal;
  }
}

// ------------------------------------------------------------------ Construction
function constructionPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const projects = st.structures.filter((s) => s.owner === k.id);
  const armed = g.armed?.kind === "build" ? g.armed.type : null;
  return `
  <p class="note">Choose a structure, then click the map to place it. Walls, palisades and trenches are drawn point to point: click the start, then the end. Right-click or Escape cancels.</p>
  ${(Object.keys(STRUCTS) as StructureType[]).map((t) => {
    const d = STRUCTS[t];
    const c = structureCost(t, 0, 0, d.line ? 1 : 0, 0);
    return `<div class="card ${armed === t ? "sel" : ""}"><div class="row"><b class="grow">${d.name}</b><button class="btn small ${armed === t ? "on" : ""}" data-act="build" data-arg="${t}">${armed === t ? "Placing…" : "Place"}</button></div>
      <div class="note">${esc(d.desc)}</div><div class="note">${fmt(c.gold)} gold${Object.entries(c.res).map(([r, n]) => `, ${fmt(n ?? 0)} ${r}`).join("")}, ${fmt(c.labour)} worker-days${d.line ? " per km" : ""}</div></div>`;
  }).join("")}
  <h3>Projects</h3>
  ${projects.length ? projects.map((s) => `<div class="list-item" data-act="fly" data-arg="${s.x},${s.y},20"><span class="grow">${STRUCTS[s.type].name}${s.progress < 1 ? "" : " — complete"}</span><span style="width:110px">${bar(s.progress)}</span></div>`).join("") : `<p class="note">No projects.</p>`}
  <p class="note">Builders: 120 worker-days per day per project, plus 30% of the men of any idle formation within 2 km.</p>`;
}

// ------------------------------------------------------------------ Intelligence
function intelligencePanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const intel = Object.values(k.intel).sort((a, b) => b.seen - a.seen);
  const enemies = intel.filter((e) => atWar(st, k.id, e.owner));
  const byOwner = new Map<string, { n: number; men: number; err: number }>();
  for (const e of intel) { const o = byOwner.get(e.owner) ?? { n: 0, men: 0, err: 0 }; o.n++; o.men += e.est; o.err += e.est * e.err; byOwner.set(e.owner, o); }
  return `
  <p class="note">You only see what your formations, settlements and towers can see. Estimates are less precise from afar and age once contact is lost. Scouts and watchtowers see further. Switch to the Intelligence map mode (6) to see your view.</p>
  <h3>Estimated foreign forces</h3>
  <table><tr><th>Realm</th><th class="r">Known units</th><th class="r">Est. men</th></tr>${[...byOwner].sort((a, b) => b[1].men - a[1].men).map(([o, v]) => `<tr><td>${esc(kname(g, o))}${atWar(st, k.id, o) ? ` <span class="chip bad">war</span>` : ""}</td><td class="r">${v.n}</td><td class="r">${fmt(v.men)} ±${fmt(v.err)}</td></tr>`).join("")}</table>
  <h3>Enemy sightings</h3>
  ${enemies.length ? enemies.slice(0, 60).map((e) => `<div class="list-item" data-act="fly" data-arg="${e.x},${e.y},4"><span class="grow">${icon(ROLE_INFO[e.role].icon, 14)} ~${fmt(e.est)} ${ROLE_INFO[e.role].name}<div class="note">${esc(kname(g, e.owner))} · ±${Math.round(e.err * 100)}%</div></span><span class="note">${e.visible ? `<span class="good">in sight</span>` : fmtAge(st.minute - e.seen) + " ago"}</span></div>`).join("") : `<p class="note">No enemy forces observed.</p>`}`;
}

// ------------------------------------------------------------------ Actions (policies)
function actionsPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const pv = (key: keyof Policy, def: unknown) => F(g, `pol.${key}`, String(def));
  const change: Partial<Policy> = {
    recruitMode: pv("recruitMode", k.policy.recruitMode) as Policy["recruitMode"],
    serviceRate: Number(pv("serviceRate", k.policy.serviceRate)),
    minAge: Number(pv("minAge", k.policy.minAge)), maxAge: Number(pv("maxAge", k.policy.maxAge)),
    malePct: Number(pv("malePct", k.policy.malePct)), femalePct: Number(pv("femalePct", k.policy.femalePct)),
    serviceYears: Number(pv("serviceYears", k.policy.serviceYears)),
  };
  const changed = (Object.keys(change) as (keyof Policy)[]).filter((x) => String(change[x]) !== String(k.policy[x]));
  const prev = previewPolicy(st, k, change);
  const num = (key: keyof Policy, label: string, min: number, max: number, step = 1) => `<label>${label}<br><input type="number" min="${min}" max="${max}" step="${step}" data-k="pol.${key}" value="${pv(key, k.policy[key])}" style="width:80px"></label>`;
  return `
  <h3>Manpower policy</h3>
  <p class="note">Manpower is limited by how many adults the law allows you to call up. Soldiers are taken from the workforce and lower production.</p>
  <label>Recruitment<br><select data-k="pol.recruitMode">${opt("voluntary", "Voluntary service", String(change.recruitMode))}${opt("mandatory", "Mandatory service", String(change.recruitMode))}${opt("emergency", "Emergency levy", String(change.recruitMode))}</select></label>
  <div class="row" style="margin-top:6px">${num("serviceRate", "Service rate %", 1, 60)}${num("minAge", "Min age", 14, 30)}${num("maxAge", "Max age", 30, 60)}${num("serviceYears", "Years", 1, 20)}</div>
  <div class="row" style="margin-top:6px">${num("malePct", "Men eligible %", 0, 100, 5)}${num("femalePct", "Women eligible %", 0, 100, 5)}</div>
  <div class="card"><div class="kv"><span>Manpower cap now</span><span>${fmt(prev.manpowerNow)}</span><span>Cap with changes</span><span>${fmt(prev.manpowerCap)}</span><span>Happiness effect</span><span class="${prev.happyDelta < 0 ? "bad" : ""}">${signed(prev.happyDelta, 1)}</span><span>Workforce change</span><span>${signed(prev.labourDelta)}</span></div>
  ${changed.length ? `<div class="note">Takes effect after ${Math.max(...changed.map((c) => policyDelay(c, change[c])))} days. Unpopular changes cost stability at once.</div><button class="btn primary" data-act="applyManpower">Enact</button>` : ""}</div>
  ${k.pending.length ? `<h3>Pending changes</h3>${k.pending.map((p) => `<div class="note">${p.key} → ${p.value} in ${p.day - Math.floor(st.minute / 1440)} days</div>`).join("")}` : ""}
  <h3>Emergency measures</h3>
  <div class="card"><div class="row"><b class="grow">Requisition food</b><button class="btn small" data-act="requisition">Enact</button></div><div class="note">Seize 30 days of food from the countryside. −6 stability, −5 happiness.</div></div>
  <div class="card"><div class="row"><b class="grow">Royal festival</b><button class="btn small" data-act="festival">Hold (800 g)</button></div><div class="note">+4 happiness in every settlement, +2 stability.</div></div>
  <div class="card"><div class="row"><b class="grow">Debase the coinage</b><button class="btn small" data-act="debase">Enact</button></div><div class="note">+2,500 gold now. −8 stability and prices rise 10%.</div></div>`;
}

// ------------------------------------------------------------------ Reports
function reportsPanel(g: Game, k: Kingdom): string {
  const st = g.st;
  const t = curTab(g, "rep", "notes");
  let body = "";
  if (t === "notes") {
    const cats: NoteCat[] = ["war", "military", "economy", "production", "diplomacy", "population", "construction", "event"];
    const notes = [...st.notes].reverse().slice(0, 150);
    for (const n of notes) n.read = true;
    body = `<div class="row">${cats.map((c) => `<label class="chip"><input type="checkbox" data-act="notifyCat" data-arg="${c}" data-change="notifyCat" ${st.settings.notify[c] !== false ? "checked" : ""}> ${c}</label>`).join("")}</div>
      <p class="note">Unchecked categories are still recorded here but do not pop up. Critical alerts always appear.</p>
      ${notes.map((n) => `<div class="list-item" data-act="gotoNote" data-arg="${n.id}">${icon(n.pri === 3 ? "warning" : "scroll", 14)}<span class="grow ${n.pri === 3 ? "bad" : ""}">${esc(n.text)}</span><span class="note">${fmtDate(n.t)}</span></div>`).join("") || `<p class="note">No reports yet.</p>`}`;
  } else if (t === "battles") {
    const bs = [...st.battles].filter((b) => b.sides.some((s) => s.kingdom === k.id) || b.playerSeen).reverse();
    body = bs.length ? bs.map((b) => {
      const mine = b.sides.find((s) => s.kingdom === k.id);
      const res = b.end == null ? "In progress" : b.winner === k.id ? "Victory" : mine ? (b.winner ? "Defeat" : "Indecisive") : `${kname(g, b.winner ?? "")} won`;
      return `<div class="list-item" data-act="battleReport" data-arg="${b.id}"><span class="grow"><b>${esc(b.name)}</b><div class="note">${fmtDate(b.start)} · ${b.sides.map((s) => esc(kname(g, s.kingdom))).join(" vs ")}</div></span><span class="${res === "Victory" ? "good" : res === "Defeat" ? "bad" : ""}">${res}</span></div>`;
    }).join("") : `<p class="note">No battles yet.</p>`;
  } else if (t === "chronicle") {
    body = [...st.chronicle].reverse().slice(0, 200).map((c) => `<div class="card"><div class="note">${fmtDate(c.t)}</div>${esc(c.text)}</div>`).join("") || `<p class="note">The chronicle is empty.</p>`;
  } else {
    body = `<h3>Population</h3>${lineChart([{ name: "Population", data: k.history.pop, color: "#3e6a8a" }])}
      <h3>Army</h3>${lineChart([{ name: "Soldiers", data: k.history.mil, color: "#a5281f" }])}
      <h3>Wealth</h3>${lineChart([{ name: "Treasury − debt", data: k.history.gold, color: "#b0904a" }])}
      <h3>Territory</h3>${lineChart([{ name: "Settlements", data: k.history.land, color: "#4f7a32" }])}
      <h3>Food balance per month</h3>${lineChart([{ name: "Food", data: k.history.food, color: "#7a5a36" }])}
      <h3>Record</h3><div class="kv"><span>Battles won</span><span>${k.stats.battlesWon}</span><span>Battles lost</span><span>${k.stats.battlesLost}</span><span>Enemies slain</span><span>${fmt(k.stats.killed)}</span><span>Own losses</span><span>${fmt(k.stats.lost)}</span><span>Settlements captured</span><span>${k.stats.captured}</span><span>Greatest extent</span><span>${k.stats.peakLand}</span></div>`;
  }
  return tabs(g, "rep", [["notes", "Notifications"], ["battles", "Battles"], ["chronicle", "Chronicle"], ["graphs", "Statistics"]]) + body;
}

// ------------------------------------------------------------------ Game menu
function gameMenuPanel(g: Game): string {
  const saves = listSaves();
  const p = getPrefs();
  return `
  <h3>Save</h3>
  <div class="row"><input type="text" data-k="save.name" value="${esc(F(g, "save.name", g.st.campaignName))}" maxlength="40" class="grow" aria-label="Save name"><button class="btn primary" data-act="saveNew">${icon("save", 15)} Save</button></div>
  ${saves.map((s) => `<div class="card row"><span class="grow"><b>${esc(s.name)}</b><div class="note">${esc(s.kingdom)} · ${esc(s.date)} · saved ${new Date(s.saved).toLocaleString()}</div></span>${s.id !== AUTOSAVE ? `<button class="btn small" data-act="saveOver" data-arg="${s.id}">Overwrite</button>` : ""}<button class="btn small danger" data-act="deleteSave" data-arg="${s.id}" aria-label="Delete">${icon("trash", 14)}</button></div>`).join("")}
  <h3>Settings</h3>
  <label class="chip"><input type="checkbox" data-change="pauseOnBattle" ${g.st.settings.pauseOnBattle ? "checked" : ""}> Pause when my troops enter battle</label>
  <label class="chip"><input type="checkbox" data-change="revealMap" ${p.revealMap ? "checked" : ""}> Reveal the whole map (no fog of war)</label>
  <div class="row" style="margin-top:6px">Autosave every <select data-change="autosaveDays">${["7", "30", "90", "365"].map((d) => opt(d, `${d} days`, String(g.st.settings.autosaveDays))).join("")}</select></div>
  <h3>Controls</h3>
  <div class="note">Left-drag: pan · Wheel: zoom · Click: select · Shift/Ctrl-drag: box select · Right-click: smart order (move, attack, siege, garrison) · Right-drag: form a line and facing · Space: pause · 1–8: map modes · M/A/C/D/H/R/F/P/G: orders for selected formations · Escape: cancel. On touch: tap to select, tap again on the map to order, long-press for the order menu, two fingers to zoom.</div>
  <hr><button class="btn danger" data-act="exitMenu">Exit to main menu</button>
  <div class="note">Sim speed: ${g.simMsPerDay ? fmt(g.simMsPerDay) + " ms per game day" : "–"}</div>`;
}

// ------------------------------------------------------------------ actions
const err = (g: Game, e: string | null | string[]) => { if (e && (!Array.isArray(e) || e.length)) g.note(Array.isArray(e) ? e.join(" ") : e, 2); };

export const sectionActions: Record<string, Action> = {
  ...researchActions,
  ...productionActions,
  cfAdv: (g) => { const on = g.ui.form["cf.adv"] !== "1"; g.ui.form["cf.adv"] = on ? "1" : ""; if (on && !g.ui.form["cf.tpl"]) sectionActions.template(g, "spear", document.body); },
  cfMen: (g, a) => { g.ui.form["cf.men"] = a === "max" ? String(Math.max(1, Math.floor(g.me.recruits))) : a; },
  openEvent: (g, a) => g.showEvent(Number(a)),
  selSettlement: (g, a) => { const s = g.st.settlements[Number(a)]; g.select([]); g.view.settlement = s.id; g.focus(s.x, s.y, Math.max(g.map.cam.scale, 2.5)); },
  selFormation: (g, a) => { const f = g.st.formations.find((x) => x.id === Number(a)); if (!f) return; g.select([f.id]); if (f.embarked == null) g.focus(f.x, f.y, Math.max(g.map.cam.scale, 4)); },
  selFleet: (g, a) => { const f = g.st.fleets.find((x) => x.id === Number(a)); if (!f) return; g.select([]); g.view.fleet = f.id; g.focus(f.x, f.y, Math.max(g.map.cam.scale, 2)); },
  recruit: (g) => err(g, recruit(g.st, g.me, Number(g.ui.form["rec.n"] ?? 500))),
  recruitN: (g, a) => err(g, recruit(g.st, g.me, Number(a))),
  template: (g, a) => {
    const t = TEMPLATES.find((x) => x.id === a)!;
    const f = g.ui.form;
    f["cf.tpl"] = a;
    f["cf.weapon"] = t.kit.weapon; f["cf.shield"] = t.kit.shield ? "1" : ""; f["cf.armour"] = t.kit.armour; f["cf.helmet"] = t.kit.helmet ? "1" : "";
    f["cf.mounted"] = t.kit.mounted ? "1" : ""; f["cf.lance"] = t.kit.lance ? "1" : ""; f["cf.guns"] = String(t.guns ?? 0); f["cf.gunType"] = t.gunType ?? "cannon"; f["cf.wagons"] = String(t.wagons ?? 0);
    f["cf.men"] = t.guns ? String(t.guns * CREW_PER_GUN[t.gunType!]) : t.wagons ? "40" : Number(f["cf.men"] ?? 0) >= 50 ? f["cf.men"] : "250";
    f["cf.ammo"] = t.kit.weapon === "bow" || t.kit.weapon === "crossbow" || t.kit.weapon === "handgun" || t.gunType === "cannon" ? "2" : "0";
    const n = g.st.formations.filter((x) => x.owner === g.st.player).length + 1;
    f["cf.name"] = `${t.name} ${roman(n)}`;
  },
  createFormation: (g) => {
    const r = createFormation(g.st, g.me, formRequest(g, g.me));
    if (Array.isArray(r)) err(g, r);
    else { g.note(`${r.name} formed with ${fmt(r.men)} men. It drills in ${g.st.settlements[r.base!]?.name}.`); g.select([r.id]); g.ui.form["cf.name"] = ""; }
  },
  buildShip: (g) => err(g, orderShip(g.st, g.me, (g.ui.form["ship.type"] ?? "cog") as ShipType, Number(g.ui.form["ship.yard"] ?? g.st.structures.find((s) => s.owner === g.st.player && s.type === "shipyard")?.id))),
  focus: (g, v, e) => { const s = g.st.settlements[Number(e.dataset.arg)]; if (s && s.controller === g.st.player) s.focus = v as DevFocus; },
  applyPolicy: (g, a) => {
    const key = a as keyof Policy;
    const v = Number(g.ui.form[`pol.${key}`]);
    const d = setPolicy(g.st, g.me, key, v as never);
    g.note(d ? `Policy change scheduled: takes effect in ${d} days.` : "Policy changed.");
  },
  rations: (g, v) => { const d = setPolicy(g.st, g.me, "rations", v as Policy["rations"]); g.note(d ? `Rations change in ${d} days.` : "Rations changed."); },
  buy: (g) => err(g, buyGoods(g.st, g.me, (g.ui.form["trade.good"] ?? "food") as Good, Number(g.ui.form["trade.n"] ?? 100))),
  sell: (g) => err(g, sellGoods(g.st, g.me, (g.ui.form["trade.good"] ?? "food") as Good, Number(g.ui.form["trade.n"] ?? 100))),
  dipSel: (g, a) => { g.ui.form["dip.sel"] = a; delete g.ui.form["dip.kind"]; for (const key of Object.keys(g.ui.form)) if (key.startsWith("dip.cede.") || key === "dip.annex" || key === "dip.vassal" || key === "dip.rep") delete g.ui.form[key]; g.ui.form["dip.gold"] = "0"; },
  dipCedeOcc: (g) => { const to = g.ui.form["dip.sel"]; for (const s of g.st.settlements) if (s.owner === to && s.controller === g.st.player) g.ui.form[`dip.cede.${s.id}`] = "1"; },
  propose: (g) => {
    const to = g.ui.form["dip.sel"];
    const kind = (g.ui.form["dip.kind"] ?? (warBetween(g.st, g.st.player, to) ? "peace" : "nonAggression")) as Proposal["kind"];
    const v = propose(g.st, g.world, g.st.player, to, buildProposal(g, kind, to));
    modal(v.accept ? "Proposal accepted" : "Proposal refused", `<p>${esc(kname(g, to))} ${v.accept ? "accepts" : "refuses"}: ${PROPOSAL_NAME[kind]}.</p>${v.reasons.map((r) => `<p class="note">${esc(r)}</p>`).join("")}`);
  },
  declareWar: (g) => {
    const to = g.ui.form["dip.sel"];
    confirmBox("Declare war", `Declare war on ${esc(kname(g, to))}? Their allies will join them, and breaking treaties damages your reputation.`, "Declare war", () => err(g, declareWar(g.st, g.st.player, to)), true);
  },
  build: (g, a) => { g.armed = g.armed?.kind === "build" && g.armed.type === a ? null : { kind: "build", type: a }; g.view.placement = null; if (g.armed && (window.innerWidth < 900)) g.ui.openSection(null); },
  applyManpower: (g) => {
    const keys: (keyof Policy)[] = ["recruitMode", "serviceRate", "minAge", "maxAge", "malePct", "femalePct", "serviceYears"];
    for (const key of keys) {
      const raw = g.ui.form[`pol.${key}`];
      if (raw == null) continue;
      const v = key === "recruitMode" ? raw : Number(raw);
      if (String(v) !== String(g.me.policy[key])) setPolicy(g.st, g.me, key, v as never);
    }
    g.note("Manpower law enacted. Changes take effect after the stated delay.");
  },
  requisition: (g) => {
    const k = g.me;
    k.stock.food += foodNeedPerDay(g.st, k) * 30; k.stability = Math.max(0, k.stability - 6);
    for (const s of g.st.settlements) if (s.controller === k.id) s.happiness = Math.max(0, s.happiness - 5);
    g.note("Food requisitioned. The peasants grumble.");
  },
  festival: (g) => {
    const k = g.me;
    if (k.gold < 800) { err(g, "Not enough gold: a festival costs 800."); return; }
    k.gold -= 800; k.ledgerNow.expense["Public spending"] = (k.ledgerNow.expense["Public spending"] ?? 0) + 800;
    for (const s of g.st.settlements) if (s.controller === k.id) s.happiness = Math.min(100, s.happiness + 4);
    k.stability = Math.min(100, k.stability + 2);
    g.note("The realm celebrates.");
  },
  debase: (g) => {
    confirmBox("Debase the coinage", "Mint lighter coins for 2,500 gold now? Stability −8, and prices rise 10%.", "Debase", () => {
      const k = g.me;
      k.gold += 2500; k.stability = Math.max(0, k.stability - 8);
      for (const key of Object.keys(g.st.market)) g.st.market[key] *= 1.1;
      for (const r of RESOURCES) g.st.market[r] = (g.st.market[r] ?? 1) * 1.1;
    }, true);
  },
  notifyCat: (g, v, e) => { g.st.settings.notify[e.dataset.arg as NoteCat] = v === "1"; },
  battleReport: (g, a) => showBattleReport(g, Number(a)),
  saveNew: (g) => { const e = saveGame(g.st, newSlotId(), g.ui.form["save.name"] ?? g.st.campaignName); g.note(e ?? "Game saved.", e ? 2 : 1); },
  saveOver: (g, a) => confirmBox("Overwrite save", "Replace this save with the current game?", "Overwrite", () => { const e = saveGame(g.st, a, g.ui.form["save.name"] ?? g.st.campaignName); g.note(e ?? "Game saved.", e ? 2 : 1); g.ui.dirtyPanel = true; g.ui.tick(); }),
  deleteSave: (g, a) => confirmBox("Delete save", "Delete this save permanently?", "Delete", () => { deleteSave(a); g.ui.dirtyPanel = true; g.ui.tick(); }, true),
  pauseOnBattle: (g, v) => { g.st.settings.pauseOnBattle = v === "1"; },
  revealMap: (g, v) => { const p = getPrefs(); p.revealMap = v === "1"; setPrefs(p); g.view.revealAll = p.revealMap; g.map.dirty = true; },
  autosaveDays: (g, v) => { g.st.settings.autosaveDays = Number(v); },
  exitMenu: (g) => confirmBox("Exit to main menu", "Unsaved progress since the last save will be lost. The game autosaves regularly.", "Exit", () => g.exitToMenu()),
};

function roman(n: number): string {
  const m: [number, string][] = [[50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let s = "";
  for (const [v, r] of m) while (n >= v) { s += r; n -= v; }
  return s;
}

export { trainingCap };
