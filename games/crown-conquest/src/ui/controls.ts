// On-screen map controls: the zoom bar with named levels, the overview map with the
// current view marked, and the scale bar with the level name and position.

import { BOUNDS } from "../data/geography";
import { scaleBar } from "../render/camera";
import type { MapView } from "../render/mapView";

const SVG = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const I = {
  plus: SVG("M12 5v14M5 12h14"),
  minus: SVG("M5 12h14"),
  fit: SVG("M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"),
  overview: SVG("M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"),
};

export class MapControls {
  readonly root: HTMLElement;
  private track: HTMLElement;
  private thumb: HTMLElement;
  private mini: HTMLCanvasElement;
  private miniBox: HTMLElement;
  private info: HTMLElement;
  private bar: HTMLElement;
  private last = "";

  constructor(readonly view: MapView, parent: HTMLElement) {
    const cam = view.cam;
    this.root = document.createElement("div");
    this.root.className = "controls";
    this.root.innerHTML = `
      <div class="zoombar" role="group" aria-label="Zoom">
        <button class="zb" data-z="in" aria-label="Zoom in" title="Zoom in (+)">${I.plus}</button>
        <div class="track" aria-label="Zoom level"><div class="rail"></div>
          ${cam.stops().map((s, i) => `<button class="stop" data-stop="${i}" title="${s.name}"><i></i><span>${s.name}</span></button>`).join("")}
          <div class="thumb"></div></div>
        <button class="zb" data-z="out" aria-label="Zoom out" title="Zoom out (−)">${I.minus}</button>
        <button class="zb" data-z="fit" aria-label="Whole map" title="Whole map (0)">${I.fit}</button>
        <button class="zb mini-toggle" data-z="mini" aria-label="Overview map" title="Overview map">${I.overview}</button>
      </div>
      <div class="minimap"><canvas></canvas><div class="vbox"></div></div>
      <div class="info"><div class="sbar"><i></i><span></span></div><div class="where"></div></div>`;
    parent.appendChild(this.root);
    this.track = this.root.querySelector(".track")!;
    this.thumb = this.root.querySelector(".thumb")!;
    this.mini = this.root.querySelector(".minimap canvas")!;
    this.miniBox = this.root.querySelector(".minimap .vbox")!;
    this.info = this.root.querySelector(".info .where")!;
    this.bar = this.root.querySelector(".info .sbar")!;
    if (window.innerWidth < 700) this.root.classList.add("mini-off");

    this.root.querySelectorAll<HTMLButtonElement>("[data-z]").forEach((b) => b.addEventListener("click", () => {
      const z = b.dataset.z;
      if (z === "in") cam.flyZoomAt(cam.w / 2, cam.h / 2, 2);
      else if (z === "out") cam.flyZoomAt(cam.w / 2, cam.h / 2, 0.5);
      else if (z === "fit") { const f = cam.fitView(); cam.flyTo(f.x, f.y, f.scale, 450); }
      else if (z === "mini") { this.root.classList.toggle("mini-off"); this.last = ""; }
      view.dirty = true;
    }));
    this.root.querySelectorAll<HTMLButtonElement>("[data-stop]").forEach((b) => b.addEventListener("click", (e) => {
      e.stopPropagation();
      const s = cam.stops()[Number(b.dataset.stop)];
      if (Number(b.dataset.stop) === 0) { const f = cam.fitView(); cam.flyTo(f.x, f.y, f.scale, 500); }
      else cam.flyTo(cam.x, cam.y, s.scale, 500);
      view.dirty = true;
    }));
    // drag along the track to zoom continuously
    const fromTrack = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      const t = 1 - (e.clientY - r.top) / r.height;
      cam.stop();
      cam.zoomAt(cam.w / 2, cam.h / 2, cam.scaleAtT(t) / cam.scale);
      view.dirty = true;
    };
    this.track.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".stop span")) return;
      this.track.setPointerCapture(e.pointerId);
      fromTrack(e);
      const mv = (ev: PointerEvent) => fromTrack(ev);
      const upf = () => { this.track.removeEventListener("pointermove", mv); this.track.removeEventListener("pointerup", upf); };
      this.track.addEventListener("pointermove", mv);
      this.track.addEventListener("pointerup", upf);
    });
    // overview: press or drag to move the view there
    const miniWrap = this.root.querySelector<HTMLElement>(".minimap")!;
    const fromMini = (e: PointerEvent, fly: boolean) => {
      const r = this.mini.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * cam.worldW, y = ((e.clientY - r.top) / r.height) * cam.worldH;
      if (fly) cam.flyTo(x, y, cam.scale, 300); else { cam.stop(); cam.x = x; cam.y = y; cam.clamp(); }
      view.dirty = true;
    };
    miniWrap.addEventListener("pointerdown", (e) => {
      miniWrap.setPointerCapture(e.pointerId);
      fromMini(e, true);
      const mv = (ev: PointerEvent) => fromMini(ev, false);
      const upf = () => { miniWrap.removeEventListener("pointermove", mv); miniWrap.removeEventListener("pointerup", upf); };
      miniWrap.addEventListener("pointermove", mv);
      miniWrap.addEventListener("pointerup", upf);
    });
    this.drawMini();
  }

  private drawMini(): void {
    const img = this.view.terrain.overview;
    const w = window.innerWidth < 700 ? 140 : 180, h = Math.round((w * img.height) / img.width);
    this.mini.width = w * 2; this.mini.height = h * 2;
    this.mini.style.width = `${w}px`; this.mini.style.height = `${h}px`;
    const g = this.mini.getContext("2d")!;
    g.imageSmoothingEnabled = true;
    g.drawImage(img, 0, 0, this.mini.width, this.mini.height);
  }

  /** Updates the thumb, the view box, the scale bar and the place readout. */
  update(): void {
    const cam = this.view.cam;
    const sig = `${cam.x.toFixed(2)}|${cam.y.toFixed(2)}|${cam.scale.toPrecision(5)}|${cam.w}|${cam.h}`;
    if (sig === this.last) return;
    this.last = sig;
    const t = Math.max(0, Math.min(1, cam.zoomT()));
    this.thumb.style.top = `${(1 - t) * 100}%`;
    const stops = cam.stops();
    this.root.querySelectorAll<HTMLElement>("[data-stop]").forEach((b) => {
      const i = Number(b.dataset.stop);
      b.style.top = `${(1 - Math.max(0, Math.min(1, cam.zoomT(stops[i].scale)))) * 100}%`;
      b.classList.toggle("near", stops[i].name === cam.levelName());
    });
    // view box on the overview
    const r = this.mini.getBoundingClientRect();
    const [x0, y0, x1, y1] = cam.bounds();
    const fx = r.width / cam.worldW, fy = r.height / cam.worldH;
    const bx0 = Math.max(0, x0 * fx), by0 = Math.max(0, y0 * fy), bx1 = Math.min(r.width, x1 * fx), by1 = Math.min(r.height, y1 * fy);
    const small = bx1 - bx0 < 6 || by1 - by0 < 6;
    Object.assign(this.miniBox.style, small
      ? { left: `${cam.x * fx - 5}px`, top: `${cam.y * fy - 5}px`, width: "10px", height: "10px" }
      : { left: `${bx0}px`, top: `${by0}px`, width: `${bx1 - bx0}px`, height: `${by1 - by0}px` });
    this.miniBox.classList.toggle("dot", small);
    // scale bar and position
    const [km, label] = scaleBar(cam.scale, Math.min(120, cam.w * 0.25));
    (this.bar.firstElementChild as HTMLElement).style.width = `${km * cam.scale}px`;
    this.bar.querySelector("span")!.textContent = label;
    const lon = BOUNDS.lonMin + (cam.x / cam.worldW) * (BOUNDS.lonMax - BOUNDS.lonMin);
    const lat = BOUNDS.latMax - (cam.y / cam.worldH) * (BOUNDS.latMax - BOUNDS.latMin);
    this.info.textContent = `${cam.levelName()} · ${Math.abs(lat).toFixed(2)}°N ${Math.abs(lon).toFixed(2)}°${lon < 0 ? "W" : "E"}`;
  }
}
