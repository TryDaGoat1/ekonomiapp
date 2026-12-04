/** Laddar och avkodar geodata (TopoJSON → GeoJSON) en gång per session. */
import { feature } from "topojson-client";
import type { FeatureCollection, Geometry } from "geojson";

/** Relativa sökvägar: spelet fungerar oavsett var den statiska exporten serveras. */
export const asset = (path: string) => path;

export interface GeoData {
  territories: FeatureCollection<Geometry, { id: string }>;
  borders: FeatureCollection<Geometry, { a: string; b: string }>;
  coast: FeatureCollection;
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
    const [world, coast] = await Promise.all([
      fetch(asset("data/world.topo.json")).then((r) => r.json()),
      fetch(asset("data/coast.topo.json")).then((r) => r.json()),
    ]);
    return {
      territories: feature(world, world.objects.t) as unknown as GeoData["territories"],
      borders: feature(world, world.objects.b) as unknown as GeoData["borders"],
      coast: { type: "FeatureCollection", features: [feature(coast, coast.objects.c) as never] },
    };
  })();
  return promise;
}
