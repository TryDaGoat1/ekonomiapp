import { describe, expect, test } from "vitest";
import { applyAction } from "./actions";
import { MAX_CRISES_PER_YEAR, monthlyImpact, processCrises, startCrisis, type Crisis } from "./crises";
import { addDays } from "./date";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";
import { coverage, ensureSupply, importsOf, maxShare, route, supplier, suppliers } from "./supply";
import { offerValue, parseOffer, reluctance } from "./talks";

function embargoOnTop(w: ReturnType<typeof createWorld>, r: "oil" | "grain" = "oil"): Crisis {
  ensureSupply(w);
  const top = [...w.supply![r]!].sort((a, b) => b.share - a.share)[0];
  return startCrisis(w, { kind: "embargo", resources: [r], blockedCountries: [top.from], blockedPoints: [], title: "t", text: "x", weight: top.share });
}

describe("försörjning", () => {
  test("spelaren får en försörjningsmix som täcker behovet; exportländer importerar inte sin resurs", () => {
    const w = createWorld("SWE", 1);
    ensureSupply(w);
    for (const r of importsOf(w)) expect(coverage(w, r)).toBe(100);
    expect(w.supply!.oil!.length).toBeGreaterThan(1);
    expect(importsOf(createWorld("NOR", 1))).not.toContain("oil");
    expect(importsOf(createWorld("SAU", 1))).toContain("grain");
  });

  test("rutter går via sund; ett stängt sund klipper linjen", () => {
    const w = createWorld("SWE", 1);
    expect(route(w, "SAU", "SWE", "oil").via).toContain("hormuz");
    expect(route(w, "VEN", "JPN", "oil").via).toContain("panama");
    expect(route(w, "SAU", "SWE", "oil").blockedBy).toBeUndefined();
    startCrisis(w, { kind: "strait", resources: ["oil"], blockedCountries: [], blockedPoints: ["hormuz"], title: "t", text: "x", weight: 30 });
    expect(supplier(w, "SAU", "oil").willing).toBe("cut");
    expect(supplier(w, "NOR", "oil").willing).not.toBe("cut");
  });

  test("stora importörer får mindre andel per leverantör", () => {
    const w = createWorld("USA", 1);
    const s = createWorld("SWE", 1);
    expect(maxShare(w, "TWN", "chips")).toBeLessThan(maxShare(s, "TWN", "chips"));
  });
});

describe("krisrummet", () => {
  test("embargo sänker täckningen; nya leverantörer kan läggas till inom kapacitet och 100 %", () => {
    const w = createWorld("SWE", 1);
    const c = embargoOnTop(w);
    expect(coverage(w, "oil")).toBeLessThan(100);
    expect(applyAction(w, { type: "crisis_choose", crisis: c.id, option: "reroute" }).ok).toBe(true);
    const cut = w.supply!.oil!.find((l) => supplier(w, l.from, "oil").willing === "cut")!;
    expect(applyAction(w, { type: "supply_set", resource: "oil", from: cut.from, share: 0 }).ok).toBe(true);
    // Öka de villiga så långt det går, förhandla sedan med Saudiarabien om resten.
    for (const s of suppliers(w, "oil").filter((x) => x.willing === "willing")) {
      const room = 100 - coverage(w, "oil") + s.current;
      expect(applyAction(w, { type: "supply_set", resource: "oil", from: s.id, share: Math.min(s.maxShare, room) }).ok).toBe(true);
    }
    expect(coverage(w, "oil")).toBeLessThan(100);
    expect(applyAction(w, { type: "supply_set", resource: "oil", from: "SAU", share: 5 }).ok).toBe(false);
    applyAction(w, { type: "supply_talk", crisis: c.id, partner: "SAU", resource: "oil", text: "Vi betalar 25% mer och skriver ett 5-årigt kontrakt" });
    expect(c.talks.SAU.done).toBe(true);
    expect(applyAction(w, { type: "supply_set", resource: "oil", from: "SAU", share: 100 - coverage(w, "oil") }).ok).toBe(true);
    const free = suppliers(w, "oil").filter((x) => x.willing === "willing");
    expect(coverage(w, "oil")).toBe(100);
    expect(applyAction(w, { type: "supply_set", resource: "oil", from: free[0].id, share: 100 }).ok).toBe(false);
    processCrises(w);
    expect(c.status).toBe("resolved");
    expect(monthlyImpact(w, c).filter((x) => x.stat !== "budgetBalance")).toEqual([]);
  });

  test("att rida ut krisen ger tydliga följder; nödlager skjuter upp dem", () => {
    const w = createWorld("SWE", 1);
    const c = embargoOnTop(w);
    applyAction(w, { type: "crisis_choose", crisis: c.id, option: "ride" });
    const ride = monthlyImpact(w, c);
    expect(ride.find((x) => x.stat === "inflation")!.delta).toBeGreaterThan(0.5);
    expect(ride.find((x) => x.stat === "approval")!.delta).toBeLessThan(0);
    applyAction(w, { type: "crisis_choose", crisis: c.id, option: "reserves" });
    expect(monthlyImpact(w, c).filter((x) => x.stat !== "budgetBalance")).toEqual([]);
  });

  test("ovilliga leverantörer kräver förhandling", () => {
    const w = createWorld("SWE", 1);
    const c = embargoOnTop(w);
    c.reluctant = ["VEN"];
    expect(supplier(w, "VEN", "oil").willing).not.toBe("willing");
    expect(applyAction(w, { type: "supply_set", resource: "oil", from: "VEN", share: 10 }).ok).toBe(false);
  });
});

