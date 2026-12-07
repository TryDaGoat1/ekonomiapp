import { describe, expect, it } from "vitest";
import { World } from "../src/world/world";
import { createGame } from "../src/sim/create";
import { advance } from "../src/sim/tick";
import { kingdomPop, soldiersOf } from "../src/sim/economy";
import { fmt } from "../src/core/format";

const world = new World(1450);

describe("campaign simulation", () => {
  it("runs a year without breaking invariants", () => {
    const st = createGame(world, { seed: 1450, player: "france", custom: null, difficulty: "normal", campaignName: "t" });
    const fr = st.kingdoms.france;
    console.log("France start pop", fmt(kingdomPop(st, "france")), "gold", fmt(fr.gold), "food", fmt(fr.stock.food), "manpower", fmt(fr.manpower), "soldiers", soldiersOf(st, "france"));
    const t0 = performance.now();
    advance(st, world, 1440 * 365, 1e9);
    console.log("year sim ms", (performance.now() - t0).toFixed(0));
    console.log("France after pop", fmt(kingdomPop(st, "france")), "gold", fmt(fr.gold), "debt", fmt(fr.debt), "food", fmt(fr.stock.food), "manpower", fmt(fr.manpower), "stab", fr.stability.toFixed(0));
    console.log("income", JSON.stringify(Object.fromEntries(Object.entries(fr.ledgerLast.income).map(([k, v]) => [k, Math.round(v)]))));
    console.log("expense", JSON.stringify(Object.fromEntries(Object.entries(fr.ledgerLast.expense).map(([k, v]) => [k, Math.round(v)]))));
    console.log("wars", st.wars.map((w) => w.name).join("; "));
    console.log("battles", st.battles.length, st.battles.slice(-5).map((b) => b.name + " " + b.winner).join("; "));
    console.log("alive", st.order.filter((k) => st.kingdoms[k].alive).length, "of", st.order.length, "formations", st.formations.length);
    const big = st.order.map((k) => [k, soldiersOf(st, k)] as const).sort((a, b) => b[1] - a[1]).slice(0, 6);
    console.log("armies", JSON.stringify(big));
    console.log("chronicle", st.chronicle.slice(-12).map((c) => c.text).join("\n"));
    for (const s of st.settlements) {
      expect(Number.isFinite(s.adults)).toBe(true);
      expect(s.adults).toBeGreaterThan(0);
    }
    for (const f of st.formations) {
      expect(Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.men)).toBe(true);
    }
    expect(JSON.parse(JSON.stringify(st)).minute).toBe(st.minute);
  }, 300000);
});
