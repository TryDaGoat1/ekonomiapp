// Context panel for the current selection: formations (with the order bar), settlements, fleets,
// battles and intelligence sightings.

import { breached } from "../sim/walls";
import { fmtAge } from "../core/calendar";
import { fmt, pct } from "../core/format";
import { ROLE_INFO, SHAPES, WEAPONS, isCavalry, isRanged, type Shape } from "../data/units";
import type { Game } from "../game/game";
import { simpleOrder } from "../game/orders";
import { emblem } from "../render/emblems";
import { flagSvg } from "../render/flags";
import { icon } from "../render/icons";
import { moraleCap } from "../sim/battle";
import { supplyCapacity, supplySource, surrenderChance } from "../sim/control";
import { burn, canTreat, demandSurrender, orderStorm, plunder, plunderLoot, setLevy, stormCheck } from "../sim/war";
import { atWar, popOf } from "../sim/economy";
import { assignCommander, canMerge, disband, mergeFormations, monthlyUpkeep, reinforce, resupplyAmmo, speedKmh, splitFormation, trainingCap } from "../sim/military";
import { SHIPS, disembark, embark, fleetCargo, fleetPower } from "../sim/naval";
import type { Formation } from "../sim/types";
import { WEATHER_INFO, weatherAt } from "../sim/weather";
import { TERRAIN_NAME } from "../world/world";
import { confirmBox, esc, modal } from "./dom";
import { showBattleReport } from "./reports";
import type { Action } from "./ui";

const ORDERS: { id: string; name: string; icon: string; key: string; tip: string; armed?: boolean }[] = [
  { id: "move", name: "Move", icon: "move", key: "M", tip: "Move to a point. Right-drag on the map to set a line and facing.", armed: true },
  { id: "attack", name: "Attack", icon: "sword", key: "A", tip: "Attack an enemy formation.", armed: true },
  { id: "charge", name: "Charge", icon: "charge", key: "C", tip: "Charge an enemy: strong impact, tiring, risky against braced spears.", armed: true },
  { id: "defend", name: "Defend", icon: "shield", key: "D", tip: "Hold this area and engage enemies that come within 1.2 km." },
  { id: "hold", name: "Hold", icon: "hold", key: "H", tip: "Hold position, turn to face threats, do not pursue." },
  { id: "fortify", name: "Fortify", icon: "fortify", key: "F", tip: "Dig in over hours: earthworks give cover." },
  { id: "patrol", name: "Patrol", icon: "patrol", key: "P", tip: "Click waypoints on the map, then click Patrol again to start.", armed: true },
  { id: "retreat", name: "Retreat", icon: "retreat", key: "R", tip: "Withdraw away from the enemy in good order." },
  { id: "regroup", name: "Regroup", icon: "flag", key: "G", tip: "Rest and restore order and morale." },
  { id: "pursue", name: "Pursue", icon: "target", key: "", tip: "Chase a fleeing enemy.", armed: true },
  { id: "follow", name: "Follow", icon: "soldiers", key: "", tip: "Follow a friendly formation.", armed: true },
  { id: "guard", name: "Guard", icon: "guard", key: "", tip: "Protect a friendly formation and engage its attackers.", armed: true },
  { id: "siege", name: "Siege", icon: "castle", key: "", tip: "Besiege an enemy settlement. With siege kits or a breach, the army assaults.", armed: true },
  { id: "garrison", name: "Garrison", icon: "tower", key: "", tip: "Enter one of your settlements and quarter there.", armed: true },
  { id: "face", name: "Face", icon: "up", key: "", tip: "Click on the map to turn toward that point.", armed: true },
];

export function renderContext(g: Game): string {
  const st = g.st, v = g.view;
  const sel = st.formations.filter((f) => v.selected.has(f.id));
  if (sel.length) return sel.length === 1 ? formationCtx(g, sel[0]) : groupCtx(g, sel);
  if (v.fleet != null) { const fl = st.fleets.find((f) => f.id === v.fleet); if (fl) return fleetCtx(g, fl); }
  if (v.settlement != null) return settlementCtx(g, v.settlement);
  if (g.ui.input.ghost != null) return ghostCtx(g, g.ui.input.ghost);
  return "";
}

const head = (title: string, sub: string, lead = "") => `<header>${lead}<div class="t"><h2>${title}</h2><div class="sub">${sub}</div></div><button class="btn icon small mobile-only" data-act="ctxMini" aria-label="Collapse">${icon("down", 14)}</button><button class="btn icon small" data-act="deselect" aria-label="Close">${icon("close", 14)}</button></header>`;

