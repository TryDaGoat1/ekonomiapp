import { describe, expect, it } from "vitest";
import { Camera, scaleBar } from "../src/render/camera";

const cam = (w = 1280, h = 800) => { const c = new Camera(); c.w = w; c.h = h; c.worldW = 3898; c.worldH = 3226; c.clamp(); return c; };

describe("camera", () => {
  it("fully zoomed out shows the whole map with room around the frame", () => {
    for (const [w, h] of [[1280, 800], [390, 664], [664, 390]]) {
      const c = cam(w, h);
      c.zoomAt(w / 2, h / 2, 1e-6);
      c.x = c.worldW / 2; c.y = c.worldH / 2;
      const [x0, y0] = c.toScreen(0, 0), [x1, y1] = c.toScreen(c.worldW, c.worldH);
      expect(x0).toBeGreaterThan(10); expect(y0).toBeGreaterThan(10);
      expect(x1).toBeLessThan(w - 10); expect(y1).toBeLessThan(h - 10);
    }
  });

  it("may pan past the frame but the screen centre stays on the map", () => {
    const c = cam();
    c.scale = 2;
    c.pan(1e6, 1e6);
    expect(c.x).toBe(0); expect(c.y).toBe(0);
    const [sx, sy] = c.toScreen(0, 0);
    expect(sx).toBeCloseTo(c.w / 2); expect(sy).toBeCloseTo(c.h / 2); // map corner at the centre: a quarter of the screen is map
    c.pan(-1e7, -1e7);
    expect(c.x).toBe(c.worldW); expect(c.y).toBe(c.worldH);
  });

  it("zooms around the pointer and stops at the deepest level", () => {
    const c = cam();
    c.scale = 1; c.x = 2000; c.y = 1500;
    const before = c.toWorld(300, 200);
    c.zoomAt(300, 200, 3);
    const after = c.toWorld(300, 200);
    expect(after[0]).toBeCloseTo(before[0], 6); expect(after[1]).toBeCloseTo(before[1], 6);
    c.zoomAt(300, 200, 1e9);
    expect(c.scale).toBe(c.maxScale);
    expect(c.zoomT()).toBeCloseTo(1);
    expect(c.levelName()).toBe("Ground");
  });

  it("whole map view is centred in the area not covered by controls", () => {
    const c = cam();
    c.inset = { top: 40, right: 64, bottom: 30, left: 0 };
    const f = c.fitView();
    Object.assign(c, f);
    const [x0, y0] = c.toScreen(0, 0), [x1, y1] = c.toScreen(c.worldW, c.worldH);
    expect((x0 + x1) / 2).toBeCloseTo((1280 - 64) / 2, 3);
    expect((y0 + y1) / 2).toBeCloseTo(40 + (800 - 70) / 2, 3);
  });

  it("scale bar uses round lengths", () => {
    expect(scaleBar(0.25, 110)[1]).toBe("200 km");
    expect(scaleBar(8000, 110)[1]).toBe("10 m");
    expect(scaleBar(50, 110)[1]).toBe("2 km");
  });
});
