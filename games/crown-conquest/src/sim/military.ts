// Recruitment, formation creation, training, reorganisation and upkeep.

import type { EquipId } from "../data/goods";
import { CREW_PER_GUN, ROLE_INFO, SHAPES, WEAPONS, baseSpeed, deriveRole, isCavalry, type GunType, type Kit, type Shape } from "../data/units";
import type { Formation, GameState, Kingdom } from "./types";
import { fmt } from "../core/format";

export function makeFormation(st: GameState, owner: string, name: string, men: number, kit: Kit, guns: number, gunType: GunType | null, wagons: number): Formation {
  const role = deriveRole(kit, guns, gunType, wagons);
  const f: Formation = {
    id: st.nextId++, owner, name, role, men, kit, guns, gunType, wagons, ammo: 0, ammoMax: 0, quality: 1,
    training: 0, exp: 0, morale: 60, fatigue: 0, supply: 10, health: 100, x: 0, y: 0, facing: 0,
    shape: isCavalry(role) ? "wedge" : role === "archers" || role === "crossbowmen" ? "line" : "line",
    order: { type: "hold" }, path: null, fire: "atWill", fireTarget: null, drilling: false, routing: false, dugIn: 0,
    commander: null, base: null, embarked: null, kills: 0, battles: 0, lastCombat: -1e9, startMen: men, battleId: null, unpaidDays: 0,
  };
  f.ammoMax = ammoNeed(f, 2);
  st.formations.push(f);
  return f;
}

export function ammoItem(f: Pick<Formation, "kit" | "gunType" | "guns">): EquipId | "stone" | null {
  if (f.guns > 0) return f.gunType === "cannon" ? "cannonShot" : "stone";
  if (f.kit.weapon === "bow") return "arrows";
  if (f.kit.weapon === "crossbow") return "bolts";
  if (f.kit.weapon === "handgun") return "shot";
  return null;
}

/** Ammunition units for a full load. Loads = sheaves per soldier, or rounds of 10 per gun / 3. */
export function ammoNeed(f: Pick<Formation, "kit" | "gunType" | "guns" | "men">, loads: number): number {
  const item = ammoItem(f);
  if (!item) return 0;
  if (f.guns > 0) return f.guns * loads * 3;
  return f.men * loads;
}

export interface FormationRequest {
  name: string;
  men: number;
  kit: Kit;
  guns: number;
  gunType: GunType | null;
  wagons: number;
  ammoLoads: number;
  base: number;
  commander: number | null;
}

/** Lists every missing requirement. Empty list = can create. */
export function checkFormation(st: GameState, k: Kingdom, r: FormationRequest): string[] {
  const errs: string[] = [];
  const need = equipmentNeeds(r);
  if (r.men <= 0) errs.push("A formation needs at least one soldier.");
  if (r.men > k.recruits) errs.push(`Not enough recruits: need ${fmt(r.men)}, have ${fmt(k.recruits)}. Recruit more in Military → Recruitment.`);
  for (const [item, n] of Object.entries(need)) {
    const have = item === "horses" || item === "stone" ? k.stock[item as "horses" | "stone"] : k.equip[item as EquipId];
    if (n > have) errs.push(`Insufficient ${item === "horses" ? "horses" : item === "stone" ? "stone" : item}: need ${fmt(n)}, have ${fmt(Math.floor(have))}.`);
  }
  if (r.guns > 0 && r.gunType && r.men < r.guns * CREW_PER_GUN[r.gunType]) errs.push(`Missing artillery crews: ${r.guns} ${r.gunType}s need ${r.guns * CREW_PER_GUN[r.gunType]} crew.`);
  if (r.wagons > 0 && r.men < r.wagons * 2) errs.push(`Each wagon needs 2 drivers: need ${r.wagons * 2} men.`);
  const s = st.settlements[r.base];
  if (!s || s.controller !== k.id) errs.push("The formation must be raised in a settlement you control.");
  if (r.name.trim().length === 0) errs.push("Give the formation a name.");
  return errs;
}

