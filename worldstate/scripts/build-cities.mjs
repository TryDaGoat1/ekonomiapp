// Bygger src/data/generated/cities.json: större städer (Natural Earth 50m) kopplade till provinser.
// Rad: [namn, provins-id, lon, lat, befolkning i tusental]. Kräver public/data/map.topo.json och data-src/.
import fs from "node:fs";
import path from "node:path";
import { feature } from "topojson-client";

const root = path.resolve(import.meta.dirname, "..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const topo = read("public/data/map.topo.json");
const provs = feature(topo, topo.objects.p).features;
const rows = read("src/data/generated/provinces.json");
const places = read("data-src/ne_50m_populated_places_simple.geojson").features;

const ring = (pt, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
const contains = (g, pt) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).some((poly) => ring(pt, poly[0]) && !poly.slice(1).some((h) => ring(pt, h)));

const out = [];
for (const f of places) {
  const p = f.properties, pt = [p.longitude, p.latitude];
  if ((p.pop_max ?? 0) < 150000 && p.adm0cap !== 1) continue;
  const near = provs.map((q, i) => ({ q, r: rows[i], d: (rows[i][3] - pt[0]) ** 2 + (rows[i][4] - pt[1]) ** 2 })).filter((x) => x.d < 400).sort((a, b) => a.d - b.d);
  const hit = near.find((x) => contains(x.q.geometry, pt)) ?? near[0];
  if (!hit) continue;
  out.push([p.name, hit.r[0], +pt[0].toFixed(2), +pt[1].toFixed(2), Math.round((p.pop_max ?? 0) / 1000)]);
}
out.sort((a, b) => b[4] - a[4]);
fs.writeFileSync(path.join(root, "src/data/generated/cities.json"), JSON.stringify(out));
console.log(`cities: ${out.length}`);