const ORDER_GROUPS: { name: string; ids: string[]; extra?: boolean }[] = [
  { name: "Move", ids: ["move", "patrol", "garrison"] },
  { name: "Fight", ids: ["attack", "charge", "siege"] },
  { name: "Stance", ids: ["defend", "hold", "fortify", "retreat", "regroup"] },
  { name: "More", ids: ["pursue", "follow", "guard", "face"], extra: true },
];

function orderBar(g: Game, own: boolean): string {
  if (!own) return "";
  const armed = g.armed?.kind === "order" ? g.armed.type : g.armed?.kind === "patrol" ? "patrol" : null;
  const more = g.ui.form["ctx.more"] === "1" || ORDER_GROUPS[3].ids.includes(armed ?? "");
  const btn = (id: string) => { const o = ORDERS.find((x) => x.id === id)!; return `<button class="btn ${armed === o.id ? "armed" : ""}" data-act="order" data-arg="${o.id}" data-tip="${esc(o.tip)}${o.key ? ` (${o.key})` : ""}">${icon(o.icon, 17)}<span>${o.name}</span></button>`; };
  return `<div class="ogroups">${ORDER_GROUPS.filter((gr) => !gr.extra || more).map((gr) => `<div class="og"><span class="ogl">${gr.name}</span><div class="orders">${gr.ids.map(btn).join("")}</div></div>`).join("")}
    <button class="btn small ghost" data-act="ctxMore">${icon(more ? "up" : "down", 13)} ${more ? "Fewer orders" : "More orders"}</button></div>
  ${shootBar(g)}
  ${armed ? `<div class="armed-msg">${icon("target", 14)} ${armed === "patrol" ? `Tap waypoints on the map (${g.armed?.kind === "patrol" ? g.armed.pts.length : 0} set), then press Patrol again.` : "Now tap the target on the map. Escape cancels."}</div>` : ""}`;
}

/** Area fire for archers, crossbowmen, handgunners and guns: choose circle or line, then place it on the map. */
function shootBar(g: Game): string {
  const fs = g.selectedFormations().filter((f) => isRanged(f.role));
  if (!fs.length) return "";
  const aiming = g.armed?.kind === "shoot" ? g.armed.shape : null;
  const firing = fs.some((f) => f.barrage);
  const guns = fs.some((f) => f.guns > 0);
  return `<div class="og"><span class="ogl">Shoot</span><div class="orders">
    <button class="btn ${aiming === "circle" ? "armed" : ""}" data-act="shoot" data-arg="circle" data-tip="Rain ${guns ? "shot" : "arrows"} on a circle you place on the map. More shooters cover a larger circle${guns ? "; guns hit a small spot hard and break walls" : ""}. Your own men in it are hit too.">${icon("target", 17)}<span>Circle</span></button>
    <button class="btn ${aiming === "line" ? "armed" : ""}" data-act="shoot" data-arg="line" data-tip="Shoot along a line facing your shooters, e.g. the front of an enemy formation.">${icon("move", 17)}<span>Line</span></button>
    ${firing ? `<button class="btn" data-act="shootStop" data-tip="Stop the area fire; they shoot at will again.">${icon("close", 17)}<span>Stop</span></button>` : ""}
  </div></div>
  ${aiming ? `<div class="armed-msg">${icon("target", 14)} Place the red ${aiming} on the map${guns ? " (on a wall to breach it)" : ""}. Escape cancels.</div>` : ""}`;
}

/** Labelled bar with a value, 0..max. */
const meter = (label: string, v: number, max: number, text: string, cls = "") => `<div class="meter ${cls}"><span class="ml">${label}</span><span class="mb"><i style="width:${Math.max(0, Math.min(100, (v / Math.max(1e-9, max)) * 100)).toFixed(0)}%"></i></span><span class="mv">${text}</span></div>`;

