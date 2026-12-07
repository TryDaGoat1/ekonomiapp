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

## 2026-12-06 – third round: war, sieges, peace treaties, map frame, pinch zoom

**Request.** Enemies should invade, mostly along roads ("väggar" read as "vägar") and sometimes through forest, so that building walls, towers and garrisons on the border pays off. Taking the capital should force peace talks with annexation on offer; individual towns can also be demanded. Walls must stop troops walking in: starve, bombard or storm. Captured towns can be taxed hard, plundered and burned. Plus a frame around the map and pinch zoom on phones.

**What already existed and was kept.** Walls and palisades already blocked movement and gave cover; siege guns already damaged walls; AI assaults; occupation of unwalled towns; peace proposals with ceded towns.

**Found while reading.** The town panel showed a "surrender chance per day", but nothing in the simulation ever rolled it: besieged towns never surrendered. Now they do (`sim/war.ts`, `dailySieges`).

**Decisions**
- New module `sim/war.ts`: peace pricing (cost vs leverage, in "treaty points"), capital-fall talks, AI victor terms, surrender, storm orders, levy, plunder and burning.
- Each war records both sides' capitals when first looked at (old saves are upgraded lazily). "Holding the capital" means its capital at the start of the war, so moving the capital does not escape it.
- With the capital held, annexation costs at most 45 points and holding it gives 60, so it is accepted almost always (it can fail if their remaining army is far stronger).
- Player troops with the Siege order besiege; they assault on their own only through a breach. Escalade over intact walls needs an explicit order.
- Siege guns now do 12% of their old wall damage: four guns need a day or two for a city wall, not four hours.
- Surrender odds were first too high: in a test run English sieges took French towns in 5–17 days with full granaries. Now a fed garrison behind sound walls has 0–3% a day; hunger and breaches are what break it. A typical siege without guns lasts about a month.
- Raids start once a war has run for a month, and raiders lower happiness only down to 30, after the first version (−1.5/day) caused revolts across France within a year.
- Map frame: the camera may zoom out until the whole map fits (94% of the screen); outside the map is a dark table, the map is clipped to its rectangle (terrain tiles overhang the edge) and a brass frame is drawn.
- Pinch zoom already existed via pointer events, but a browser (especially iOS or an embedded web view) can claim the gesture for page zoom and cancel the pointers. Touch and gesture events on the map are now cancelled, the viewport disallows page zoom, and lifting one finger after a pinch continues as a pan.

**Cost.** The one-year test simulation takes longer (about 108 s instead of 77 s standalone). The extra time is battle time: enemies in the player's land keep the clock in one-minute steps. The cost per step did not change measurably (the test world has no player structures).

**Checked**
- Unit tests: 7 new tests in `test/war.test.ts`; all 15 pass.
- Browser (Playwright, 1280 px and an iPhone 13 profile): the whole map in its frame, two-finger pinch in and out (map scale 2 → 8 → 2.7, page zoom stays 1), siege panel with a disabled escalade and its reason, demand surrender, plunder (+12,700 gold) with a confirmation, burning (walls gone, charred ruins), the peace table, the fall of Paris opening talks with three options, "Set terms at the treaty table" opening the treaty, and annexation ending France. No page errors.
- Not watched in the browser: AI raiders actually marching on the player's towns during play.

## 2026-12-07 – restart dropped; zoom bar; large military update

**Request.** The restart (a new map on its own, step 1) took too long, so it was dropped and work continues on the old game. From the new map: the same zooming ("zooma på samma sätt så längre ner"), but without changing the frame or surroundings and without the scale bar. Then a large military update: walls that block, gates, breaches and ladders; no overlapping armies, with pushing and flanking; ranged fire at a distance; animated formation changes; a Shoot order with circle or line; cannons that break walls; and AI wars with fewer raids, main armies on the roads, and wealth and culture deciding the mix.

**Restart.** The map-only commit was reverted. The terrain seam fix from it was kept, because it fixes a real bug in the old game too.

**How the zoom request was read.** The old game already zoomed down to 8000 px/km, the same depth as the new map. What it lacked was the new map's way of zooming: the bar with named levels, animated zoom around the pointer, double-click or double-tap to zoom in, and two-finger tap to zoom out. That is what was added, in the old frame. The bar lies horizontally at the bottom right, because the side panel covers the right edge.

**Found on the way**
- Camera flights stopped after one frame when the game was paused: the map cleared its "dirty" flag after drawing even while a flight was running. Fixed (`render/map.ts`).
- A lone formation under a hostile town wall was simulated in coarse steps, so the defenders never shot at it. Now formations within 1.5 km of a hostile, garrisoned, walled town count as in combat.
- Troops that got in through a breach stood in the market square under arrow fire from the walls, and nothing happened, because a breach only counted as an assault with the Siege order. Troops inside a breached town now fight the garrison in the streets, and the wall archers stop shooting at them.

**Decisions**
- The wall a town is drawn with is the wall the simulation uses (`sim/townplan.ts`, `sim/walls.ts`). Damage is per stretch; a stretch at 1 or more is a hole.
- Detours are planned only when a step would cross a wall. They are short lists of waypoints round the wall, through a gate or hole, or over the wall.
- What the map shows (shots, falling men, dust) comes from an event queue (`sim/fx.ts`), not from the save. The soldier dots are drawing only and do not affect the simulation.
- The raiding tradition is a fixed table per realm (`RAIDERS` in `sim/ai.ts`); the starting wealth comes from the realm data. Both together give `raidiness` and `armyScale`.

**Checked**
- `tsc --noEmit`, all 25 unit tests and `vite build` pass.
- Browser (Playwright, 1280 px and iPhone 13), no page errors:
  - zoom: level click, double-click, −/+, dragging along the bar, double-tap, two-finger tap and the + button on the phone;
  - siege: cannons on Stirling, breach with rubble, infantry through the gap under fire;
  - field battle: arrows, the target charging, formation change animated.
- AI: a 150-day run with 11 wars. Raiders came only from eastern realms.
- **Not checked:** a full siege played by hand from start to finish; built gates in the browser (covered by a unit test); performance with very many soldier dots on a weak phone.
