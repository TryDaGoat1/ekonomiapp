import { describe, expect, test } from "vitest";
import { applyAll } from "./actions";
import { createArmy } from "./armies";
import { battleOdds, directions, fieldStrength, pincer, seedHidden, TACTICS } from "./combat";
import { arsenalOf, upkeepView } from "./forces";
import { disbandTerms } from "./ops";
import { PROVINCE } from "./provinces";
import { createWorld } from "./scenario";
import { advanceDay } from "./simulation";

type W = ReturnType<typeof createWorld>;
function mk(w: W, owner: string, pid: string, size: number, equip: number, momentum: number, exp: number) {
  const a = createArmy(w, owner, size, pid);
  seedHidden(w, a);
  Object.assign(a, { equip, momentum, experience: exp, morale: 70, fatigue: 0, training: 65, cmd: 55 });
  return a;
}
/** En rysk provins som gränsar till Finland, och den finska grannen. */
function border(w: W) {
  for (const pid of Object.keys(w.provinceOwner)) {
    if (w.provinceOwner[pid] !== "RUS" || w.occupied[pid]) continue;
    const fin = PROVINCE[pid].n.filter((n) => w.provinceOwner[n] === "FIN");
    if (fin.length) return { rus: pid, fin };
  }
  throw new Error("ingen gräns");
}

describe("utrustning, momentum och taktik i strid", () => {
  test("15 000 välutrustade finländare med momentum och erfarenhet slår 120 000 dåligt utrustade ryssar", () => {
    const w = createWorld("FIN", 1);
    const { rus, fin } = border(w);
    w.wars.push({ id: "wt", attackers: ["FIN"], defenders: ["RUS"], started: w.date } as never);
    (w.garrisons ??= {})[rus] = 0; // hemvärnet är redan slaget: bara armé mot armé
    const russians = mk(w, "RUS", rus, 120, 8, 45, 10);
    const veterans = mk(w, "FIN", fin[0], 15, 100, 85, 45);
    const rookies = mk(w, "FIN", fin[0], 15, 100, 30, 0);
    expect(fieldStrength(w, veterans)).toBeGreaterThan(fieldStrength(w, russians));
    expect(battleOdds(w, rus, [veterans], [russians])).toBeGreaterThan(0.55);
    // Samma utrustning utan momentum och erfarenhet räcker inte lika långt.
    expect(battleOdds(w, rus, [rookies], [russians])).toBeLessThan(battleOdds(w, rus, [veterans], [russians]));
    // Utan utrustning är samma finska armé chanslös.
    const bare = mk(w, "FIN", fin[0], 15, 8, 85, 45);
    expect(battleOdds(w, rus, [bare], [russians])).toBeLessThan(0.1);
  });

  test("anfall från två håll ger bättre chans än samma styrka från ett håll", () => {
    const w = createWorld("FIN", 1);
    const { rus } = border(w);
    const other = PROVINCE[rus].n.filter((n) => n !== rus);
    expect(other.length).toBeGreaterThan(1);
    w.wars.push({ id: "wt", attackers: ["FIN"], defenders: ["RUS"], started: w.date } as never);
    const def = mk(w, "RUS", rus, 60, 60, 50, 10);
    const a1 = mk(w, "FIN", other[0], 20, 90, 50, 10), a2 = mk(w, "FIN", other[0], 20, 90, 50, 10);
    const one = battleOdds(w, rus, [a1, a2], [def]);
    a2.location = other[1];
    expect(directions([a1, a2])).toBe(2);
    expect(pincer([a1, a2])).toBeCloseTo(1.2);
    expect(battleOdds(w, rus, [a1, a2], [def])).toBeGreaterThan(one);
  });

  test("taktiker: 'till sista man' ger inte upp förrän armén nästan är utslagen", () => {
    expect(TACTICS.assault.breakAt).toBeLessThan(TACTICS.balanced.breakAt);
    expect(TACTICS.assault.holdTo).toBeLessThanOrEqual(0.2);
    expect(TACTICS.assault.losses).toBeGreaterThan(1);
    expect(TACTICS.siege.losses).toBeLessThan(1);
    expect(TACTICS.blitz.speed).toBeGreaterThan(1);
    const w = createWorld("FIN", 1);
    const a = w.armies.find((x) => x.owner === "FIN")!;
    expect(applyAll(w, [{ type: "army_order", army: a.id, tactic: "assault" }]).errors).toEqual([]);
    expect(a.tactic).toBe("assault");
  });

  test("avveckling i fredstid: utrustningen tillbaka, lägre underhåll, gladare folk", () => {
    const w = createWorld("SWE", 1);
    const a = w.armies.find((x) => x.owner === "SWE")!;
    const before = upkeepView(w), ars = arsenalOf(w, "SWE"), ap = w.countries.SWE.stats.approval;
    const t = disbandTerms(w, a);
    expect(t.approval).toBeGreaterThan(0);
    expect(applyAll(w, [{ type: "army_disband", army: a.id }]).errors).toEqual([]);
    expect(arsenalOf(w, "SWE")).toBeCloseTo(ars + t.units, 1);
    expect(upkeepView(w).total).toBeLessThan(before.total);
    expect(w.countries.SWE.stats.approval).toBeGreaterThan(ap);
  });

  test("köp och import av utrustning fyller vapenlagret och kostar pengar", () => {
    const w = createWorld("SWE", 1);
    const debt = w.countries.SWE.stats.debt;
    expect(applyAll(w, [{ type: "equip_buy", country: "SWE", units: 10 }]).errors).toEqual([]);
    expect(arsenalOf(w, "SWE")).toBeCloseTo(10, 5);
    expect(applyAll(w, [{ type: "equip_import", country: "SWE", from: "USA", units: 5 }]).errors).toEqual([]);
    expect(arsenalOf(w, "SWE")).toBeCloseTo(15, 5);
    expect(w.countries.SWE.stats.debt).toBeGreaterThan(debt);
    expect(applyAll(w, [{ type: "equip_import", country: "SWE", from: "RUS", units: 5 }]).errors[0]).toBeTruthy();
  });

  test("inkallade i krig får utrustning ur vapenlagret; utan lager sjunker utrustningsgraden", () => {
    const avg = (w: W) => upkeepView(w).avgEquip;
    const full = createWorld("UKR", 2), empty = createWorld("UKR", 2);
    full.arsenal = { UKR: 500 };
    const e0 = avg(full);
    for (let d = 0; d < 62; d++) { advanceDay(full); advanceDay(empty); }
    expect(upkeepView(full).soldiers).toBeGreaterThan(0);
    expect(arsenalOf(full, "UKR")).toBeLessThan(500);
    expect(avg(full)).toBeGreaterThan(avg(empty));
    expect(avg(full)).toBeGreaterThanOrEqual(e0 - 5);
  });
});