export function equipmentNeeds(r: Pick<FormationRequest, "men" | "kit" | "guns" | "gunType" | "wagons" | "ammoLoads">): Record<string, number> {
  const n: Record<string, number> = {};
  const add = (k: string, v: number) => { if (v > 0) n[k] = (n[k] ?? 0) + v; };
  const fighters = r.guns > 0 || r.wagons > 0 ? 0 : r.men;
  if (r.kit.weapon !== "none") add(r.kit.weapon, fighters);
  if (r.kit.shield) add("shield", fighters);
  if (r.kit.armour === "light") add("lightArmour", r.men);
  if (r.kit.armour === "heavy") add("heavyArmour", r.men);
  if (r.kit.helmet) add("helmet", r.men);
  if (r.kit.mounted) { add("horses", fighters); add("saddle", fighters); }
  if (r.kit.lance) add("cavalryKit", fighters);
  if (r.guns > 0 && r.gunType) add(r.gunType, r.guns);
  if (r.wagons > 0) { add("wagon", r.wagons); add("horses", r.wagons * 2); }
  const item = ammoItem({ kit: r.kit, gunType: r.gunType, guns: r.guns });
  if (item) add(item, ammoNeed({ kit: r.kit, gunType: r.gunType, guns: r.guns, men: fighters || r.men }, r.ammoLoads));
  return n;
}

export function createFormation(st: GameState, k: Kingdom, r: FormationRequest): Formation | string[] {
  const errs = checkFormation(st, k, r);
  if (errs.length) return errs;
  for (const [item, n] of Object.entries(equipmentNeeds(r))) {
    if (item === "horses" || item === "stone") k.stock[item] -= n;
    else k.equip[item as EquipId] -= n;
  }
  k.recruits -= r.men;
  const f = makeFormation(st, k.id, r.name.trim(), r.men, r.kit, r.guns, r.gunType, r.wagons);
  const s = st.settlements[r.base];
  f.base = s.id;
  f.x = s.x + ((f.id % 7) - 3) * 0.4;
  f.y = s.y + ((f.id % 5) - 2) * 0.4;
  f.ammoMax = ammoNeed(f, Math.max(1, r.ammoLoads));
  f.ammo = ammoNeed(f, r.ammoLoads);
  f.quality = equipmentQuality(k);
  f.training = 5;
  f.morale = 55;
  f.supply = 10;
  f.drilling = true;
  if (r.commander != null) assignCommander(st, f, r.commander);
  return f;
}

export function equipmentQuality(k: Kingdom): number {
  return 1 + (k.tech.includes("steel") ? 0.1 : 0) + (k.tech.includes("fluted") ? 0.05 : 0);
}

export function assignCommander(st: GameState, f: Formation, cid: number | null): void {
  for (const c of st.commanders) if (c.formation === f.id) c.formation = null;
  f.commander = null;
  if (cid == null) return;
  const c = st.commanders.find((x) => x.id === cid);
  if (!c || c.owner !== f.owner || c.status !== "active") return;
  const prev = st.formations.find((x) => x.id === c.formation);
  if (prev) prev.commander = null;
  c.formation = f.id;
  f.commander = c.id;
}

export function trainingCap(st: GameState, k: Kingdom, f: Formation): number {
  let cap = 70;
  if (k.tech.includes("drill")) cap += 10;
  if (f.base != null && st.structures.some((s) => s.owner === k.id && s.type === "trainingGround" && s.progress >= 1 && Math.hypot(s.x - st.settlements[f.base!].x, s.y - st.settlements[f.base!].y) < 25)) cap += 10;
  return cap;
}

/** Daily drill. Training approaches a cap; only combat raises experience. */
export function dailyTraining(st: GameState, f: Formation): void {
  const k = st.kingdoms[f.owner];
  if (!f.drilling || f.routing || f.path) return;
  if (f.base == null) { f.drilling = false; return; }
  const cap = trainingCap(st, k, f);
  const rate = 0.022 * (k.tech.includes("drill") ? 1.25 : 1) * (st.structures.some((s) => s.owner === k.id && s.type === "barracks" && s.progress >= 1 && f.base != null && Math.hypot(s.x - st.settlements[f.base].x, s.y - st.settlements[f.base].y) < 25) ? 1.3 : 1);
  if (f.training < cap) f.training = Math.min(cap, f.training + (cap - f.training) * rate + 0.05);
  f.fatigue = Math.min(100, f.fatigue + 4);
}

export function recruit(st: GameState, k: Kingdom, n: number): string | null {
  n = Math.floor(n);
  if (n <= 0) return "Choose how many to recruit.";
  if (n > k.manpower) return `Not enough available manpower: ${fmt(k.manpower)} available. Change recruitment policy in Actions.`;
  const cost = n * 0.5;
  if (k.gold < cost) return `Not enough gold: the muster bounty costs ${fmt(cost)} gold.`;
  k.gold -= cost;
  addLedger(k, "expense", "Recruitment bounties", cost);
  k.manpower -= n;
  drawFromPopulation(st, k, n);
  k.mustering.push({ n, day: Math.floor(st.minute / 1440) + 7 });
  return null;
}

