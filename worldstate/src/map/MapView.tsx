"use client";
/**
 * Interaktiv världskarta (MapLibre GL, globprojektion, Natural Earth-provinser).
 * Färger, gränser, ockupation och frontlinjer härleds från spelvärlden via feature-state,
 * så att bara de provinser och gränssegment som ändrats uppdateras.
 */
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap, GeoJSONSource } from "maplibre-gl";
import { COUNTRY_LABELS } from "@/engine/scenario";
import { PROVINCE, controllerOf, labelPoint } from "@/engine/provinces";
import { getRelation, isAtWar, relationLevel } from "@/engine/relations";
import type { WorldState } from "@/engine/types";
import { loadGeo, loadGlyphs, type GeoData } from "./geo";
import type { CrisisMapData } from "./crisisMap";
import { computeColors, MAP, MAP_RGB, PATH_COLORS, pathColor, type MapMode } from "./modes";
import { protestPoints } from "@/engine/domestic";
import { provincePoint, visibleArmies } from "@/engine/armies";
import { asset } from "./geo";

export interface MapViewProps {
  /** Kriskartan (ersätter kartläget medan krisrummet är öppet). */
  crisis?: CrisisMapData | null;
  /** Glob (standard) eller platt karta. */
  projection?: "globe" | "flat";
  world: WorldState;
  rev: number;
  mode: MapMode;
  focus: string;
  perspective: "them" | "us";
  selected: string | null;
  highlight?: string[];
  onSelect?: (id: string | null) => void;
  interactive?: boolean;
  autoRotate?: boolean;
  flyTo?: string | null;
  flyKey?: number;
  onLegend?: (legend: ReturnType<typeof computeColors>["legend"]) => void;
  /** Klick på en armé (flaggmarkör). */
  onArmy?: (id: string) => void;
  /** Vald armé; när `moveArmy` är satt väljer nästa klick på kartan dess mål. */
  armyId?: string | null;
  moveArmy?: string | null;
  onProvincePick?: (pid: string) => void;
  /** Välj provins på kartan (fredskonferens, allierad operation): visar tipset och skickar klick till onProvincePick. */
  pickHint?: string | null;
  /** Klick på en protestmarkör. */
  onProtest?: (id: string) => void;
}

/** Arméer som visas: våra, fienders (i krig med oss), valt land och länder vi har underrättelser om. */
function labelData(w: WorldState) {
  const features = [];
  for (const c of Object.values(w.countries)) {
    if (!c.alive) continue;
    const base = COUNTRY_LABELS[c.id];
    const pt = labelPoint(w, c.id, base);
    if (!pt) continue;
    features.push({
      type: "Feature" as const,
      properties: { id: c.id, name: c.name, rank: base?.rank ?? 4, sort: -c.stats.population },
      geometry: { type: "Point" as const, coordinates: [pt.x, pt.y] },
    });
  }
  return { type: "FeatureCollection" as const, features };
}

/** Diagonal streckning för ockuperade provinser (röd: vår mark i fiendehand, grön: vi håller, grå: övriga). */
function hatch(rgb: [number, number, number]): { width: number; height: number; data: Uint8Array } {
  const n = 8, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const on = (x + y) % n < 2;
    const i = (y * n + x) * 4;
    data.set(on ? [...rgb, 220] : [0, 0, 0, 0], i);
  }
  return { width: n, height: n, data };
}

type Cache = Map<string | number, string>;

