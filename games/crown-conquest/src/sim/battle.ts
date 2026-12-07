// Real-time movement and combat of formations on the continuous map.
// Formation-level simulation: casualties, morale, fatigue and ammunition per time step.

import { ARMOUR_VALUE, GUNS, SHAPES, WEAPONS, isCavalry, isRanged, ROLE_INFO } from "../data/units";
import { clamp } from "../core/format";
import { T, type World } from "../world/world";
import { atWar } from "./economy";
import { footprint, speedKmh, removeFormation, ammoItem } from "./military";
import type { Battle, Commander, Formation, GameState } from "./types";
import { canSee } from "./vision";
import { settlementGrid } from "./control";
import { WEATHER_INFO, weatherAt, mudAt } from "./weather";
import { daylight } from "../core/calendar";
import { Rng } from "../core/rng";
import { pushFx, type FxKind } from "./fx";
import { barriersNear, damageTownWall, hitPerShot, townWall, distSeg, damageBuiltWall, detour, firstBlock, gateOpen, insideTown, insidePoly, townWalled, type Crossing, type Waypoint } from "./walls";

const TAU = Math.PI * 2;
export const angDiff = (a: number, b: number): number => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

interface Ctx {
  st: GameState;
  world: World;
  dt: number;
  byId: Map<number, Formation>;
  hash: Map<number, Formation[]>;
  cmd: Map<number, Commander>;
  rng: Rng;
  combatThisStep: Set<number>;
  wars: Set<string>;
}

const HB = 3; // km bucket
const hkey = (x: number, y: number) => Math.floor(x / HB) * 8192 + Math.floor(y / HB);

function near(ctx: Ctx, x: number, y: number, r: number, fn: (f: Formation) => void): void {
  const b = Math.ceil(r / HB);
  const cx = Math.floor(x / HB), cy = Math.floor(y / HB);
  for (let dx = -b; dx <= b; dx++)
    for (let dy = -b; dy <= b; dy++) {
      const l = ctx.hash.get((cx + dx) * 8192 + cy + dy);
      if (l) for (const f of l) fn(f);
    }
}

export function proficiency(f: Formation): number {
  return 0.4 + 0.5 * (f.training / 100) + 0.35 * (f.exp / 100);
}

export function discipline(f: Formation, c?: Commander): number {
  return clamp(0.25 + f.training / 220 + f.exp / 180 + (c ? c.skill * 0.015 : 0), 0.2, 1.1);
}

function cmdMod(c: Commander | undefined, kind: "attack" | "defense" | "morale" | "charge"): number {
  if (!c) return 1;
  let m = 1 + (kind === "attack" ? c.skill * 0.008 : kind === "defense" ? c.skill * 0.006 : 0);
  const has = (t: Commander["traits"][number]) => c.traits.includes(t);
  if (has("strategist")) m += 0.04;
  if (kind === "attack" && has("reckless")) m += 0.08;
  if (kind === "defense" && has("reckless")) m -= 0.08;
  if (kind === "defense" && has("defensive")) m += 0.1;
  if (kind === "attack" && has("cautious")) m -= 0.05;
  if (kind === "morale" && has("inspiring")) m -= 0.15;
  if (kind === "morale" && has("cautious")) m -= 0.08;
  if (kind === "charge" && has("cavalry")) m += 0.12;
  return m;
}

/** Half extent of a formation's footprint in a given world direction. */
function extent(f: Formation, dir: number): number {
  const [w, d] = footprint(f);
  const rel = angDiff(dir, f.facing);
  return Math.abs(Math.cos(rel)) * d / 2 + Math.abs(Math.sin(rel)) * w / 2;
}

export function hostile(st: GameState, a: Formation, b: Formation): boolean {
  return a.owner !== b.owner && atWar(st, a.owner, b.owner);
}

// ---------------- main step ----------------
/**
 * Advances all formations by dt minutes. Formations within 8 km of an enemy ("hot") are
 * simulated in 1-minute sub-steps; the rest move in one coarse step.
 */
export function stepFormations(st: GameState, world: World, dt: number, onSubstep?: (offset: number) => void): void {
  const ctx: Ctx = { st, world, dt, byId: new Map(), hash: new Map(), cmd: new Map(), rng: new Rng(st.rng), combatThisStep: new Set(), wars: warPairs(st) };
  for (const c of st.commanders) if (c.formation != null && c.status === "active") ctx.cmd.set(c.formation, c);
  for (const f of st.formations) {
    if (f.embarked != null) continue;
    ctx.byId.set(f.id, f);
    const k = hkey(f.x, f.y);
    const l = ctx.hash.get(k);
    if (l) l.push(f); else ctx.hash.set(k, [f]);
  }
  hotOwners.clear();
  const hot: Formation[] = [], cold: Formation[] = [], grid = settlementGrid(st);
  for (const f of ctx.byId.values()) {
    let h = false;
    near(ctx, f.x, f.y, 8, (g) => { if (!h && isHostile(ctx, f, g)) h = true; });
    if (f.barrage || (f.guns > 0 && f.order.type === "siege")) h = true;
    // under the walls of a hostile town: the defenders shoot, so minute by minute
    if (!h) for (const id of grid.get(Math.floor(f.x / 10) * 4096 + Math.floor(f.y / 10)) ?? []) {
      const s = st.settlements[id];
      if (s.garrison >= 20 && Math.abs(f.x - s.x) < 1.5 && Math.abs(f.y - s.y) < 1.5 && townWalledAndHostile(ctx, s, f.owner)) { h = true; break; }
    }
    if (h) { hot.push(f); hotOwners.add(f.owner); } else cold.push(f);
  }
  if (cold.length) pipeline(ctx, cold, dt, false);
  if (hot.length) {
    const sub = dt > 1 ? dt : 1;
    for (let i = 0; i < sub; i++) {
      if (i > 0) { rehash(ctx); onSubstep?.(i); }
      pipeline(ctx, hot.filter((f) => ctx.byId.has(f.id)), dt / sub, true);
      structureFire(ctx);
      townFire(ctx);
      updateBattles(ctx, st.minute + i * (dt / sub));
      ctx.combatThisStep.clear();
    }
  } else updateBattles(ctx, st.minute);
  st.rng = ctx.rng.s;
}

function warPairs(st: GameState): Set<string> {
  const s = new Set<string>();
  for (const w of st.wars) for (const a of w.attackers) for (const b of w.defenders) { s.add(a + "|" + b); s.add(b + "|" + a); }
  return s;
}

function isHostile(ctx: Ctx, a: Formation, b: Formation): boolean {
  if (a.owner === b.owner) return false;
  if (a.owner === "rebels" || b.owner === "rebels") return true;
  return ctx.wars.has(a.owner + "|" + b.owner);
}

function rehash(ctx: Ctx): void {
  ctx.hash.clear();
  for (const f of ctx.byId.values()) {
    const k = hkey(f.x, f.y);
    const l = ctx.hash.get(k);
    if (l) l.push(f); else ctx.hash.set(k, [f]);
  }
}

function pipeline(ctx: Ctx, set: Formation[], dt: number, combat: boolean): void {
  ctx.dt = dt;
  const contacts = new Map<number, Formation[]>();
  if (combat) {
    for (const f of set) {
      near(ctx, f.x, f.y, 1.5, (g) => {
        if (g.id <= f.id || !isHostile(ctx, f, g)) return;
        const dir = Math.atan2(g.y - f.y, g.x - f.x);
        const d = Math.hypot(g.x - f.x, g.y - f.y);
        if (d <= extent(f, dir) + extent(g, dir + Math.PI) + 0.012) {
          (contacts.get(f.id) ?? contacts.set(f.id, []).get(f.id)!).push(g);
          (contacts.get(g.id) ?? contacts.set(g.id, []).get(g.id)!).push(f);
        }
      });
    }
  }
  for (const f of set) {
    if (!ctx.byId.has(f.id)) continue;
    const enemies = contacts.get(f.id) ?? [];
    if (!f.routing) decideAndMove(ctx, f, enemies.length > 0);
    else routMove(ctx, f, enemies.length > 0);
  }
  if (!combat) {
    for (const f of set) if (ctx.byId.has(f.id)) moraleStep(ctx, f, []);
    return;
  }
  press(ctx, set);
  for (const [id, enemies] of contacts) {
    const f = ctx.byId.get(id);
    if (!f) continue;
    for (const e of enemies) if (ctx.byId.has(e.id)) melee(ctx, f, e, enemies.length);
  }
  for (const f of set) if (ctx.byId.has(f.id) && isRanged(f.role) && !contacts.has(f.id)) shoot(ctx, f);
  for (const f of set) if (ctx.byId.has(f.id)) moraleStep(ctx, f, contacts.get(f.id) ?? []);
}

// ---------------- bodies of men: no walking through each other ----------------
/** Fighting strength pressing on the line: numbers, morale, order and fatigue. */
function weight(ctx: Ctx, f: Formation): number {
  const mom = chargeMomentum.get(f.id) ?? 0;
  return f.men * (0.55 + 0.45 * f.morale / 100) * f.quality * SHAPES[f.shape].front * (1 - f.fatigue / 220) * (f.routing ? 0.3 : 1) * (mom > 0 ? 1.8 : 1) * (isCavalry(f.role) ? 1.6 : 1);
}

function canShove(ctx: Ctx, f: Formation, dx: number, dy: number): boolean {
  const nx = f.x + dx, ny = f.y + dy;
  if (ctx.world.speedFactor(ctx.world.idx(nx, ny), isCavalry(f.role)) <= 0) return false;
  const bars = barriersNear(ctx.st, ctx.world, f.owner, f.x, f.y, 0.05, settlementGrid(ctx.st));
  return !bars.length || !firstBlock(bars, f.x, f.y, nx, ny);
}

