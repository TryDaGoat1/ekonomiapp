import { describe, expect, test } from "vitest";
import { applyAll } from "./actions";
import { castVote, monthlyExpulsionCheck, standing, startVote, STANDING_EXPEL, tally } from "./alliances";
import { addDays } from "./date";
import { createWorld } from "./scenario";
import { advanceDay, HEADLINE_GAP } from "./simulation";
import { globalShock } from "./worldEvents";

const nato = (w: ReturnType<typeof createWorld>) => w.treaties.find((t) => t.short === "NATO" && t.active)!;

describe("uteslutning ur allians", () => {
  test("god ställning från start; anfall på en medlem ger dålig ställning", () => {
    const w = createWorld("SWE", 7);
    expect(standing(w, nato(w), "SWE").level).toBe("good");
    applyAll(w, [{ type: "war_declare", attacker: "SWE", defender: "NOR" }]);
    const st = standing(w, nato(w), "SWE");
    expect(st.score).toBeGreaterThanOrEqual(STANDING_EXPEL);
    expect(st.reasons.join(" ")).toMatch(/fellow member/);
  });

  test("först varning, sedan omröstning som spelaren inte får rösta i", () => {
    const w = createWorld("SWE", 7);
    applyAll(w, [{ type: "war_declare", attacker: "SWE", defender: "NOR" }]);
    monthlyExpulsionCheck(w);
    expect(w.news.some((n) => /lose patience/.test(n.headline))).toBe(true);
    expect(w.votes?.some((v) => v.kind === "expel")).toBeFalsy();
    for (let i = 0; i < 12 && !w.votes?.some((v) => v.kind === "expel" && v.target === "SWE"); i++) { w.date = addDays(w.date, 31); monthlyExpulsionCheck(w); }
    const v = w.votes!.find((x) => x.kind === "expel" && x.target === "SWE")!;
    expect(v).toBeTruthy();
    expect(v.rule).toBe("two_thirds");
    expect(castVote(w, v.id, "SWE", "no").ok).toBe(false);
    expect(v.votes.SWE).toBeUndefined();
    expect(tally(w, v).passes).toBe(true);
  });

  test("en vänlig medlem kan inte rösta nej till uteslutning av sig själv men kan rösta om andra", () => {
    const w = createWorld("SWE", 3);
    const r = startVote(w, { treatyId: nato(w).id, proposer: "NOR", kind: "expel", target: "HUN" });
    expect(r.ok).toBe(true);
    const v = w.votes!.at(-1)!;
    expect(castVote(w, v.id, "HUN", "no").ok).toBe(false);
    expect(castVote(w, v.id, "SWE", "abstain").ok).toBe(true);
  });
});

describe("världshändelser", () => {
  test("inga pandemier; globala chocker påverkar alla", () => {
    const w = createWorld("SWE", 4);
    for (const k of ["oil", "finance", "boom", "food", "climate"] as const) globalShock(w, k);
    expect(w.news.some((n) => /pandemic|virus/i.test(n.headline + n.body))).toBe(false);
  });

  test("ett år: varierade händelser, glesa världsnyhetsrutor och fler beslut", () => {
    const w = createWorld("SWE", 11);
    const shown: string[] = [];
    let dilemmas = 0;
    for (let i = 0; i < 365; i++) {
      const r = advanceDay(w);
      if (r.headline) { shown.push(w.date); expect(r.headline.countries).not.toContain("SWE"); }
      dilemmas += r.dilemmas.length;
    }
    for (let i = 1; i < shown.length; i++) expect((Date.parse(shown[i]) - Date.parse(shown[i - 1])) / 864e5).toBeGreaterThanOrEqual(HEADLINE_GAP);
    expect(shown.length).toBeGreaterThan(2);
    expect(shown.length).toBeLessThanOrEqual(11);
    expect(dilemmas).toBeGreaterThanOrEqual(4);
    expect(w.news.some((n) => /pandemic/i.test(n.headline))).toBe(false);
    expect(w.news.some((n) => /lose patience/.test(n.headline))).toBe(false);
    process.stderr.write(`headlines ${shown.length}, dilemmas ${dilemmas}, major ${w.news.filter((n) => n.importance >= 3).length}\n`);
  });
});

describe("årskrönika", () => {
  test("på nyårsdagen kommer en sammanfattning av året med vår plats i världen", () => {
    const w = createWorld("SWE", 5);
    while (w.date < "2027-01-01") advanceDay(w);
    const r = w.news.find((n) => n.headline === "2026 in review")!;
    expect(r).toBeTruthy();
    expect(r.countries).toEqual(["SWE"]);
    expect(r.consequences.join(" ")).toMatch(/GDP .* largest in the world/);
    expect(r.consequences.join(" ")).toMatch(/Military strength: \d+(st|nd|rd|th)/);
    expect(w.yearStart?.date).toBe("2027-01-01");
    process.stderr.write(r.consequences.join("\n") + "\n");
  });
});
