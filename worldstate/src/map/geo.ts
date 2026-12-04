/** Laddar och avkodar geodata (TopoJSON → GeoJSON) en gång per session. */
import { feature } from "topojson-client";
import type { FeatureCollection, Geometry } from "geojson";

export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

export interface GeoData {
  territories: FeatureCollection<Geometry, { id: string }>;
  borders: FeatureCollection<Geometry, { a: string; b: string }>;
  coast: FeatureCollection;
}

let promise: Promise<GeoData> | null = null;

export function loadGeo(): Promise<GeoData> {
  promise ??= (async () => {
    const [world, coast] = await Promise.all([
      fetch(`${BASE_PATH}/data/world.topo.json`).then((r) => r.json()),
      fetch(`${BASE_PATH}/data/coast.topo.json`).then((r) => r.json()),
    ]);
    return {
      territories: feature(world, world.objects.t) as unknown as GeoData["territories"],
      borders: feature(world, world.objects.b) as unknown as GeoData["borders"],
      coast: { type: "FeatureCollection", features: [feature(coast, coast.objects.c) as never] },
    };
  })();
  return promise;
}
