import { describe, expect, test } from "vitest";
import { createWorld } from "@/engine/scenario";
import { getRelation, hasSanction, isAtWar } from "@/engine/relations";
import { advanceDay } from "@/engine/simulation";
import { findCountries } from "./entities";
import { runDecision } from "./service";

const last = (r: Awaited<ReturnType<typeof runDecision>>) => r.messages.find((m) => m.role === "advisor")!;

describe("entitetsigenkänning", () => {
  const w = createWorld("SWE", 1);
  test("namn, alias och längsta matchning först", () => {
    expect(findCountries(w, "Propose a union with Norway and Denmark")).toEqual(["NOR", "DNK"]);
    expect(findCountries(w, "Sanction the US")).toEqual(["USA"]);
    expect(findCountries(w, "Talks with Papua New Guinea")).toEqual(["PNG"]);
    expect(findCountries(w, "Aid to South Sudan")).toEqual(["SSD"]);
    expect(findCountries(w, "Niger and Nigeria")).toEqual(["NER", "NGA"]);
  });
});

describe("mock-AI via spelmotorn", () => {
  test("sanktioner ändrar världen och relationen", async () => {
    const w = createWorld("SWE", 1);
    const before = getRelation(w, "IRN", "SWE");
    const r = await runDecision(w, "Impose sanctions on Venezuela");
    expect(last(r).meta?.verdict).toBe("executed");
    expect(hasSanction(w, "SWE", "VEN")).toBe(true);
    expect(getRelation(w, "IRN", "SWE")).toBeGreaterThanOrEqual(before - 1);
  });
  test("krig kräver bekräftelse", async () => {
    const w = createWorld("FIN", 1);
    const r = await runDecision(w, "Declare war on Russia");
    expect(last(r).meta?.verdict).toBe("confirm");
    expect(isAtWar(w, "FIN", "RUS")).toBe(false);
    await runDecision(w, "/confirm Declare war on Russia");
    expect(isAtWar(w, "FIN", "RUS")).toBe(true);
  });
  test("handelsförhandling öppnas och avgörs över tid", async () => {
    const w = createWorld("NOR", 4);
    const r = await runDecision(w, "Propose a free trade agreement with Iceland");
    expect(last(r).meta?.verdict).toBe("negotiating");
    const n = w.negotiations[0];
    while (w.date < n.nextMeeting!) advanceDay(w);
    expect(n.status).not.toBe("open");
  });
  test("EU-medlem kan inte sluta egna handelsavtal", async () => {
    const w = createWorld("SWE", 1);
    const r = await runDecision(w, "Propose a free trade agreement with Japan");
    expect(last(r).meta?.verdict).toBe("rejected");
    expect(w.negotiations.length).toBe(0);
  });
  test("investering schemaläggs flera år framåt", async () => {
    const w = createWorld("SWE", 1);
    await runDecision(w, "Build new nuclear power plants");
    const ev = w.scheduled.find((e) => e.status === "pending")!;
    expect(ev.due >= "2033-12-01").toBe(true);
  });
  test("utträde ur EU tar två år efter bekräftelse", async () => {
    const w = createWorld("SWE", 1);
    await runDecision(w, "/confirm Leave the EU");
    expect(w.treaties.find((t) => t.id === "eu")!.members).toContain("SWE");
    expect(w.scheduled.some((e) => e.due === "2028-01-01")).toBe(true);
  });
  test("valuta, skatt, regering, migration och rådgivning ger strukturerade svar", async () => {
    const w = createWorld("ARG", 1);
    for (const q of ["Adopt the US dollar", "Raise VAT by 3%", "Become a monarchy", "Tighten immigration", "What is our situation?", "Join NATO", "Make a state visit to Brazil"]) {
      const r = await runDecision(w, q);
      expect(["scheduled", "executed", "negotiating", "briefing", "rejected", "confirm"]).toContain(last(r).meta?.verdict);
    }
  });
  test("oklart beslut ger förtydligande utan ändringar", async () => {
    const w = createWorld("SWE", 1);
    const r = await runDecision(w, "do the thing");
    expect(last(r).meta?.verdict).toBe("clarify");
    expect(w.decisions.length).toBe(0);
  });
});

describe("tolerant tolkning", () => {
  const verdictOf = async (w: ReturnType<typeof createWorld>, text: string) => {
    const r = await runDecision(w, text);
    const a = last(r);
    return { verdict: a.meta?.verdict, interp: r.messages.find((m) => m.role === "system")?.text ?? "" };
  };
  test.each([
    "Make our relationship with Canada better",
    "Improv our relationship with Canada",
    "Improve relations with Canda",
    "förbättra relationerna med Kanada",
    "We want to be friends with Canada",
    "Canada please",
  ])("'%s' förbättrar relationen till Kanada", async (text) => {
    const w = createWorld("SWE", 1);
    const before = getRelation(w, "CAN", "SWE");
    const r = await verdictOf(w, text);
    expect(r.verdict).not.toBe("clarify");
    for (let i = 0; i < 20; i++) advanceDay(w);
    expect(getRelation(w, "CAN", "SWE")).toBeGreaterThan(before);
  });
  test("fritt initiativ blir en åtgärd i stället för en fråga", async () => {
    const w = createWorld("SWE", 1);
    const r = await verdictOf(w, "Build a national space station");
    expect(r.verdict === "scheduled" || r.verdict === "executed").toBe(true);
  });
  test("vanliga ord rättas inte till fel nyckelord", () => {
    expect(findCountries(createWorld("SWE", 1), "Lower income taxes by 2%")).toEqual([]);
  });
});

describe("krigsorder", () => {
  test("vapenstöd, offensiv och självständighetsstöd", async () => {
    const w = createWorld("SWE", 1);
    await runDecision(w, "Send weapons to Ukraine");
    const war = w.wars.find((x) => x.defenders.includes("UKR"))!;
    expect(war.support?.SWE).toBe(1);
    await runDecision(w, "/confirm Declare war on Belarus");
    expect(isAtWar(w, "SWE", "BLR")).toBe(true);
    await runDecision(w, "Launch an offensive");
    expect(w.wars.find((x) => x.attackers.includes("SWE"))?.stance?.SWE).toBe("offensive");
    await runDecision(w, "Support Catalan independence");
    expect(w.movements.CAT.backers).toContain("SWE");
  });
});