function formationCtx(g: Game, f: Formation): string {
  const st = g.st;
  const k = st.kingdoms[f.owner];
  const own = f.owner === st.player;
  const cmd = st.commanders.find((c) => c.id === f.commander);
  if (!own) {
    const e = st.kingdoms[st.player].intel[f.id];
    return head(esc(f.name), `${esc(k?.name ?? "")} · ${ROLE_INFO[f.role].name}`, k ? flagSvg(k.flag, 26, 25, "shield") : "") + `<div class="body">
      <div class="kv"><span>Estimated strength</span><span>~${fmt(e?.est ?? f.men)} (±${Math.round((e?.err ?? 0.3) * 100)}%)</span><span>Type</span><span>${ROLE_INFO[f.role].name}</span><span>Stance</span><span>${atWar(st, st.player, f.owner) ? `<span class="bad">Enemy</span>` : "Not at war"}</span><span>State</span><span>${f.routing ? "Routing" : "In order"}</span></div>
      <p class="note">Exact numbers, training and morale of foreign troops are unknown. Closer observers and scouts give better estimates.</p>
      ${g.view.selected.size ? "" : ""}</div>`;
  }
  const w = WEAPONS[f.kit.weapon];
  const sup = supplySource(st, g.world, f);
  const terrain = TERRAIN_NAME[g.world.terrainAt(f.x, f.y)];
  const weather = WEATHER_INFO[weatherAt(st.weatherSeed, f.x, f.y, st.minute)].name;
  const kit = [f.kit.weapon !== "none" ? f.kit.weapon : "", f.kit.shield ? "shield" : "", f.kit.armour !== "none" ? `${f.kit.armour} armour` : "", f.kit.helmet ? "helmet" : "", f.kit.mounted ? "horse" : "", f.kit.lance ? "lance" : "", f.guns ? `${f.guns} ${f.gunType}${f.guns > 1 ? "s" : ""}` : "", f.wagons ? `${f.wagons} wagons` : ""].filter(Boolean).join(", ");
  const status = f.routing ? `<span class="bad">Routing</span>` : f.embarked != null ? "Embarked" : f.base != null ? `${f.drilling ? "Drilling" : "Quartered"} in ${esc(st.settlements[f.base]?.name ?? "")}` : `${f.order.type[0].toUpperCase()}${f.order.type.slice(1)}${f.path ? " (on the march)" : ""}`;
  const free = st.commanders.filter((c) => c.owner === st.player && c.status === "active" && (c.formation == null || c.formation === f.id));
  return head(esc(f.name), `${ROLE_INFO[f.role].name} · ${status}`, emblem(f.role, 36)) + `<div class="body">
    ${orderBar(g, true)}
    <div class="row"><label class="grow">Formation <select data-change="shape">${(Object.keys(SHAPES) as Shape[]).map((s) => `<option value="${s}" ${f.shape === s ? "selected" : ""}>${SHAPES[s].name}</option>`).join("")}</select></label>
    ${isRanged(f.role) ? `<label>Fire <select data-change="fire"><option value="atWill" ${f.fire === "atWill" ? "selected" : ""}>At will</option><option value="hold" ${f.fire === "hold" ? "selected" : ""}>Hold fire</option></select></label>` : ""}</div>
    <div class="note">${esc(SHAPES[f.shape].desc)}</div>
    <div class="meters">
      ${meter("Men", f.men, Math.max(f.men, f.startMen), fmt(f.men))}
      ${meter("Morale", f.morale, 100, `${Math.round(f.morale)}`, f.morale < 30 ? "bad" : "good")}
      ${meter("Training", f.training, 100, `${Math.round(f.training)}`, "tr")}
      ${meter("Fatigue", f.fatigue, 100, `${Math.round(f.fatigue)}`, f.fatigue > 60 ? "bad" : "warn")}
      ${meter("Supplies", f.supply, supplyCapacity(f, k), `${f.supply.toFixed(1)} d`, f.supply < 3 ? "bad" : "")}
      ${f.ammoMax ? meter("Ammo", f.ammo, f.ammoMax, fmt(f.ammo), f.ammo < f.ammoMax * 0.2 ? "bad" : "") : ""}
    </div>
    <div class="note ${sup.inSupply ? "" : "bad"}">${icon("supply", 13)} ${esc(sup.why)} · ${Math.round(speedKmh(f, false, k) * 24)} km/day · ${terrain}, ${weather.toLowerCase()}</div>
    <button class="btn small ghost" data-act="ctxDet">${icon(g.ui.form["ctx.det"] === "1" ? "up" : "down", 13)} ${g.ui.form["ctx.det"] === "1" ? "Hide details" : "All details"}</button>
    ${g.ui.form["ctx.det"] === "1" ? `<div class="kv" style="margin-top:6px">
      <span>Training cap</span><span>${trainingCap(st, k, f)}</span>
      <span>Morale cap</span><span>${Math.round(moraleCap(f))}</span>
      <span>Experience</span><span>${Math.round(f.exp)}</span>
      <span>Supplies carried</span><span>${f.supply.toFixed(1)} / ${Math.round(supplyCapacity(f, k))} days</span>
      <span>Equipment</span><span>${esc(kit) || "none"}</span>
      <span>Quality</span><span>${pct(f.quality)}</span>
      <span>Battle speed</span><span>${speedKmh(f, true, k).toFixed(1)} km/h</span>
      ${w.range ? `<span>Range</span><span>${Math.round(w.range * 1000)} m</span>` : ""}
      <span>Dug in</span><span>${pct(f.dugIn)}</span>
      <span>Kills / battles</span><span>${fmt(f.kills)} / ${f.battles}</span>
      <span>Upkeep</span><span>${fmt(monthlyUpkeep(f, k))} gold/month</span>
    </div>` : ""}
    <h3>Command</h3>
    <div class="row"><select data-change="commander" aria-label="Commander"><option value="">No commander</option>${free.map((c) => `<option value="${c.id}" ${c.id === f.commander ? "selected" : ""}>${esc(c.name)} (skill ${c.skill}${c.traits.length ? ", " + c.traits.join(", ") : ""})</option>`).join("")}</select></div>
    ${cmd ? `<div class="note">${esc(cmd.name)}, age ${cmd.age}, skill ${cmd.skill}.</div>` : ""}
    <h3>Organisation</h3>
    <div class="row">
      ${f.base != null ? `<button class="btn small ${f.drilling ? "on" : ""}" data-act="drill">${icon("flag", 14)} ${f.drilling ? "Drilling" : "Drill"}</button>` : ""}
      <button class="btn small" data-act="resupply">${icon("supply", 14)} Resupply ammo</button>
      <button class="btn small" data-act="split">${icon("split", 14)} Split</button>
      <button class="btn small" data-act="mergeNear">${icon("merge", 14)} Merge nearby</button>
      ${f.base != null ? `<button class="btn small" data-act="reinforce">${icon("plus", 14)} Reinforce</button>` : ""}
      <button class="btn small" data-act="rename">${icon("rename", 14)} Rename</button>
      ${nearFleet(g, f) ? `<button class="btn small" data-act="embark">${icon("ship", 14)} Embark</button>` : ""}
      <button class="btn small danger" data-act="disband">${icon("disband", 14)} Disband</button>
    </div></div>`;
}

