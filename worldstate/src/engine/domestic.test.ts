import { describe, expect, test } from "vitest";
import { applyAction } from "./actions";
import { addDays } from "./date";
import { DEBATE, activeProtests, campaignOf, checkCampaign, issueAppeal, monthlyProtests, playerCities, poll } from "./domestic";
import { createWorld } from "./scenario";

function campaignWorld() {
  const w = createWorld("SWE", 6);
  w.countries.SWE.nextElection = addDays(w.date, 60);
  expect(checkCampaign(w)).toBe(true);
  return w;
}

describe("valrörelse", () => {
  test("startar 90 dagar före valet; profilfrågor väljs efter regeringens resultat", () => {
    const w = campaignWorld();
    expect(campaignOf(w)).not.toBeNull();
    expect(checkCampaign(w)).toBe(false);
    w.countries.SWE.stats.unemployment = 12;
    expect(issueAppeal(w, "jobs").value).toBeLessThan(0);
    w.countries.SWE.stats.unemployment = 4;
    expect(issueAppeal(w, "jobs").value).toBeGreaterThan(0);
    const before = poll(w).chance;
    expect(applyAction(w, { type: "campaign", issues: ["jobs", "corruption"] }).ok).toBe(true);
    expect(poll(w).chance).toBeGreaterThan(before);
    expect(applyAction(w, { type: "campaign", issues: ["economy", "prices"] }).ok).toBe(false);
  });

  test("möten i städer och debattsvar påverkar opinionen", () => {
    const w = campaignWorld();
    const before = poll(w).chance;
    const city = playerCities(w)[0];
    expect(applyAction(w, { type: "campaign", rally: city.pid }).ok).toBe(true);
    expect(applyAction(w, { type: "campaign", rally: playerCities(w)[1].pid }).ok).toBe(false); // en vecka emellan
    expect(poll(w).chance).toBeGreaterThan(before);
    expect(applyAction(w, { type: "campaign", answer: { q: 0, a: 0 } }).ok).toBe(false); // debatten kommer sist
    w.date = addDays(w.date, 35);
    for (let q = 0; q < DEBATE.length; q++) {
      const best = DEBATE[q].answers.map((a, i) => ({ i, v: a.value(w) })).sort((a, b) => b.v - a.v)[0].i;
      expect(applyAction(w, { type: "campaign", answer: { q, a: best } }).ok).toBe(true);
    }
    expect(poll(w).parts.some((p) => /TV debate/.test(p.label))).toBe(true);
  });
});

describe("protester", () => {
  test("missnöje ger protester som växer om de ignoreras", () => {
    const w = createWorld("SWE", 6);
    w.countries.SWE.stats.approval = 15; w.countries.SWE.stats.inflation = 14;
    let pt = null;
    for (let i = 0; i < 30 && !pt; i++) pt = monthlyProtests(w);
    expect(pt).not.toBeNull();
    const size = pt!.size;
    monthlyProtests(w);
    expect(pt!.size).toBeGreaterThan(size);
  });

  test("eftergift avslutar; polis i en demokrati kostar stöd och trovärdighet", () => {
    const w = createWorld("SWE", 6);
    w.countries.SWE.stats.approval = 15;
    let pt = null;
    for (let i = 0; i < 30 && !pt; i++) pt = monthlyProtests(w);
    expect(applyAction(w, { type: "protest_respond", protest: pt!.id, response: "concede" }).ok).toBe(true);
    expect(activeProtests(w).some((x) => x.id === pt!.id)).toBe(false);
    let p2 = null;
    for (let i = 0; i < 30 && !p2; i++) { w.date = addDays(w.date, 30); p2 = monthlyProtests(w); }
    const cred = w.countries.SWE.credibility, app = w.countries.SWE.stats.approval;
    applyAction(w, { type: "protest_respond", protest: p2!.id, response: "police" });
    expect(w.countries.SWE.credibility).toBeLessThan(cred);
    expect(w.countries.SWE.stats.approval).toBeLessThan(app);
  });
});
