import { describe, expect, test } from "vitest";
import { applyAll } from "./actions";
import { aidWillingness } from "./aid";
import { createArmy, findPath, visibleArmies } from "./armies";
import { equipment, fieldStrength, troopSkill } from "./combat";
import { controllerOf, PROVINCE } from "./provinces";
import { setRelation } from "./relations";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";
import { migrate } from "@/storage/saves";
import { runDecision } from "@/ai/service";

/** Ockuperad ukrainsk provins som gränsar till fritt ukrainskt land. */
function frontPair(w: ReturnType<typeof createWorld>) {
  for (const pid of Object.keys(w.occupied)) {
    if (w.provinceOwner[pid] !== "UKR") continue;
    const free = PROVINCE[pid].n.find((n) => controllerOf(w, n) === "UKR");
    if (free) return { occ: pid, free };
  }
  throw new Error("ingen front");
}

describe("strider", () => {
  test("dolda värden: utbildning, utrustning och försvarsfördel spelar roll", () => {
    const w = createWorld("SWE", 1);
    expect(troopSkill(w, "USA")).toBeGreaterThan(troopSkill(w, "AFG"));
    const rich = createArmy(w, "NOR", 50, Object.keys(w.provinceOwner).find((p) => w.provinceOwner[p] === "NOR")!);
    const poor = createArmy(w, "AFG", 50, Object.keys(w.provinceOwner).find((p) => w.provinceOwner[p] === "AFG")!);
    expect(equipment(w, rich)).toBeGreaterThan(equipment(w, poor));
    expect(fieldStrength(w, rich)).toBeGreaterThan(fieldStrength(w, poor));
    expect(rich.training).toBeTypeOf("number");
    expect(rich.cmd).toBeTypeOf("number");
  });

  test("ockuperad mark tas tillbaka genom att gå dit: slaget pågår i flera dagar tills en sida vinner", () => {
    const w = createWorld("UKR", 1);
    const { occ, free } = frontPair(w);
    const foe = createArmy(w, "RUS", 30, occ, "Test Guard");
    const ours = createArmy(w, "UKR", 400, free, "Liberators");
    ours.auto = false;
    const r = applyAll(w, [{ type: "army_move", army: ours.id, to: occ }]);
    expect(r.errors).toEqual([]);
    let maxDay = 0;
    for (let d = 0; d < 80 && controllerOf(w, occ) !== "UKR"; d++) {
      advanceDay(w);
      maxDay = Math.max(maxDay, ours.battle?.day ?? 0);
    }
    expect(maxDay).toBeGreaterThan(2);
    expect(maxDay).toBeLessThanOrEqual(45);
    expect(controllerOf(w, occ)).toBe("UKR");
    expect(w.occupied[occ]).toBeUndefined();
    expect(ours.location).toBe(occ);
    expect(w.armies.find((a) => a === foe)?.location ?? "gone").not.toBe(occ);
    expect(w.news.some((n) => /liberates/.test(n.headline))).toBe(true);
  });

  test("vägen kan gå djupt in i fiendehållen mark", () => {
    const w = createWorld("UKR", 1);
    const occ = Object.keys(w.occupied).filter((p) => w.provinceOwner[p] === "UKR");
    const deep = occ.find((p) => PROVINCE[p].n.every((n) => controllerOf(w, n) !== "UKR"));
    if (!deep) return;
    const from = Object.keys(w.provinceOwner).find((p) => controllerOf(w, p) === "UKR")!;
    expect(findPath(w, "UKR", from, deep)).not.toBeNull();
  });

  test("ett svagt anfall bryts och armén stannar", () => {
    const w = createWorld("UKR", 1);
    const { occ, free } = frontPair(w);
    createArmy(w, "RUS", 300, occ);
    const ours = createArmy(w, "UKR", 5, free);
    ours.auto = false;
    applyAll(w, [{ type: "army_move", army: ours.id, to: occ }]);
    for (let d = 0; d < 50 && (ours.path?.length ?? 0) > 0; d++) advanceDay(w);
    expect(ours.path?.length ?? 0).toBe(0);
    expect(controllerOf(w, occ)).toBe("RUS");
    expect(ours.record?.[1]).toBeGreaterThan(0);
  });
});

describe("hjälp och insyn", () => {
  test("goda vänner skickar vapen; fienden hjälper inte", () => {
    const w = createWorld("UKR", 1);
    setRelation(w, "POL", "UKR", 85);
    expect(aidWillingness(w, "POL", "UKR").give).toBe("weapons");
    expect(aidWillingness(w, "RUS", "UKR").give).toBe("none");
    applyAll(w, [{ type: "request_aid", from: "UKR", to: "POL" }]);
    expect(w.armies.filter((a) => a.owner === "UKR").every((a) => (a.aid ?? 0) > 0)).toBe(true);
    // Att fråga igen direkt tas emot sämre.
    expect(aidWillingness(w, "POL", "UKR").score).toBeLessThan(aidWillingness(createWorld("UKR", 1), "POL", "UKR").score + 5);
  });

  test("kartan visar bara egna arméer; en nära vän kan visa sina efter förfrågan", () => {
    const w = createWorld("NOR", 1);
    const owners = () => new Set(visibleArmies(w).map((a) => a.owner));
    expect(owners().has("NOR")).toBe(true);
    expect(owners().has("USA")).toBe(false);
    setRelation(w, "SWE", "NOR", 30);
    applyAll(w, [{ type: "request_intel", from: "NOR", to: "SWE" }]);
    expect(owners().has("SWE")).toBe(false);
    setRelation(w, "DNK", "NOR", 89);
    applyAll(w, [{ type: "request_intel", from: "NOR", to: "DNK" }]);
    expect(owners().has("DNK")).toBe(true);
    // Främmande trupper på vår mark syns alltid.
    const cn = w.armies.find((a) => a.owner === "CHN")!;
    cn.location = w.armies.find((a) => a.owner === "NOR")!.location;
    expect(visibleArmies(w).includes(cn)).toBe(true);
  });

  test("'Ask the EU for military help' blir hjälpförfrågningar, inte bättre relationer", async () => {
    const w = createWorld("UKR", 1);
    const r = await runDecision(w, "Ask the EU for military help");
    const dec = w.decisions.at(-1)!;
    expect(dec.intent).toBe("request_aid");
    expect(r.messages.some((m) => /weapons|intelligence|will not help/.test(m.text))).toBe(true);
    const sv = await runDecision(createWorld("UKR", 1), "Be Polen om vapen");
    expect(sv.messages.some((m) => /Poland/.test(m.text))).toBe(true);
  });

  test("'Show me Norway's troops' frågar Norge; fienden föreslår spioner", async () => {
    const w = createWorld("SWE", 1);
    await runDecision(w, "Can Norway show us their troops?");
    expect(w.decisions.at(-1)!.intent).toBe("request_intel");
    const u = createWorld("UKR", 1);
    const r = await runDecision(u, "Show me Russia's troops");
    expect(r.messages.some((m) => /spies|intelligence/i.test(m.text))).toBe(true);
  });

  test("gamla sparfiler får dolda värden", () => {
    const w = createWorld("SWE", 2);
    for (const a of w.armies) { delete a.training; delete a.cmd; }
    const m = migrate(JSON.parse(JSON.stringify(w)));
    expect(m.armies.every((a) => typeof a.training === "number" && typeof a.cmd === "number")).toBe(true);
  });
});