/**
 * Formations are solid bodies of men. Enemies that meet stop at each other's front rank instead
 * of overlapping, and the stronger side slowly shoves the weaker back. Friendly formations that
 * are both in a battle keep apart too.
 */
function press(ctx: Ctx, set: Formation[]): void {
  for (const f of set) {
    if (!ctx.byId.has(f.id) || f.base != null) continue;
    near(ctx, f.x, f.y, 1, (g) => {
      if (g.id <= f.id || g.base != null || g.embarked != null || !ctx.byId.has(g.id)) return;
      const hostileP = isHostile(ctx, f, g);
      if (!hostileP && (f.battleId == null || g.battleId == null)) return;
      let d = Math.hypot(g.x - f.x, g.y - f.y);
      if (d < 1e-6) { g.x += 0.002; d = 0.002; }
      const dir = Math.atan2(g.y - f.y, g.x - f.x);
      const need = extent(f, dir) + extent(g, dir + Math.PI);
      const ux = (g.x - f.x) / d, uy = (g.y - f.y) / d;
      const wf = weight(ctx, f), wg = weight(ctx, g);
      if (d < need) {
        // overlap: the lighter body gives more ground
        const o = need - d, share = wg / Math.max(1e-6, wf + wg);
        if (canShove(ctx, f, -ux * o * share, -uy * o * share)) { f.x -= ux * o * share; f.y -= uy * o * share; }
        if (canShove(ctx, g, ux * o * (1 - share), uy * o * (1 - share))) { g.x += ux * o * (1 - share); g.y += uy * o * (1 - share); }
      }
      if (!hostileP || d > need + 0.012) return;
      // shoving match: both lines move together towards the weaker side's rear, a few metres a minute
      const net = (wf - wg) / Math.max(1e-6, wf + wg);
      const push = 0.005 * net * ctx.dt;
      if (Math.abs(push) < 1e-5) return;
      const mover = push > 0 ? g : f, follower = push > 0 ? f : g;
      const sx = ux * push, sy = uy * push;
      if (mover.order.type === "hold" && mover.dugIn > 0.5) return; // dug in: they hold the ground
      if (canShove(ctx, mover, sx, sy)) {
        mover.x += sx; mover.y += sy;
        if (canShove(ctx, follower, sx, sy)) { follower.x += sx; follower.y += sy; }
        mover.fatigue = Math.min(100, mover.fatigue + 0.1 * ctx.dt);
        mover.morale -= 0.05 * ctx.dt * Math.abs(net);
      }
    });
  }
}

// ---------------- orders and movement ----------------
function nearestEnemy(ctx: Ctx, f: Formation, r: number, visibleOnly = true): Formation | null {
  let best: Formation | null = null, bd = r;
  near(ctx, f.x, f.y, r, (g) => {
    if (!isHostile(ctx, f, g) || (visibleOnly && !canSee(f.owner, g))) return;
    const d = Math.hypot(g.x - f.x, g.y - f.y);
    if (d < bd) { bd = d; best = g; }
  });
  return best;
}

function terrainSpeed(ctx: Ctx, f: Formation, x: number, y: number): number {
  const i = ctx.world.idx(x, y);
  const s = ctx.world.speedFactor(i, isCavalry(f.role));
  if (s <= 0) return 0;
  const w = WEATHER_INFO[weatherAt(ctx.st.weatherSeed, x, y, ctx.st.minute)];
  const mud = ctx.world.road[i] ? 0 : mudAt(ctx.st.weatherSeed, x, y, ctx.st.minute) * 0.35;
  return s * w.move * (1 - mud);
}

function turnToward(f: Formation, heading: number, dt: number): void {
  const rate = (isCavalry(f.role) ? 3 : 1.6) * dt; // radians per minute
  const d = angDiff(heading, f.facing);
  f.facing += clamp(d, -rate, rate);
}

/** Detours past walls per formation. Transient: after loading a save they are planned again. */
const detours = new Map<number, { tx: number; ty: number; pts: Waypoint[] }>();
/** Formations passing a gate, a hole or climbing ladders this minute (for drawing and defenders' fire). */
export const squeezing = new Map<number, { x: number; y: number; climb: boolean; t: number }>();
export const clearDetours = (): void => { detours.clear(); squeezing.clear(); };

/** Moves towards a point, around or through walls in the way; returns true on arrival (or when stopped by a wall). */
function moveTo(ctx: Ctx, f: Formation, tx: number, ty: number, speedMul = 1): boolean {
  let d = detours.get(f.id);
  if (d && Math.hypot(d.tx - tx, d.ty - ty) > 0.05) { detours.delete(f.id); d = undefined; }
  if (d) {
    const w = d.pts[0];
    if (w.squeeze) squeezing.set(f.id, { x: w.x, y: w.y, climb: !!w.climb, t: ctx.st.minute });
    const r = stepTo(ctx, f, w.x, w.y, speedMul * (w.climb ? 0.2 : w.squeeze ? 0.45 : 1), w.x, w.y, !!w.climb);
    if (r === "blocked") { detours.delete(f.id); return true; }
    if (r === "arrived" && detours.get(f.id) === d && d.pts[0] === w) { d.pts.shift(); if (!d.pts.length) detours.delete(f.id); }
    return false;
  }
  return stepTo(ctx, f, tx, ty, speedMul, tx, ty, false) !== "moving";
}

function canClimb(ctx: Ctx, f: Formation): boolean {
  return !isCavalry(f.role) && f.guns === 0 && f.wagons === 0 && (ctx.st.kingdoms[f.owner]?.equip.siegeKit ?? 0) > 0
    && (f.order.type === "attack" || f.order.type === "charge" || f.order.type === "siege" || f.order.type === "move");
}

function stepTo(ctx: Ctx, f: Formation, tx: number, ty: number, speedMul: number, goalX: number, goalY: number, climbing: boolean): "arrived" | "moving" | "blocked" {
  const k = ctx.st.kingdoms[f.owner];
  const enemyNear = nearestEnemy(ctx, f, 4, false) != null;
  const dist = Math.hypot(tx - f.x, ty - f.y);
  if (dist < 0.005) return "arrived";
  const sp = speedKmh(f, enemyNear, k) * terrainSpeed(ctx, f, f.x, f.y) * speedMul;
  if (sp <= 0) {
    // stuck on impassable ground (e.g. after a rout); step to nearest passable neighbour
    f.x += Math.cos(f.facing) * 0.05; f.y += Math.sin(f.facing) * 0.05;
    return "moving";
  }
  const step = (sp * ctx.dt) / 60;
  const h = Math.atan2(ty - f.y, tx - f.x);
  turnToward(f, h, ctx.dt);
  const nx = f.x + Math.cos(h) * Math.min(step, dist), ny = f.y + Math.sin(h) * Math.min(step, dist);
  if (ctx.world.speedFactor(ctx.world.idx(nx, ny), isCavalry(f.role)) <= 0) return "blocked";
  if (!climbing) {
    const bars = barriersNear(ctx.st, ctx.world, f.owner, f.x, f.y, Math.min(step, dist) + 0.05, settlementGrid(ctx.st));
    const c = bars.length ? firstBlock(bars, f.x, f.y, nx, ny) : null;
    if (c) {
      const plan = detour(c, f.x, f.y, goalX, goalY, canClimb(ctx, f));
      const cur = detours.get(f.id);
      if (plan && (!cur || cur.pts.length + plan.length <= 60)) {
        if (plan.some((w) => w.climb) && k) k.equip.siegeKit = Math.max(0, k.equip.siegeKit - Math.ceil(f.men / 1500));
        // on the way to a passage another stretch of wall is in the way: go around it first
        if (cur) cur.pts.unshift(...plan);
        else detours.set(f.id, { tx: goalX, ty: goalY, pts: plan });
        return "moving";
      }
      // no way past: hack at a hostile wall, or stand before it
      hitWall(ctx, f, c);
      return "blocked";
    }
  }
  f.x = nx; f.y = ny;
  f.fatigue = Math.min(100, f.fatigue + (enemyNear ? (speedMul > 1.2 ? 0.9 : 0.08) : 0.012) * ctx.dt * (f.shape === "column" ? 0.6 : 1));
  f.dugIn = 0;
  if (f.base != null) f.base = null;
  f.drilling = false;
  return step >= dist ? "arrived" : "moving";
}

/** Troops stopped by a built wall of an enemy break through it in time: wood quickly, stone slowly. */
function hitWall(ctx: Ctx, f: Formation, c: Crossing): void {
  if (c.b.kind !== "built" || !c.b.walls) return;
  const w = c.b.walls.find((q) => distToSeg(c.x, c.y, q) < 0.002);
  if (!w || w.owner === f.owner || !atWar(ctx.st, w.owner, f.owner)) return;
  const len = Math.hypot(w.x2 - w.x, w.y2 - w.y) || 1;
  const t = ((c.x - w.x) * (w.x2 - w.x) + (c.y - w.y) * (w.y2 - w.y)) / (len * len);
  const amount = f.men * 0.00003 * ctx.dt * (f.kit.weapon === "none" ? 0.5 : 1) * (w.type === "stoneWall" ? 0.25 : 1);
  if (damageBuiltWall(w, t, amount) && (f.owner === ctx.st.player || w.owner === ctx.st.player)) note(ctx.st, 2, "war", `${f.name} broke through the ${w.type === "stoneWall" ? "stone wall" : "palisade"}.`, c.x, c.y);
  ctx.combatThisStep.add(f.id);
}

function distToSeg(x: number, y: number, w: { x: number; y: number; x2: number; y2: number }): number {
  const dx = w.x2 - w.x, dy = w.y2 - w.y, l2 = dx * dx + dy * dy || 1e-12;
  const u = Math.max(0, Math.min(1, ((x - w.x) * dx + (y - w.y) * dy) / l2));
  return Math.hypot(w.x + u * dx - x, w.y + u * dy - y);
}

