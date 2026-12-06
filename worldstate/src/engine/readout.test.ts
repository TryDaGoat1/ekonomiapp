import { describe, expect, test } from "vitest";
import { applyAll } from "./actions";
import { diffReadout, readout } from "./readout";
import { createWorld } from "./scenario";
import { buyers, quickSell } from "./trade";

describe("nyckeltal som siffror", () => {
  test("sälja råvaror höjer BNP och exportintäkter; köpa utrustning fyller lagret men ökar skulden", () => {
    const w = createWorld("NOR", 1);
    const r0 = readout(w);
    const b = buyers(w, "oil").find((x) => !x.blocked)!;
    expect(quickSell(w, b.id, "oil").ok).toBe(true);
    const r1 = readout(w);
    expect(r1.gdp).toBeGreaterThan(r0.gdp);
    expect(r1.exports).toBeGreaterThan(r0.exports);
    const ch = diffReadout(r0, r1);
    expect(ch.find((c) => c.key === "gdp")?.tone).toBe("good");
    expect(applyAll(w, [{ type: "equip_buy", country: "NOR", units: 5 }]).errors).toEqual([]);
    const ch2 = diffReadout(r1, readout(w));
    expect(ch2.find((c) => c.key === "arsenal")?.delta).toBe("+5");
    expect(ch2.find((c) => c.key === "debt")?.tone).toBe("bad");
  });
});
