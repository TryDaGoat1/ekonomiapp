// Fog of war. Every kingdom, the player included, sees only what its observers can see.

import { hash2 } from "../core/rng";
import { T, type World } from "../world/world";
import type { Formation, GameState } from "./types";
import { visionMult } from "./weather";
import { isCavalry } from "../data/units";

export interface Observer { owner: string; x: number; y: number; range: number; h: number; scout: boolean }

/** visible[formationId] = set of kingdoms that currently see it. Rebuilt periodically, not saved. */
export const visibility = { map: new Map<number, Set<string>>(), at: -1, observers: [] as Observer[] };

export function observerRange(world: World, st: GameState, f: Formation): number {
  let r = f.role === "scouts" ? 26 : isCavalry(f.role) ? 12 : 8;
  r += Math.min(14, world.heightM(f.x, f.y) / 120);
  const t = world.terrainAt(f.x, f.y);
  if (t === T.DenseForest) r *= 0.45;
  else if (t === T.LightForest) r *= 0.7;
  return r * visionMult(st.weatherSeed, f.x, f.y, st.minute);
}

export function buildObservers(world: World, st: GameState): Observer[] {
  const obs: Observer[] = [];
  for (const f of st.formations) {
    if (f.embarked != null) continue;
    obs.push({ owner: f.owner, x: f.x, y: f.y, range: observerRange(world, st, f), h: world.heightM(f.x, f.y) + 10, scout: f.role === "scouts" });
  }
  for (const s of st.settlements) {
    const vm = visionMult(st.weatherSeed, s.x, s.y, st.minute);
    obs.push({ owner: s.controller, x: s.x, y: s.y, range: (s.kind === "castle" ? 18 : 14) * vm, h: world.heightM(s.x, s.y) + 25, scout: false });
  }
  for (const b of st.structures) {
    if (b.progress < 1) continue;
    const r = b.type === "watchtower" ? 32 : b.type === "tower" ? 22 : b.type === "fort" || b.type === "castle" ? 20 : b.type === "camp" || b.type === "depot" ? 10 : 0;
    if (r) obs.push({ owner: b.owner, x: b.x, y: b.y, range: r * visionMult(st.weatherSeed, b.x, b.y, st.minute), h: world.heightM(b.x, b.y) + 20, scout: true });
  }
  for (const fl of st.fleets) obs.push({ owner: fl.owner, x: fl.x, y: fl.y, range: 14, h: 15, scout: false });
  return obs;
}

function lineOfSight(world: World, o: Observer, x: number, y: number, th: number): boolean {
  const d = Math.hypot(x - o.x, y - o.y);
  if (d < 3) return true;
  const steps = Math.min(16, Math.ceil(d / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const px = o.x + (x - o.x) * t, py = o.y + (y - o.y) * t;
    const line = o.h + (th - o.h) * t;
    if (world.heightM(px, py) > line + 120) return false;
  }
  return true;
}

export function updateVisibility(world: World, st: GameState): void {
  const obs = buildObservers(world, st);
  visibility.observers = obs;
  visibility.map.clear();
  visibility.at = st.minute;
  // bucket observers on a coarse grid
  const B = 40;
  const grid = new Map<number, Observer[]>();
  const key = (cx: number, cy: number) => cx * 4096 + cy;
  for (const o of obs) {
    const k = key(Math.floor(o.x / B), Math.floor(o.y / B));
    const l = grid.get(k);
    if (l) l.push(o); else grid.set(k, [o]);
  }
  const closeness = new Map<number, Map<string, number>>();
  for (const f of st.formations) {
    if (f.embarked != null) continue;
    const seen = new Set<string>([f.owner]);
    const cl = new Map<string, number>();
    closeness.set(f.id, cl);
    const t = world.terrainAt(f.x, f.y);
    const conceal = t === T.DenseForest ? 0.28 : t === T.LightForest ? 0.55 : 1;
    const size = f.men < 150 ? 0.7 : f.men > 3000 ? 1.2 : 1;
    const th = world.heightM(f.x, f.y) + 2;
    const cx = Math.floor(f.x / B), cy = Math.floor(f.y / B);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const l = grid.get(key(cx + dx, cy + dy));
        if (!l) continue;
        for (const o of l) {
          const d = Math.hypot(o.x - f.x, o.y - f.y);
          const r = o.range * (d < 1.5 ? 1 : conceal) * size * (o.scout ? 1.1 : 1);
          if (d > r) continue;
          const rel = (d / Math.max(1, o.range)) * (o.scout ? 0.5 : 1);
          if (seen.has(o.owner)) { if (rel < (cl.get(o.owner) ?? 1)) cl.set(o.owner, rel); continue; }
          if (lineOfSight(world, o, f.x, f.y, th)) { seen.add(o.owner); cl.set(o.owner, rel); }
        }
      }
    visibility.map.set(f.id, seen);
  }
  // refresh intelligence
  for (const kid of st.order) {
    const k = st.kingdoms[kid];
    if (!k.alive) continue;
    for (const e of Object.values(k.intel)) e.visible = false;
    for (const f of st.formations) {
      if (f.owner === kid || f.embarked != null) continue;
      if (!visibility.map.get(f.id)?.has(kid)) continue;
      const nearest = closeness.get(f.id)?.get(kid) ?? 1;
      const err = 0.04 + 0.32 * nearest;
      const n = hash2(f.id, Math.floor(st.minute / 360), 17) - 0.5;
      k.intel[f.id] = { id: f.id, owner: f.owner, x: f.x, y: f.y, est: Math.max(10, Math.round((f.men * (1 + n * 2 * err)) / 10) * 10), err, role: f.role, seen: st.minute, visible: true };
    }
    // forget very old or destroyed formations
    for (const [id, e] of Object.entries(k.intel)) {
      if (st.minute - e.seen > 1440 * 90 || (!e.visible && !st.formations.some((f) => f.id === e.id) && st.minute - e.seen > 1440 * 5)) delete k.intel[Number(id)];
    }
  }
}

export function canSee(kid: string, f: Formation): boolean {
  if (f.owner === kid) return true;
  return visibility.map.get(f.id)?.has(kid) ?? false;
}