function nearFleet(g: Game, f: Formation) {
  return g.st.fleets.find((fl) => fl.owner === f.owner && Math.hypot(fl.x - f.x, fl.y - f.y) < 8);
}

function groupCtx(g: Game, fs: Formation[]): string {
  const own = fs.filter((f) => f.owner === g.st.player);
  const men = fs.reduce((a, f) => a + f.men, 0);
  const avg = (fn: (f: Formation) => number) => fs.reduce((a, f) => a + fn(f) * f.men, 0) / Math.max(1, men);
  return head(`${fs.length} formations`, `${fmt(men)} men`) + `<div class="body">
    ${orderBar(g, own.length > 0)}
    <div class="row"><label class="grow">Formation <select data-change="shape"><option value="">Set all…</option>${(Object.keys(SHAPES) as Shape[]).map((s) => `<option value="${s}">${SHAPES[s].name}</option>`).join("")}</select></label></div>
    <div class="kv" style="margin-top:6px"><span>Average training</span><span>${Math.round(avg((f) => f.training))}</span><span>Average morale</span><span>${Math.round(avg((f) => f.morale))}</span><span>Average fatigue</span><span>${Math.round(avg((f) => f.fatigue))}</span></div>
    <table style="margin-top:6px">${fs.map((f) => `<tr class="list-item" data-act="selOne" data-arg="${f.id}"><td>${icon(ROLE_INFO[f.role].icon, 14)} ${esc(f.name)}</td><td class="r">${fmt(f.men)}</td><td class="r ${f.morale < 30 ? "bad" : ""}">${Math.round(f.morale)}</td></tr>`).join("")}</table>
    <div class="row" style="margin-top:6px"><button class="btn small" data-act="mergeSel">${icon("merge", 14)} Merge identical</button><button class="btn small" data-act="resupply">${icon("supply", 14)} Resupply ammo</button>${nearFleet(g, fs[0]) ? `<button class="btn small" data-act="embark">${icon("ship", 14)} Embark</button>` : ""}</div></div>`;
}

