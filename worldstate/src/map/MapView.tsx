"use client";
/**
 * Interaktiv världskarta (MapLibre GL, globprojektion, Natural Earth-geometri).
 * Färger, gränser och etiketter härleds från spelvärlden: när territorier byter ägare
 * eller länder slås ihop försvinner inre gränser automatiskt.
 */
import { useEffect, useRef, useState } from "react";
import type { Map as MLMap, ExpressionSpecification, GeoJSONSource } from "maplibre-gl";
import { COUNTRY_LABELS } from "@/engine/scenario";
import { getRelation, relationLevel } from "@/engine/relations";
import type { WorldState } from "@/engine/types";
import { loadGeo, loadGlyphs } from "./geo";
import { computeColors, MAP, type MapMode } from "./modes";

export interface MapViewProps {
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
}

const territoriesOf = (w: WorldState, ids: (string | null)[]) =>
  Object.values(w.territories).filter((t) => t.owner && ids.includes(t.owner)).map((t) => t.id);

function ownerExpr(w: WorldState, key: "a" | "b" | "id"): ExpressionSpecification {
  const pairs = Object.values(w.territories).flatMap((t) => [t.id, t.owner ?? "_none"]);
  return ["match", ["get", key], ...pairs, "_none"] as unknown as ExpressionSpecification;
}

function labelData(w: WorldState) {
  return {
    type: "FeatureCollection" as const,
    features: Object.values(w.countries).filter((c) => c.alive && COUNTRY_LABELS[c.id]).map((c) => ({
      type: "Feature" as const,
      properties: { id: c.id, name: c.name, rank: COUNTRY_LABELS[c.id].rank, sort: -c.stats.population },
      geometry: { type: "Point" as const, coordinates: [COUNTRY_LABELS[c.id].x, COUNTRY_LABELS[c.id].y] },
    })),
  };
}

