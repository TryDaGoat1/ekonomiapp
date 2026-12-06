import { describe, expect, test } from "vitest";
import { applyAll } from "./actions";
import { mobilizeTerms, recruitTerms, recruitView, strikeTerms, usage } from "./costs";
import { peaceAppraisal } from "./ops";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";
import { runDecision } from "@/ai/service";

describe("kostnader för militära beslut", () => {
  test("inget årstak, men varje ny armé kostar mer", () => {
    const w = createWorld("UKR", 1);
    const before = w.armies.filter((a) => a.owner === "UKR").length;
    const t1 = recruitTerms(w, "UKR");
    const ap0 = w.countries.UKR.stats.approval;
    expect(applyAll(w, [{ type: "army_recruit", country: "UKR" }]).errors).toEqual([]);
    expect(w.countries.UKR.stats.approval).toBeLessThan(ap0);
    const t2 = recruitTerms(w, "UKR");
    expect(t2.approval).toBeGreaterThan(t1.approval);
    expect(t2.soldiersBn / t2.size).toBeGreaterThan(t1.soldiersBn / t1.size);
    expect(applyAll(w, [{ type: "army_recruit", country: "UKR" }]).errors).toEqual([]);
    const t3 = recruitTerms(w, "UKR");
    expect(t3.soldiersBn / t3.size).toBeGreaterThan(t2.soldiersBn / t2.size);
    expect(applyAll(w, [{ type: "army_recruit", country: "UKR" }]).errors).toEqual([]);
    expect(recruitView(w, "UKR").warning).toMatch(/Army number 4/);
    expect(w.armies.filter((a) => a.owner === "UKR").length).toBe(before + 3);
  });

  test("flyganfall: efter fem i månaden verkar de sämre och tömmer förråden", () => {
    const w = createWorld("UKR", 1);
    const r0 = w.countries.UKR.stats.readiness;
    for (let i = 0; i < 5; i++) applyAll(w, [{ type: "air_strike", from: "UKR", to: "RUS" }]);
    const t = strikeTerms(w, "UKR", "RUS");
    expect(usage(w, "UKR", "strike", 30)).toBe(5);
    expect(t.damage).toBeLessThan(1);
    expect(t.hit).toBeLessThan(strikeTerms(createWorld("UKR", 1), "UKR", "RUS").hit);
    expect(t.costPct).toBeGreaterThan(strikeTerms(createWorld("UKR", 1), "UKR", "RUS").costPct * 3);
    expect(w.countries.UKR.stats.readiness).toBeLessThan(r0 - 2);
  });

  test("mobilisering ger mindre andra gången; upprepade fredsbud ger sämre odds", () => {
    const w = createWorld("UKR", 1);
    const first = mobilizeTerms(w, "UKR").readiness;
    applyAll(w, [{ type: "mobilize", country: "UKR" }]);
    expect(mobilizeTerms(w, "UKR").readiness).toBeLessThan(first);
    const war = w.wars.find((x) => x.defenders.includes("UKR"))!;
    const s0 = peaceAppraisal(w, war, "UKR", "white").score;
    applyAll(w, [{ type: "peace_offer", from: "UKR", to: "RUS", terms: "demand" }]);
    expect(peaceAppraisal(w, war, "UKR", "white").score).toBeLessThan(s0);
  });

  test("rådgivaren frågar innan ny armé och visar kostnaden", async () => {
    const w = createWorld("UKR", 1);
    const n = w.armies.length;
    const r = await runDecision(w, "Raise a new army");
    const adv = r.messages.find((m) => m.role === "advisor")!;
    expect(adv.meta?.verdict).toBe("confirm");
    expect(w.armies.length).toBe(n);
    await runDecision(w, adv.meta!.choices![0].command);
    expect(w.armies.length).toBe(n + 1);
  });
});

describe("paus", () => {
  test("strider och beslut pausar inte spelet", () => {
    const w = createWorld("UKR", 1);
    let pauses = 0, battles = 0;
    for (let d = 0; d < 90; d++) {
      const r = advanceDay(w);
      battles += r.news.filter((n) => /^Battle of/.test(n.headline)).length;
      if (r.shouldPause) pauses++;
    }
    expect(battles).toBeGreaterThan(0);
    expect(pauses).toBeLessThanOrEqual(2);
  });
});