export function segIntersect(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by);
}

function followPath(ctx: Ctx, f: Formation, speedMul = 1): boolean {
  if (!f.path || !f.path.length) return true;
  // a route point inside a hostile walled town is skipped: the column goes around the town
  while (f.path.length > 1 && insideClosedTown(ctx, f, f.path[0][0], f.path[0][1])) f.path.shift();
  const [tx, ty] = f.path[0];
  if (moveTo(ctx, f, tx, ty, speedMul)) {
    f.path.shift();
    if (!f.path.length) { f.path = null; return true; }
  }
  return false;
}

function insideClosedTown(ctx: Ctx, f: Formation, x: number, y: number): boolean {
  for (const id of settlementGrid(ctx.st).get(Math.floor(x / 10) * 4096 + Math.floor(y / 10)) ?? []) {
    const s = ctx.st.settlements[id];
    if (townWalled(s) && !gateOpen(ctx.st, s.controller, f.owner, s.garrison <= 0) && insideTown(ctx.world, s, x, y)) return true;
  }
  return false;
}

export function pathTo(ctx: { world: World }, f: Formation, x: number, y: number, prefer?: "road"): boolean {
  const d = Math.hypot(x - f.x, y - f.y);
  if (d < 6 && ctx.world.speedFactor(ctx.world.idx(x, y), isCavalry(f.role)) > 0) { f.path = [[x, y]]; return true; }
  const mode = prefer ?? (f.raid ? (f.raid.route === "road" ? "road" : "wild") : isCavalry(f.role) ? "cavalry" : "foot");
  const p = ctx.world.path(f.x, f.y, x, y, mode) ?? (f.raid ? ctx.world.path(f.x, f.y, x, y, "foot") : null);
  if (!p) return false;
  f.path = p.slice(1);
  if (!f.path.length) f.path = [[x, y]];
  return true;
}

function decideAndMove(ctx: Ctx, f: Formation, inContact: boolean): void {
  const o = f.order;
  const st = ctx.st;
  if (inContact && o.type !== "retreat") {
    f.fatigue = Math.min(100, f.fatigue + 0.25 * ctx.dt);
    return; // pinned in melee
  }
  if (f.barrage && isRanged(f.role) && f.ammo > 0 && f.fire !== "hold") {
    // area fire: close to range, then stand and shoot
    const b = f.barrage, d = Math.hypot(b.x - f.x, b.y - f.y);
    if (d > fireRange(ctx, f) * 0.95) moveTo(ctx, f, b.x, b.y);
    else { f.path = null; turnToward(f, Math.atan2(b.y - f.y, b.x - f.x), ctx.dt); rest(f, ctx.dt); }
    return;
  }
  if (f.barrage && f.ammo <= 0) f.barrage = null;
  switch (o.type) {
    case "move": case "garrison": case "siege": {
      if (o.type === "siege" && !f.path && o.x != null && o.y != null && Math.hypot(o.x - f.x, o.y - f.y) < 0.6) { rest(f, ctx.dt); break; }
      if (!f.path) {
        if (o.x != null && o.y != null && Math.hypot(o.x - f.x, o.y - f.y) > 0.02 && !pathTo(ctx, f, o.x, o.y)) {
          f.order = { type: "hold" };
          if (f.owner === st.player) note(st, 2, "military", `${f.name}: no land route to the destination. Use a fleet to cross water.`, f.x, f.y);
          break;
        }
      }
      if (followPath(ctx, f)) {
        f.path = null;
        if (o.facing != null) f.facing = o.facing;
        if (o.type === "garrison" && o.target != null) {
          const s = st.settlements[o.target];
          if (s && s.controller === f.owner) { f.base = s.id; f.order = { type: "hold" }; }
        } else if (o.type === "siege") { /* stay and keep besieging */ }
        else {
          f.order = { type: "hold" };
          const s = st.settlements.find((q) => q.controller === f.owner && Math.hypot(q.x - f.x, q.y - f.y) < 2);
          if (s) f.base = s.id;
        }
      }
      break;
    }
    case "patrol": {
      const pts = o.points ?? [];
      if (!pts.length) { f.order = { type: "hold" }; break; }
      const i = (o.patrolIdx ?? 0) % pts.length;
      const e = nearestEnemy(ctx, f, 2.5);
      if (e) { engageMove(ctx, f, e); break; }
      if (!f.path && !pathTo(ctx, f, pts[i][0], pts[i][1])) { f.order = { type: "hold" }; break; }
      if (followPath(ctx, f)) { o.patrolIdx = i + 1; f.path = null; }
      break;
    }
    case "attack": case "charge": case "pursue": {
      const t = o.target != null ? ctx.byId.get(o.target) : undefined;
      if (!t || !canSee(f.owner, t)) {
        // target lost: move to its last known position
        const intel = o.target != null ? st.kingdoms[f.owner].intel[o.target] : undefined;
        if (intel && Math.hypot(intel.x - f.x, intel.y - f.y) > 0.3) { o.type = "move"; o.x = intel.x; o.y = intel.y; f.path = null; }
        else f.order = { type: "hold" };
        break;
      }
      engageMove(ctx, f, t, o.type === "charge" ? (isCavalry(f.role) ? 1.9 : 1.35) : 1);
      break;
    }
    case "defend": case "fortify": case "hold": {
      const cx = o.x ?? f.x, cy = o.y ?? f.y;
      const radius = o.type === "defend" ? 1.2 : 0;
      const e = nearestEnemy(ctx, f, Math.max(0.8, radius + 0.4));
      if (e && radius > 0 && Math.hypot(e.x - cx, e.y - cy) < radius && !isRanged(f.role)) { engageMove(ctx, f, e); break; }
      if (radius > 0 && Math.hypot(cx - f.x, cy - f.y) > 0.15) { moveTo(ctx, f, cx, cy); break; }
      if (e && f.shape !== "square") turnToward(f, Math.atan2(e.y - f.y, e.x - f.x), ctx.dt * 0.5);
      if (o.type === "fortify") f.dugIn = Math.min(1, f.dugIn + ctx.dt / 360);
      rest(f, ctx.dt);
      break;
    }
    case "guard": case "escort": case "follow": {
      const t = o.target != null ? ctx.byId.get(o.target) : undefined;
      if (!t || t.owner !== f.owner) { f.order = { type: "hold" }; break; }
      if (o.type !== "follow") {
        const e = nearestEnemy(ctx, t, 0.6);
        if (e && !isRanged(f.role)) { engageMove(ctx, f, e); break; }
      }
      const off = o.offset ?? [-0.25, 0];
      const c = Math.cos(t.facing), s = Math.sin(t.facing);
      const gx = t.x + off[0] * c - off[1] * s, gy = t.y + off[0] * s + off[1] * c;
      if (Math.hypot(gx - f.x, gy - f.y) > 0.05) {
        if (Math.hypot(gx - f.x, gy - f.y) > 6 && !f.path && !pathTo(ctx, f, gx, gy)) { f.order = { type: "hold" }; break; }
        if (f.path) followPath(ctx, f); else moveTo(ctx, f, gx, gy);
      } else { turnToward(f, t.facing, ctx.dt); rest(f, ctx.dt); }
      break;
    }
    case "retreat": {
      if (o.x == null || o.y == null) {
        const e = nearestEnemy(ctx, f, 5, false);
        const away = e ? Math.atan2(f.y - e.y, f.x - e.x) : f.facing + Math.PI;
        o.x = f.x + Math.cos(away) * 3; o.y = f.y + Math.sin(away) * 3;
      }
      if (!f.path && !pathTo(ctx, f, o.x, o.y)) { f.order = { type: "hold" }; break; }
      if (followPath(ctx, f, 1.15)) f.order = { type: "hold" };
      break;
    }
    case "regroup": {
      f.morale = Math.min(moraleCap(f), f.morale + 0.25 * ctx.dt);
      rest(f, ctx.dt);
      if (f.morale >= moraleCap(f) - 1) f.order = { type: "hold" };
      break;
    }
  }
}

function engageMove(ctx: Ctx, f: Formation, t: Formation, speedMul = 1): void {
  const d = Math.hypot(t.x - f.x, t.y - f.y);
  const w = WEAPONS[f.kit.weapon];
  const range = f.guns > 0 && f.gunType ? GUNS[f.gunType].range : w.range;
  if (isRanged(f.role) && f.ammo > 0 && f.fire !== "hold" && range > 0) {
    if (d > range * 0.85) moveTo(ctx, f, t.x, t.y);
    else { turnToward(f, Math.atan2(t.y - f.y, t.x - f.x), ctx.dt); f.fireTarget = t.id; }
    return;
  }
  if (d > 5) {
    if ((!f.path || f.path.length === 0) && !pathTo(ctx, f, t.x, t.y)) { f.order = { type: "hold" }; return; }
    followPath(ctx, f, speedMul);
    return;
  }
  f.path = null;
  // charges build momentum over the last few hundred metres
  const charging = d < 0.35 && speedMul > 1;
  moveTo(ctx, f, t.x, t.y, charging ? speedMul : 1);
  if (charging) chargeMomentum.set(f.id, 3);
}

const chargeMomentum = new Map<number, number>();
/** Kingdoms with formations within 8 km of an enemy during the last step. */
export const hotOwners = new Set<string>();

function rest(f: Formation, dt: number): void {
  f.fatigue = Math.max(0, f.fatigue - 0.12 * dt);
}

