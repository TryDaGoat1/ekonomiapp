// Fixed-step simulation clock and scheduling of hourly, daily and monthly systems.

import { dayOf, monthIndex } from "../core/calendar";
import type { World } from "../world/world";
import { aiTactics, aiThink, rebelThink } from "./ai";
import { stepFormations, hostile, hotOwners } from "./battle";
import { dailyRaids, dailySupply, hourlyControl, watchReports } from "./control";
import { dailyLevies, dailySieges } from "./war";
import { dailyConstruction } from "./construction";
import { monthlyDiplomacy } from "./diplomacy";
import { dailyEconomy, monthlyEconomy } from "./economy";
import { dailyEvents } from "./events";
import { dailyTraining } from "./military";
import { stepNaval } from "./naval";
import { dailyMarket, dailyProduction } from "./production";
import type { GameState } from "./types";
import { updateVisibility, visibility } from "./vision";

export const TACTICAL_DT = 1;
export const STRATEGIC_DT = 10;

let tacticalUntil = -1;

/** True when the player's forces are near the enemy: the whole clock then runs in 1-minute steps
 * so the battle can be watched and commanded smoothly. Other battles are sub-stepped locally. */
export function isTactical(st: GameState): boolean {
  if (hotOwners.has(st.player)) return true;
  if (st.battles.some((b) => b.end == null && b.sides.some((s) => s.kingdom === st.player))) return true;
  return st.minute < tacticalUntil;
}

function checkProximity(st: GameState): void {
  const fs = st.formations.filter((f) => f.embarked == null);
  const B = 8;
  const grid = new Map<number, typeof fs>();
  for (const f of fs) {
    const k = Math.floor(f.x / B) * 8192 + Math.floor(f.y / B);
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(f);
  }
  for (const f of fs) {
    const cx = Math.floor(f.x / B), cy = Math.floor(f.y / B);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const g of grid.get((cx + dx) * 8192 + cy + dy) ?? []) {
          if (g.id > f.id && (f.owner === st.player || g.owner === st.player) && hostile(st, f, g) && Math.hypot(g.x - f.x, g.y - f.y) < 10) { tacticalUntil = st.minute + 30; return; }
        }
  }
}

export interface StepResult { newDay: boolean; newMonth: boolean }

/** Advances the simulation by one step. Returns which periodic systems ran. */
export function step(st: GameState, world: World): StepResult & { dt: number } {
  const tactical = isTactical(st);
  const dt = tactical ? TACTICAL_DT : STRATEGIC_DT;
  const before = st.minute;
  const prevDay = dayOf(before), prevMonth = monthIndex(before);
  const prevHour = Math.floor(before / 60);
  if (visibility.at < 0 || st.minute - visibility.at >= (tactical ? 10 : 30) || visibility.at > st.minute) updateVisibility(world, st);
  stepFormations(st, world, dt, (off) => {
    if (off % 4 === 0) for (const kid of hotOwners) { const k = st.kingdoms[kid]; if (k?.alive && !k.player && kid !== "rebels") aiTactics(st, k); }
  });
  stepNaval(st, world, dt);
  st.minute += dt;
  if (Math.floor(st.minute / 30) !== Math.floor(before / 30)) checkProximity(st);
  if (tactical && Math.floor(st.minute / 4) !== Math.floor(before / 4)) {
    for (const kid of hotOwners) { const k = st.kingdoms[kid]; if (k?.alive && !k.player && kid !== "rebels") aiTactics(st, k); }
  }
  if (Math.floor(st.minute / 60) !== prevHour) {
    hourlyControl(st, world);
    watchReports(st, world);
    for (const kid of st.order) {
      const k = st.kingdoms[kid];
      if (k.alive && !k.player && st.minute >= k.ai.nextThink) { aiThink(st, world, k); k.ai.nextThink = st.minute + 1440 * 2; }
    }
    if (Math.floor(st.minute / 360) !== Math.floor(before / 360)) rebelThink(st);
  }
  const newDay = dayOf(st.minute) !== prevDay;
  const newMonth = monthIndex(st.minute) !== prevMonth;
  if (newDay) {
    for (const kid of st.order) {
      const k = st.kingdoms[kid];
      if (!k.alive) continue;
      dailyEconomy(st, world, k);
      dailyProduction(st, k);
    }
    for (const f of st.formations) dailyTraining(st, f);
    dailySupply(st, world);
    dailySieges(st, world);
    dailyLevies(st);
    dailyRaids(st, world);
    dailyConstruction(st, world);
    dailyMarket(st);
    dailyEvents(st, world);
    for (const c of st.commanders) if (c.status === "wounded" && dayOf(st.minute) >= c.recoverDay) c.status = "active";
  }
  if (newMonth) {
    for (const kid of st.order) { const k = st.kingdoms[kid]; if (k.alive) monthlyEconomy(st, world, k); }
    monthlyDiplomacy(st);
    if (monthIndex(st.minute) % 12 === 0) for (const c of st.commanders) { c.age++; if (c.status === "active" && c.age > 62 && (c.id + c.age) % 4 === 0) c.status = "retired"; }
  }
  return { newDay, newMonth, dt };
}

/** Advances by up to `minutes`, bounded by a real-time budget. Returns minutes simulated. */
export function advance(st: GameState, world: World, minutes: number, budgetMs: number, onDay?: (r: StepResult) => void): number {
  const t0 = performance.now();
  const target = st.minute + minutes;
  let done = 0;
  while (st.minute < target) {
    const r = step(st, world);
    done += r.dt;
    if (r.newDay || r.newMonth) onDay?.(r);
    if (performance.now() - t0 > budgetMs) break;
  }
  return done;
}