function settlementCtx(g: Game, id: number): string {
  const st = g.st;
  const s = st.settlements[id];
  if (!s) return "";
  const own = st.kingdoms[s.owner], ctl = st.kingdoms[s.controller];
  const mine = s.controller === st.player;
  const capital = Object.values(st.kingdoms).some((k) => k.capital === s.id && k.alive);
  const here = st.formations.filter((f) => f.owner === st.player && f.base === s.id);
  const enemy = atWar(st, st.player, s.controller);
  return head(`${esc(s.name)}${capital ? " ★" : ""}`, `${s.kind[0].toUpperCase()}${s.kind.slice(1)} of ${esc(own?.name ?? s.owner)}${s.owner !== s.controller ? ` · held by ${esc(ctl?.name ?? s.controller)}` : ""}`, ctl ? flagSvg(ctl.flag, 26, 25, "shield") : "") + `<div class="body">
    <div class="kv">
      <span>Population</span><span>${mine || g.view.revealAll ? fmt(popOf(s)) : "~" + fmt(Math.round(popOf(s) / 1000) * 1000)}</span>
      <span>Fortifications</span><span>${["None", "Palisade", "Stone walls", "Castle"][s.fort]}${s.wallMax ? ` (${pct(s.wallHp / s.wallMax)})` : ""}</span>
      <span>Garrison</span><span>${mine || g.view.revealAll ? fmt(s.garrison) : "unknown"}</span>
      ${mine ? `<span>Happiness / unrest</span><span>${Math.round(s.happiness)} / ${Math.round(s.unrest)}</span><span>Focus</span><span>${s.focus}</span><span>Food per day</span><span>${fmt(s.foodOut, 1)} t</span><span>Port</span><span>${s.port ? "Yes" : "No"}</span>` : ""}
      ${s.siegeBy ? `<span>Siege</span><span class="bad">by ${esc(st.kingdoms[s.siegeBy]?.name ?? s.siegeBy)}, day ${Math.round(s.siegeDays)}</span><span>Garrison food</span><span>${Math.round(s.garrisonFood)} days</span>` : ""}
      ${s.occupation > 0 ? `<span>Occupation</span><span class="warn">${Math.round(s.occupation)}%</span>` : ""}
      ${enemy && s.siegeBy === st.player ? `<span>Surrender chance / day</span><span>${pct(surrenderChance(st, s, st.player), 1)}</span>` : ""}
    </div>
    ${here.length ? `<h3>Quartered here</h3>${here.map((f) => `<div class="list-item" data-act="selOne" data-arg="${f.id}">${icon(ROLE_INFO[f.role].icon, 14)} <span class="grow">${esc(f.name)}</span> ${fmt(f.men)}</div>`).join("")}<button class="btn small" data-act="selectQuartered" data-arg="${s.id}">Select all</button>` : ""}
    ${enemy ? siegeBox(g, s) : ""}
    ${mine ? occupationBox(g, s) : ""}
    ${mine ? `<div class="row"><button class="btn small" data-act="section" data-arg="population">Manage</button><button class="btn small" data-act="section" data-arg="military">Recruit</button></div>` : ""}</div>`;
}

function siegeBox(g: Game, s: import("../sim/types").Settlement): string {
  const st = g.st, me = st.player;
  const walls = s.wallMax > 0 && s.wallHp > 0;
  const breach = breached(s);
  if (s.siegeBy !== me) {
    return `<p class="note">${walls ? `Its walls keep your troops out. Lay siege (Siege order or right-click with formations selected), then starve the garrison, bombard the walls with catapults, trebuchets or cannon, or storm them with siege kits.` : `No standing walls: march in with the Siege order and the town falls once the garrison is beaten.`}</p>`;
  }
  const why = stormCheck(st, s, me);
  const storming = s.stormBy === me && st.minute < (s.stormUntil ?? 0);
  const day = Math.floor(st.minute / 1440);
  const guns = st.formations.filter((f) => f.owner === me && f.guns > 0 && Math.hypot(f.x - s.x, f.y - s.y) < 2).reduce((a, f) => a + f.guns, 0);
  return `<h3>Siege</h3><div class="meters">
      ${s.wallMax ? meter("Walls", s.wallHp, s.wallMax, breach ? "Breached" : pct(s.wallHp / s.wallMax), breach ? "bad" : "") : ""}
      ${meter("Food", s.garrisonFood, 30, `${Math.round(s.garrisonFood)} d`, s.garrisonFood < 10 ? "bad" : "")}
    </div>
    <div class="note">${guns ? `${guns} siege guns firing on the walls.` : walls ? "No siege guns in range: bring catapults, trebuchets or cannon within 1 km to breach the walls." : ""} ${breach ? "Troops with the Siege order assault through the breach." : ""}</div>
    <div class="row" style="margin-top:6px">
      <button class="btn small ${storming ? "on" : ""}" data-act="storm" data-arg="${s.id}" ${why ? `disabled title="${esc(why)}"` : ""}>${icon("swords", 14)} ${storming ? "Storming…" : breach ? "Storm the breach" : "Escalade"}</button>
      <button class="btn small" data-act="parley" data-arg="${s.id}" ${(s.parleyAt ?? -1) === day ? "disabled" : ""}>${icon("flag", 14)} Demand surrender</button>
    </div>${why ? `<div class="note">${esc(why)}</div>` : ""}`;
}

