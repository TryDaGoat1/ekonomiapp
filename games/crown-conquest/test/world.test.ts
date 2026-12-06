import { describe, expect, it } from "vitest";
import { World, T } from "../src/world/world";

describe("world generation", () => {
  const w = new World(1450);
  it("is fast enough and deterministic", () => {
    const ms = (globalThis as { __worldGenMs?: number }).__worldGenMs ?? 0;
    console.log("worldgen ms", ms.toFixed(0), "grid", w.W, w.H, "sites", w.sites.length, "roads", w.roadLines.length, "coast", w.coastLines.length);
    expect(ms).toBeLessThan(8000);
    const w2 = new World(1450);
    expect(w2.terrain).toEqual(w.terrain);
  });
  it("places every settlement on passable land with a region", () => {
    for (const s of w.sites) {
      const t = w.terrainAt(s.x, s.y);
      expect([T.Sea, T.Lake, T.Peaks]).not.toContain(t);
      expect(w.regionAt(s.x, s.y)).toBe(s.idx);
      expect(w.regionStats[s.idx].cells).toBeGreaterThan(0);
    }
  });
  it("finds a land path from Paris to Vienna and none from London to Paris", () => {
    const paris = w.sites.find((s) => s.name === "Paris")!, vienna = w.sites.find((s) => s.name === "Vienna")!, london = w.sites.find((s) => s.name === "London")!;
    const t0 = performance.now();
    const p = w.path(paris.x, paris.y, vienna.x, vienna.y, "foot");
    console.log("path ms", (performance.now() - t0).toFixed(1), p?.length);
    expect(p).not.toBeNull();
    expect(w.path(london.x, london.y, paris.x, paris.y, "foot")).toBeNull();
    const calais = w.sites.find((s) => s.name === "Calais")!, bristol = w.sites.find((s) => s.name === "Bristol")!;
    expect(w.path(bristol.x, bristol.y, calais.x, calais.y, "naval")).not.toBeNull();
    console.log("ports", w.sites.filter((s) => s.port).map((s) => s.name).join(","));
  });
});
