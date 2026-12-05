import { describe, expect, test } from "vitest";
import { createWorld } from "@/engine/scenario";
import { runDecision } from "./service";

describe("rådgivaren 0.10", () => {
  test("frågor om budget och statskassa öppnar statskassan med en lägesbild", async () => {
    const w = createWorld("SWE", 2);
    const r = await runDecision(w, "How are our public finances?");
    expect(r.open).toBe("treasury");
    expect(r.messages.find((m) => m.role === "advisor")!.text).toMatch(/Fiscal room/);
    expect((await runDecision(w, "Open the budget")).open).toBe("budget");
  });

  test("fredssamtal i eget krig öppnar fredskonferensen", async () => {
    const w = createWorld("UKR", 2);
    const r = await runDecision(w, "Start peace talks with Russia");
    expect(r.open).toBe("peace");
    expect(w.conference?.enemy).toBe("RUS");
  });
});
