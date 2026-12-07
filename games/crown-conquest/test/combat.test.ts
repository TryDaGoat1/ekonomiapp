import { describe, expect, it } from "vitest";
import { World } from "../src/world/world";
import { createGame } from "../src/sim/create";
import { barrageSize, clearDetours, stepFormations } from "../src/sim/battle";
import { makeFormation } from "../src/sim/military";
import { barrageOrder } from "../src/game/orders";
import { insideTown, isHole, townWall } from "../src/sim/walls";
import { footprint } from "../src/sim/military";
import type { Formation, GameState, Settlement } from "../src/sim/types";
import type { Kit } from "../src/data/units";
import { updateVisibility, visibility } from "../src/sim/vision";
import { hourlyControl } from "../src/sim/control";

const world = new World(1450);
const foot: Kit = { weapon: "spear", shield: true, armour: "light", helmet: true, mounted: false, lance: false };
const bows: Kit = { weapon: "bow", shield: false, armour: "none", helmet: false, mounted: false, lance: false };

function setup(): { st: GameState; town: Settlement } {
  const st = createGame(world, { seed: 1450, player: "france", custom: null, difficulty: "normal", campaignName: "t" });
  st.formations = [];
  st.structures = [];
  st.wars.push({ id: st.nextId++, attackers: ["france"], defenders: ["england"], start: st.minute, score: {}, name: "Test war" });
  // a walled English town with a garrison
  const town = st.settlements.find((s) => s.controller === "england" && s.fort >= 2 && s.wallMax > 0 && s.id !== st.kingdoms.england.capital)!;
  town.garrison = 800; town.wallHp = town.wallMax; town.wallDmg = undefined;
  clearDetours();
  return { st, town };
}

function place(st: GameState, owner: string, men: number, kit: Kit, x: number, y: number, guns = 0): Formation {
  const f = makeFormation(st, owner, `${owner} ${st.nextId}`, men, kit, guns, guns ? "cannon" : null, 0);
  f.x = x; f.y = y; f.ammo = 500; f.ammoMax = 500; f.training = 60; f.morale = 80;
  return f;
}

function run(st: GameState, minutes: number, each?: () => void): void {
  for (let i = 0; i < minutes; i++) {
    if (i % 10 === 0) { visibility.at = -1; updateVisibility(world, st); }
    stepFormations(st, world, 1); st.minute++; each?.();
  }
}

/** A point just outside the town wall, on the side away from water. */
function outside(town: Settlement, dist: number): [number, number] {
  const w = townWall(world, town);
  const g = w.pts[w.gates[0]];
  const dx = g[0] - town.x, dy = g[1] - town.y, l = Math.hypot(dx, dy);
  // beside the gate, not in front of it
  const a = Math.atan2(dy, dx) + 0.5;
  return [town.x + Math.cos(a) * (l + dist), town.y + Math.sin(a) * (l + dist)];
}