/** Recruits leave civilian life: removed from settlement adults proportionally. */
export function drawFromPopulation(st: GameState, k: Kingdom, n: number): void {
  const mine = st.settlements.filter((s) => s.owner === k.id && s.controller === k.id);
  const total = mine.reduce((a, s) => a + s.adults, 0);
  if (total <= 0) return;
  let left = n;
  mine.forEach((s, i) => {
    const take = i === mine.length - 1 ? left : Math.min(left, Math.round((n * s.adults) / total));
    s.adults -= take;
    left -= take;
  });
}

export function disband(st: GameState, f: Formation): void {
  const k = st.kingdoms[f.owner];
  returnEquipment(k, f, f.men);
  k.demob.push({ n: f.men, day: Math.floor(st.minute / 1440) + 30 });
  removeFormation(st, f);
}

export function returnEquipment(k: Kingdom, f: Formation, men: number): void {
  const fighters = f.guns > 0 || f.wagons > 0 ? 0 : men;
  const kit = f.kit;
  if (kit.weapon !== "none") k.equip[kit.weapon] += fighters;
  if (kit.shield) k.equip.shield += fighters;
  if (kit.armour === "light") k.equip.lightArmour += men;
  if (kit.armour === "heavy") k.equip.heavyArmour += men;
  if (kit.helmet) k.equip.helmet += men;
  if (kit.mounted) { k.stock.horses += fighters; k.equip.saddle += fighters; }
  if (kit.lance) k.equip.cavalryKit += fighters;
  if (men === f.men) {
    if (f.guns > 0 && f.gunType) k.equip[f.gunType] += f.guns;
    if (f.wagons > 0) { k.equip.wagon += f.wagons; k.stock.horses += f.wagons * 2; }
    const a = ammoItem(f);
    if (a === "stone") k.stock.stone += Math.floor(f.ammo);
    else if (a) k.equip[a] += Math.floor(f.ammo);
  }
}

export function removeFormation(st: GameState, f: Formation): void {
  for (const c of st.commanders) if (c.formation === f.id) c.formation = null;
  st.formations = st.formations.filter((x) => x !== f);
  for (const fl of st.fleets) fl.cargo = fl.cargo.filter((id) => id !== f.id);
}

export function splitFormation(st: GameState, f: Formation, men: number): Formation | string {
  if (f.guns > 0 || f.wagons > 0) return "Artillery and logistics trains cannot be split.";
  men = Math.floor(men);
  if (men <= 0 || men >= f.men) return "Choose a number between 1 and the formation size minus one.";
  const g = makeFormation(st, f.owner, `${f.name} (detachment)`, men, { ...f.kit }, 0, null, 0);
  const share = men / f.men;
  g.ammo = Math.floor(f.ammo * share); f.ammo -= g.ammo;
  g.ammoMax = Math.floor(f.ammoMax * share); f.ammoMax -= g.ammoMax;
  Object.assign(g, { quality: f.quality, training: f.training, exp: f.exp, morale: f.morale, fatigue: f.fatigue, supply: f.supply, health: f.health, base: f.base, shape: f.shape, facing: f.facing, drilling: f.drilling });
  g.x = f.x + Math.cos(f.facing + Math.PI / 2) * 0.15; g.y = f.y + Math.sin(f.facing + Math.PI / 2) * 0.15;
  f.men -= men;
  return g;
}

export function canMerge(a: Formation, b: Formation): string | null {
  if (a.owner !== b.owner) return "Different owners.";
  if (a.role !== b.role || JSON.stringify(a.kit) !== JSON.stringify(b.kit) || a.gunType !== b.gunType) return "Only formations with identical equipment can merge.";
  if (Math.hypot(a.x - b.x, a.y - b.y) > 2) return "Formations must be within 2 km of each other.";
  if (a.routing || b.routing) return "Routing formations cannot merge.";
  return null;
}

export function mergeFormations(st: GameState, a: Formation, b: Formation): string | null {
  const e = canMerge(a, b);
  if (e) return e;
  const n = a.men + b.men;
  const w = (x: number, y: number) => (x * a.men + y * b.men) / n;
  a.training = w(a.training, b.training); a.exp = w(a.exp, b.exp); a.morale = w(a.morale, b.morale);
  a.fatigue = w(a.fatigue, b.fatigue); a.supply = w(a.supply, b.supply); a.quality = w(a.quality, b.quality); a.health = w(a.health, b.health);
  a.men = n; a.guns += b.guns; a.wagons += b.wagons; a.ammo += b.ammo; a.ammoMax += b.ammoMax;
  if (a.commander == null && b.commander != null) { const c = b.commander; assignCommander(st, b, null); assignCommander(st, a, c); }
  removeFormation(st, b);
  return null;
}

