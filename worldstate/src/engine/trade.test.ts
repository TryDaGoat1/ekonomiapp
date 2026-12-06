import { describe, expect, test } from "vitest";
import { applyAction, applyAll } from "./actions";
import { recruitTerms } from "./costs";
import { doctrine } from "./forces";
import { getRelation } from "./relations";
import { createWorld } from "./scenario";
import { buyers, contractsOf, monthlyTrade, parseTradeText, supplyOf } from "./trade";
import { fiscalRoom } from "./treasury";
import { addDays } from "./date";

describe("militära förutsättningar och anpassade arméer", () => {
  test("Nigeria och Ryssland: stora, sämre utrustade arméer; Sverige: små och moderna", () => {
    const w = createWorld("SWE", 1);
    expect(doctrine(w, "NGA").mass).toBeGreaterThan(1.8);
    expect(doctrine(w, "SWE").mass).toBeLessThan(1);
    expect(doctrine(w, "NGA").typical).toBeLessThan(doctrine(w, "RUS").typical);
    expect(doctrine(w, "RUS").typical).toBeLessThan(doctrine(w, "SWE").typical);
    expect(doctrine(w, "RUS").industry).toBeGreaterThan(doctrine(w, "NGA").industry);
    const per = (id: string) => { const t = recruitTerms(w, id, { size: 10, equip: 0 }); return t.costBn / t.size; };
    expect(per("NGA")).toBeLessThan(per("SWE"));
    expect(recruitTerms(w, "NGA").maxSize).toBeGreaterThan(recruitTerms(w, "SWE").maxSize * 10);
  });

  test("namn, soldater och utrustningsgrad styr pris; utrustningen tas ur arsenalen och räcker inte oändligt", () => {
    const r = createWorld("NGA", 1);
    const cheap = recruitTerms(r, "RUS", { size: 20, equip: 0 }), std = recruitTerms(r, "RUS", { size: 20, equip: 40 });
    expect(std.costBn).toBeGreaterThan(cheap.costBn);
    expect(std.upkeep).toBeGreaterThan(cheap.upkeep);
    const w = createWorld("NGA", 1);
    expect(recruitTerms(w, "NGA", { size: 400, equip: 100 }).blocked).toMatch(/Not enough equipment/);
    expect(applyAll(w, [{ type: "army_recruit", country: "NGA", size: 20, equip: 0, name: "Lagos Rifles" }]).errors).toEqual([]);
    const a = w.armies.at(-1)!;
    expect(a.name).toBe("Lagos Rifles");
    expect(a.size).toBe(20);
    expect(a.equip).toBe(0);
    expect(applyAll(w, [{ type: "army_recruit", country: "NGA", size: 5, name: "Lagos Rifles" }]).errors[0]).toMatch(/already have/);
    w.arsenal = { NGA: 30 };
    expect(applyAll(w, [{ type: "army_recruit", country: "NGA", size: 10, equip: 100 }]).errors).toEqual([]);
    expect(w.arsenal.NGA).toBe(20);
    expect(w.armies.at(-1)!.equip).toBe(100);
  });

  test("varje ny armé i fredstid försämrar relationerna med hela världen", () => {
    const w = createWorld("SWE", 1);
    const far = getRelation(w, "BRA", "SWE");
    applyAll(w, [{ type: "army_recruit", country: "SWE" }, { type: "army_recruit", country: "SWE" }]);
    expect(getRelation(w, "BRA", "SWE")).toBeLessThan(far);
  });
});

describe("handel", () => {
  test("utbud och köpare: Saudiarabien säljer olja, Sverige vapen och industrivaror", () => {
    const w = createWorld("SAU", 1);
    expect(supplyOf(w).find((x) => x.good === "oil")!.capacity).toBeGreaterThan(50);
    const list = buyers(w, "oil");
    expect(list.length).toBeGreaterThan(3);
    expect(list.some((b) => b.id === "RUS" || b.id === "NOR")).toBe(false);
    const s = createWorld("SWE", 1);
    expect(supplyOf(s).map((x) => x.good)).toEqual(expect.arrayContaining(["weapons", "goods"]));
  });

  test("snabbförsäljning ger avtal och månadsintäkt till statskassan", () => {
    const w = createWorld("SAU", 1);
    const b = buyers(w, "oil").find((x) => !x.blocked)!;
    expect(applyAction(w, { type: "trade_quick", buyer: b.id, good: "oil" }).ok).toBe(true);
    expect(contractsOf(w).length).toBe(1);
    const debt0 = w.countries.SAU.stats.debt;
    w.date = addDays(w.date, 40);
    monthlyTrade(w);
    expect(w.countries.SAU.stats.debt).toBeLessThan(debt0);
  });

  test("förhandling i fri text: för högt pris ger motbud; motbudet kan antas", () => {
    const w = createWorld("SAU", 1);
    const b = buyers(w, "oil").find((x) => !x.blocked)!;
    expect(parseTradeText("5 bn a year for 4 years at 30% above market")).toEqual({ value: 5, years: 4, premium: 30 });
    expect(parseTradeText("10 % rabatt, betala med vapen")).toMatchObject({ premium: -10, pay: "equipment" });
    applyAction(w, { type: "trade_open", buyer: b.id, good: "oil" });
    applyAction(w, { type: "trade_propose", text: "3 bn a year, 3 years, 25% above market price" });
    const talk = w.trade!.talk!;
    expect(talk.status).toBe("open");
    expect(talk.counter).toBeTruthy();
    expect(applyAction(w, { type: "trade_accept_counter" }).ok).toBe(true);
    expect(contractsOf(w).length).toBe(1);
  });

  test("betalning i utrustning fyller vapenlagret; brutet avtal kostar förtroende", () => {
    const w = createWorld("SAU", 1);
    const b = buyers(w, "oil").find((x) => !x.blocked && ["USA", "FRA", "GBR", "DEU", "KOR", "ITA", "JPN", "CHN"].includes(x.id))!;
    applyAction(w, { type: "trade_open", buyer: b.id, good: "oil" });
    applyAction(w, { type: "trade_draft", pay: "equipment", premium: -10 });
    expect(applyAction(w, { type: "trade_propose" }).ok).toBe(true);
    if (w.trade!.talk!.counter) applyAction(w, { type: "trade_accept_counter" });
    expect(contractsOf(w)[0].pay).toBe("equipment");
    expect(w.arsenal?.SAU ?? 0).toBeGreaterThan(0);
    const rel = getRelation(w, b.id, "SAU");
    expect(applyAction(w, { type: "contract_cancel", contract: contractsOf(w)[0].id }).ok).toBe(true);
    expect(getRelation(w, b.id, "SAU")).toBeLessThan(rel);
    expect(fiscalRoom(w, "SAU").score).toBeGreaterThanOrEqual(0);
  });
});