function routMove(ctx: Ctx, f: Formation, inContact: boolean): void {
  const e = nearestEnemy(ctx, f, 4, false);
  if (!e) {
    if (f.morale > 35) { f.routing = false; f.order = { type: "regroup" }; f.path = null; }
    else f.morale += 0.2 * ctx.dt;
    return;
  }
  const away = Math.atan2(f.y - e.y, f.x - e.x);
  const tx = f.x + Math.cos(away) * 1, ty = f.y + Math.sin(away) * 1;
  if (inContact) f.morale -= 0.2 * ctx.dt;
  moveTo(ctx, f, tx, ty, 1.2);
  f.fatigue = Math.min(100, f.fatigue + 0.2 * ctx.dt);
}

// ---------------- melee ----------------
function inRiver(ctx: Ctx, f: Formation): boolean {
  const i = ctx.world.idx(f.x, f.y);
  return ctx.world.river[i] === 1 && !ctx.world.bridge[i];
}

function settlementCover(ctx: Ctx, f: Formation): number {
  if (f.base == null) return 1;
  const s = ctx.st.settlements[f.base];
  if (!s || s.wallHp <= 0) return 1;
  return 1.4 + s.fort * 0.35;
}

function wallCover(ctx: Ctx, f: Formation, fromX: number, fromY: number): number {
  for (const s of ctx.st.structures) {
    if (s.owner !== f.owner || s.progress < 1 || s.hp <= 0) continue;
    if (s.type === "palisade" || s.type === "stoneWall" || s.type === "trench") {
      if (segIntersect(f.x, f.y, fromX, fromY, s.x, s.y, s.x2, s.y2)) return s.type === "stoneWall" ? 2.2 : s.type === "palisade" ? 1.6 : 1.3;
    } else if ((s.type === "fort" || s.type === "castle" || s.type === "tower" || s.type === "camp") && Math.hypot(s.x - f.x, s.y - f.y) < (s.type === "camp" ? 0.4 : 0.25)) {
      return s.type === "castle" ? 2.6 : s.type === "fort" ? 2 : s.type === "tower" ? 1.6 : 1.2;
    }
  }
  return 1;
}

/** Defenders fighting on their own ground near their own works know it and are supplied: +15%. */
function preparedGround(ctx: Ctx, f: Formation): number {
  const r = ctx.world.regionAt(f.x, f.y);
  if (r < 0 || ctx.st.settlements[r]?.controller !== f.owner) return 1;
  for (const s of ctx.st.structures) {
    if (s.owner !== f.owner || s.progress < 1 || s.hp <= 0) continue;
    if (Math.abs(s.x - f.x) > 6 && Math.abs(s.x2 - f.x) > 6) continue;
    const cx = (s.x + s.x2) / 2, cy = (s.y + s.y2) / 2;
    if (Math.hypot(cx - f.x, cy - f.y) < 3 + Math.hypot(s.x2 - s.x, s.y2 - s.y) / 2) return 1.15;
  }
  return 1;
}

/** Towers, forts, castles and watchtowers shoot at enemies in range. */
const STRUCT_FIRE: Partial<Record<string, { range: number; shots: number }>> = {
  watchtower: { range: 0.25, shots: 0.6 }, tower: { range: 0.45, shots: 2.2 }, fort: { range: 0.55, shots: 4 }, castle: { range: 0.7, shots: 7 }, camp: { range: 0.2, shots: 0.6 },
};
function structureFire(ctx: Ctx): void {
  for (const s of ctx.st.structures) {
    const sf = STRUCT_FIRE[s.type];
    if (!sf || s.progress < 1 || s.hp <= 0) continue;
    let best: Formation | null = null, bd = sf.range;
    near(ctx, s.x, s.y, sf.range, (g) => {
      if (g.owner === s.owner || g.embarked != null || (!ctx.wars.has(s.owner + "|" + g.owner) && g.owner !== "rebels")) return;
      const d = Math.hypot(g.x - s.x, g.y - s.y);
      if (d < bd) { bd = d; best = g; }
    });
    if (!best) continue;
    const t = best as Formation;
    const armour = ARMOUR_VALUE[t.kit.armour];
    const kills = sf.shots * ctx.dt * 0.35 * (1 - armour * 0.5) * (t.kit.shield ? 0.8 : 1) * (t.shape === "column" ? 1.4 : 1);
    const before = t.men;
    t.men -= Math.min(t.men, kills);
    t.morale -= (kills / Math.max(1, before)) * 300;
    const kd = ctx.st.kingdoms[t.owner];
    if (kd) kd.stats.lost += Math.min(before, kills);
    t.lastCombat = ctx.st.minute;
    ctx.combatThisStep.add(t.id);
    if (t.order.type === "move" || t.order.type === "siege") s.hp -= t.men * 0.002 * ctx.dt; // they hit back at the works
  }
}

/**
 * The garrison on the town walls shoots at enemies close to the walls, and pours arrows and
 * stones on those squeezing through a breach or climbing ladders.
 */
function townFire(ctx: Ctx): void {
  const st = ctx.st, grid = settlementGrid(st);
  for (const f of [...ctx.byId.values()]) {
    if (f.embarked != null || !ctx.byId.has(f.id)) continue;
    for (const id of grid.get(Math.floor(f.x / 10) * 4096 + Math.floor(f.y / 10)) ?? []) {
      const s = st.settlements[id];
      if (s.garrison < 20 || !townWalledAndHostile(ctx, s, f.owner)) continue;
      if (Math.abs(f.x - s.x) > 2.5 || Math.abs(f.y - s.y) > 2.5) continue;
      const wl = townWall(ctx.world, s);
      if (Math.hypot(f.x - s.x, f.y - s.y) > wl.ext + 0.2) continue;
      if (insidePoly(wl.pts, f.x, f.y)) continue; // inside: a street fight, settled with the siege
      let dw = Infinity, px = s.x, py = s.y;
      for (let j = 0; j < wl.pts.length; j++) {
        const [ax, ay] = wl.pts[j], [bx, by] = wl.pts[(j + 1) % wl.pts.length];
        const d = distSeg(f.x, f.y, ax, ay, bx, by);
        if (d < dw) { dw = d; px = (ax + bx) / 2; py = (ay + by) / 2; }
      }
      if (dw > 0.18) continue;
      const sq = squeezing.get(f.id);
      const gap = sq && sq.t === st.minute && Math.hypot(sq.x - s.x, sq.y - s.y) < wl.ext + 0.1;
      const armour = ARMOUR_VALUE[f.kit.armour] + (f.kit.helmet ? 0.08 : 0);
      const shooters = Math.min(s.garrison, 3000) * 0.5;
      const kills = Math.min(f.men, shooters * 0.006 * ctx.dt * (gap ? (sq!.climb ? 5 : 3.5) : 1) * (1 - armour * 0.5) * (f.kit.shield ? 0.75 : 1) * (0.5 + 0.5 * daylight(st.minute)));
      if (kills <= 0) continue;
      const before = f.men;
      f.men -= kills;
      f.morale -= (kills / Math.max(1, before)) * 300 + (gap ? 0.3 * ctx.dt : 0);
      const kd = st.kingdoms[f.owner], ks = st.kingdoms[s.controller];
      if (kd) kd.stats.lost += kills;
      if (ks) ks.stats.killed += kills;
      pendingCas.set(f.id, (pendingCas.get(f.id) ?? 0) + kills);
      f.lastCombat = st.minute;
      ctx.combatThisStep.add(f.id);
      pushFx({ kind: "arrows", x0: px, y0: py, x1: f.x, y1: f.y, r: Math.max(0.01, footprint(f)[0] / 3), n: Math.min(30, 4 + Math.round(Math.sqrt(shooters) * 0.5)), owner: s.controller, hit: true });
      if (gap) pushFx({ kind: "stone", x0: sq!.x, y0: sq!.y, x1: sq!.x, y1: sq!.y, r: 0.01, n: 4, owner: s.controller, hit: true });
      break;
    }
  }
}

