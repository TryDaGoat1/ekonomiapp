import { describe, expect, test } from "vitest";
import { applyAction } from "./actions";
import { assess, frontDraft, mediators, negotiable, playerWar } from "./peace";
import { PROVINCE, provincesOwnedBy } from "./provinces";
import { createWorld } from "./scenario";

/** Sverige i krig med Finland; vi har tagit två finska gränsprovinser. */
function setup(ex = 40) {
  const w = createWorld("SWE", 2);
  expect(applyAction(w, { type: "war_declare", attacker: "SWE", defender: "FIN" }).ok).toBe(true);
  const war = playerWar(w, "FIN")!;
  const fin = provincesOwnedBy(w, "FIN").filter((p) => PROVINCE[p].n.some((n) => w.provinceOwner[n] === "SWE"));
  for (const p of fin.slice(0, 2)) w.occupied[p] = "SWE";
  war.exhaustion = [10, ex];
  return { w, war, taken: fin.slice(0, 2) };
}

describe("fredskonferens", () => {
  test("utkastet utgår från fronten; gränsprovinser kan förhandlas", () => {
    const { w, war, taken } = setup();
    const d = frontDraft(w, war, "FIN");
    expect(Object.keys(d.transfers).sort()).toEqual([...taken].sort());
    expect(negotiable(w, war, "FIN").length).toBeGreaterThan(taken.length);
  });

  test("girigare krav sänker fiendens vilja; skälen redovisas", () => {
    const { w } = setup();
    expect(applyAction(w, { type: "peace_open", enemy: "FIN" }).ok).toBe(true);
    const c = w.conference!;
    const base = assess(w, c).score;
    const war = playerWar(w, "FIN")!;
    const extra = negotiable(w, war, "FIN").filter((p) => !c.draft.transfers[p] && w.provinceOwner[p] === "FIN");
    applyAction(w, { type: "peace_draft", ...c.draft, transfers: { ...c.draft.transfers, ...Object.fromEntries(extra.map((p) => [p, "SWE"])) }, reparations: 2 });
    const greedy = assess(w, c);
    expect(greedy.score).toBeLessThan(base - 10);
    expect(greedy.factors.some((f) => /beyond the front/.test(f.label))).toBe(true);
    expect(greedy.factors.some((f) => /reparations/.test(f.label))).toBe(true);
  });

  test("rimligt avtal mot utmattad fiende undertecknas: gränser, zon, fångar, vapenvila", () => {
    const { w, taken } = setup(90);
    applyAction(w, { type: "peace_open", enemy: "FIN" });
    const c = w.conference!;
    applyAction(w, { type: "peace_draft", ...c.draft, dmz: [taken[0]] });
    expect(assess(w, c).verdict).toBe("accept");
    const approval = w.countries.SWE.stats.approval;
    expect(applyAction(w, { type: "peace_propose" }).ok).toBe(true);
    expect(c.status).toBe("signed");
    expect(playerWar(w, "FIN")).toBeUndefined();
    for (const p of taken) expect(w.provinceOwner[p]).toBe("SWE");
    expect(w.dmz![taken[0]] > w.date).toBe(true);
    expect(w.countries.SWE.stats.approval).toBeGreaterThan(approval);
    // Arméer får inte gå in i zonen.
    const army = w.armies.find((a) => a.owner === "SWE")!;
    expect(applyAction(w, { type: "army_move", army: army.id, to: taken[0] }).ok).toBe(false);
  });

  test("avvisat utkast ger motbud som kan godtas; för många rundor bryter samtalen", () => {
    const { w, war } = setup(5);
    applyAction(w, { type: "peace_open", enemy: "FIN" });
    const c = w.conference!;
    const extra = negotiable(w, war, "FIN").filter((p) => w.provinceOwner[p] === "FIN");
    applyAction(w, { type: "peace_draft", transfers: Object.fromEntries(extra.map((p) => [p, "SWE"])), reparations: 3, dmz: [], pows: false });
    applyAction(w, { type: "peace_propose" });
    expect(c.status).toBe("open");
    expect(c.counter).toBeDefined();
    expect(assess(w, c, c.counter).score).toBeGreaterThanOrEqual(assess(w, c).score);
    expect(c.log.at(-1)!.text).toMatch(/counter-proposal/);
    for (let i = 0; i < 4 && c.status === "open"; i++) applyAction(w, { type: "peace_propose" });
    expect(c.status).toBe("broken");
    expect(applyAction(w, { type: "peace_open", enemy: "FIN" }).ok).toBe(false);
  });

  test("motbudet kan godtas direkt", () => {
    const { w, war } = setup(20);
    applyAction(w, { type: "peace_open", enemy: "FIN" });
    const c = w.conference!;
    const extra = negotiable(w, war, "FIN").filter((p) => w.provinceOwner[p] === "FIN");
    applyAction(w, { type: "peace_draft", transfers: Object.fromEntries(extra.map((p) => [p, "SWE"])), reparations: 3, dmz: [], pows: false });
    applyAction(w, { type: "peace_propose" });
    expect(applyAction(w, { type: "peace_accept_counter" }).ok).toBe(true);
    expect(c.status).toBe("signed");
    expect(w.wars.includes(war)).toBe(false);
  });

  test("medlare finns bland neutrala länder och höjer viljan", () => {
    const { w, war } = setup(30);
    const m = mediators(w, war);
    expect(m.length).toBeGreaterThan(0);
    applyAction(w, { type: "peace_open", enemy: "FIN" });
    const plain = assess(w, w.conference!).score;
    w.conference!.mediator = m[0];
    expect(assess(w, w.conference!).score).toBeGreaterThan(plain);
  });
});