describe("walls", () => {
  it("enemy troops stop at intact town walls", () => {
    const { st, town } = setup();
    const [x, y] = outside(town, 0.4);
    const f = place(st, "france", 1500, foot, x, y);
    f.order = { type: "move", x: town.x, y: town.y };
    let entered = false;
    run(st, 120, () => { if (insideTown(world, town, f.x, f.y)) entered = true; });
    expect(entered).toBe(false);
    expect(Math.hypot(f.x - town.x, f.y - town.y)).toBeLessThan(townWall(world, town).ext + 0.15);
  });

  it("the town's own troops march out through a gate", () => {
    const { st, town } = setup();
    const w = townWall(world, town);
    const f = place(st, "england", 600, foot, town.x, town.y);
    const [x, y] = outside(town, 0.6);
    f.order = { type: "move", x, y };
    let nearGate = false;
    run(st, 240, () => { for (const g of w.gates) if (Math.hypot(f.x - w.pts[g][0], f.y - w.pts[g][1]) < 0.05) nearGate = true; });
    expect(nearGate).toBe(true);
    expect(Math.hypot(f.x - x, f.y - y)).toBeLessThan(0.05);
  });

  it("cannon fire on one spot knocks a hole, and the attackers go through it", () => {
    const { st, town } = setup();
    const w = townWall(world, town);
    const [x, y] = outside(town, 0.35);
    // aim at the wall stretch nearest to the battery
    let bj = 0, bd = Infinity;
    w.pts.forEach((p, j) => { const q = w.pts[(j + 1) % w.pts.length]; const d = Math.hypot((p[0] + q[0]) / 2 - x, (p[1] + q[1]) / 2 - y); if (d < bd) { bd = d; bj = j; } });
    const [a, b] = [w.pts[bj], w.pts[(bj + 1) % w.pts.length]];
    const guns = place(st, "france", 40, foot, x, y, 6);
    barrageOrder([guns], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "circle");
    run(st, 400);
    expect(isHole(town, bj) || town.wallDmg!.some((d) => d >= 1)).toBe(true);
    // infantry ordered into the town now gets in through the breach
    town.garrison = 30; // the defenders are spent
    const f = place(st, "france", 800, foot, x, y);
    f.order = { type: "move", x: town.x, y: town.y };
    let entered = false;
    run(st, 240, () => { if (insideTown(world, town, f.x, f.y)) entered = true; });
    expect(entered).toBe(true);
  });

  it("defenders on the wall shoot a lone attacker; once inside a breach the garrison is fought in the streets", () => {
    const { st, town } = setup();
    town.garrison = 400;
    const [x, y] = outside(town, 0.02);
    const f = place(st, "france", 800, foot, x, y);
    f.order = { type: "hold", x, y };
    run(st, 20);
    expect(f.men).toBeLessThan(800);
    // knock a hole and walk in
    const w = townWall(world, town);
    town.wallDmg = w.pts.map(() => 0); town.wallDmg[0] = 1.2; town.wallHp = town.wallMax * 0.3;
    f.x = town.x; f.y = town.y; f.order = { type: "hold", x: town.x, y: town.y };
    const men = f.men, gar = town.garrison;
    run(st, 60);
    expect(f.men).toBe(men); // no more arrows from the walls
    hourlyControl(st, world);
    expect(town.garrison).toBeLessThan(gar);
  });

  it("enemies walk around the end of a palisade; own troops use their gate", () => {
    const { st, town } = setup();
    // open field well away from the town
    const cx = town.x + 6, cy = town.y + 6;
    st.structures.push({ id: st.nextId++, owner: "england", type: "palisade", x: cx - 0.5, y: cy, x2: cx + 0.5, y2: cy, hp: 900, maxHp: 900, progress: 1, labour: 0 });
    const fr = place(st, "france", 500, foot, cx, cy - 0.3);
    fr.order = { type: "move", x: cx, y: cy + 0.3 };
    let crossedAt: number | null = null;
    let prevY = fr.y;
    run(st, 300, () => { if (prevY < cy && fr.y >= cy) crossedAt = fr.x; prevY = fr.y; });
    expect(fr.y).toBeGreaterThan(cy);
    expect(Math.abs(crossedAt! - cx)).toBeGreaterThan(0.5); // past the end, not through the wall
    // an English gate in the middle: English troops go straight through it
    st.structures.push({ id: st.nextId++, owner: "england", type: "gate", x: cx + 0.1, y: cy, x2: cx + 0.1, y2: cy, hp: 300, maxHp: 300, progress: 1, labour: 0 });
    const en = place(st, "england", 500, foot, cx, cy - 0.3);
    en.order = { type: "move", x: cx, y: cy + 0.3 };
    crossedAt = null; prevY = en.y;
    run(st, 300, () => { if (prevY < cy && en.y >= cy) crossedAt = en.x; prevY = en.y; });
    expect(en.y).toBeGreaterThan(cy);
    expect(Math.abs(crossedAt! - (cx + 0.1))).toBeLessThan(0.02);
  });
});

describe("area fire", () => {
  it("the beaten zone grows with the number of shooters; guns hit a small spot", () => {
    const { st } = setup();
    const few = place(st, "france", 50, bows, 0, 0), many = place(st, "france", 2000, bows, 0, 0);
    const guns = place(st, "france", 40, foot, 0, 0, 4);
    expect(barrageSize(many).r).toBeGreaterThan(barrageSize(few).r * 2);
    expect(barrageSize(guns).r).toBeLessThan(barrageSize(few).r);
  });

  it("arrows falling on a circle hit friend and foe alike", () => {
    const { st, town } = setup();
    const cx = town.x + 8, cy = town.y + 8;
    const archers = place(st, "france", 1500, bows, cx - 0.15, cy);
    const own = place(st, "france", 500, foot, cx, cy);
    const foe = place(st, "england", 500, foot, cx + 0.01, cy + 0.015);
    own.order = { type: "hold", x: own.x, y: own.y };
    foe.order = { type: "hold", x: foe.x, y: foe.y };
    barrageOrder([archers], cx, cy, "circle");
    run(st, 5);
    expect(own.men).toBeLessThan(500);
    expect(foe.men).toBeLessThan(500);
  });
});

describe("battle lines", () => {
  it("enemy formations do not walk into each other, and the stronger side pushes", () => {
    const { st, town } = setup();
    const cx = town.x + 10, cy = town.y + 10;
    const big = place(st, "france", 3000, foot, cx - 0.3, cy);
    const small = place(st, "england", 600, foot, cx + 0.3, cy);
    big.facing = 0; small.facing = Math.PI;
    big.order = { type: "attack", target: small.id };
    small.order = { type: "hold", x: small.x, y: small.y };
    st.kingdoms.england.intel = {}; // visibility is not needed when the target is set
    let minGap = Infinity;
    const startX = small.x;
    run(st, 60, () => {
      if (!st.formations.includes(small)) return;
      const need = footprint(big)[1] / 2 + footprint(small)[1] / 2;
      minGap = Math.min(minGap, Math.hypot(small.x - big.x, small.y - big.y) - need);
    });
    expect(minGap).toBeGreaterThan(-0.004);
    if (st.formations.includes(small)) expect(small.x).toBeGreaterThan(startX + 0.005);
  });
});