function melee(ctx: Ctx, a: Formation, d: Formation, splitN: number): void {
  const st = ctx.st, dt = ctx.dt;
  const dir = Math.atan2(a.y - d.y, a.x - d.x); // from defender to attacker
  const rel = Math.abs(angDiff(dir, d.facing));
  const side = d.shape === "square" ? "front" : rel < 0.96 ? "front" : rel < 2.18 ? "flank" : "rear";
  const sa = SHAPES[a.shape], sd = SHAPES[d.shape];
  const wa = WEAPONS[a.kit.weapon], wd = WEAPONS[d.kit.weapon];
  const ca = ctx.cmd.get(a.id), cd = ctx.cmd.get(d.id);
  const [wA] = footprint(a), [wD, dD] = footprint(d);
  const contactW = Math.min(wA, side === "front" || side === "rear" ? wD : dD) * 1000;
  const spacing = sa.spacing * (isCavalry(a.role) ? 2.4 : 1);
  const engaged = Math.min(a.men / splitN, (contactW / spacing) * (isCavalry(a.role) ? 1.3 : 2.5));
  if (engaged <= 0) return;

  let atk = wa.melee * proficiency(a) * a.quality * cmdMod(ca, "attack");
  atk *= 0.55 + 0.45 * (a.morale / 100);
  atk *= 1 - Math.max(0, a.fatigue - 30) / 140;
  if (a.supply <= 0) atk *= 0.85;
  // charge
  const cav = isCavalry(a.role);
  const mom = chargeMomentum.get(a.id) ?? 0;
  if (cav && mom > 0) {
    let ch = (1.6 + (a.kit.lance ? 0.9 : 0) + (a.kit.armour === "heavy" ? 0.3 : 0)) * sa.charge * cmdMod(ca, "charge") * (st.kingdoms[a.owner]?.tech.includes("couched") ? 1.15 : 1);
    const braced = side === "front" && wd.antiCav > 1.2 && d.order.type !== "move" && !d.routing;
    if (braced) ch *= 1 / (wd.antiCav * (d.shape === "spearWall" || d.shape === "square" ? 1.25 : 0.9));
    atk *= ch;
    chargeMomentum.set(a.id, mom - dt);
  } else if (cav) {
    atk *= 0.75; // cavalry bogged down in a static melee
  }
  if (cav) {
    const t = ctx.world.terrainAt(a.x, a.y);
    if (t === T.DenseForest || t === T.Marsh) atk *= 0.5;
    else if (t === T.LightForest || t === T.Hills || t === T.Mountains) atk *= 0.75;
  }
  // height and river
  const dh = ctx.world.heightM(a.x, a.y) - ctx.world.heightM(d.x, d.y);
  atk *= 1 + clamp(dh / 80, -0.3, 0.3);
  if (inRiver(ctx, d)) atk *= 1.3;
  if (inRiver(ctx, a)) atk *= 0.7;
  if (d.kit.weapon === "pike" && side !== "front") atk *= 1.3;
  if (a.kit.weapon === "pike" && ctx.st.kingdoms[a.owner].tech.includes("pikeDrill")) atk *= 1.15;

  // defence
  const armour = ARMOUR_VALUE[d.kit.armour] * (d.kit.armour === "heavy" && st.kingdoms[d.owner].tech.includes("fluted") ? 1.1 : 1) + (d.kit.helmet ? 0.08 : 0);
  let def = 1 + armour * (1 - wa.pen) * 2.2 + (d.kit.shield && side === "front" ? 0.35 : 0);
  def *= side === "front" ? sd.front : sd.flank;
  def *= cmdMod(cd, "defense") * (1 + d.dugIn * 0.4) * settlementCover(ctx, d) * wallCover(ctx, d, a.x, a.y) * preparedGround(ctx, d);
  if (d.routing) def *= 0.5;
  const sideMul = side === "front" ? 1 : side === "flank" ? 1.6 : 2.4;
  // spears and pikes punish cavalry attacking their front
  const antiCavPunish = cav && side === "front" && !d.routing ? wd.antiCav : 1;

  let kills = engaged * 0.008 * (atk / def) * sideMul * (dt);
  if (d.routing && cav) kills *= 2.5;
  kills = Math.min(kills, d.men);
  inflict(ctx, a, d, kills, side);
  // a wider line wraps around the ends of a narrower one and fights its flanks too
  const wrapW = side === "front" && d.shape !== "square" && !d.routing ? wA - wD * 1.15 : 0;
  if (wrapW > 0 && d.men > 0) {
    const wrapMen = Math.min((a.men / splitN) * (wrapW / wA) * 0.5, ((dD * 1000) / spacing) * 4);
    const flankKills = Math.min(d.men, wrapMen * 0.008 * (atk / def) * (sd.front / sd.flank) * 1.6 * dt);
    inflict(ctx, a, d, flankKills, "flank");
    d.morale -= 0.5 * dt * Math.min(1, wrapW / Math.max(0.01, wD)) * (1.3 - discipline(d, cd));
    sideCount.set(d.id, (sideCount.get(d.id) ?? 0) | 2);
    enveloping.set(a.id, { target: d.id, t: st.minute });
  }
  // the attacker also takes a share of counter-blows depending on the defender's weapons vs cavalry
  if (antiCavPunish > 1) {
    const extra = Math.min(a.men, engaged * 0.004 * (antiCavPunish - 1) * proficiency(d) * dt);
    inflict(ctx, d, a, extra, "front");
  }
  // morale effects of where the blow lands
  const moraleHit = (side === "flank" ? 0.5 : side === "rear" ? 1.2 : 0) * dt * (1.3 - discipline(d, cd)) * cmdMod(cd, "morale");
  d.morale -= moraleHit;
  ctx.combatThisStep.add(a.id); ctx.combatThisStep.add(d.id);
  a.lastCombat = d.lastCombat = st.minute;
  sideCount.set(d.id, (sideCount.get(d.id) ?? 0) | (side === "front" ? 1 : side === "flank" ? 2 : 4));
}

const sideCount = new Map<number, number>();
/** Formations whose wings are curling around an enemy this minute (the map bends their files). */
export const enveloping = new Map<number, { target: number; t: number }>();

/** Applies casualties, records statistics and morale shock. */
function inflict(ctx: Ctx, a: Formation, d: Formation, kills: number, _side: string, shock = 1, credit = true): void {
  if (kills <= 0) return;
  const st = ctx.st;
  const before = d.men;
  const surgeons = st.kingdoms[d.owner].tech.includes("surgeons") ? 0.8 : 1;
  const dead = Math.min(d.men, kills);
  d.men -= dead;
  if (credit) a.kills += dead;
  // guns are lost as crews die
  if (d.guns > 0 && d.gunType) {
    const crewNeed = d.guns * ({ cannon: 8, catapult: 10, trebuchet: 20 } as const)[d.gunType];
    if (d.men < crewNeed * 0.5) d.guns = Math.max(0, Math.ceil(d.men / (crewNeed / d.guns) * 2));
  }
  const ka = st.kingdoms[a.owner], kd = st.kingdoms[d.owner];
  if (ka && credit) ka.stats.killed += dead;
  if (kd) kd.stats.lost += dead * surgeons;
  const frac = dead / Math.max(1, before);
  d.morale -= frac * 420 * shock * (1.3 - discipline(d, ctx.cmd.get(d.id))) * cmdMod(ctx.cmd.get(d.id), "morale");
  pendingCas.set(d.id, (pendingCas.get(d.id) ?? 0) + dead);
}
const pendingCas = new Map<number, number>();

// ---------------- missiles ----------------
function shoot(ctx: Ctx, f: Formation): void {
  if (f.fire === "hold" || f.ammo <= 0 || f.routing || f.order.type === "retreat") return;
  if (f.path && f.guns > 0) return; // guns cannot fire on the move
  const st = ctx.st, dt = ctx.dt;
  const k = st.kingdoms[f.owner];
  const gun = f.guns > 0 && f.gunType ? GUNS[f.gunType] : null;
  const w = WEAPONS[f.kit.weapon];
  const range = fireRange(ctx, f);
  const weather = WEATHER_INFO[weatherAt(st.weatherSeed, f.x, f.y, st.minute)];
  if (f.barrage) { fireBarrage(ctx, f, range); return; }
  const world = ctx.world;
  let target: Formation | null = null;
  if (f.fire === "target" || f.fireTarget != null) {
    const t = f.fireTarget != null ? ctx.byId.get(f.fireTarget) : undefined;
    if (t && isHostile(ctx, f, t) && canSee(f.owner, t) && Math.hypot(t.x - f.x, t.y - f.y) <= range) target = t;
    else if (f.fire === "target") return;
  }
  const arc = f.role === "mountedArchers" ? Math.PI : gun ? 0.8 : 1.25;
  if (!target) {
    let bd = range;
    near(ctx, f.x, f.y, range, (g) => {
      if (!isHostile(ctx, f, g) || !canSee(f.owner, g)) return;
      const d = Math.hypot(g.x - f.x, g.y - f.y);
      if (d > bd) return;
      if (Math.abs(angDiff(Math.atan2(g.y - f.y, g.x - f.x), f.facing)) > arc && f.order.type !== "hold") return;
      bd = d; target = g;
    });
  }
  if (!target) { if (gun && (f.order.type === "siege" || f.order.type === "hold") && f.ammo > 0) bombardWalls(ctx, f, gun, range); return; }
  const t: Formation = target;
  const dist = Math.hypot(t.x - f.x, t.y - f.y);
  const heading = Math.atan2(t.y - f.y, t.x - f.x);
  if (Math.abs(angDiff(heading, f.facing)) > arc) { turnToward(f, heading, dt); return; }
  const light = 0.5 + 0.5 * daylight(st.minute);
  const rangeF = 1 - (dist / range) * 0.6;
  const targetT = world.terrainAt(t.x, t.y);
  const cover = (targetT === T.DenseForest ? 0.45 : targetT === T.LightForest ? 0.7 : 1) * (1 - t.dugIn * 0.3) / wallCover(ctx, t, f.x, f.y) / settlementCover(ctx, t);
  const density = SHAPES[t.shape].ranged;
  const facingShooter = Math.abs(angDiff(Math.atan2(f.y - t.y, f.x - t.x), t.facing)) < 1;
  const shield = t.kit.shield && facingShooter ? (t.shape === "shieldWall" ? 0.35 : 0.6) : 1;
  const armour = ARMOUR_VALUE[t.kit.armour] + (t.kit.helmet ? 0.08 : 0);
  let kills: number, ammoUse: number, shock: number;
  if (gun) {
    const shots = f.guns * gun.rate * dt * (k.tech.includes("bronze") && f.gunType === "cannon" ? 1.2 : 1) * (f.gunType === "cannon" ? weather.powder : 1);
    kills = shots * gun.dmg * proficiency(f) * rangeF * density * cover * light;
    ammoUse = shots / 10;
    shock = gun.shock;
  } else {
    const powder = f.kit.weapon === "handgun" ? weather.powder : 1;
    const shots = f.men * w.rate * dt * powder * weather.ranged;
    const acc = 0.012 * (f.kit.weapon === "handgun" ? (k.tech.includes("arquebus") ? 0.7 : 0.5) : 1) * (f.kit.weapon === "bow" && k.tech.includes("yew") ? 1.15 : 1) * (f.kit.weapon === "crossbow" && k.tech.includes("windlass") ? 1.2 : 1);
    kills = shots * acc * proficiency(f) * f.quality * rangeF * density * cover * shield * light * w.dmg * (1 - armour * (1 - w.pen));
    ammoUse = shots * w.ammoPerShot;
    shock = w.shock;
  }
  if (ammoUse > f.ammo) { kills *= f.ammo / ammoUse; ammoUse = f.ammo; }
  f.ammo -= ammoUse;
  const b = st.battles.find((x) => x.id === f.battleId);
  if (b) b.ammoUsed[f.owner] = (b.ammoUsed[f.owner] ?? 0) + ammoUse;
  inflict(ctx, f, t, Math.min(t.men, kills), "front", shock);
  if (gun) t.morale -= gun.shock * 0.12 * dt;
  pushFx({ kind: fxKind(f), x0: f.x, y0: f.y, x1: t.x, y1: t.y, r: Math.max(0.01, footprint(t)[0] / 2), n: volleySize(f), owner: f.owner, src: f.id, hit: kills > 0.5 });
  provoke(ctx, t, f);
  ctx.combatThisStep.add(f.id); ctx.combatThisStep.add(t.id);
  f.lastCombat = t.lastCombat = st.minute;
}