export default function MapView(p: MapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const props = useRef(p);
  props.current = p;
  const lastKey = useRef("");

  // Skapa kartan en gång.
  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    (async () => {
      const [ml, geo, glyphs] = await Promise.all([import("maplibre-gl"), loadGeo(), loadGlyphs()]);
      if (cancelled || !el.current) return;
      // MapLibre v6 (ESM): bundlern emitterar workern som egen fil.
      ml.setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());
      ml.addProtocol("wsglyph", async (req) => {
        const range = req.url.split("/").pop() ?? "";
        const bytes = glyphs[range] ?? new Uint8Array(0);
        return { data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
      });
      const map = new ml.Map({
        container: el.current,
        attributionControl: false,
        center: [15, 30],
        zoom: window.innerWidth < 700 ? 0.9 : 1.6,
        minZoom: 0.6,
        maxZoom: 7,
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
        style: {
          version: 8,
          projection: { type: "globe" },
          glyphs: "wsglyph://{fontstack}/{range}",
          sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 4, 0] },
          sources: {
            territories: { type: "geojson", data: geo.territories, promoteId: "id" },
            borders: { type: "geojson", data: geo.borders },
            coast: { type: "geojson", data: geo.coast },
            labels: { type: "geojson", data: labelData(props.current.world) },
          },
          layers: [
            { id: "ocean", type: "background", paint: { "background-color": MAP.ocean } },
            { id: "land", type: "fill", source: "territories", paint: { "fill-color": MAP.land, "fill-color-transition": { duration: 200 } as never } },
            { id: "hover", type: "fill", source: "territories", filter: ["in", ["get", "id"], ["literal", []]], paint: { "fill-color": "#ffffff", "fill-opacity": 0.09 } },
            { id: "coast", type: "line", source: "coast", paint: { "line-color": MAP.coast, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.5, 6, 1.2] } },
            { id: "borders", type: "line", source: "borders", paint: { "line-color": MAP.border, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.6, 6, 1.6] } },
            { id: "highlight", type: "line", source: "territories", filter: ["in", ["get", "id"], ["literal", []]], paint: { "line-color": "#d9a441", "line-width": 1.5, "line-dasharray": [2, 1.5] } },
            { id: "player", type: "line", source: "territories", filter: ["in", ["get", "id"], ["literal", []]], paint: { "line-color": MAP.accent, "line-width": 1.2, "line-opacity": 0.8 } },
            { id: "selected", type: "line", source: "territories", filter: ["in", ["get", "id"], ["literal", []]], paint: { "line-color": MAP.select, "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1.2, 6, 2.4] } },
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
      map.touchZoomRotate.disableRotation();
      mapRef.current = map;
      map.on("load", () => { if (!cancelled) setReady(true); });

      const ownerAt = (e: { point: { x: number; y: number } }) => {
        const f = map.queryRenderedFeatures([e.point.x, e.point.y] as never, { layers: ["land"] })[0];
        const tid = f?.properties?.id as string | undefined;
        return tid ? props.current.world.territories[tid]?.owner ?? null : null;
      };
      map.on("click", (e) => { if (props.current.interactive !== false) props.current.onSelect?.(ownerAt(e)); });
      map.on("mousemove", (e) => {
        if (props.current.interactive === false) return;
        const id = ownerAt(e);
        map.getCanvas().style.cursor = id ? "pointer" : "";
        setHover(id ? { id, x: e.point.x, y: e.point.y } : null);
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

  // Uppdatera färger, gränser och etiketter när världen eller läget ändras.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const w = p.world;
    const { colors, legend } = computeColors(w, p.mode, p.focus, p.perspective);
    p.onLegend?.(legend);
    const owners = Object.values(w.territories).map((t) => `${t.id}:${t.owner}`).join();
    const key = JSON.stringify(colors) + owners;
    if (key !== lastKey.current) {
      lastKey.current = key;
      const fill = ["match", ["get", "id"], ...Object.values(w.territories).flatMap((t) => [t.id, (t.owner && colors[t.owner]) || MAP.unowned]), MAP.unowned];
      map.setPaintProperty("land", "fill-color", fill as ExpressionSpecification);
      map.setFilter("borders", ["!=", ownerExpr(w, "a"), ownerExpr(w, "b")]);
      (map.getSource("labels") as GeoJSONSource).setData(labelData(w));
    }
    map.setFilter("player", ["in", ["get", "id"], ["literal", territoriesOf(w, [w.playerId])]]);
    map.setFilter("selected", ["in", ["get", "id"], ["literal", territoriesOf(w, [p.selected])]]);
    map.setFilter("highlight", ["in", ["get", "id"], ["literal", territoriesOf(w, p.highlight ?? [])]]);
  }, [ready, p.rev, p.world, p.mode, p.focus, p.perspective, p.selected, p.highlight]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setFilter("hover", ["in", ["get", "id"], ["literal", hover ? territoriesOf(p.world, [hover.id]) : []]]);
  }, [ready, hover, p.world]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !p.flyTo || !COUNTRY_LABELS[p.flyTo]) return;
    const l = COUNTRY_LABELS[p.flyTo];
    map.flyTo({ center: [l.x, l.y], zoom: Math.max(map.getZoom(), 2.4), duration: 900, essential: false });
  }, [ready, p.flyTo, p.flyKey]);

  const hoverInfo = hover && p.world.countries[hover.id];
  const rel = hoverInfo && hover!.id !== p.world.playerId ? getRelation(p.world, hover!.id, p.world.playerId) : null;

  return (
    <div className="absolute inset-0 bg-space" data-testid="map">
      <div ref={el} className="h-full w-full" />
      {!ready && <div className="absolute inset-0 grid place-items-center text-xs tracking-[0.2em] text-ink-3 uppercase">Loading map</div>}
      {hoverInfo && (
        <div className="pointer-events-none absolute z-10 rounded-sm border border-line bg-panel/95 px-2.5 py-1.5 text-xs shadow-overlay"
          style={{ left: Math.min(hover!.x + 14, (el.current?.clientWidth ?? 9999) - 200), top: hover!.y + 14 }}>
          <div className="font-medium text-ink">{hoverInfo.name}</div>
          {rel !== null && <div className="text-ink-3">Relation to us: <span className="tabular text-ink-2">{Math.round(rel)}</span> · {relationLevel(rel).label}</div>}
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
