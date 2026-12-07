# Crown & Conquest

A 2D medieval grand strategy and real-time tactical war game set in Europe in 1450.
It runs in the browser on desktop and mobile. All graphics are SVG or drawn procedurally on a canvas; the game uses no paid services and no network APIs.

> **Placement:** this is a standalone subproject inside the `ekonomiapp` repository, as requested.
> The finance app's rules in the root `CLAUDE.md` (Swedish UI, Next.js stack, Supabase) do not apply here.
> The game has its own `package.json`, lockfile and `tsconfig.json`. The root `tsconfig.json` and ESLint config exclude `games/`, so it does not affect the finance app's typecheck, lint or build.
> Dependencies: Vite, TypeScript and Vitest (dev), plus `@fontsource/cinzel` and `@fontsource/alegreya-sans`. The fonts are self-hosted, so there are no external requests.

> **Status (2026-12-07):** rebuilding step by step. Step 1 is the map alone (see `docs/features.md`).
> The earlier full prototype is kept in `prototype/` for reuse; the architecture table below describes that prototype.

## Commands

```bash
cd games/crown-conquest
pnpm install
pnpm dev         # development server (http://localhost:5173)
pnpm test        # unit tests (Vitest, a few seconds)
pnpm typecheck
pnpm build       # static build in dist/, can be hosted anywhere
```

## Architecture

| Folder | Responsibility | Depends on |
|---|---|---|
| `src/core` | calendar, seeded RNG, number formatting | – |
| `src/data` | static data: geography, kingdoms, units, goods, technologies, names | core |
| `src/world` | deterministic world generation (5 km cells, terrain, rivers, regions, settlements, roads) and A* pathfinding | core, data |
| `src/sim` | the whole simulation: economy, population, production, military, battles, sieges, naval, AI, diplomacy, events, vision, weather. Pure functions over `GameState`, with no DOM | core, data, world |
| `src/render` | canvas map (camera, terrain tiles, overlays, fog, formations, soldiers), SVG icons and heraldry | sim types |
| `src/ui` | DOM interface: top bar, sections, context panel, input, menus, tutorial, reports | everything above |
| `src/game` | the `Game` class: fixed-step game loop, speed control, autosave, bridging sim and UI | everything |
| `src/save` | localStorage save slots, preferences, campaign statistics | sim types |

The simulation runs in fixed steps: 10 game minutes on the strategic map and 1 game minute while a battle is active. Rendering and UI read the state; they never change it directly, only through orders and actions.

See `docs/features.md` for status, `docs/devlog.md` for the dev log and `docs/assets.md` for the art that could replace the procedural graphics.
