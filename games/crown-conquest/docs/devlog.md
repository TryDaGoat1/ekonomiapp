# Dev log

## 2026-12-06 – first playable version

**Architecture decisions**
- Vite and TypeScript, no framework. The UI is DOM rendered from HTML strings with delegated `data-act` handlers, which keeps the bundle small (about 115 kB gzip JS) and makes it easy to change.
- Canvas 2D for the map. WebGL was considered but rejected: 2D is enough for soldier dots via LOD and is simpler to debug.
- The simulation is pure TypeScript over a serialisable `GameState`, so saves are just JSON.
- The world is deterministic from a seed (1450) and is not saved; only the state is. This gives a fast start (about 1 s) and smaller saves.
- Fixed simulation step: 10 min on the strategic map, 1 min in battle. Real-time speeds differ in each mode, so battles stay controllable.

**Fixed during browser testing**
- The battle clock stalled: the accumulator was capped below one step. Fixed in `Game.frame`.
- Soldier dots never appeared: max zoom was raised to 3000 px/km and the threshold lowered to 1.1 px per man.
- Towns looked like starbursts and the forest had square edges: urban share, built-up blob and jittered terrain lookup (`terrainJ`).
- The map was muddy: lower overlay alpha and a light parchment wash for fog.
- Income and expenses showed 0 in the first month: fallback to the current month's ledger.
- Mobile: overlapping top bar items and a four-line date (fixed with no-shrink items and a two-line date); the formation table broke because `tr.list-item` got `display: flex`.
- The tutorial box and toasts overlapped panels: CSS adjustments.

**Known risks**
- Save size is about 0.5 MB, so localStorage limits the number of slots (see `features.md`).
- Balance is untuned; few unit tests for combat.

## 2026-12-06 – second round: performance, research tree, clearer interface, real towns

**Performance (measured before and after)**
- The causes of the lag when zooming were three: terrain tiles painted on the main thread, whole-world images scaled every frame, and dashed province borders across the whole of Europe at high zoom (millions of dashes).
- Fixes:
  - a Web Worker pool for tiles (`render/tileWorker.ts`, the same painter in `terrainPaint.ts`) with a bounded cache and stale requests dropped;
  - drawing only the visible part of overview, overlay and fog;
  - borders in 100 km chunks.
- fps at scales 0.3 / 1.5 / 8 / 40 / 150 / 600 / 2500: before 57 / 53 / 41 / 10 / 8 / 9 / 17, now 58 / 60 / 60 / 58 / 49 / 43 / 51.
- Town house plots are built lazily and incrementally (6 ms per frame) with spatial buckets for streets. One city used to cost up to 461 ms on first view; now no frame takes more than 8 ms.

**Decisions**
- Town sizes follow estimated urban population around 1450, not modern cities. Stockholm is therefore small (about 6,000 people) and London about 45,000. Unknown towns get a size from their type.
- River towns that are not sea ports (for example London) get quays and boats on the river. The `port` rule in the simulation is unchanged, so fleets cannot sail inland.
- Research replaces the old flat list. Equipment locks live in `data/tech.ts` (`unlocks`); recipes no longer carry a technology field. Old saves get the technologies known in 1450 and an empty queue on load.
- The research queue keeps subjects whose prerequisites are not yet known instead of dropping them (found by a unit test).
- The default research budget is 300 gold/month (it was 0, which made the first technology take 160 days).
- Starting armies are no longer stacked in the capital.

**Checked in the browser** (Playwright, 1280 px and an iPhone 13 profile)
- Research tree, locked cannon tile → "Open in research", queueing a path, a production line, creating a formation, a locked handgunner card, the formation panel, the More grid and the top bar on mobile.
- Towns: London, Paris, Stockholm, Venice and Lübeck at several zoom levels.
- No page errors.
