/** Laddar och avkodar geodata (TopoJSON → GeoJSON) en gång per session. */
import { feature } from "topojson-client";
import type { FeatureCollection, Geometry } from "geojson";

/** Relativa sökvägar: spelet fungerar oavsett var den statiska exporten serveras. */
export const asset = (path: string) => path;

export interface GeoData {
  /** Provinser (id = provins-id). */
  provinces: FeatureCollection<Geometry, { id: string }>;
  /** Gränssegment mellan två provinser, eller kust (b = "~"). */
  borders: FeatureCollection<Geometry, { a: string; b: string }>;
}

let promise: Promise<GeoData> | null = null;
let glyphPromise: Promise<Record<string, Uint8Array>> | null = null;

/**
 * Teckendata för kartetiketter (Open Sans Semibold, SDF-glyfer) lagras som base64 i JSON
 * så att alla statiska värdar kan servera dem. Läses via ett eget MapLibre-protokoll.
 */
export function loadGlyphs(): Promise<Record<string, Uint8Array>> {
  glyphPromise ??= fetch(asset("data/glyphs.json")).then((r) => r.json()).then((j: Record<string, string>) =>
    Object.fromEntries(Object.entries(j).map(([k, b64]) => [k, Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))])));
  return glyphPromise;
}

export function loadGeo(): Promise<GeoData> {
  promise ??= (async () => {
    const topo = await fetch(asset("data/map.topo.json")).then((r) => r.json());
    return {
      provinces: feature(topo, topo.objects.p) as unknown as GeoData["provinces"],
      borders: feature(topo, topo.objects.b) as unknown as GeoData["borders"],
    };
  })();
  return promise;
}