/** Guns under a siege or hold order with nothing to shoot at pound the nearest hostile wall, always at the same spot. */
function bombardWalls(ctx: Ctx, f: Formation, _gun: (typeof GUNS)["cannon"], range: number): void {
  const st = ctx.st;
  for (const id of settlementGrid(st).get(Math.floor(f.x / 10) * 4096 + Math.floor(f.y / 10)) ?? []) {
    const s = st.settlements[id];
    if (!townWalledAndHostile(ctx, s, f.owner) || Math.hypot(s.x - f.x, s.y - f.y) > range + 2) continue;
    const wl = townWall(ctx.world, s);
    let bj = -1, bd = range;
    for (let j = 0; j < wl.pts.length; j++) {
      const [ax, ay] = wl.pts[j], [bx, by] = wl.pts[(j + 1) % wl.pts.length];
      const d = Math.hypot((ax + bx) / 2 - f.x, (ay + by) / 2 - f.y);
      if (d < bd && (s.wallDmg?.[j] ?? 0) < 1) { bd = d; bj = j; }
    }
    if (bj < 0) continue;
    const [ax, ay] = wl.pts[bj], [bx, by] = wl.pts[(bj + 1) % wl.pts.length];
    gunShots(ctx, f, (ax + bx) / 2, (ay + by) / 2, 0.01, null);
    return;
  }
  for (const s of st.structures) {
    if (s.type !== "palisade" && s.type !== "stoneWall") continue;
    if (s.hp <= 0 || s.progress < 1 || !atWar(st, f.owner, s.owner)) continue;
    if (distSeg(f.x, f.y, s.x, s.y, s.x2, s.y2) > range) continue;
    const l2 = (s.x2 - s.x) ** 2 + (s.y2 - s.y) ** 2 || 1e-9;
    const u = clamp(((f.x - s.x) * (s.x2 - s.x) + (f.y - s.y) * (s.y2 - s.y)) / l2, 0, 1);
    gunShots(ctx, f, s.x + (s.x2 - s.x) * u, s.y + (s.y2 - s.y) * u, 0.01, null);
    return;
  }
}

function townWalledAndHostile(ctx: Ctx, s: GameState["settlements"][number], owner: string): boolean {
  return townWalled(s) && s.controller !== owner && (ctx.wars.has(owner + "|" + s.controller) || owner === "rebels");
}

// ---------------- area fire ----------------
/** Effective range of a missile formation or battery, km (technology and height count). */
export function fireRange(ctx: { st: GameState; world: World }, f: Formation): number {
  const k = ctx.st.kingdoms[f.owner];
  const gun = f.guns > 0 && f.gunType ? GUNS[f.gunType] : null;
  const w = WEAPONS[f.kit.weapon];
  let range = gun ? gun.range : w.range;
  if (!gun && f.kit.weapon === "bow" && k?.tech.includes("yew")) range *= 1.15;
  if (!gun && f.kit.weapon === "handgun" && k?.tech.includes("arquebus")) range *= 1.2;
  const myH = ctx.world.heightM(f.x, f.y);
  range *= 1 + clamp((myH - ctx.world.heightM(f.x + Math.cos(f.facing) * range, f.y + Math.sin(f.facing) * range)) / 250, 0, 0.3);
  return range;
}

/**
 * Size of the beaten zone: the more bows, the wider the rain of arrows; guns hit a small spot.
 * Circle radius r, or a line len long and w wide (km).
 */
export function barrageSize(f: Formation): { r: number; len: number; w: number } {
  if (f.guns > 0) return { r: Math.min(0.03, 0.008 + f.guns * 0.002), len: Math.min(0.08, 0.016 + f.guns * 0.008), w: 0.01 };
  return { r: clamp(0.012 + Math.sqrt(f.men) * 0.0012, 0.015, 0.09), len: clamp(0.03 + f.men * 0.00006, 0.03, 0.35), w: 0.016 };
}

/** Whether a point lies in a formation's beaten zone. */
export function inBarrage(f: Formation, x: number, y: number): boolean {
  const b = f.barrage;
  if (!b) return false;
  const sz = barrageSize(f);
  if (b.shape === "circle") return Math.hypot(x - b.x, y - b.y) <= sz.r;
  const dx = x - b.x, dy = y - b.y, c = Math.cos(b.ang), s = Math.sin(b.ang);
  return Math.abs(dx * c + dy * s) <= sz.len / 2 && Math.abs(-dx * s + dy * c) <= sz.w / 2;
}

/** Share of a formation's men standing inside the beaten zone (sampled over its footprint). */
function shareInside(shooter: Formation, g: Formation): number {
  const [w, d] = footprint(g);
  const c = Math.cos(g.facing), s = Math.sin(g.facing);
  let n = 0, tot = 0;
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 3; j++) {
      const lx = ((j + 0.5) / 3 - 0.5) * d, ly = ((i + 0.5) / 5 - 0.5) * w;
      tot++;
      if (inBarrage(shooter, g.x + lx * c - ly * s, g.y + lx * s + ly * c)) n++;
    }
  return n / tot;
}

const shotAcc = new Map<number, number>();

function fireBarrage(ctx: Ctx, f: Formation, range: number): void {
  const st = ctx.st, dt = ctx.dt, b = f.barrage!;
  const sz = barrageSize(f);
  const dist = Math.hypot(b.x - f.x, b.y - f.y);
  if (dist > range + (b.shape === "circle" ? sz.r : sz.w)) return;
  const heading = Math.atan2(b.y - f.y, b.x - f.x);
  if (Math.abs(angDiff(heading, f.facing)) > 0.5) { turnToward(f, heading, dt); return; }
  const k = st.kingdoms[f.owner];
  const gun = f.guns > 0 && f.gunType ? GUNS[f.gunType] : null;
  const w = WEAPONS[f.kit.weapon];
  const weather = WEATHER_INFO[weatherAt(st.weatherSeed, f.x, f.y, st.minute)];
  const light = 0.5 + 0.5 * daylight(st.minute);
  let shots: number, ammoUse: number;
  if (gun) {
    shots = f.guns * gun.rate * dt * (k.tech.includes("bronze") && f.gunType === "cannon" ? 1.2 : 1) * (f.gunType === "cannon" ? weather.powder : 1);
    ammoUse = shots / 10;
  } else {
    shots = f.men * w.rate * dt * (f.kit.weapon === "handgun" ? weather.powder : 1) * weather.ranged;
    ammoUse = shots * w.ammoPerShot;
  }
  if (ammoUse > f.ammo) { shots *= f.ammo / Math.max(1e-9, ammoUse); ammoUse = f.ammo; }
  if (shots <= 0) return;
  f.ammo -= ammoUse;
  const bt = st.battles.find((x) => x.id === f.battleId);
  if (bt) bt.ammoUsed[f.owner] = (bt.ammoUsed[f.owner] ?? 0) + ammoUse;
  const area = b.shape === "circle" ? Math.PI * sz.r * sz.r : sz.len * sz.w;
  const reach = (b.shape === "circle" ? sz.r : sz.len / 2) + 0.3;
  near(ctx, b.x, b.y, reach, (g) => {
    if (g.id === f.id || g.embarked != null || g.base != null && settlementCover(ctx, g) > 1) return;
    const share = shareInside(f, g);
    if (share <= 0) return;
    const menIn = g.men * share;
    const tT = ctx.world.terrainAt(g.x, g.y);
    const cover = (tT === T.DenseForest ? 0.45 : tT === T.LightForest ? 0.7 : 1) * (1 - g.dugIn * 0.3) / wallCover(ctx, g, f.x, f.y);
    let kills: number;
    if (gun) {
      const occupancy = Math.min(1, (menIn * 1.8e-6) / area);
      kills = shots * gun.dmg * 1.1 * occupancy * proficiency(f) * cover * light * SHAPES[g.shape].ranged;
    } else {
      const facing = Math.abs(angDiff(Math.atan2(f.y - g.y, f.x - g.x), g.facing)) < 1;
      const shield = g.kit.shield && facing ? (g.shape === "shieldWall" ? 0.35 : 0.6) : 1;
      const armour = ARMOUR_VALUE[g.kit.armour] + (g.kit.helmet ? 0.08 : 0);
      const p = Math.min(1, (menIn * 5e-7) / area);
      kills = shots * p * 0.16 * w.dmg * (1 - armour * (1 - w.pen)) * shield * cover * proficiency(f) * f.quality * light;
    }
    kills = Math.min(kills, menIn);
    if (kills <= 0) return;
    const friendly = !isHostile(ctx, f, g);
    inflict(ctx, f, g, kills, "front", gun ? gun.shock : w.shock, !friendly);
    ctx.combatThisStep.add(g.id);
    g.lastCombat = st.minute;
    if (!friendly) { ctx.combatThisStep.add(f.id); f.lastCombat = st.minute; provoke(ctx, g, f); }
    else if (g.owner === st.player && rngOnce(ctx, g.id)) note(st, 2, "military", `${g.name} is being hit by the fire of ${f.name}!`, g.x, g.y);
  });
  if (gun) gunShots(ctx, f, b.x, b.y, b.shape === "circle" ? sz.r : sz.len / 2, b.shape === "line" ? b.ang : null);
  else pushFx({ kind: fxKind(f), x0: f.x, y0: f.y, x1: b.x, y1: b.y, r: b.shape === "circle" ? sz.r : sz.len / 2, n: volleySize(f), owner: f.owner, src: f.id, ang: b.shape === "line" ? b.ang : undefined });
}