describe("förhandlingar", () => {
  test("fri text på svenska och engelska tolkas", () => {
    expect(parseOffer("Ni får 20% mer betalt och ett 5-årigt kontrakt")).toMatchObject({ premium: 20, years: 5 });
    expect(parseOffer("We will invest 3 billion in your oil industry")).toMatchObject({ invest: 3 });
    expect(parseOffer("Vi häver sanktionerna om ni säljer mer olja till oss")).toMatchObject({ liftSanctions: true, more: 10 });
    expect(parseOffer("We can sell you weapons and support you at the UN")).toMatchObject({ sell: "weapons", support: true });
    expect(parseOffer("Ni får rätten att förhandla om fiske")).toMatchObject({ rights: true });
  });

  test("tomt bud ger fråga tillbaka; tillräckligt bud ger avtal och leverans", () => {
    const w = createWorld("SWE", 1);
    const c = embargoOnTop(w);
    c.reluctant = ["VEN"];
    applyAction(w, { type: "supply_talk", crisis: c.id, partner: "VEN", resource: "oil", text: "Hello" });
    expect(c.talks.VEN.log.at(-1)!.text).toMatch(/What exactly do you offer/);
    const R = reluctance(w, "SWE", "VEN", "oil", c);
    const weak = "We pay 2% more";
    expect(offerValue(w, "SWE", "VEN", parseOffer(weak))).toBeLessThan(R);
    applyAction(w, { type: "supply_talk", crisis: c.id, partner: "VEN", resource: "oil", text: weak });
    expect(c.talks.VEN.done).toBeFalsy();
    applyAction(w, { type: "supply_talk", crisis: c.id, partner: "VEN", resource: "oil", text: "We pay 30% more, sign a 10-year contract and invest 5 billion" });
    expect(c.talks.VEN.done).toBe(true);
    expect(supplier(w, "VEN", "oil").willing).toBe("willing");
    expect(applyAction(w, { type: "supply_set", resource: "oil", from: "VEN", share: 10 }).ok).toBe(true);
  });

  test("man kan förhandla bort ett embargo för egen del", () => {
    const w = createWorld("SWE", 1);
    const c = embargoOnTop(w);
    const who = c.blockedCountries[0];
    expect(supplier(w, who, "oil").willing).toBe("cut");
    applyAction(w, { type: "supply_talk", crisis: c.id, partner: who, resource: "oil", text: "We offer 40% higher price, a 10-year contract, invest 10 billion and support you politically" });
    expect(c.talks[who].done).toBe(true);
    expect(supplier(w, who, "oil").willing).not.toBe("cut");
  });
});

describe("hur ofta", () => {
  test("kriser kommer 1–3 gånger per år i snitt, aldrig fler än tre per år", () => {
    const w = createWorld("SWE", 21);
    const end = addDays(w.date, 365 * 6);
    let started = 0;
    while (w.date < end) {
      const r = advanceDay(w);
      if (r.crisis) {
        started++;
        expect(r.shouldPause).toBe(true);
        applyAction(w, { type: "crisis_choose", crisis: r.crisis.id, option: "ride" });
      }
    }
    const perYear: Record<string, number> = {};
    for (const c of w.crises ?? []) perYear[c.started.slice(0, 4)] = (perYear[c.started.slice(0, 4)] ?? 0) + 1;
    for (const n of Object.values(perYear)) expect(n).toBeLessThanOrEqual(MAX_CRISES_PER_YEAR);
    expect(started).toBeGreaterThanOrEqual(4);
    expect(started).toBeLessThanOrEqual(16);
    process.stderr.write(`crises in 6 years: ${started} ${JSON.stringify(perYear)} kinds ${(w.crises ?? []).map((c) => c.kind).join(",")}\n`);
  }, 60000);
});
