import { PROVINCES, occupationShare, provincesOwnedBy } from "./provinces";
import { resolveDilemma } from "./dilemmas";
import { migrate } from "@/storage/saves";
import { describe, expect, test } from "vitest";
import { applyAction, applyAll } from "./actions";
import { relationReport } from "./relationGen";
import { isAtWar, getRelation, relationCap, relationLevel, setRelation } from "./relations";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";
import { startNegotiation, processNegotiations } from "./negotiations";
import { addDays } from "./date";

describe("startvärld", () => {
  const w = createWorld("SWE", 42);
  test("197 stater och full riktad matris", () => {
    expect(w.relationIds.length).toBe(197);
    expect(w.relations.length).toBe(197 * 197);
    expect(relationReport(w).total).toBe(197 * 196);
  });
  test("inga relationer bryter allians-/integrationsreglerna", () => {
    expect(relationReport(w).violations).toEqual([]);
  });
  test("verklighetsbaserade startvärden", () => {
    expect(getRelation(w, "USA", "RUS")).toBeLessThan(30);
    expect(getRelation(w, "RUS", "UKR")).toBeLessThan(15);
    expect(getRelation(w, "SWE", "FIN")).toBeGreaterThanOrEqual(90);
    expect(getRelation(w, "ISR", "IRN")).toBeLessThan(10);
  });
  test("relationer är riktade", () => {
    expect(getRelation(w, "USA", "TWN")).not.toBe(getRelation(w, "TWN", "USA"));
  });
  test("territorier har ägare (utom Antarktis)", () => {
    expect(Object.values(w.territories).filter((t) => !t.owner).map((t) => t.id)).toEqual(["ATA"]);
    expect(w.territories.GRL.owner).toBe("DNK");
  });
});

describe("regler", () => {
  test("relation över 69 kräver allians", () => {
    const w = createWorld("SWE", 1);
    expect(relationCap(w, "BRA", "IND")).toBe(69);
    expect(setRelation(w, "BRA", "IND", 95)).toBe(69);
    expect(relationCap(w, "SWE", "DEU")).toBe(99);
    expect(relationCap(w, "USA", "NOR")).toBe(89);
  });
  test("att lämna en allians sänker taket direkt", () => {
    const w = createWorld("SWE", 1);
    setRelation(w, "NOR", "USA", 88);
    expect(applyAction(w, { type: "treaty_leave", treatyId: "nato", country: "NOR" }).ok).toBe(true);
    expect(getRelation(w, "NOR", "USA")).toBeLessThanOrEqual(69);
  });
  test("nivåer", () => {
    expect(relationLevel(10).id).toBe("enemies");
    expect(relationLevel(50).id).toBe("neutral");
    expect(relationLevel(100).id).toBe("integrated");
  });
  test("ogiltiga åtgärder avvisas", () => {
    const w = createWorld("SWE", 1);
    expect(applyAction(w, { type: "stat", country: "XXX", stat: "gdp", delta: 1 }).ok).toBe(false);
    expect(applyAction(w, { type: "relation", from: "SWE", to: "SWE", delta: 5 }).ok).toBe(false);
    expect(applyAction(w, { type: "bogus" }).ok).toBe(false);
  });
});

describe("union", () => {
  test("länder slås ihop och relationen mellan dem försvinner", () => {
    const w = createWorld("NOR", 3);
    const gdp = w.countries.NOR.stats.gdp + w.countries.SWE.stats.gdp;
    const r = applyAction(w, { type: "merge", absorber: "SWE", absorbed: "NOR", newName: "Scandinavian Union" });
    expect(r.ok).toBe(true);
    expect(w.countries.NOR.alive).toBe(false);
    expect(w.relationIds).not.toContain("NOR");
    expect(w.relations.length).toBe(196 * 196);
    expect(w.countries.SWE.stats.gdp).toBeCloseTo(gdp);
    expect(w.territories.NOR.owner).toBe("SWE");
    expect(w.playerId).toBe("SWE");
    expect(w.countries.SWE.name).toBe("Scandinavian Union");
  });
});

describe("simulering", () => {
  test("deterministisk med samma frö", () => {
    const a = createWorld("SWE", 7), b = createWorld("SWE", 7);
    for (let i = 0; i < 60; i++) { advanceDay(a); advanceDay(b); }
    expect(a.news.map((n) => n.headline)).toEqual(b.news.map((n) => n.headline));
  });
  test("två år utan ogiltiga värden och med levande nyhetsflöde", () => {
    const w = createWorld("SWE", 11);
    for (let i = 0; i < 730; i++) advanceDay(w);
    expect(w.date).toBe("2028-01-01");
    for (const c of Object.values(w.countries)) for (const v of Object.values(c.stats)) expect(Number.isFinite(v)).toBe(true);
    expect(w.relations.every((v) => v >= 0 && v <= 100)).toBe(true);
    expect(relationReport(w).violations).toEqual([]);
    expect(w.news.length).toBeGreaterThan(50);
  });
  test("schemalagda händelser körs på rätt dag", () => {
    const w = createWorld("SWE", 5);
    const before = w.countries.SWE.stats.tech;
    applyAction(w, { type: "schedule", days: 3, title: "Test", actions: [{ type: "stat", country: "SWE", stat: "tech", delta: 5 }] });
    advanceDay(w); advanceDay(w);
    expect(w.countries.SWE.stats.tech).toBeCloseTo(before, 0);
    advanceDay(w);
    expect(w.countries.SWE.stats.tech).toBeGreaterThan(before + 4);
  });
});

