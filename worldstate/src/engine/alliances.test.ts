import { describe, expect, test } from "vitest";
import { applyAll } from "./actions";
import { abbreviate, allianceName, monthlyUltimatums, playerAlliances, processVotes, ruleFor, tally } from "./alliances";
import { addDays } from "./date";
import { hasSanction, isAtWar, setRelation } from "./relations";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";
import { runDecision } from "@/ai/service";
import { allianceName as parseName } from "@/ai/mock/provider";

const closeVotes = (w: ReturnType<typeof createWorld>) => { w.date = addDays(w.date, 11); processVotes(w); };

describe("alliansomröstningar", () => {
  test("regler per beslutstyp", () => {
    expect(ruleFor("war")).toBe("consensus");
    expect(ruleFor("sanction")).toBe("two_thirds");
    expect(ruleFor("exercise")).toBe("majority");
  });

  test("sanktionsförslag i NATO öppnas, AI-medlemmar röstar och beslutet verkställs", () => {
    const w = createWorld("SWE", 4);
    const r = applyAll(w, [{ type: "alliance_vote", treatyId: "nato", proposer: "SWE", kind: "sanction", target: "RUS" }]);
    expect(r.errors).toEqual([]);
    const v = w.votes!.at(-1)!;
    expect(v.status).toBe("open");
    const t = tally(w, v);
    expect(t.pending).toBe(0); // AI-medlemmar har tagit ställning
    expect(Object.keys(v.reasons).length).toBeGreaterThan(20);
    closeVotes(w);
    expect(v.status).toBe("passed");
    expect(hasSanction(w, "FRA", "RUS")).toBe(true);
  });

  test("krigsförslag kräver konsensus – blockeras mot kärnvapenmakt", () => {
    const w = createWorld("SWE", 4);
    applyAll(w, [{ type: "alliance_vote", treatyId: "nato", proposer: "SWE", kind: "war", target: "RUS" }]);
    closeVotes(w);
    expect(w.votes!.at(-1)!.status).toBe("failed");
    expect(isAtWar(w, "SWE", "RUS")).toBe(false);
  });

  test("antaget krigsbeslut: alla ja-röstare går med i kriget", () => {
    const w = createWorld("SWE", 4);
    applyAll(w, [{ type: "alliance_vote", treatyId: "nato", proposer: "SWE", kind: "war", target: "VEN" }]);
    const v = w.votes!.at(-1)!;
    for (const m of Object.keys(v.votes)) v.votes[m] = "yes";
    closeVotes(w);
    expect(v.status).toBe("passed");
    expect(isAtWar(w, "SWE", "VEN")).toBe(true);
    expect(isAtWar(w, "USA", "VEN")).toBe(true);
    expect(w.news.some((n) => n.breaking && n.headline.includes("NATO"))).toBe(true);
  });

  test("ogiltiga förslag avvisas av motorn", () => {
    const w = createWorld("SWE", 4);
    expect(applyAll(w, [{ type: "alliance_vote", treatyId: "nato", proposer: "SWE", kind: "expel", target: "RUS" }]).errors.length).toBe(1);
    expect(applyAll(w, [{ type: "alliance_vote", treatyId: "nato", proposer: "RUS", kind: "sanction", target: "SWE" }]).errors.length).toBe(1);
  });
});

describe("nya allianser och ultimatum", () => {
  test("namngenerator och förkortning", () => {
    expect(abbreviate("African Defence Alliance")).toBe("ADA");
    const w = createWorld("SWE", 2);
    const n = allianceName(w, ["KEN", "ETH"], "defense");
    expect(n.name.length).toBeGreaterThan(5);
    expect(n.short.length).toBeGreaterThanOrEqual(2);
  });

  test("datorstyrda länder bildar allianser och ställer ultimatum under 10 år", { timeout: 600000 }, () => {
    const w = createWorld("SWE", 11);
    const before = w.treaties.length;
    for (let i = 0; i < 3650; i++) advanceDay(w);
    const created = w.treaties.slice(before).filter((t) => t.leader && t.leader !== "SWE");
    expect(created.length).toBeGreaterThan(0);
    expect((w.votes ?? []).length).toBeGreaterThan(0);
  });
});

test("fientlig, starkare granne kan ställa ultimatum till spelaren", () => {
  const w = createWorld("FIN", 5);
  setRelation(w, "RUS", "FIN", 10); setRelation(w, "FIN", "RUS", 10);
  w.wars = [];
  for (let i = 0; i < 400 && !w.dilemmas.some((d) => d.id.includes("ultimatum")); i++) monthlyUltimatums(w);
  expect(w.dilemmas.some((d) => d.id.includes("ultimatum"))).toBe(true);
});

describe("rådgivaren och allianser", () => {
  test("namn och förkortning tolkas", () => {
    expect(parseName('Create an alliance called the African Defence Alliance (ADA) with Kenya')).toEqual({ name: "African Defence Alliance", short: "ADA" });
    expect(parseName('Form a new alliance named "Nordic Shield" with Norway').name).toBe("Nordic Shield");
  });

  test("skapa egen allians med namn → förhandling och alliansfliken", async () => {
    const w = createWorld("KEN", 3);
    const r = await runDecision(w, "Create a new alliance called the African Defence Alliance (ADA) with Ethiopia and Tanzania");
    expect(r.open).toBe("alliances");
    const n = w.negotiations.at(-1)!;
    expect(n.terms.name).toBe("African Defence Alliance");
    expect(n.terms.short).toBe("ADA");
    expect(n.parties).toEqual(["ETH", "TZA"]);
  });

  test("'ask our alliance to sanction Iran' öppnar en omröstning", async () => {
    const w = createWorld("SWE", 3);
    const r = await runDecision(w, "Ask our alliance to sanction Iran");
    expect(r.open).toBe("alliances");
    const v = w.votes!.at(-1)!;
    expect(v.kind).toBe("sanction");
    expect(v.target).toBe("IRN");
    expect(playerAlliances(w).some((t) => t.id === v.treatyId)).toBe(true);
  });

  test("svenska: 'rösta i vår allians om att invadera Venezuela'", async () => {
    const w = createWorld("SWE", 3);
    await runDecision(w, "Föreslå att vår allians ska invadera Venezuela");
    expect(w.votes!.at(-1)!.kind).toBe("war");
  });

  test("'show our alliance' öppnar alliansfliken utan åtgärd; /vote registrerar röst", async () => {
    const w = createWorld("SWE", 3);
    const r = await runDecision(w, "Show our alliance");
    expect(r.open).toBe("alliances");
    applyAll(w, [{ type: "alliance_vote", treatyId: "nato", proposer: "USA", kind: "condemn", target: "PRK" }]);
    const v = w.votes!.at(-1)!;
    await runDecision(w, `/vote ${v.id} yes`);
    expect(v.votes.SWE).toBe("yes");
  });

  test("/alliance-create startar förhandling med typ", async () => {
    const w = createWorld("SWE", 3);
    await runDecision(w, `/alliance-create ${JSON.stringify({ name: "Baltic Sea Economic Community", short: "BSEC", type: "economic", members: ["FIN", "EST"] })}`);
    expect(w.negotiations.at(-1)!.terms.treatyType).toBe("economic");
  });
});
