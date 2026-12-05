import { describe, expect, test } from "vitest";
import { applyAction } from "./actions";
import { recruitTerms, strikeTerms } from "./costs";
import { addDays } from "./date";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";
import { MEASURES, budgetSupport, covered, fiscalRoom, lenders, monthlyTreasury, startDebtCrisis } from "./treasury";

function broke(w: ReturnType<typeof createWorld>) {
  const s = w.countries[w.playerId].stats;
  s.debt += 130; s.budgetBalance = -9;
}

describe("statskassan", () => {
  test("engångskostnader hamnar på skulden och i loggen, inte som permanent underskott", () => {
    const w = createWorld("SWE", 1);
    const s = w.countries.SWE.stats;
    const bb = s.budgetBalance, debt = s.debt;
    expect(applyAction(w, { type: "army_recruit", country: "SWE" }).ok).toBe(true);
    expect(s.budgetBalance).toBe(bb);
    expect(s.debt).toBeGreaterThan(debt);
    expect(w.ledger!.at(-1)!.label).toMatch(/Raising/);
    expect(w.ledger!.at(-1)!.bn).toBeGreaterThan(0);
  });

  test("stora utgifter minskar det finansiella utrymmet", () => {
    const w = createWorld("SWE", 1);
    const before = fiscalRoom(w, "SWE").score;
    applyAction(w, { type: "spend", country: "SWE", pct: 4, label: "test" });
    expect(fiscalRoom(w, "SWE").score).toBeLessThan(before - 20);
  });

  test("tom kassa: nya arméer blir färre, sämre och dyrare; anfall verkar sämre", () => {
    const rich = createWorld("SWE", 1);
    const poor = createWorld("SWE", 1);
    broke(poor);
    expect(fiscalRoom(poor, "SWE").level).toBe("broke");
    const a = recruitTerms(rich, "SWE"), b = recruitTerms(poor, "SWE");
    expect(b.size).toBeLessThan(a.size * 0.5);
    expect(b.costPct / b.size).toBeGreaterThan(a.costPct / a.size);
    applyAction(rich, { type: "army_recruit", country: "SWE" });
    applyAction(poor, { type: "army_recruit", country: "SWE" });
    const na = rich.armies.at(-1)!, nb = poor.armies.at(-1)!;
    expect(nb.training!).toBeLessThan(na.training!);
    expect(nb.morale).toBeLessThan(na.morale);
    expect(nb.aid!).toBeLessThan(0);
    rich.wars.push({ id: "w1", attackers: ["SWE"], defenders: ["NOR"], started: rich.date } as never);
    poor.wars.push({ id: "w1", attackers: ["SWE"], defenders: ["NOR"], started: poor.date } as never);
    expect(strikeTerms(poor, "SWE", "NOR").damage).toBeLessThan(strikeTerms(rich, "SWE", "NOR").damage);
  });
});

describe("årsbudget", () => {
  test("budgeten ändrar budgetsaldot och kan bara läggas en gång per år", () => {
    const w = createWorld("SWE", 3);
    const s = w.countries.SWE.stats;
    const bb = s.budgetBalance;
    const plan = { tax: 0, welfare: 0, defense: 0.5, invest: 0.5, regional: true };
    expect(budgetSupport(w, "SWE", plan).support).toBeGreaterThan(50);
    const r = applyAction(w, { type: "budget_propose", ...plan });
    expect(r.ok).toBe(true);
    expect(s.budgetBalance).toBeCloseTo(bb - 1.2, 5);
    expect(applyAction(w, { type: "budget_propose", ...plan }).ok).toBe(false);
  });

  test("stora skattehöjningar och nedskärningar får svagt stöd", () => {
    const w = createWorld("SWE", 3);
    const harsh = budgetSupport(w, "SWE", { tax: 2, welfare: -2, defense: 0, invest: 0 });
    const mild = budgetSupport(w, "SWE", { tax: 0.5, welfare: 0, defense: 0, invest: 0 });
    expect(harsh.support).toBeLessThan(35);
    expect(mild.support).toBeGreaterThan(harsh.support);
    expect(budgetSupport(w, "SWE", { tax: 2, welfare: -2, defense: 0, invest: 0, confidence: true }).support).toBeGreaterThan(harsh.support);
  });
});

describe("skuldkris", () => {
  test("tom kassa två månader i rad utlöser skuldkris", () => {
    const w = createWorld("SWE", 1);
    broke(w);
    expect(monthlyTreasury(w)).toBeUndefined();
    const d = monthlyTreasury(w);
    expect(d?.status).toBe("active");
  });

  test("åtstramningar och lån täcker gapet och avslutar krisen", () => {
    const w = createWorld("SWE", 1);
    broke(w);
    const d = startDebtCrisis(w);
    expect(applyAction(w, { type: "debt_measure", measure: "vat" }).ok).toBe(true);
    expect(applyAction(w, { type: "debt_measure", measure: "vat" }).ok).toBe(false);
    expect(d.saved).toBe(1);
    const L = lenders(w);
    expect(L.length).toBeGreaterThan(0);
    const first = applyAction(w, { type: "debt_loan_talk", lender: L[0].id, text: "Hello" });
    expect(first.ok).toBe(true);
    expect(d.talks[L[0].id].log.at(-1)!.text).toMatch(/What do you offer/);
    applyAction(w, { type: "debt_loan_talk", lender: L[0].id, text: "Vi betalar 6% ränta, genomför reformer och stöder er politiskt" });
    expect(d.talks[L[0].id].done).toBe(true);
    for (const m of MEASURES) if (d.status === "active") applyAction(w, { type: "debt_measure", measure: m.id });
    expect(covered(d)).toBeGreaterThanOrEqual(d.target);
    expect(d.status).toBe("resolved");
  });

  test("lån täcker högst 60 % av gapet – resten måste sparas", () => {
    const w = createWorld("SWE", 1);
    broke(w);
    const d = startDebtCrisis(w);
    for (const l of lenders(w)) applyAction(w, { type: "debt_loan_talk", lender: l.id, text: "We pay 8% interest, carry out reforms, support you politically and give you a military base" });
    const loans = d.loans.reduce((x, l) => x + l.cover, 0);
    expect(d.loans.length).toBeGreaterThanOrEqual(2);
    expect(loans).toBeLessThanOrEqual(d.target * 0.6 + 0.01);
    expect(d.status).toBe("active");
  });

  test("betalningsinställelse skriver ned skulden men kostar dyrt", () => {
    const w = createWorld("SWE", 1);
    broke(w);
    startDebtCrisis(w);
    const s = w.countries.SWE.stats;
    const debt = s.debt, cred = w.countries.SWE.credibility;
    expect(applyAction(w, { type: "debt_default" }).ok).toBe(true);
    expect(s.debt).toBeLessThan(debt * 0.75);
    expect(w.countries.SWE.credibility).toBeLessThan(cred - 15);
    expect(fiscalRoom(w, "SWE").score).toBeLessThanOrEqual(30);
  });

  test("en passiv spelare hamnar inte i skuldkris på fem år", () => {
    for (const id of ["SWE", "USA", "JPN", "ITA", "ARG"]) {
      const w = createWorld(id, 5);
      const end = addDays(w.date, 365 * 5);
      while (w.date < end) {
        const r = advanceDay(w);
        expect(r.debtCrisis).toBeNull();
        if (r.crisis) applyAction(w, { type: "crisis_choose", crisis: r.crisis.id, option: "ride" });
      }
      process.stderr.write(`${id}: room ${JSON.stringify(fiscalRoom(w, id))}\n`);
    }
  }, 120000);
});
