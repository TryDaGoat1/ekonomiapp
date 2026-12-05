import { describe, expect, test } from "vitest";
import { applyAction } from "./actions";
import { visibleArmies } from "./armies";
import { coalitionView, commitment, operationOdds, wavering } from "./coalition";
import { addDays } from "./date";
import { capitalProvince } from "./provinces";
import { getRelation } from "./relations";
import { createWorld } from "./scenario";

/** Ryssland anfaller Finland; Sverige försvarar tillsammans med Finland. */
function setup() {
  const w = createWorld("SWE", 4);
  applyAction(w, { type: "war_declare", attacker: "RUS", defender: "FIN" });
  const war = w.wars.find((x) => x.defenders.includes("FIN"))!;
  if (!war.defenders.includes("SWE")) war.defenders.push("SWE");
  applyAction(w, { type: "relation", from: "FIN", to: "SWE", delta: 30 });
  return { w, war };
}

describe("koalitionskrig", () => {
  test("allierade visas med styrka och engagemang; deras arméer syns", () => {
    const { w, war } = setup();
    const v = coalitionView(w, war);
    const fin = v.find((x) => x.id === "FIN")!;
    expect(fin.troops).toBeGreaterThan(0);
    expect(fin.commitment).toBeGreaterThan(40);
    expect(visibleArmies(w).some((a) => a.owner === "FIN")).toBe(true);
  });

  test("en engagerad allierad försvarar en provins på begäran", () => {
    const { w } = setup();
    const target = capitalProvince(w, "FIN")!;
    expect(operationOdds(w, "FIN", "defend", target).score).toBeGreaterThanOrEqual(45);
    const r = applyAction(w, { type: "coalition_op", ally: "FIN", kind: "defend", province: target });
    expect(r.ok).toBe(true);
    expect(r.effect).toMatch(/agrees/);
    expect(w.armies.some((a) => a.owner === "FIN" && a.op?.pid === target)).toBe(true);
    // Upprepade förfrågningar sliter på engagemanget.
    const before = commitment(w, w.wars[0], "FIN").score;
    applyAction(w, { type: "coalition_op", ally: "FIN", kind: "defend", province: target });
    expect(commitment(w, w.wars.find((x) => x.defenders.includes("SWE"))!, "FIN").score).toBeLessThan(before);
  });

  test("stöd kostar pengar och höjer engagemanget", () => {
    const { w, war } = setup();
    const before = commitment(w, war, "FIN").score;
    const rel = getRelation(w, "FIN", "SWE");
    expect(applyAction(w, { type: "ally_support", ally: "FIN" }).ok).toBe(true);
    expect(commitment(w, war, "FIN").score).toBeGreaterThan(before);
    expect(getRelation(w, "FIN", "SWE")).toBeGreaterThanOrEqual(rel);
    expect(w.ledger!.at(-1)!.label).toMatch(/War aid to Finland/);
    expect(applyAction(w, { type: "ally_support", ally: "FIN" }).ok).toBe(false);
  });

  test("en allierad utan engagemang varnar först och kan sedan lämna", () => {
    const { w, war } = setup();
    war.defenders = ["FIN", "SWE", "NOR"];
    applyAction(w, { type: "relation", from: "NOR", to: "SWE", delta: -60 });
    war.exhaustion = [10, 90];
    expect(coalitionView(w, war).find((x) => x.id === "NOR")!.mood).toBe("wants out");
    expect(wavering(w, war)).toBeNull();
    w.date = addDays(w.date, 31);
    expect(wavering(w, war)).toBe("NOR");
  });
});