/** Reinforce from recruits and inventory. New men dilute training and experience. */
export function reinforce(st: GameState, f: Formation, men: number): string | null {
  const k = st.kingdoms[f.owner];
  if (f.base == null) return "Formations can only be reinforced while quartered in a settlement.";
  const need = equipmentNeeds({ men, kit: f.kit, guns: 0, gunType: null, wagons: 0, ammoLoads: 0 });
  if (men > k.recruits) return `Not enough recruits: need ${fmt(men)}, have ${fmt(k.recruits)}.`;
  for (const [item, n] of Object.entries(need)) {
    const have = item === "horses" ? k.stock.horses : k.equip[item as EquipId];
    if (n > have) return `Insufficient ${item}: need ${fmt(n)}, have ${fmt(have)}.`;
  }
  for (const [item, n] of Object.entries(need)) { if (item === "horses") k.stock.horses -= n; else k.equip[item as EquipId] -= n; }
  k.recruits -= men;
  const tot = f.men + men;
  f.training = (f.training * f.men + 5 * men) / tot;
  f.exp = (f.exp * f.men) / tot;
  f.men = tot;
  f.startMen = Math.max(f.startMen, tot);
  return null;
}

export function resupplyAmmo(k: Kingdom, f: Formation): number {
  const item = ammoItem(f);
  if (!item) return 0;
  const want = Math.max(0, f.ammoMax - f.ammo);
  const have = item === "stone" ? k.stock.stone : k.equip[item];
  const take = Math.floor(Math.min(want, have));
  if (take <= 0) return 0;
  if (item === "stone") k.stock.stone -= take; else k.equip[item] -= take;
  f.ammo += take;
  return take;
}

/** Footprint in km: [width, depth]. */
export function footprint(f: Formation): [number, number] {
  const sh = SHAPES[f.shape];
  const cav = isCavalry(f.role);
  if (f.guns > 0) return [Math.max(0.03, f.guns * 0.018), 0.04];
  if (f.wagons > 0) return [0.04, Math.max(0.05, f.wagons * 0.012)];
  if (f.shape === "square") { const side = Math.sqrt(f.men) * 1.1 / 1000; return [Math.max(0.02, side), Math.max(0.02, side)]; }
  const depth = Math.min(sh.depth, Math.max(1, f.men / 8));
  const files = f.men / depth;
  const w = (files * sh.spacing * (cav ? 2.4 : 1)) / 1000;
  const d = (depth * (cav ? 3.2 : 1.6) * (f.shape === "loose" || f.shape === "skirmish" ? 2 : 1)) / 1000;
  return [Math.max(0.02, w), Math.max(0.006, d)];
}

/** km per hour in the current situation. */
export function speedKmh(f: Formation, tactical: boolean, k: Kingdom): number {
  const b = baseSpeed(f.role);
  let s = tactical ? b.tactical : b.march / 24;
  if (f.guns > 0 && f.gunType === "cannon" && k.tech.includes("bronze")) s *= 1.4;
  if (tactical) s *= SHAPES[f.shape].speed;
  else if (f.shape === "column") s *= 1.1;
  if (f.kit.armour === "heavy" && !f.kit.mounted) s *= 0.9;
  s *= 1 - Math.max(0, f.fatigue - 40) / 120;
  if (f.supply <= 0) s *= 0.75;
  if (f.routing) s *= 1.3;
  return s;
}

export function monthlyUpkeep(f: Formation, k: Kingdom): number {
  const wage = 1 * k.policy.wage;
  let c = f.men * wage;
  if (f.kit.mounted) c += f.men * 0.4;
  if (f.guns > 0) c += f.guns * (f.gunType === "cannon" ? 4 : 2);
  c += f.wagons * 0.5;
  if (f.drilling) c += f.men * 0.15;
  return c;
}

export function addLedger(k: Kingdom, side: "income" | "expense", key: string, v: number): void {
  const l = k.ledgerNow[side];
  l[key] = (l[key] ?? 0) + v;
}

export function describeFormation(f: Formation): string {
  const parts: string[] = [ROLE_INFO[f.role].name];
  if (f.guns > 0) parts.push(`${f.guns} ${f.gunType}${f.guns > 1 ? "s" : ""}`);
  const kit = f.kit;
  const eq = [kit.weapon !== "none" ? kit.weapon : "", kit.shield ? "shield" : "", kit.armour !== "none" ? `${kit.armour} armour` : "", kit.helmet ? "helmet" : "", kit.mounted ? "horse" : "", kit.lance ? "lance" : ""].filter(Boolean);
  if (eq.length) parts.push(eq.join(", "));
  return parts.join(" · ");
}

export const weaponOf = (f: Formation) => WEAPONS[f.kit.weapon];
export type { Shape };