function occupationBox(g: Game, s: import("../sim/types").Settlement): string {
  const st = g.st, me = st.player;
  if (s.owner === me && s.core === me) return s.levy ? `<div class="row"><button class="btn small on" data-act="levy" data-arg="${s.id}">War levy on · lift it</button></div>` : "";
  const sacked = s.sackedAt != null && st.minute - s.sackedAt < 1440 * 365;
  const burned = s.burnedAt != null && st.minute - s.burnedAt < 1440 * 730;
  if (burned) return `<p class="note bad">The town lies in ashes.</p>`;
  const busy = canTreat(st, s, me);
  return `<h3>Conquered town</h3>
    <p class="note">${s.owner !== me ? "You hold it by force; a peace treaty can make it yours." : "Taken in war."} How it is treated is remembered by its people and their former lord.</p>
    <div class="row">
      <button class="btn small ${s.levy ? "on" : ""}" data-act="levy" data-arg="${s.id}" ${busy ? "disabled" : ""} data-tip="About twice the usual tax; happiness falls every day">${icon("coin", 14)} ${s.levy ? "War levy on" : "War levy"}</button>
      <button class="btn small" data-act="plunder" data-arg="${s.id}" ${busy || sacked ? "disabled" : ""} data-tip="Gold and goods now; people die or flee">${icon("chest", 14)} ${sacked ? "Sacked" : `Plunder (~${fmt(plunderLoot(s))} gold)`}</button>
      <button class="btn small danger" data-act="burn" data-arg="${s.id}" ${busy ? "disabled" : ""}>${icon("fire", 14)} Burn down</button>
    </div>${busy ? `<div class="note">${esc(busy)}</div>` : ""}`;
}

function fleetCtx(g: Game, fl: import("../sim/types").Fleet): string {
  const st = g.st;
  const own = fl.owner === st.player;
  const used = fl.cargo.reduce((a, id) => a + (st.formations.find((f) => f.id === id)?.men ?? 0), 0);
  const types = new Map<string, number>();
  for (const s of fl.ships) types.set(s.type, (types.get(s.type) ?? 0) + 1);
  return head(`${icon("ship", 16)} ${esc(fl.name)}`, `${esc(st.kingdoms[fl.owner]?.name ?? "")} · ${fl.order}`) + `<div class="body">
    <div class="kv"><span>Ships</span><span>${[...types].map(([t, n]) => `${n} ${SHIPS[t as keyof typeof SHIPS].name}`).join(", ")}</span>
    ${own ? `<span>Crew</span><span>${fmt(fl.crew)}</span><span>Cargo</span><span>${fmt(used)} / ${fmt(fleetCargo(fl))} men</span><span>Strength</span><span>${fmt(fleetPower(st, fl), 1)}</span><span>Morale</span><span>${Math.round(fl.morale)}</span>` : ""}</div>
    ${own ? `<div class="orders"><button class="btn ${g.armed?.kind === "order" && g.armed.type === "fleetMove" ? "armed" : ""}" data-act="fleetOrder" data-arg="fleetMove">${icon("move", 16)}Move</button><button class="btn ${g.armed?.kind === "order" && g.armed.type === "blockade" ? "armed" : ""}" data-act="fleetOrder" data-arg="blockade">${icon("castle", 16)}Blockade</button><button class="btn" data-act="fleetHold">${icon("hold", 16)}Hold</button>${fl.cargo.length ? `<button class="btn" data-act="disembark">${icon("down", 16)}Land troops</button>` : ""}</div>
    ${fl.cargo.length ? `<h3>Aboard</h3>${fl.cargo.map((id) => st.formations.find((f) => f.id === id)).filter(Boolean).map((f) => `<div class="note">${esc(f!.name)} · ${fmt(f!.men)}</div>`).join("")}` : `<p class="note">To embark troops, move formations within 8 km of the fleet and press Embark in their panel.</p>`}` : ""}</div>`;
}

function ghostCtx(g: Game, id: number): string {
  const e = g.st.kingdoms[g.st.player].intel[id];
  if (!e) return "";
  return head(`Sighting: ${ROLE_INFO[e.role].name}`, esc(g.st.kingdoms[e.owner]?.name ?? e.owner)) + `<div class="body"><div class="kv"><span>Estimated men</span><span>~${fmt(e.est)} ±${Math.round(e.err * 100)}%</span><span>Last seen</span><span>${fmtAge(g.st.minute - e.seen)} ago</span></div><p class="note">This is the last known position. The force may have moved since.</p></div>`;
}