export default function MapView(p: MapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const geoRef = useRef<GeoData | null>(null);
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<{ pid: string; x: number; y: number } | null>(null);
  const props = useRef(p);
  props.current = p;
  const provCache = useRef<Cache>(new Map());
  const borderCache = useRef<Cache>(new Map());
  const lastLabels = useRef("");
  const lastHover = useRef<string | null>(null);
  const countryColors = useRef<Record<string, string>>({});
  const lastSig = useRef("");
  const lastOwnSig = useRef("");
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markers = useRef(new Map<string, { m: import("maplibre-gl").Marker; el: HTMLButtonElement; key: string }>());

  // Byt projektion när inställningen ändras.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.setProjection({ type: p.projection === "flat" ? "mercator" : "globe" });
  }, [p.projection, ready]);

  // Skapa kartan en gång.
  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    (async () => {
      const [ml, geo, glyphs] = await Promise.all([import("maplibre-gl"), loadGeo(), loadGlyphs()]);
      if (cancelled || !el.current) return;
      geoRef.current = geo;
      mlRef.current = ml;
      // MapLibre v6 (ESM): bundlern emitterar workern som egen fil.
      ml.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      ml.addProtocol("wsglyph", async (req) => {
        const range = req.url.split("/").pop() ?? "";
        const bytes = glyphs[range] ?? new Uint8Array(0);
        return { data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
      });
      const st = (k: string, on: unknown, off: unknown) => ["case", ["==", ["feature-state", k], 1], on, off];
      const map = new ml.Map({
        container: el.current,
        attributionControl: false,
        center: [15, 30],
        zoom: window.innerWidth < 700 ? 0.9 : 1.6,
        minZoom: 0.6,
        maxZoom: 7.5,
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
        style: {
          version: 8,
          projection: { type: props.current.projection === "flat" ? "mercator" : "globe" },
          glyphs: "wsglyph://{fontstack}/{range}",
          sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 4, 0] },
          sources: {
            provinces: { type: "geojson", data: geo.provinces, promoteId: "id" },
            borders: { type: "geojson", data: geo.borders, generateId: true },
            labels: { type: "geojson", data: labelData(props.current.world) },
            paths: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
            supply: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
            "supply-dots": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
            "supply-points": { type: "geojson", data: { type: "FeatureCollection", features: [] } },
            protests: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
          },
          layers: [
            { id: "ocean", type: "background", paint: { "background-color": MAP.ocean } },
            { id: "land", type: "fill", source: "provinces", paint: { "fill-color": ["coalesce", ["feature-state", "c"], MAP.unowned] as never } },
            { id: "occupied", type: "fill", source: "provinces", paint: { "fill-pattern": "hatch", "fill-opacity": st("occ", 0.85, 0) as never } },
            { id: "occupied-own", type: "fill", source: "provinces", paint: { "fill-pattern": "hatch-own", "fill-opacity": st("occo", 0.9, 0) as never } },
            { id: "occupied-other", type: "fill", source: "provinces", paint: { "fill-pattern": "hatch-other", "fill-opacity": st("occx", 0.7, 0) as never } },
            { id: "dmz", type: "fill", source: "provinces", paint: { "fill-pattern": "hatch-dmz", "fill-opacity": st("dmz", 0.9, 0) as never } },
            { id: "hover", type: "fill", source: "provinces", paint: { "fill-color": "#ffffff", "fill-opacity": st("hov", 0.1, 0) as never } },
            { id: "province-lines", type: "line", source: "borders", filter: ["!=", ["get", "b"], "~"], paint: {
              "line-color": MAP.border, "line-width": 0.5,
              "line-opacity": ["interpolate", ["linear"], ["zoom"], 2.2, 0, 3.5, ["case", ["==", ["feature-state", "nat"], 1], 0, 0.55]] as never } },
            { id: "coast", type: "line", source: "borders", filter: ["==", ["get", "b"], "~"], paint: { "line-color": MAP.coast, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.5, 6, 1.2] } },
            { id: "borders", type: "line", source: "borders", filter: ["!=", ["get", "b"], "~"], paint: { "line-color": MAP.border, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.6, 6, 1.6], "line-opacity": st("nat", 1, 0) as never } },
            { id: "front", type: "line", source: "borders", paint: { "line-color": "#e0524f", "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1.2, 6, 2.6], "line-opacity": st("front", 0.95, 0) as never } },
            { id: "highlight", type: "line", source: "borders", paint: { "line-color": "#d9a441", "line-width": 1.5, "line-dasharray": [2, 1.5], "line-opacity": st("hl", 1, 0) as never } },
            { id: "player", type: "line", source: "borders", paint: { "line-color": MAP.accent, "line-width": 1.2, "line-opacity": st("pl", 0.85, 0) as never } },
            { id: "selected", type: "line", source: "borders", paint: { "line-color": MAP.select, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1.2, 6, 2.4], "line-opacity": st("sel", 1, 0) as never } },
            { id: "army-paths-casing", type: "line", source: "paths", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "casing"] as never, "line-width": 5, "line-opacity": 0.55 } },
            { id: "army-paths", type: "line", source: "paths", filter: ["==", ["geometry-type"], "LineString"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"] as never, "line-width": 2.5, "line-dasharray": [1.5, 1.2], "line-opacity": 1 } },
            // Målet för marschen: en ring i vägens färg.
            { id: "army-path-ends", type: "circle", source: "paths", filter: ["==", ["geometry-type"], "Point"], paint: {
              "circle-radius": 6, "circle-color": "rgba(0,0,0,0)", "circle-stroke-width": 2.5, "circle-stroke-color": ["get", "color"] as never } },
            // Kriskartan: leverantörer (blinkar), sjövägar och sund.
            { id: "supply-dots", type: "circle", source: "supply-dots", paint: { "circle-radius": ["get", "r"] as never, "circle-color": ["get", "color"] as never, "circle-opacity": 0.35, "circle-opacity-transition": { duration: 600 }, "circle-blur": 0.4 } },
            { id: "supply-casing", type: "line", source: "supply", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": MAP.halo, "line-width": ["+", ["get", "width"], 2.5] as never, "line-opacity": 0.6 } },
            { id: "supply-lines", type: "line", source: "supply", filter: ["==", ["get", "dash"], 0], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"] as never, "line-width": ["get", "width"] as never } },
            { id: "supply-lines-cut", type: "line", source: "supply", filter: ["==", ["get", "dash"], 1], layout: { "line-cap": "butt", "line-join": "round" }, paint: { "line-color": ["get", "color"] as never, "line-width": ["get", "width"] as never, "line-dasharray": [2, 1.5] } },
            { id: "supply-points", type: "circle", source: "supply-points", paint: { "circle-radius": 5, "circle-color": ["get", "color"] as never, "circle-stroke-color": MAP.halo, "circle-stroke-width": 1.5 } },
            { id: "protests", type: "circle", source: "protests", paint: { "circle-radius": ["get", "r"] as never, "circle-color": MAP.protest, "circle-opacity": 0.75, "circle-stroke-color": MAP.halo, "circle-stroke-width": 1.5 } },
            { id: "labels", type: "symbol", source: "labels", layout: {
              "text-field": ["get", "name"], "text-font": ["Open Sans Semibold"],
              // Storlek 0 döljer etiketten (och dess kollisionsyta) tills man zoomat in tillräckligt.
              "text-size": ["interpolate", ["linear"], ["zoom"],
                1, ["case", ["<=", ["get", "rank"], 2], 11, ["<=", ["get", "rank"], 3], 9, 0],
                2.5, ["case", ["<=", ["get", "rank"], 3], 12, ["<=", ["get", "rank"], 4], 10, 0],
                4, ["case", ["<=", ["get", "rank"], 5], 13, 10], 7, 16],
              "text-transform": "uppercase", "text-letter-spacing": 0.08, "text-max-width": 7,
              "symbol-sort-key": ["get", "sort"], "text-padding": 4,
            }, paint: { "text-color": MAP.label, "text-halo-color": MAP.halo, "text-halo-width": 1.2, "text-opacity": ["interpolate", ["linear"], ["zoom"], 0.8, 0.55, 2.5, 0.9] } },
          ],
        },
      });
      map.addImage("hatch", hatch([229, 72, 77]));
      map.addImage("hatch-own", hatch([63, 182, 139]));
      map.addImage("hatch-other", hatch([140, 150, 162]));
      map.addImage("hatch-dmz", hatch(MAP_RGB.dmz));
      map.touchZoomRotate.disableRotation();
      mapRef.current = map;
      map.on("load", () => { if (!cancelled) setReady(true); });

      const provinceAt = (e: { point: { x: number; y: number } }) => {
        const f = map.queryRenderedFeatures([e.point.x, e.point.y] as never, { layers: ["land"] })[0];
        return (f?.properties?.id as string | undefined) ?? null;
      };
      map.on("click", (e) => {
        if (props.current.interactive === false) return;
        const pid = provinceAt(e);
        const pr = map.queryRenderedFeatures([e.point.x, e.point.y] as never, { layers: ["protests"] })[0];
        if (pr && !props.current.moveArmy && !props.current.pickHint) { props.current.onProtest?.(String(pr.properties?.id)); return; }
        if (props.current.moveArmy || props.current.pickHint) { if (pid) props.current.onProvincePick?.(pid); return; }
        props.current.onSelect?.(pid ? props.current.world.provinceOwner[pid] ?? null : null);
      });
      map.on("mousemove", (e) => {
        if (props.current.interactive === false) return;
        const pid = provinceAt(e);
        const owner = pid ? props.current.world.provinceOwner[pid] : null;
        map.getCanvas().style.cursor = props.current.moveArmy || props.current.pickHint ? "crosshair" : owner ? "pointer" : "";
        setHover(pid && owner ? { pid, x: e.point.x, y: e.point.y } : null);
      });
      map.on("mouseout", () => setHover(null));

      const rotate = () => {
        if (props.current.autoRotate && !map.isMoving()) {
          const c = map.getCenter();
          map.setCenter([c.lng + 0.03, c.lat]);
        }
        raf = requestAnimationFrame(rotate);
      };
      raf = requestAnimationFrame(rotate);
    })();
    return () => { cancelled = true; cancelAnimationFrame(raf); mapRef.current?.remove(); mapRef.current = null; };
  }, []);

  // Uppdatera färger, gränser, ockupation och etiketter när världen eller läget ändras.
  useEffect(() => {
    const map = mapRef.current, geo = geoRef.current;
    if (!ready || !map || !geo) return;
    const w = p.world;
    const { colors, legend } = p.crisis ? { colors: p.crisis.colors, legend: p.crisis.legend } : computeColors(w, p.mode, p.focus, p.perspective);
    countryColors.current = colors;
    p.onLegend?.(legend);
    const hl = new Set(p.highlight ?? []);
    const hoverOwner = hover ? w.provinceOwner[hover.pid] : null;
    lastHover.current = hoverOwner ?? null;

    // Provinser: färg (ägare, eller kontrollant i konfliktläget) och ockupation.
    for (const f of geo.provinces.features) {
      const pid = f.properties.id;
      const owner = w.provinceOwner[pid] ?? null;
      const ctrl = w.occupied[pid];
      const colorOf = p.mode === "conflicts" && ctrl ? ctrl : owner;
      const c = p.crisis?.provinces?.[pid] ?? ((colorOf && colors[colorOf]) || MAP.unowned);
      const dz = p.crisis?.dmz ? (p.crisis.dmz.includes(pid) ? 1 : 0) : (w.dmz?.[pid] ?? "") > w.date ? 1 : 0;
      // Vem håller marken? Vi (grönt), fienden på vår mark (rött), andras ockupationer (grått).
      const kind = !ctrl ? 0 : ctrl === w.playerId ? 2 : owner === w.playerId ? 1 : 3;
      const key = `${c}|${kind}|${owner && owner === hoverOwner ? 1 : 0}|${dz}`;
      if (provCache.current.get(pid) === key) continue;
      provCache.current.set(pid, key);
      map.setFeatureState({ source: "provinces", id: pid }, { c, dmz: dz, occ: kind === 1 ? 1 : 0, occo: kind === 2 ? 1 : 0, occx: kind === 3 ? 1 : 0, hov: owner && owner === hoverOwner ? 1 : 0 });
    }
    // Gränssegment: nationsgräns, front och konturer för spelare, markerat land och höjdpunkter.
    const ownSig = Object.values(w.provinceOwner).join();
    const sig = ownSig + JSON.stringify(w.occupied) + w.wars.map((x) => x.attackers.join() + "/" + x.defenders.join()).join(";") + `|${w.playerId}|${p.selected}|${[...hl].join()}`;
    if (sig !== lastSig.current) { lastSig.current = sig; geo.borders.features.forEach((f, i) => {
      const { a, b } = f.properties;
      const oa = w.provinceOwner[a] ?? null, ob = b === "~" ? null : w.provinceOwner[b] ?? null;
      const ca = controllerOf(w, a), cb = b === "~" ? null : controllerOf(w, b);
      const nat = b !== "~" && oa !== ob ? 1 : 0;
      const front = b !== "~" && ca && cb && ca !== cb && isAtWar(w, ca, cb) ? 1 : 0;
      const edge = (id: string | null) => (id ? ((oa === id) !== (ob === id) ? 1 : 0) : 0);
      const hlv = hl.size ? (((oa && hl.has(oa)) ? 1 : 0) !== ((ob && hl.has(ob)) ? 1 : 0) ? 1 : 0) : 0;
      const state = { nat, front, pl: edge(w.playerId), sel: edge(p.selected), hl: hlv };
      const key = `${nat}${front}${state.pl}${state.sel}${hlv}`;
      if (borderCache.current.get(i) === key) return;
      borderCache.current.set(i, key);
      map.setFeatureState({ source: "borders", id: i }, state);
    }); }
    const names = Object.values(w.countries).filter((c) => c.alive).map((c) => c.name).join();
    if (ownSig + names === lastOwnSig.current) return;
    lastOwnSig.current = ownSig + names;
    const labels = labelData(w);
    const lk = JSON.stringify(labels.features.map((x) => [x.properties.id, x.properties.name, x.geometry.coordinates]));
    if (lk !== lastLabels.current) {
      lastLabels.current = lk;
      (map.getSource("labels") as GeoJSONSource).setData(labels);
    }
  }, [ready, p.rev, p.world, p.mode, p.focus, p.perspective, p.selected, p.highlight, hover?.pid, p.crisis?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // När krisrummet öppnas: zooma ut så att alla rutter syns.
  const crisisId = p.crisis?.key.split("|")[0];
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !crisisId) return;
    const desk = window.innerWidth >= 1024;
    const pad = desk ? { right: 400, left: 40, top: 60, bottom: 40 } : { bottom: Math.round(window.innerHeight * 0.62), top: 50, left: 20, right: 20 };
    const b = p.crisis?.bounds;
    if (b) { map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad, maxZoom: 5, duration: 900, essential: false }); return; }
    const l = labelPoint(p.world, p.world.playerId);
    map.flyTo({ center: [l ? l.x + 20 : 30, 22], zoom: desk ? 1.75 : 1.0, padding: desk ? { right: 380, left: 0, top: 0, bottom: 0 } : { bottom: Math.round(window.innerHeight * 0.45), top: 0, left: 0, right: 0 }, duration: 900, essential: false });
  }, [ready, crisisId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Kriskartans linjer, leverantörer och sund; leverantörerna blinkar långsamt.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const empty = { type: "FeatureCollection" as const, features: [] };
    (map.getSource("supply") as GeoJSONSource | undefined)?.setData(p.crisis?.lines ?? empty);
    (map.getSource("supply-dots") as GeoJSONSource | undefined)?.setData(p.crisis?.dots ?? empty);
    (map.getSource("supply-points") as GeoJSONSource | undefined)?.setData(p.crisis?.points ?? empty);
    if (!p.crisis) return;
    let on = false;
    const id = setInterval(() => { on = !on; map.setPaintProperty("supply-dots", "circle-opacity", on ? 0.85 : 0.3); }, 700);
    return () => clearInterval(id);
  }, [ready, p.crisis?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Protester i vårt land: cirklar som växer med protesternas storlek.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource("protests") as GeoJSONSource | undefined)?.setData(p.interactive === false ? { type: "FeatureCollection", features: [] } : protestPoints(p.world));
  }, [ready, p.rev, p.world]); // eslint-disable-line react-hooks/exhaustive-deps

  // Arméer: flaggmarkörer vid städer och streckade marschvägar.
  useEffect(() => {
    const map = mapRef.current, ml = mlRef.current;
    if (!ready || !map || !ml) return;
    const w = p.world;
    const list = p.interactive === false ? [] : visibleArmies(w, p.armyId);
    const seen = new Set<string>();
    const stack: Record<string, number> = {};
    for (const a of list) {
      seen.add(a.id);
      const pt = provincePoint(a.location);
      const i = (stack[a.location] = (stack[a.location] ?? -1) + 1);
      const c = w.countries[a.owner];
      const tone = a.owner === w.playerId ? "own" : isAtWar(w, w.playerId, a.owner) ? "enemy" : "other";
      const label = `${c?.name ?? a.owner} – ${a.name}: ${Math.round(a.size)}k troops`;
      const key = `${pt.x},${pt.y},${i},${tone},${label},${a.path?.length ? 1 : 0},${a.battle ? 1 : 0},${p.armyId === a.id ? 1 : 0},${c?.flag}`;
      let cur = markers.current.get(a.id);
      if (!cur) {
        // MapLibre positionerar markörens rotelement med transform; all stil ligger därför på knappen inuti.
        const root = document.createElement("div");
        root.className = "army-pin";
        const el = document.createElement("button");
        el.type = "button";
        el.dataset.testid = "army-marker";
        el.addEventListener("click", (ev) => { ev.stopPropagation(); props.current.onArmy?.(a.id); });
        root.appendChild(el);
        const m = new ml.Marker({ element: root, anchor: "center", subpixelPositioning: true, opacityWhenCovered: "0" }).setLngLat([pt.x, pt.y]).addTo(map);
        cur = { m, el, key: "" };
        markers.current.set(a.id, cur);
      }
      if (cur.key === key) continue;
      cur.key = key;
      cur.m.setLngLat([pt.x, pt.y]);
      cur.m.setOffset([i * 13, i * 4]);
      cur.el.title = label;
      cur.el.setAttribute("aria-label", label);
      cur.el.className = `army-marker army-${tone}${p.armyId === a.id ? " army-sel" : ""}${a.path?.length ? " army-moving" : ""}${a.battle ? " army-fighting" : ""}`;
      cur.el.innerHTML = c?.flag ? `<img src="${asset(`flags/${c.flag}.svg`)}" alt="" />` : `<span>${(c?.name ?? "?").slice(0, 2)}</span>`;
    }
    for (const [id, cur] of markers.current) if (!seen.has(id)) { cur.m.remove(); markers.current.delete(id); }
    // Vägens färg: blå förflyttning / röd anfall, men grön resp. svart om den annars smälter in i länderna under.
    const paths = list.filter((a) => a.path?.length && (a.owner === w.playerId || p.armyId === a.id)).map((a) => {
      const pids = [a.location, ...a.path!.map((x) => x.replace("~", ""))];
      const dest = controllerOf(w, pids[pids.length - 1]);
      const attack = !!dest && dest !== a.owner && isAtWar(w, a.owner, dest);
      const under = [...new Set(pids.map((pid) => controllerOf(w, pid)).filter(Boolean))].map((c) => countryColors.current[c!] ?? MAP.unowned);
      const color = pathColor(attack ? "attack" : "move", under);
      const coords = pids.map((pid) => { const q = provincePoint(pid); return [q.x, q.y]; });
      const props = { color, casing: color === PATH_COLORS.attackAlt ? PATH_COLORS.casingLight : PATH_COLORS.casing };
      return [
        { type: "Feature" as const, properties: props, geometry: { type: "LineString" as const, coordinates: coords } },
        { type: "Feature" as const, properties: props, geometry: { type: "Point" as const, coordinates: coords[coords.length - 1] } },
      ];
    }).flat();
    (map.getSource("paths") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: paths });
  }, [ready, p.rev, p.world, p.armyId, p.interactive, p.mode, p.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !p.flyTo) return;
    const l = labelPoint(p.world, p.flyTo, COUNTRY_LABELS[p.flyTo]);
    if (!l) return;
    map.flyTo({ center: [l.x, l.y], zoom: Math.max(map.getZoom(), 2.4), duration: 900, essential: false });
  }, [ready, p.flyTo, p.flyKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const hp = hover ? PROVINCE[hover.pid] : null;
  const hoverOwner = hover ? p.world.provinceOwner[hover.pid] : null;
  const hoverInfo = hoverOwner ? p.world.countries[hoverOwner] : null;
  const occ = hover ? p.world.occupied[hover.pid] : null;
  const rel = hoverInfo && hoverOwner !== p.world.playerId ? getRelation(p.world, hoverOwner!, p.world.playerId) : null;

  return (
    <div className="absolute inset-0 bg-space" data-testid="map">
      <div ref={el} className="h-full w-full" />
      {!ready && <div className="absolute inset-0 grid place-items-center text-xs tracking-[0.2em] text-ink-3 uppercase">Loading map</div>}
      {hoverInfo && hp && (
        <div className="pointer-events-none absolute z-10 rounded-sm border border-line bg-panel/95 px-2.5 py-1.5 text-xs shadow-overlay"
          style={{ left: Math.min(hover!.x + 14, (el.current?.clientWidth ?? 9999) - 220), top: hover!.y + 14 }}>
          <div className="font-medium text-ink">{hoverInfo.name}</div>
          <div className="text-ink-3">{hp.name}{hp.capital && hp.t === hoverOwner ? ` · capital ${hp.capital}` : ""}</div>
          {occ && <div className="text-danger">Occupied by {p.world.countries[occ]?.name ?? occ}</div>}
          {rel !== null && <div className="text-ink-3">Relation to us: <span className="tabular text-ink-2">{Math.round(rel)}</span> · {relationLevel(rel).label}</div>}
        </div>
      )}
      {p.pickHint && !p.moveArmy && (
        <div className="pointer-events-none absolute left-1/2 top-14 z-10 max-w-[90%] -translate-x-1/2 rounded-sm border border-accent/60 bg-panel/95 px-3 py-1.5 text-xs text-ink shadow-overlay" data-testid="pick-hint">{p.pickHint}</div>
      )}
      {p.moveArmy && (
        <div className="pointer-events-none absolute left-1/2 top-14 z-10 -translate-x-1/2 rounded-sm border border-accent/60 bg-panel/95 px-3 py-1.5 text-xs text-ink shadow-overlay" data-testid="move-hint">
          Click a province to send {p.world.armies.find((a) => a.id === p.moveArmy)?.name ?? "the army"} there
        </div>
      )}
      {p.interactive !== false && <MapButtons map={mapRef} />}
    </div>
  );
}

function MapButtons({ map }: { map: React.RefObject<MLMap | null> }) {
  const btn = "grid h-8 w-8 place-items-center border-line bg-panel/90 text-ink-2 hover:bg-raised hover:text-ink transition-colors duration-150";
  return (
    <div className="absolute right-3 bottom-3 z-10 flex flex-col overflow-hidden rounded-sm border border-line">
      <button aria-label="Zoom in" className={btn} onClick={() => map.current?.zoomIn()}>+</button>
      <button aria-label="Zoom out" className={btn + " border-t"} onClick={() => map.current?.zoomOut()}>−</button>
      <button aria-label="Reset view" className={btn + " border-t text-[10px]"} onClick={() => map.current?.flyTo({ zoom: 1.4, center: [15, 30] })}>⌂</button>
    </div>
  );
}
