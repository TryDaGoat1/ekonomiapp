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
