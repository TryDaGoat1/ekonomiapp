import { describe, expect, test } from "vitest";
import { createWorld } from "@/engine/scenario";
import { runDecision } from "./service";

describe("rådgivaren 0.11: handel", () => {
  test("sälj olja till ett land öppnar förhandlingen; svenska fungerar", async () => {
    const w = createWorld("SAU", 2);
    const r = await runDecision(w, "Sell oil to India");
    expect(r.open).toBe("trade");
    expect(w.trade?.talk?.buyer).toBe("IND");
    const s = createWorld("SWE", 2);
    const r2 = await runDecision(s, "Sälj vapen");
    expect(r2.open).toBe("trade");
    expect(r2.good).toBe("weapons");
    const r3 = await runDecision(s, "Sell oil to India");
    expect(r3.messages.find((m) => m.role === "advisor")!.text).toMatch(/do not produce/);
  });
});
