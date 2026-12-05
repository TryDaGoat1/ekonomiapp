import { describe, expect, test } from "vitest";
import { createWorld } from "@/engine/scenario";
import { applyAll } from "@/engine/actions";
import { controllerOf, PROVINCE } from "@/engine/provinces";
import { hasSanction, isAtWar } from "@/engine/relations";
import { advanceDay } from "@/engine/simulation";
import { migrate } from "@/storage/saves";
import { visibleArmies } from "@/engine/armies";
import { runDecision } from "./service";

const adv = (r: Awaited<ReturnType<typeof runDecision>>) => r.messages.find((m) => m.role === "advisor")!;

describe("arméer via rådgivaren", () => {
  test("alla länder har arméer vid städer; spelarens styrs direkt", () => {
    const w = createWorld("FIN", 1);
    expect(w.armies.length).toBeGreaterThan(150);
    const fin = w.armies.filter((a) => a.owner === "FIN");
    expect(fin[0].name).toBe("Army 1");
    expect(fin.every((a) => !a.auto)).toBe(true);
  });

  test("'move army 1 closer to the Russian border' → mot en gränsprovins mot Ryssland", async () => {
    const w = createWorld("FIN", 1);
    await runDecision(w, "Move army 1 closer to the Russian border");
    const a = w.armies.find((x) => x.owner === "FIN" && x.name === "Army 1")!;
    const dest = a.path!.at(-1)!;
    expect(PROVINCE[dest].n.some((n) => controllerOf(w, n) === "RUS")).toBe(true);
    for (let i = 0; i < 40; i++) advanceDay(w);
    expect(a.location).toBe(dest);
  });

  test("svenska: 'flytta armé 2 närmare ryska gränsen'", async () => {
    const w = createWorld("FIN", 1);
    await runDecision(w, "flytta armé 2 närmare ryska gränsen");
    expect(w.armies.find((x) => x.owner === "FIN" && x.name === "Army 2")!.path?.length).toBeGreaterThan(0);
  });

  test("byta namn, dela, slå ihop, rekrytera", async () => {
    const w = createWorld("SWE", 1);
    await runDecision(w, "Rename army 1 to Northern Shield");
    expect(w.armies.some((a) => a.owner === "SWE" && a.name === "Northern Shield")).toBe(true);
    const n = w.armies.filter((a) => a.owner === "SWE").length;
    await runDecision(w, "Recruit a new army of 20000 troops");
    expect(w.armies.filter((a) => a.owner === "SWE").length).toBe(n + 1);
    await runDecision(w, "Split Northern Shield");
    expect(w.armies.filter((a) => a.owner === "SWE").length).toBe(n + 2);
  });

  test("arméer kan inte gå in i länder vi inte är i krig med", async () => {
    const w = createWorld("SWE", 1);
    const r = await runDecision(w, "Move army 1 to Minsk");
    expect(adv(r).meta?.verdict).toBe("rejected");
  });

  test("i krig: armé anfaller fiendeprovins och strider", async () => {
    const w = createWorld("UKR", 2);
    const a = w.armies.find((x) => x.owner === "UKR")!;
    const r = await runDecision(w, `Move ${a.name} to Crimea`);
    expect(adv(r).meta?.verdict).toBe("executed");
    expect(a.path!.length).toBeGreaterThan(0);
  });
});

describe("synliga arméer på kartan", () => {
  test("egna, allierades och främmande på vår mark syns; övriga döljs", () => {
    const w = createWorld("NOR", 1);
    const shown = new Set(visibleArmies(w).map((a) => a.owner));
    expect(shown.has("NOR")).toBe(true);
    expect(shown.has("USA")).toBe(true); // Nato
    expect(shown.has("CHN")).toBe(false);
    const cn = w.armies.find((a) => a.owner === "CHN")!;
    cn.location = w.armies.find((a) => a.owner === "NOR")!.location;
    expect(visibleArmies(w).includes(cn)).toBe(true);
  });
});

describe("minne och sammanhang", () => {
  test("pratat om krig mot Ryssland → 'improve relations with Russia' ger kontrollfråga", async () => {
    const w = createWorld("UKR", 2);
    await runDecision(w, "Launch a counteroffensive against Russia");
    await runDecision(w, "Bomb Russia's army");
    const r = await runDecision(w, "Improve relations with Russia");
    expect(adv(r).meta?.verdict).toBe("confirm");
    expect(adv(r).text).toMatch(/slip|mean/i);
  });

  test("'dem/them' syftar på landet vi just pratade om", async () => {
    const w = createWorld("SWE", 2);
    await runDecision(w, "Impose sanctions on Iran");
    const before = w.decisions.length;
    await runDecision(w, "Condemn them");
    expect(w.decisions.length).toBe(before + 1);
    expect(w.decisions.at(-1)!.summary).toMatch(/Iran/);
  });

  test("följdorder: 'and Syria too'", async () => {
    const w = createWorld("SWE", 2);
    await runDecision(w, "Impose sanctions on Iran");
    await runDecision(w, "and Syria too");
    expect(hasSanction(w, "SWE", "SYR")).toBe(true);
  });

  test("sanktioner mot en allierad ger kontrollfråga", async () => {
    const w = createWorld("SWE", 2);
    const r = await runDecision(w, "Sanction Norway");
    expect(adv(r).meta?.verdict).toBe("confirm");
  });
});

describe("nya order", () => {
  test("spioner", async () => {
    const w = createWorld("SWE", 2);
    const r = await runDecision(w, "Send spies to sabotage Russia");
    expect(adv(r).meta?.effects?.join(" ")).toMatch(/Sabotage|failed/);
  });

  test("stöd självständighet för valfri region (Texas)", async () => {
    const w = createWorld("MEX", 2);
    await runDecision(w, "Support independence for Texas");
    expect(w.customMovements?.some((m) => m.name === "Texas")).toBe(true);
  });

  test("fredsvillkor: alternativ och vitt fredsförslag", async () => {
    const w = createWorld("UKR", 2);
    const r = await runDecision(w, "Make peace with Russia");
    expect(adv(r).meta?.choices?.length).toBeGreaterThan(1);
    await runDecision(w, "Offer white peace to Russia");
    expect(w.chat.at(-1)!.meta?.effects?.join(" ")).toMatch(/peace|rejected/i);
  });

  test("lämna alliansen: 'leave our alliance' → bekräftelse → uppsägning", async () => {
    const w = createWorld("SWE", 2);
    const r = await runDecision(w, "Leave our alliance");
    expect(adv(r).meta?.verdict).toBe("confirm");
    await runDecision(w, adv(r).meta!.choices![0].command);
    expect(w.scheduled.some((e) => /leaves NATO/.test(e.title))).toBe(true);
  });

  test("/act från krigssidan: bara spelarens egna åtgärder", async () => {
    const w = createWorld("UKR", 2);
    await runDecision(w, `/act ${JSON.stringify({ label: "Spy", action: { type: "spy_op", from: "RUS", to: "UKR", op: "intel" } })}`);
    expect(w.intel?.["RUS>UKR"]).toBeUndefined();
  });
});

describe("migrering", () => {
  test("gammal sparfil utan arméer får arméer", () => {
    const w = createWorld("SWE", 3) as unknown as Record<string, unknown>;
    delete w.armies;
    const m = migrate(w as never);
    expect(m.armies.length).toBeGreaterThan(100);
    expect(isAtWar(m, "RUS", "UKR")).toBe(true);
    applyAll(m, []);
  });
});
