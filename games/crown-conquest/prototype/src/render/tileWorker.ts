// Background thread that paints terrain tiles, so zooming and panning never wait for them.

import { TerrainPainter, type TerrainInit } from "./terrainPaint";

type In = { type: "init"; data: TerrainInit } | { type: "tile"; key: string; level: number; tx: number; ty: number };

let painter: TerrainPainter | null = null;

self.onmessage = (e: MessageEvent<In>) => {
  const m = e.data;
  if (m.type === "init") { painter = new TerrainPainter(m.data); return; }
  if (!painter) return;
  try {
    const c = painter.renderTile(m.level, m.tx, m.ty, (w, h) => new OffscreenCanvas(w, h));
    const bmp = c.transferToImageBitmap();
    (self as unknown as Worker).postMessage({ key: m.key, bmp }, [bmp]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ key: m.key, error: String(err) });
  }
};
