// Crown & Conquest – step 1: the map of Europe in 1450 on its own, without realms.

import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/700.css";
import "@fontsource/alegreya-sans/400.css";
import "@fontsource/alegreya-sans/500.css";
import "./ui/styles.css";

import { MapView } from "./render/mapView";
import { MapControls } from "./ui/controls";
import { MapInput } from "./ui/input";
import { World } from "./world/world";

const WORLD_SEED = 1450;
const loading = document.getElementById("loading")!;
const bar = loading.querySelector(".loading-bar > i") as HTMLElement;

function boot(): void {
  bar.style.width = "30%";
  setTimeout(() => {
    const t0 = performance.now();
    const world = new World(WORLD_SEED);
    console.info(`World generated in ${Math.round(performance.now() - t0)} ms`);
    bar.style.width = "100%";
    setTimeout(() => { loading.remove(); start(world); }, 60);
  }, 30);
}

function start(world: World): void {
  const root = document.createElement("div");
  root.id = "app";
  root.innerHTML = `<canvas id="map" aria-label="Map of Europe in 1450"></canvas><header class="title"><b>Crown &amp; Conquest</b><span>Europe, 1450</span></header>`;
  document.body.appendChild(root);
  const canvas = root.querySelector("canvas")!;
  const view = new MapView(canvas, world);
  const controls = new MapControls(view, root);
  const input = new MapInput(view, canvas, () => undefined);

  const fit = () => {
    const mobile = window.innerWidth < 700;
    // keep "whole map" clear of the title and the controls
    view.cam.inset = mobile ? { top: 44, right: 0, bottom: 112, left: 0 } : { top: 40, right: 64, bottom: 30, left: 0 };
    view.resize(root.clientWidth, root.clientHeight);
  };
  fit();
  const f = view.cam.fitView();
  Object.assign(view.cam, { x: f.x, y: f.y, scale: f.scale });
  new ResizeObserver(() => { fit(); controls.update(); }).observe(root);

  let last = performance.now();
  const frame = (now: number) => {
    input.tick(Math.min(50, now - last));
    last = now;
    view.work(6);
    view.render(now);
    controls.update();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // development hook for automated browser checks
  if (import.meta.env.DEV) Object.defineProperty(window, "cc", { value: { view, world, controls } });
}

boot();
