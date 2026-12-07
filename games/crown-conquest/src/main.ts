// Entry point: generates the world, then shows the menu and starts or loads campaigns.

import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/700.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "@fontsource/alegreya-sans/700.css";
import "./ui/styles.css";

import { Game } from "./game/game";
import { AUTOSAVE, getPrefs, loadGame, saveGame, updateStats } from "./save/save";
import { createGame } from "./sim/create";
import type { GameState } from "./sim/types";
import { World } from "./world/world";
import { installTooltips, modal } from "./ui/dom";
import { Menu } from "./ui/menu";

const WORLD_SEED = 1450;

const loading = document.getElementById("loading")!;
const bar = loading.querySelector(".loading-bar > i") as HTMLElement;

let world: World;
let pristine: { road: Uint8Array; bridge: Uint8Array };
let game: Game | null = null;
let menu: Menu | null = null;

function boot(): void {
  bar.style.width = "30%";
  setTimeout(() => {
    const t0 = performance.now();
    world = new World(WORLD_SEED);
    pristine = { road: world.road.slice(), bridge: world.bridge.slice() };
    console.info(`World generated in ${Math.round(performance.now() - t0)} ms`);
    bar.style.width = "100%";
    installTooltips();
    setTimeout(() => { loading.remove(); showMenu(); }, 60);
  }, 30);
}

/** Structures (bridges) alter the world; restore it before starting another campaign. */
function resetWorld(): void {
  world.road.set(pristine.road);
  world.bridge.set(pristine.bridge);
}

function showMenu(): void {
  game?.destroy();
  game = null;
  document.getElementById("game")?.remove();
  menu = new Menu({
    world,
    newGame: (opt) => {
      resetWorld();
      const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0;
      const st = createGame(world, { seed, player: opt.player, custom: opt.custom, difficulty: opt.difficulty, campaignName: opt.campaignName });
      st.tutorial = { step: 0, done: !(opt.tutorial || getPrefs().showTutorialHints) };
      updateStats((s) => { s.started++; });
      start(st);
      saveGame(st, AUTOSAVE);
    },
    load: (slot) => {
      const r = loadGame(slot);
      if (typeof r === "string") { modal("Cannot load", `<p>${r}</p>`); return; }
      resetWorld();
      start(r);
    },
  });
}

function start(st: GameState): void {
  menu?.close();
  menu = null;
  const root = document.createElement("div");
  root.id = "game";
  root.innerHTML = `<canvas id="map" aria-label="Map of Europe"></canvas>`;
  document.body.appendChild(root);
  game = new Game(st, world, root, () => {
    const k = st.kingdoms[st.player];
    if (k) updateStats((s) => { s.battlesWon += k.stats.battlesWon; s.battlesLost += k.stats.battlesLost; s.best = [...s.best, { kingdom: k.name, land: k.stats.peakLand }].sort((a, b) => b.land - a.land).slice(0, 10); });
    showMenu();
  });
}

// development hook for automated browser checks
if (import.meta.env.DEV) Object.defineProperty(window, "cc", { get: () => game });

window.addEventListener("beforeunload", () => { if (game) saveGame(game.st, AUTOSAVE); });

boot();
