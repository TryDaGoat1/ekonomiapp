# Features – step 1: the map

The game is being rebuilt step by step, one agreed step at a time. The earlier full prototype
(realms, economy, war, battles) is kept unchanged in `prototype/` (and in git commit 27d5366)
so its code can be reused piece by piece.

## What exists now
- **The map:** Europe 1450 (11°W–42°E, 34°N–63°N), the same generated terrain as before
  (5 km cells, seed 1450): coasts, rivers, mountains, forests, farmland. No realms, no borders.
- **Frame:** a dark band with brass edges, degree marks every 1°, 5° or 10° depending on zoom,
  labels such as `10°E` and `50°N`, and corner rosettes. Outside the frame is a dark wood table
  whose grain moves with the map.
- **Always on the map:** you can pan out past the frame onto the table, but at most until the map's
  corner reaches the screen centre, so part of the map is always in view.
- **Zoom range:** from the whole map with a margin (about 0.16 px/km on desktop) down to 8000 px/km,
  where single trees are visible and the scale bar shows 10 m.
- **Named zoom levels:** Europe, Lands, Provinces, Countryside, Town, Streets, Ground.
  - Desktop: a vertical zoom bar on the right with the levels marked; click a level to fly there,
    or drag along the bar. The current level is highlighted.
  - Phone: the bar is a row of buttons at the bottom right (zoom in, zoom out, whole map, overview).
- **Overview map** (top right): shows the current view as a box (a dot when it is very small);
  press or drag on it to move there. Open by default on desktop, closed on phones.
- **Scale bar and position** (bottom left): e.g. `200 km` and `Provinces · 48.21°N 16.37°E`.
- **Controls**
  - Mouse: drag (glides when flicked), wheel or trackpad pinch zooms at the pointer,
    double-click zooms in, Shift + double-click zooms out.
  - Keyboard: arrows or WASD pan, + and − zoom, 0 or Home shows the whole map.
  - Touch: one finger pans and glides, pinch zooms, double-tap zooms in, two-finger tap zooms out,
    double-tap and drag zooms with one finger. The browser's own page zoom is blocked on the map.

## Tested (Playwright, Chromium)
- Desktop 1280×800 and iPhone 13 profile (touch via CDP): every control above, no page errors,
  60 fps while zooming.
- Unit tests (`test/camera.test.ts`): the whole map fits at 1280×800, 390×664 and 664×390;
  pan limits; zoom keeps the point under the pointer; scale bar labels.

## Not tested
- Real devices (only emulated touch), Safari/WebKit, and trackpad pinch on a real Mac.
