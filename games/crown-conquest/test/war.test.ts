import { describe, expect, it } from "vitest";
import { World } from "../src/world/world";
import { createGame } from "../src/sim/create";
import { applyProposal, evaluate, strength } from "../src/sim/diplomacy";
import { burn, capitalHeld, dailySieges, orderStorm, peaceCost, plunder, stormCheck, surrenderOdds } from "../src/sim/war";
import { popOf } from "../src/sim/economy";
import type { GameState } from "../src/sim/types";
import { armyScale, raidiness } from "../src/sim/ai";
import { makeFormation } from "../src/sim/military";
import { pathTo } from "../src/sim/battle";

const world = new World(1450);
const game = (): GameState => createGame(world, { seed: 1450, player: "france", custom: null, difficulty: "normal", campaignName: "t" });

describe("peace treaties", () => {
  it("refuses annexation until the capital falls, then accepts it", () => {
    const st = game();
    const terms = { kind: "peace" as const, cede: [], gold: 0, vassal: false, annex: true };
    expect(evaluate(st, "france", "england", terms).accept).toBe(false);
    const london = st.settlements[st.kingdoms.england.capital];
    london.controller = "france";
    expect(capitalHeld(st, "france", "england")).toBe(true);
    const v = evaluate(st, "france", "england", terms);
    expect(v.accept, v.reasons.join("; ")).toBe(true);
  });

  it("prices occupied towns far below towns still held by the enemy", () => {
    const st = game();
    const s = st.settlements.find((x) => x.owner === "england" && x.id !== st.kingdoms.england.capital)!;
    const held = () => peaceCost(st, "france", "england", { kind: "peace", cede: [s.id], gold: 0, vassal: false }).total;
    const before = held();
    s.controller = "france";
    expect(held()).toBeLessThan(before / 2);
  });

  it("annexation hands over every settlement and ends the realm", () => {
    const st = game();
    const owned = st.settlements.filter((s) => s.owner === "england").map((s) => s.id);
    applyProposal(st, world, "france", "england", { kind: "peace", cede: [], gold: 0, vassal: false, annex: true });
    for (const id of owned) { expect(st.settlements[id].owner).toBe("france"); expect(st.settlements[id].controller).toBe("france"); }
    expect(st.kingdoms.england.alive).toBe(false);
    expect(st.wars.some((w) => w.attackers.includes("england") || w.defenders.includes("england"))).toBe(false);
  });
});

describe("sieges", () => {
  it("intact walls need a breach or siege kits before a storm", () => {
    const st = game();
    const s = st.settlements.find((x) => x.owner === "england" && x.wallMax > 0)!;
    s.siegeBy = "france";
    st.kingdoms.france.equip.siegeKit = 0;
    expect(stormCheck(st, s, "france")).toMatch(/breach/);
    s.wallHp = s.wallMax * 0.2;
    expect(stormCheck(st, s, "france")).toBeNull();
    expect(orderStorm(st, s, "france")).toBe("");
    expect(s.stormBy).toBe("france");
  });

  it("a starving, breached garrison surrenders and becomes prisoners", () => {
    const st = game();
    const s = st.settlements.find((x) => x.owner === "england" && x.wallMax > 0 && x.id !== st.kingdoms.england.capital)!;
    const fresh = surrenderOdds(st, { ...s, siegeDays: 0 }, "france");
    s.siegeBy = "france"; s.garrisonFood = 0; s.wallHp = 0; s.siegeDays = 60; s.garrison = 300;
    expect(surrenderOdds(st, s, "france")).toBeGreaterThan(fresh + 0.3);
    for (let d = 0; d < 30 && s.controller !== "france"; d++) { st.minute += 1440; dailySieges(st, world); }
    expect(s.controller).toBe("france");
    expect(st.kingdoms.france.prisoners.england).toBeGreaterThan(0);
  });
});

describe("captured towns", () => {
  it("plunder pays once a year; burning razes walls and people", () => {
    const st = game();
    const s = st.settlements.find((x) => x.owner === "england" && x.fort >= 1 && x.id !== st.kingdoms.england.capital)!;
    s.controller = "france";
    const gold = st.kingdoms.france.gold, pop = popOf(s);
    expect(plunder(st, s, "france")).toBe("");
    expect(st.kingdoms.france.gold).toBeGreaterThan(gold);
    expect(popOf(s)).toBeLessThan(pop);
    expect(plunder(st, s, "france")).not.toBe("");
    expect(burn(st, s, "france")).toBe("");
    expect(s.fort).toBe(0);
    expect(s.wallMax).toBe(0);
    expect(popOf(s)).toBeLessThan(pop * 0.4);
    expect(st.kingdoms.england.relations.france).toBeLessThan(-50);
  });
});

describe("invasion routes", () => {
  it("road raiders keep to roads, cross-country raiders avoid them", () => {
    const st = game();
    const a = st.settlements[st.kingdoms.france.capital], b = st.settlements.find((s) => s.owner === "france" && Math.hypot(s.x - a.x, s.y - a.y) > 150)!;
    const share = (mode: "road" | "wild") => {
      const p = world.path(a.x, a.y, b.x, b.y, mode)!;
      let on = 0, n = 0;
      for (let i = 0; i + 1 < p.length; i++) for (let t = 0; t < 1; t += 0.25) { n++; if (world.road[world.idx(p[i][0] + (p[i + 1][0] - p[i][0]) * t, p[i][1] + (p[i + 1][1] - p[i][1]) * t)]) on++; }
      return on / Math.max(1, n);
    };
    expect(share("road")).toBeGreaterThan(share("wild") + 0.2);
    expect(strength(st, "france")).toBeGreaterThan(0);
  });
});

describe("ways of war", () => {
  it("rich crowns rarely raid and field big armies; poor raiding peoples raid more with smaller armies", () => {
    const st = game();
    const K = st.kingdoms;
    for (const rich of ["france", "burgundy", "venice"]) for (const poor of ["novgorod", "lithuania", "ireland", "horde"]) {
      expect(raidiness(K[rich])).toBeLessThan(raidiness(K[poor]) - 0.4);
      expect(armyScale(K[rich])).toBeGreaterThan(armyScale(K[poor]) * 1.3);
    }
  });

  it("the main army marches by road", () => {
    const st = game();
    const a = st.settlements[st.kingdoms.france.capital], b = st.settlements.find((s) => s.owner === "france" && Math.hypot(s.x - a.x, s.y - a.y) > 150)!;
    const f = makeFormation(st, "france", "Main", 3000, { weapon: "spear", shield: true, armour: "light", helmet: true, mounted: false, lance: false }, 0, null, 0);
    f.x = a.x; f.y = a.y;
    pathTo({ world }, f, b.x, b.y, "road");
    const p = [[f.x, f.y], ...f.path!];
    let on = 0, n = 0;
    for (let i = 0; i + 1 < p.length; i++) for (let t = 0; t < 1; t += 0.25) { n++; if (world.road[world.idx(p[i][0] + (p[i + 1][0] - p[i][0]) * t, p[i][1] + (p[i + 1][1] - p[i][1]) * t)]) on++; }
    expect(on / n).toBeGreaterThan(0.6);
  });
});
