import { describe, expect, it } from "vitest";
import { goalsFeasibility, planGoal } from "./goals";
import { habitCost, recurringCost } from "./habits";
import { kr } from "./money";

describe("planGoal", () => {
  it("laptopexemplet: 15 000 kr om åtta månader, 3 000 sparat", () => {
    const p = planGoal({ target: kr(15000), saved: kr(3000), targetDate: "2027-08-01" }, "2026-12-01");
    expect(p.remaining).toBe(kr(12000));
    expect(p.monthsLeft).toBe(8);
    expect(p.requiredPerMonth).toBe(kr(1500));
    expect(p.status).toBe("no_plan");
  });

  it("beräknar klart-datum och föreslår nytt datum när det ligger efter", () => {
    const p = planGoal(
      { target: kr(15000), saved: kr(3000), targetDate: "2027-08-01", monthlyPlan: kr(1000) },
      "2026-12-01",
    );
    expect(p.projectedDate).toBe("2027-12-01");
    expect(p.status).toBe("behind");
    expect(p.suggestedDate).toBe("2027-12-01");
  });

  it("i fas när månadssparandet räcker", () => {
    const p = planGoal(
      { target: kr(15000), saved: kr(3000), targetDate: "2027-08-01", monthlyPlan: kr(1500) },
      "2026-12-01",
    );
    expect(p.status).toBe("on_track");
    expect(p.suggestedDate).toBeNull();
  });

  it("före eller efter plan jämfört med linjär plan", () => {
    const goal = {
      target: kr(15000),
      targetDate: "2027-08-01",
      monthlyPlan: kr(1500),
      planStart: { date: "2026-12-01", saved: kr(3000) },
    };
    // halvvägs i tid ska ungefär 9 000 vara sparat
    const mid = "2027-04-17";
    expect(planGoal({ ...goal, saved: kr(10000) }, mid).aheadBy).toBeGreaterThan(0);
    expect(planGoal({ ...goal, saved: kr(8000) }, mid).aheadBy).toBeLessThan(0);
  });

  it("mål utan slutdatum", () => {
    const p = planGoal({ target: kr(5000), saved: 0, monthlyPlan: kr(500) }, "2026-12-01");
    expect(p.status).toBe("no_deadline");
    expect(p.projectedDate).toBe("2027-10-01");
    expect(p.requiredPerMonth).toBeNull();
  });

  it("uppnått mål", () => {
    expect(planGoal({ target: kr(100), saved: kr(150) }, "2026-12-01").status).toBe("done");
  });
});

describe("goalsFeasibility", () => {
  it("visar underskott när målen tillsammans kräver mer än överskottet", () => {
    const f = goalsFeasibility(
      [
        { target: kr(15000), saved: kr(3000), targetDate: "2027-08-01" },
        { target: kr(6000), saved: 0, monthlyPlan: kr(1000) },
      ],
      kr(2000),
      "2026-12-01",
    );
    expect(f.requiredPerMonth).toBe(kr(2500));
    expect(f.shortfall).toBe(kr(500));
    expect(f.realistic).toBe(false);
  });
});

describe("habits", () => {
  it("75 kr tre gånger i veckan blir 11 700 kr per år", () => {
    expect(habitCost(kr(75), 3).perYear).toBe(kr(11700));
    expect(habitCost(kr(75), 3).perMonth).toBe(kr(975));
  });

  it("årsabonnemang per månad", () => {
    expect(recurringCost(kr(1200), "yearly").perMonth).toBe(kr(100));
  });
});
