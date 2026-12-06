import { describe, expect, it } from "vitest";
import { START_TECHS, TECHS, TECH_BY_ID, itemUnlocked, missingChain, unlockTech } from "../src/data/tech";
import { RECIPES, type ProdItem } from "../src/data/goods";
import { addOrder } from "../src/sim/production";
import { nextResearch } from "../src/sim/economy";
import type { GameState, Kingdom } from "../src/sim/types";

describe("research tree", () => {
  it("is consistent: known requirements, earlier tiers, no cycles", () => {
    for (const t of TECHS) {
      for (const r of t.req) {
        expect(TECH_BY_ID[r], `${t.id} requires unknown ${r}`).toBeTruthy();
        expect(TECH_BY_ID[r].tier, `${t.id} requires ${r} in a later or same tier`).toBeLessThan(t.tier);
      }
      expect(missingChain([], t.id).at(-1)?.id).toBe(t.id);
    }
  });

  it("locks gunpowder items at the start and lists the path in research order", () => {
    expect(itemUnlocked(START_TECHS, "spear")).toBe(true);
    expect(itemUnlocked(START_TECHS, "cannon")).toBe(false);
    expect(unlockTech("cannon")?.id).toBe("bombards");
    expect(missingChain(START_TECHS, "bombards").map((t) => t.id)).toEqual(["corning", "bombards"]);
    expect(missingChain([...START_TECHS, "corning"], "bombards").map((t) => t.id)).toEqual(["bombards"]);
  });

  it("every producible item is either known in 1450 or unlocked by exactly one technology", () => {
    for (const item of Object.keys(RECIPES) as ProdItem[]) {
      const by = TECHS.filter((t) => t.unlocks?.includes(item));
      expect(by.length, item).toBeLessThanOrEqual(1);
    }
  });

  it("refuses production of locked items and starts queued research in order", () => {
    const k = { tech: [...START_TECHS], production: [], research: null, researchProgress: 0, researchQueue: ["bombards", "corning"] } as unknown as Kingdom;
    const st = { nextId: 1 } as unknown as GameState;
    expect(typeof addOrder(st, k, "cannon", 2)).toBe("string");
    expect(typeof addOrder(st, k, "spear", 2)).toBe("object");
    nextResearch(k); // bombards needs corning first: skipped, corning starts
    expect(k.research).toBe("corning");
    expect(k.researchQueue).toEqual(["bombards"]);
  });
});