const warned = new Map<number, number>();
function rngOnce(ctx: Ctx, id: number): boolean {
  const last = warned.get(id) ?? -1e9;
  if (ctx.st.minute - last < 30) return false;
  warned.set(id, ctx.st.minute);
  return true;
}

/**
 * Single gun shots (a few a minute) landing in a spot: each one may strike a wall stretch there.
 * Several hits on the same stretch knock a hole in it.
 */
function gunShots(ctx: Ctx, f: Formation, x: number, y: number, r: number, ang: number | null): void {
  const st = ctx.st, gun = f.guns > 0 && f.gunType ? GUNS[f.gunType] : null;
  if (!gun || f.ammo <= 0) return;
  const k = st.kingdoms[f.owner];
  let acc = (shotAcc.get(f.id) ?? 0) + f.guns * gun.rate * ctx.dt * (k?.tech.includes("bronze") && f.gunType === "cannon" ? 1.2 : 1);
  const siege = ctx.cmd.get(f.id)?.traits.includes("siege") ? 1.3 : 1;
  for (; acc >= 1; acc--) {
    // where this ball lands: scattered over the area
    let px: number, py: number;
    const u = ctx.rng.next() * 2 - 1, v = ctx.rng.next() * 2 - 1;
    if (ang == null) { const a = ctx.rng.next() * Math.PI * 2, d = Math.sqrt(ctx.rng.next()) * r; px = x + Math.cos(a) * d; py = y + Math.sin(a) * d; }
    else { px = x + Math.cos(ang) * u * r + Math.sin(ang) * v * 0.004; py = y + Math.sin(ang) * u * r - Math.cos(ang) * v * 0.004; }
    // extra scatter growing with distance
    const spread = Math.hypot(px - f.x, py - f.y) * 0.012;
    px += (ctx.rng.next() - 0.5) * spread; py += (ctx.rng.next() - 0.5) * spread;
    const hit = strikeWall(ctx, f, px, py, gun, siege);
    f.ammo = Math.max(0, f.ammo - 0.1);
    pushFx({ kind: f.gunType === "cannon" ? "ball" : "stone", x0: f.x, y0: f.y, x1: px, y1: py, r: 0.004, n: 1, owner: f.owner, src: f.id, hit: hit !== "miss" });
    if (hit === "breach") pushFx({ kind: "breach", x0: px, y0: py, x1: px, y1: py, r: 0.012, n: 1, owner: f.owner });
  }
  shotAcc.set(f.id, acc);
}

/** A ball landing at (x, y) hits a wall stretch within a few metres. */
function strikeWall(ctx: Ctx, f: Formation, x: number, y: number, gun: (typeof GUNS)["cannon"], siege: number): "miss" | "hit" | "breach" {
  const st = ctx.st;
  for (const id of settlementGrid(st).get(Math.floor(x / 10) * 4096 + Math.floor(y / 10)) ?? []) {
    const s = st.settlements[id];
    if (!townWalledAndHostile(ctx, s, f.owner) || Math.hypot(s.x - x, s.y - y) > 2.5) continue;
    const wl = townWall(ctx.world, s);
    for (let j = 0; j < wl.pts.length; j++) {
      const [ax, ay] = wl.pts[j], [bx, by] = wl.pts[(j + 1) % wl.pts.length];
      if (distSeg(x, y, ax, ay, bx, by) > 0.008) continue;
      const star = st.kingdoms[s.controller]?.tech.includes("starFort") ?? false;
      const amt = hitPerShot(s.fort, f.gunType ?? "cannon", star) * siege * (gun.wall / 6);
      const opened = damageTownWall(ctx.world, s, j, amt);
      if (opened) {
        note(st, 3, "war", `The guns of ${st.kingdoms[f.owner]?.name ?? f.owner} have opened a breach in the walls of ${s.name}.`, x, y);
        return "breach";
      }
      return "hit";
    }
  }
  for (const w of st.structures) {
    if ((w.type !== "palisade" && w.type !== "stoneWall") || w.hp <= 0 || w.progress < 1 || w.owner === f.owner) continue;
    if (Math.abs(w.x - x) > 7 && Math.abs(w.x2 - x) > 7) continue;
    if (distSeg(x, y, w.x, w.y, w.x2, w.y2) > 0.008) continue;
    const l2 = (w.x2 - w.x) ** 2 + (w.y2 - w.y) ** 2 || 1e-9;
    const u = clamp(((x - w.x) * (w.x2 - w.x) + (y - w.y) * (w.y2 - w.y)) / l2, 0, 1);
    const amt = hitPerShot(w.type === "palisade" ? 1 : 2, f.gunType ?? "cannon", false) * siege * (gun.wall / 6);
    if (damageBuiltWall(w, u, amt)) {
      if (w.owner === st.player || f.owner === st.player) note(st, 2, "war", `A hole has been knocked in the ${w.type === "stoneWall" ? "stone wall" : "palisade"}.`, x, y);
      return "breach";
    }
    return "hit";
  }
  return "miss";
}

/** An AI formation under fire that is free to act goes for the shooters. */
function provoke(ctx: Ctx, t: Formation, by: Formation): void {
  if (t.owner === ctx.st.player || t.routing || isRanged(t.role) || t.base != null) return;
  if (!["hold", "defend", "move", "patrol", "fortify", "guard"].includes(t.order.type)) return;
  if (t.lastCombat === ctx.st.minute && ctx.combatThisStep.has(t.id) && t.order.type !== "move") { /* may be in melee: checked by caller via contact */ }
  if (Math.hypot(by.x - t.x, by.y - t.y) > 1.2 || t.men < by.men * 0.4) return;
  t.order = { type: isCavalry(t.role) ? "charge" : "attack", target: by.id };
  t.path = null;
}

function fxKind(f: Formation): FxKind {
  if (f.guns > 0) return f.gunType === "cannon" ? "ball" : "stone";
  return f.kit.weapon === "crossbow" ? "bolts" : f.kit.weapon === "handgun" ? "bullets" : "arrows";
}
const volleySize = (f: Formation): number => (f.guns > 0 ? f.guns : clamp(Math.round(Math.sqrt(f.men) * 0.9), 3, 45));

// ---------------- morale ----------------
export function moraleCap(f: Formation): number {
  return clamp(45 + f.training * 0.3 + f.exp * 0.35 - (f.supply <= 0 ? 15 : 0) - (f.unpaidDays > 14 ? 10 : 0) - Math.max(0, 60 - f.health) * 0.3, 20, 100);
}

function moraleStep(ctx: Ctx, f: Formation, enemies: Formation[]): void {
  const st = ctx.st, dt = ctx.dt;
  const sides = sideCount.get(f.id) ?? 0;
  sideCount.delete(f.id);
  pendingCas.delete(f.id);
  if (f.men < 1) { destroyFormation(ctx, f, enemies[0] ?? null, false); return; }
  const fighting = ctx.combatThisStep.has(f.id);
  if (!fighting) {
    f.morale = Math.min(moraleCap(f), f.morale + 0.06 * dt);
    if (f.order.type !== "move") rest(f, dt * 0.5);
  } else {
    if (f.fatigue > 70) f.morale -= 0.08 * dt;
    // surrounded
    if ((sides & 5) === 5 || (sides & 6) === 6) f.morale -= 0.8 * dt;
    // outnumbered in contact
    const foes = enemies.reduce((a, e) => a + e.men, 0);
    if (foes > f.men * 2.5) f.morale -= 0.15 * dt;
  }
  f.morale = Math.max(0, f.morale);
  const breakPoint = 14 - discipline(f, ctx.cmd.get(f.id)) * 6;
  if (!f.routing && f.morale < breakPoint && fighting) {
    f.routing = true;
    f.path = null;
    f.order = { type: "retreat" };
    chargeMomentum.delete(f.id);
    // nearby friends are shaken
    near(ctx, f.x, f.y, 1.2, (g) => { if (g.owner === f.owner && g !== f && !g.routing) g.morale -= 6 * (1.3 - discipline(g)); });
    const k = st.kingdoms[f.owner];
    if (k?.player) note(st, 3, "military", `${f.name} is routing!`, f.x, f.y);
    const b = st.battles.find((x) => x.id === f.battleId);
    const u = b?.sides.flatMap((s) => s.units).find((x) => x.id === f.id);
    if (u) u.routed = true;
  }
  // surrender when routing and caught, or nearly annihilated
  if (f.routing && enemies.length > 0 && ((sides & 5) === 5 || f.men < f.startMen * 0.15 || f.fatigue > 95)) {
    destroyFormation(ctx, f, enemies[0], true);
  }
}

