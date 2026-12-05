import { describe, expect, test } from "vitest";
import { applyAction } from "./actions";
import { addDays } from "./date";
import { monthlyForeignDebt } from "./history";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";

describe("historik och andras skuldkriser", () => {
  test("en ögonblicksbild per månad", () => {
    const w = createWorld("SWE", 3);
    const end = addDays(w.date, 95);
    while (w.date < end) advanceDay(w);
    expect(w.history!.length).toBe(3);
    expect(w.history![0].gdp).toBeGreaterThan(0);
  });

  test("ett land med tom kassa ber spelaren om räddningslån", () => {
    const w = createWorld("SWE", 3);
    const e = w.countries.EST.stats;
    e.debt += 160; e.budgetBalance = -11;
    applyAction(w, { type: "relation", from: "SWE", to: "EST", delta: 30 });
    applyAction(w, { type: "relation", from: "EST", to: "SWE", delta: 30 });
    let hit = null;
    for (let i = 0; i < 80 && hit !== "EST"; i++) hit = monthlyForeignDebt(w);
    expect(hit).toBe("EST");
    const d = w.dilemmas.find((x) => x.status === "open" && /Estonia asks us/.test(x.title));
    expect(d).toBeDefined();
    expect(monthlyForeignDebt(w)).not.toBe("EST"); // inte igen på tre år
  });
});
