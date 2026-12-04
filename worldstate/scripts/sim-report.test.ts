/** Balansrapport för krig och världshändelser. Körs: REPORT=1 pnpm vitest run scripts/sim-report.test.ts */
import { test } from "vitest";
import { applyAll } from "@/engine/actions";
import { createWorld } from "@/engine/scenario";
import { advanceDay } from "@/engine/simulation";
import { occupationShare, provincesOwnedBy } from "@/engine/provinces";
import { warScore } from "@/engine/war";

test.skipIf(!process.env.REPORT)("krigsrapport", () => {
  for (const seed of [1, 2, 3]) {
    const w = createWorld("SWE", seed);
    applyAll(w, [{ type: "war_declare", attacker: "SWE", defender: "RUS" }]);
    const log: string[] = [];
    for (let d = 0; d < 365 * 2; d++) {
      const r = advanceDay(w);
      for (const n of r.news) if (n.importance >= 3 || n.countries.includes("SWE") && n.importance >= 2) log.push(`${n.date} ${n.headline}`);
      for (const dl of r.dilemmas) { log.push(`${w.date} DILEMMA ${dl.title}`); }
      if (d % 120 === 0) {
        const war = w.wars.find((x) => x.attackers.includes("SWE"));
        log.push(`${w.date} STATUS war=${!!war} score=${war ? warScore(w, war) : "-"} occSWE=${occupationShare(w, "SWE").toFixed(2)} occRUS=${occupationShare(w, "RUS").toFixed(2)} UKRocc=${occupationShare(w, "UKR").toFixed(2)} wars=${w.wars.length} def=${war?.defenders.join(",")}`);
      }
    }
    console.log(`--- seed ${seed}\n` + log.slice(0, 70).join("\n"));
  }
}, 600000);

test.skipIf(!process.env.REPORT)("världen 10 år", () => {
  const w = createWorld("SWE", 7);
  const big: string[] = [];
  let dilemmas = 0;
  for (let d = 0; d < 3650; d++) { const r = advanceDay(w); dilemmas += r.dilemmas.length; for (const n of r.news) if (n.breaking) big.push(`${n.date} ${n.headline}`); for (const dl of r.dilemmas) { const i = 0; void i; } }
  console.log(big.join("\n"));
  console.log("dilemmas", dilemmas, "alive", Object.values(w.countries).filter((c) => c.alive).length, "wars", w.wars.map((x) => x.name).join("; "), "UKR provs", provincesOwnedBy(w, "UKR").length);
}, 600000);