function destroyFormation(ctx: Ctx, f: Formation, by: Formation | null, surrendered: boolean): void {
  const st = ctx.st;
  const b = st.battles.find((x) => x.id === f.battleId);
  const u = b?.sides.flatMap((s) => s.units).find((x) => x.id === f.id);
  if (surrendered && by) {
    const captor = st.kingdoms[by.owner];
    if (captor) { captor.prisoners[f.owner] = (captor.prisoners[f.owner] ?? 0) + Math.round(f.men); captor.stats.captured += f.men; }
    if (u) { u.captured = Math.round(f.men); u.end = 0; u.routed = true; }
    // captured equipment
    if (captor) {
      if (f.guns > 0 && f.gunType) captor.equip[f.gunType] += f.guns;
      const a = ammoItem(f);
      if (a && a !== "stone") captor.equip[a] += Math.floor(f.ammo);
    }
    const k = st.kingdoms[f.owner];
    if (k?.player || captor?.player) note(st, 3, "military", `${f.name} (${Math.round(f.men)} men) surrendered to ${st.kingdoms[by.owner]?.name}.`, f.x, f.y);
  } else if (u) u.end = 0;
  const c = ctx.cmd.get(f.id);
  if (c) {
    if (surrendered && by) { c.status = "captured"; c.owner = c.owner; }
    else if (ctx.rng.chance(0.5)) c.status = "dead";
    else { c.status = "wounded"; c.recoverDay = Math.floor(st.minute / 1440) + 60; }
    c.formation = null;
    if (st.kingdoms[c.owner]?.player) note(st, 3, "military", `Commander ${c.name} was ${c.status}.`, f.x, f.y);
  }
  ctx.byId.delete(f.id);
  removeFormation(st, f);
}

export function note(st: GameState, pri: 1 | 2 | 3, cat: GameState["notes"][number]["cat"], text: string, x?: number, y?: number): void {
  st.notes.push({ id: st.nextId++, t: st.minute, pri, cat, text, x, y, read: false });
  if (st.notes.length > 200) st.notes.splice(0, st.notes.length - 200);
}

// ---------------- battle records ----------------
function nearestPlace(st: GameState, x: number, y: number): string {
  let best = "the Field", bd = Infinity;
  for (const s of st.settlements) { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = s.name; } }
  return best;
}

function updateBattles(ctx: Ctx, now: number): void {
  const st = ctx.st;
  for (const id of ctx.combatThisStep) {
    const f = ctx.byId.get(id);
    if (!f) continue;
    let b = f.battleId != null ? st.battles.find((x) => x.id === f.battleId && x.end == null) : undefined;
    if (!b) {
      b = st.battles.find((x) => x.end == null && Math.hypot(x.x - f.x, x.y - f.y) < 6);
      if (!b) {
        b = { id: st.nextId++, name: `Battle of ${nearestPlace(st, f.x, f.y)}`, start: now, end: null, last: now, x: f.x, y: f.y, sides: [], snaps: [], winner: null, factors: [], ammoUsed: {}, commanders: {}, playerSeen: false };
        st.battles.push(b);
        const pk = st.player;
        const involvesPlayer = f.owner === pk || atWar(st, f.owner, pk) && canSee(pk, f);
        if (involvesPlayer) note(st, 3, "war", `${b.name} has begun.`, f.x, f.y);
      }
      f.battleId = b.id;
      f.battles++;
      let side = b.sides.find((s) => s.kingdom === f.owner);
      if (!side) { side = { kingdom: f.owner, units: [] }; b.sides.push(side); }
      if (!side.units.some((u) => u.id === f.id)) side.units.push({ id: f.id, name: f.name, role: f.role, start: Math.round(f.men + (pendingCas.get(f.id) ?? 0)), end: Math.round(f.men), kills: 0, captured: 0, routed: false });
      const c = ctx.cmd.get(f.id);
      if (c) b.commanders[f.owner] = c.name;
    }
    b.last = now;
    if (f.owner === st.player) b.playerSeen = true;
  }
  for (const b of st.battles) {
    if (b.end != null) continue;
    // keep unit stats current
    for (const s of b.sides) for (const u of s.units) {
      const f = ctx.byId.get(u.id);
      if (f) { u.end = Math.round(f.men); u.kills = Math.round(f.kills); }
    }
    if (now - (b.snaps[b.snaps.length - 1]?.t ?? -1e9) >= 5) {
      const units: [number, number, number, number, number][] = [];
      for (const s of b.sides) for (const u of s.units) { const f = ctx.byId.get(u.id); if (f) units.push([f.id, +f.x.toFixed(3), +f.y.toFixed(3), Math.round(f.men), f.routing ? 1 : 0]); }
      b.snaps.push({ t: now, u: units });
      if (b.snaps.length > 400) b.snaps.splice(1, 1);
    }
    if (now - b.last > 45) concludeBattle(ctx, b, now);
  }
  if (st.battles.length > 60) st.battles.splice(0, st.battles.length - 60);
}

function concludeBattle(ctx: Ctx, b: Battle, now: number): void {
  const st = ctx.st;
  b.end = now;
  const score = (s: Battle["sides"][number]) => {
    const start = s.units.reduce((a, u) => a + u.start, 0);
    const end = s.units.reduce((a, u) => a + (u.routed ? u.end * 0.3 : u.end), 0);
    return start ? end / start : 0;
  };
  const ranked = [...b.sides].sort((p, q) => score(q) - score(p));
  b.winner = ranked[0]?.kingdom ?? null;
  // experience for survivors
  for (const s of b.sides) {
    const won = s.kingdom === b.winner;
    for (const u of s.units) {
      const f = ctx.byId.get(u.id);
      if (!f) continue;
      f.exp = Math.min(100, f.exp + (won ? 9 : 4) * (u.start > 0 ? Math.min(2, 1 + (u.start - u.end) / u.start) : 1));
      f.battleId = null;
      f.startMen = f.men;
      const c = ctx.cmd.get(f.id);
      if (c) { c.exp += won ? 12 : 5; if (c.exp > (c.skill + 1) * 25 && c.skill < 10) c.skill++; }
    }
    const k = st.kingdoms[s.kingdom];
    if (k) { if (won) k.stats.battlesWon++; else k.stats.battlesLost++; }
    if (k) k.warExhaustion = Math.min(100, k.warExhaustion + s.units.reduce((a, u) => a + u.start - u.end, 0) / 2000);
  }
  // war score
  for (const w of st.wars) {
    const ws: string | null = b.winner;
    if (!ws) continue;
    const loser = b.sides.find((s) => s.kingdom !== ws)?.kingdom;
    if (!loser || !atWar(st, ws, loser)) continue;
    const cas = b.sides.reduce((a, s) => a + s.units.reduce((x, u) => x + (u.start - u.end), 0), 0);
    const pts = Math.min(15, 2 + cas / 800);
    w.score[ws] = (w.score[ws] ?? 0) + pts;
    w.score[loser] = (w.score[loser] ?? 0) - pts;
  }
  b.factors = explainBattle(ctx, b);
  const p = st.player;
  if (b.sides.some((s) => s.kingdom === p)) {
    note(st, 3, "war", `${b.name} ended: ${b.winner === p ? "victory" : "defeat"}.`, b.x, b.y);
    st.chronicle.push({ t: st.minute, text: `${b.name}: ${st.kingdoms[b.winner ?? ""]?.name ?? "No one"} prevailed.`, kingdom: p });
  }
}

function explainBattle(ctx: Ctx, b: Battle): string[] {
  const st = ctx.st;
  const out: string[] = [];
  const stat = (kid: string) => {
    const side = b.sides.find((s) => s.kingdom === kid)!;
    const fs = side.units.map((u) => ctx.byId.get(u.id)).filter((x): x is Formation => !!x);
    const men = side.units.reduce((a, u) => a + u.start, 0);
    const avg = (fn: (f: Formation) => number) => (fs.length ? fs.reduce((a, f) => a + fn(f) * f.men, 0) / Math.max(1, fs.reduce((a, f) => a + f.men, 0)) : 0);
    return { men, training: avg((f) => f.training), exp: avg((f) => f.exp), fatigue: avg((f) => f.fatigue), supply: avg((f) => (f.supply > 0 ? 1 : 0)), height: avg((f) => ctx.world.heightM(f.x, f.y)), routed: side.units.filter((u) => u.routed).length, units: side.units.length, cav: side.units.filter((u) => isCavalry(u.role)).length, ranged: side.units.filter((u) => isRanged(u.role)).length };
  };
  if (b.sides.length < 2 || !b.winner) return ["The engagement was inconclusive."];
  const w = stat(b.winner), lId = b.sides.find((s) => s.kingdom !== b.winner)!.kingdom, l = stat(lId);
  const wn = st.kingdoms[b.winner]?.name ?? "Victor", ln = st.kingdoms[lId]?.name ?? "Defeated";
  if (w.men < l.men * 0.8) out.push(`${wn} won despite being outnumbered (${Math.round(w.men)} against ${Math.round(l.men)}).`);
  else if (w.men > l.men * 1.5) out.push(`Numerical superiority: ${wn} fielded ${(w.men / Math.max(1, l.men)).toFixed(1)}× as many men.`);
  if (w.training - l.training > 12) out.push(`Better training (${w.training.toFixed(0)} vs ${l.training.toFixed(0)}).`);
  if (l.training < 30) out.push(`${ln}'s troops were poorly trained.`);
  if (w.exp - l.exp > 12) out.push(`Veteran experience favoured ${wn}.`);
  if (w.height - l.height > 40) out.push(`${wn} held the high ground (+${Math.round(w.height - l.height)} m).`);
  if (l.height - w.height > 40) out.push(`${wn} won while attacking uphill.`);
  if (l.fatigue > 60) out.push(`${ln}'s formations were exhausted.`);
  if (l.supply < 0.5) out.push(`${ln} fought without supplies.`);
  if (l.routed > 0) out.push(`${l.routed} of ${l.units} ${ln} formations broke and fled.`);
  if (w.ranged > 0 && w.ranged >= l.ranged) out.push(`Missile troops weakened the enemy before contact.`);
  if (w.cav > l.cav) out.push(`Cavalry exploited open flanks.`);
  if (!out.length) out.push("A hard-fought engagement decided by morale.");
  return out;
}

export function roleLabel(f: Formation): string { return ROLE_INFO[f.role].name; }