describe("förhandlingar", () => {
  test("länder med stark intressekonflikt säger nej", () => {
    const w = createWorld("UKR", 9);
    const n = startNegotiation(w, { kind: "union", title: "Union with Russia", proposer: "POL", parties: ["RUS"] });
    w.date = addDays(n.nextMeeting!, 0);
    processNegotiations(w);
    expect(n.status).toBe("rejected");
  });
  test("handelsavtal mellan nära partner skapar ett avtal", () => {
    const w = createWorld("NOR", 9);
    const n = startNegotiation(w, { kind: "trade", title: "Norway–Iceland FTA", proposer: "NOR", parties: ["ISL"] });
    w.date = n.nextMeeting!;
    processNegotiations(w);
    expect(["accepted", "countered"]).toContain(n.status);
  });
});

describe("provinser, krig och nya stater", () => {
  test("alla levande stater äger provinser och Krim är ockuperat", () => {
    const w = createWorld("SWE", 1);
    for (const c of Object.values(w.countries)) if (c.alive) expect(provincesOwnedBy(w, c.id).length, c.id).toBeGreaterThan(0);
    const crimea = PROVINCES.find((p) => p.name === "Crimea")!;
    expect(w.provinceOwner[crimea.id]).toBe("UKR");
    expect(w.occupied[crimea.id]).toBe("RUS");
  });
  test("krig flyttar fronten och fred annekterar ockuperade provinser", () => {
    const w = createWorld("FRA", 3);
    applyAll(w, [{ type: "war_declare", attacker: "RUS", defender: "GEO" }]);
    const war = w.wars.find((x) => x.defenders.includes("GEO"))!;
    war.stance = { RUS: "offensive" };
    for (let i = 0; i < 400 && w.wars.includes(war) && occupationShare(w, "GEO") === 0; i++) advanceDay(w);
    const before = provincesOwnedBy(w, "RUS").length;
    if (w.wars.includes(war)) {
      expect(occupationShare(w, "GEO")).toBeGreaterThan(0);
      applyAll(w, [{ type: "war_end", a: "RUS", b: "GEO", winner: "RUS" }]);
    }
    expect(isAtWar(w, "RUS", "GEO")).toBe(false);
    expect(provincesOwnedBy(w, "RUS").length).toBeGreaterThanOrEqual(before);
    expect(Object.values(w.occupied)).not.toContain("GEO");
  });
  test("självständighet skapar ett nytt land med provinser och befolkning", () => {
    const w = createWorld("SWE", 1);
    const pop = w.countries.ESP.stats.population;
    const r = applyAll(w, [{ type: "independence", movement: "CAT" }]);
    expect(r.errors).toEqual([]);
    expect(w.countries.CAT.alive).toBe(true);
    expect(provincesOwnedBy(w, "CAT").length).toBeGreaterThan(0);
    expect(w.countries.ESP.stats.population).toBeLessThan(pop);
    expect(w.countries.CAT.stats.population + w.countries.ESP.stats.population).toBeCloseTo(pop, 5);
    expect(w.news[0].breaking).toBe(true);
    expect(getRelation(w, "SWE", "CAT")).toBeGreaterThan(0);
  });
  test("beslutssituationer avgörs med åtgärder och förfaller till standardval", () => {
    const w = createWorld("SWE", 1);
    w.dilemmas.push({ id: "dl_x", date: w.date, title: "t", text: "t", status: "open", expires: "2026-01-05", defaultOption: 0,
      options: [{ label: "A", hint: "", actions: [{ type: "stat", country: "SWE", stat: "approval", delta: 5 }] }] });
    const a = w.countries.SWE.stats.approval;
    for (let i = 0; i < 5; i++) advanceDay(w);
    expect(w.dilemmas.find((d) => d.id === "dl_x")?.status).toBe("expired");
    expect(w.countries.SWE.stats.approval).not.toBe(a);
    expect(resolveDilemma(w, "dl_x", 0).ok).toBe(false);
  });
  test("äldre sparfiler utan provinser migreras", () => {
    const w = createWorld("SWE", 1) as Partial<ReturnType<typeof createWorld>>;
    delete w.provinceOwner; delete w.movements; delete w.dilemmas; delete w.occupied;
    const m = migrate(JSON.parse(JSON.stringify(w)));
    expect(provincesOwnedBy(m, "SWE").length).toBeGreaterThan(5);
    expect(m.movements.SCO.status).toBe("dormant");
  });
});