// ------------------------------------------------------------------ actions
const sel = (g: Game) => g.selectedFormations();
export const contextActions: Record<string, Action> = {
  storm: (g, a) => { const s = g.st.settlements[Number(a)]; const r = s ? orderStorm(g.st, s, g.st.player) : ""; g.note(r || `Assault on ${s.name} ordered for the next 12 hours.`, r ? 2 : 1); },
  parley: (g, a) => { const s = g.st.settlements[Number(a)]; if (!s) return; const r = demandSurrender(g.st, g.world, s, g.st.player); g.note(r || `${s.name} surrendered.`, r ? 2 : 3); g.map.dirty = true; },
  levy: (g, a) => { const s = g.st.settlements[Number(a)]; if (!s) return; const r = setLevy(g.st, s, g.st.player, !s.levy); if (r) g.note(r, 2); },
  plunder: (g, a) => {
    const s = g.st.settlements[Number(a)]; if (!s) return;
    confirmBox("Plunder", `Sack ${esc(s.name)}? You gain about ${fmt(plunderLoot(s))} gold and goods, but a tenth of its people die or flee and its former lord will not forget.`, "Plunder", () => { const r = plunder(g.st, s, g.st.player); g.note(r || `${s.name} was sacked.`, r ? 2 : 1); g.ui.contextDirty = true; }, true);
  },
  burn: (g, a) => {
    const s = g.st.settlements[Number(a)]; if (!s) return;
    confirmBox("Burn the town", `Burn ${esc(s.name)} to the ground? It is plundered first; then walls and houses are destroyed and most people are gone. Every realm will think less of you.`, "Burn it", () => { const r = burn(g.st, s, g.st.player); if (r) g.note(r, 2); g.map.dirty = true; g.ui.contextDirty = true; }, true);
  },
  shoot: (g, a) => { g.armed = g.armed?.kind === "shoot" && g.armed.shape === a ? null : { kind: "shoot", shape: a === "line" ? "line" : "circle" }; if (!g.armed) g.view.aim = null; },
  shootStop: (g) => { for (const f of sel(g)) f.barrage = null; g.map.dirty = true; },
  ctxMore: (g) => { g.ui.form["ctx.more"] = g.ui.form["ctx.more"] === "1" ? "" : "1"; },
  ctxDet: (g) => { g.ui.form["ctx.det"] = g.ui.form["ctx.det"] === "1" ? "" : "1"; },
  deselect: (g) => { g.select([]); g.view.settlement = null; g.view.fleet = null; g.ui.input.ghost = null; g.armed = null; },
  ctxMini: (g) => { g.ui.contextMini = !g.ui.contextMini; },
  selOne: (g, a) => { g.select([Number(a)]); const f = g.st.formations.find((x) => x.id === Number(a)); if (f) g.focus(f.x, f.y); },
  selectQuartered: (g, a) => g.select(g.st.formations.filter((f) => f.owner === g.st.player && f.base === Number(a)).map((f) => f.id)),
  order: (g, a) => {
    const fs = sel(g);
    if (!fs.length) return;
    if (a === "patrol") {
      if (g.armed?.kind === "patrol") {
        const pts = g.armed.pts;
        g.armed = null;
        if (pts.length) { for (const f of fs) { f.order = { type: "patrol", points: pts.map((p) => [p[0], p[1]] as [number, number]), patrolIdx: 0 }; f.path = null; f.base = null; f.drilling = false; } g.note(`Patrolling ${pts.length} waypoints.`); }
      } else g.armed = { kind: "patrol", pts: [] };
      return;
    }
    const o = ORDERS.find((x) => x.id === a);
    if (o?.armed) { g.armed = g.armed?.kind === "order" && g.armed.type === a ? null : { kind: "order", type: a as "move" }; return; }
    simpleOrder(fs, a as "hold" | "defend" | "fortify" | "retreat" | "regroup");
    if (a === "defend" || a === "hold" || a === "fortify") for (const f of fs) f.drilling = false;
    g.map.dirty = true;
  },
  shape: (g, v) => {
    if (!v) return;
    for (const f of sel(g)) {
      if (v === "shieldWall" && !f.kit.shield) { g.note(`${f.name} has no shields for a shield wall.`, 2); continue; }
      if (v === "wedge" && !isCavalry(f.role)) { g.note(`Only cavalry can form a wedge.`, 2); continue; }
      if (v === "spearWall" && !(f.kit.weapon === "spear" || f.kit.weapon === "pike")) { g.note(`${f.name} needs spears or pikes for a spear formation.`, 2); continue; }
      f.shape = v as Shape;
    }
    g.map.dirty = true;
  },
  fire: (g, v) => { for (const f of sel(g)) f.fire = v as Formation["fire"]; },
  commander: (g, v) => { const f = sel(g)[0]; if (f) assignCommander(g.st, f, v ? Number(v) : null); },
  drill: (g) => { for (const f of sel(g)) if (f.base != null) f.drilling = !f.drilling; },
  resupply: (g) => {
    let n = 0;
    for (const f of sel(g)) {
      const near = f.base != null || g.st.settlements.some((s) => s.controller === f.owner && Math.hypot(s.x - f.x, s.y - f.y) < 5) || g.st.formations.some((w) => w.owner === f.owner && w.wagons > 0 && Math.hypot(w.x - f.x, w.y - f.y) < 3);
      if (!near) { g.note(`${f.name} must be in a settlement or next to a supply train to resupply.`, 2); continue; }
      n += resupplyAmmo(g.me, f);
    }
    g.note(n ? `Issued ${fmt(n)} units of ammunition.` : "No ammunition was issued (none needed or none in store).");
  },
  split: (g) => {
    const f = sel(g)[0];
    if (!f) return;
    const m = modal("Split formation", `<p>How many men leave ${esc(f.name)}?</p><input type="number" id="splitN" min="1" max="${f.men - 1}" value="${Math.floor(f.men / 2)}" style="width:120px">`, [
      { label: "Cancel", act: () => {} },
      { label: "Split", cls: "primary", act: () => { const n = Number((m.root.querySelector("#splitN") as HTMLInputElement).value); const r = splitFormation(g.st, f, n); if (typeof r === "string") { g.note(r, 2); return false; } g.select([f.id, r.id]); return true; } },
    ]);
  },
  mergeNear: (g) => {
    const f = sel(g)[0];
    if (!f) return;
    const other = g.st.formations.find((x) => x !== f && !canMerge(f, x));
    if (!other) { g.note("No identical formation within 2 km to merge with.", 2); return; }
    const e = mergeFormations(g.st, f, other);
    g.note(e ?? `${other.name} merged into ${f.name}.`, e ? 2 : 1);
  },
  mergeSel: (g) => {
    const fs = sel(g);
    let merged = 0;
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      if (!g.st.formations.includes(fs[i]) || !g.st.formations.includes(fs[j])) continue;
      if (!mergeFormations(g.st, fs[i], fs[j])) merged++;
    }
    g.note(merged ? `${merged} merge${merged > 1 ? "s" : ""} done.` : "Only formations with identical equipment within 2 km can merge.", merged ? 1 : 2);
  },
  reinforce: (g) => {
    const f = sel(g)[0];
    if (!f) return;
    const m = modal("Reinforce", `<p>Add recruits to ${esc(f.name)}. Each needs the formation's equipment. Recruits available: ${fmt(g.me.recruits)}.</p><input type="number" id="reinN" min="1" value="${Math.min(g.me.recruits, Math.max(0, f.startMen - f.men)) || 50}" style="width:120px">`, [
      { label: "Cancel", act: () => {} },
      { label: "Reinforce", cls: "primary", act: () => { const e = reinforce(g.st, f, Number((m.root.querySelector("#reinN") as HTMLInputElement).value)); if (e) { g.note(e, 2); return false; } return true; } },
    ]);
  },
  rename: (g) => {
    const f = sel(g)[0];
    if (!f) return;
    const m = modal("Rename formation", `<input type="text" id="renN" maxlength="40" value="${esc(f.name)}" style="width:100%">`, [
      { label: "Cancel", act: () => {} },
      { label: "Rename", cls: "primary", act: () => { const v = (m.root.querySelector("#renN") as HTMLInputElement).value.trim(); if (v) f.name = v; } },
    ]);
  },
  disband: (g) => {
    const fs = sel(g);
    if (!fs.length) return;
    confirmBox("Disband", `Disband ${fs.length > 1 ? `${fs.length} formations` : esc(fs[0].name)}? Equipment returns to the stores and the men return home over 30 days.`, "Disband", () => { for (const f of fs) disband(g.st, f); g.select([]); }, true);
  },
  embark: (g) => {
    const fs = sel(g);
    const fl = fs.length ? nearFleet(g, fs[0]) : undefined;
    if (!fl) return;
    const e = embark(g.st, fl, fs.map((f) => f.id));
    g.note(e ?? `Embarked on ${fl.name}.`, e ? 2 : 1);
    if (!e) { g.select([]); g.view.fleet = fl.id; }
  },
  fleetOrder: (g, a) => { g.armed = g.armed?.kind === "order" && g.armed.type === a ? null : { kind: "order", type: a as "fleetMove" }; },
  fleetHold: (g) => { const fl = g.st.fleets.find((f) => f.id === g.view.fleet); if (fl) { fl.path = null; fl.order = "hold"; fl.target = null; } },
  disembark: (g) => { const fl = g.st.fleets.find((f) => f.id === g.view.fleet); if (!fl) return; const e = disembark(g.st, g.world, fl); g.note(e ?? "Troops landed.", e ? 2 : 1); },
  battle: (g, a) => showBattleReport(g, Number(a)),
};
