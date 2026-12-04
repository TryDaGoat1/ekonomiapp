// Bygger provinskartan: Natural Earth 1:10m admin 1 (public domain), förenklad och
// sammanslagen till spelbara provinser. Utdata:
//   public/data/map.topo.json            provinsgeometri (p) och gränssegment per provinspar/kust (b)
//   src/data/generated/provinces.json    namn, territorium, mittpunkt, vikt, grannar, kust, huvudstad
//   src/data/generated/separatists.json  självständighetsrörelser (provinser lösta vid bygget)
// Körs: `pnpm data:build` (efter build-data.mjs). Kräver data-src/ne_10m_admin_1.geojson
// och data-src/ne_50m_populated_places_simple.geojson.
import fs from "node:fs";
import path from "node:path";
import { topology } from "topojson-server";
import { presimplify, simplify, quantile } from "topojson-simplify";
import { feature, mergeArcs, neighbors } from "topojson-client";

const root = path.resolve(import.meta.dirname, "..");
const read = (f) => JSON.parse(fs.readFileSync(path.join(root, f), "utf8"));
const a1 = read("data-src/ne_10m_admin_1.geojson");
const places = read("data-src/ne_50m_populated_places_simple.geojson");
const territories = read("src/data/generated/territories.json");
const territoryIds = new Set(territories.map((t) => t.id));

// Admin 1-områden utan eget admin 0-territorium i 1:50m-datan.
const REMAP = { ESB: "GBR", WSB: "GBR", GIB: "GBR", USG: "USA", UMI: "USA", KAB: "KAZ", CSI: "AUS", CLP: "FRA" };
// Krim och Sevastopol: internationellt erkänt ukrainska (ockuperade vid start, se scenario).
const NAME_REMAP = { Crimea: "UKR", Sevastopol: "UKR" };

// Ungefärlig yta i km² från geometrin (area_sqkm saknas för många enheter).
function geoArea(g) {
  const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  let s = 0;
  for (const poly of polys) poly.forEach((r, k) => {
    let a = 0;
    for (let i = 0; i < r.length - 1; i++) a += (r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]) * Math.cos((r[i][1] * Math.PI) / 180);
    s += (k === 0 ? 1 : -1) * Math.abs(a / 2);
  });
  return Math.abs(s) * 111.32 * 111.32;
}
const byTerritory = new Map();
for (const f of a1.features) {
  const p = f.properties;
  let tid = NAME_REMAP[p.name] && p.adm0_a3 === "RUS" ? NAME_REMAP[p.name] : REMAP[p.adm0_a3] ?? p.adm0_a3;
  if (!territoryIds.has(tid)) continue; // t.ex. Spratlyöarna
  p.area_sqkm = geoArea(f.geometry);
  if (!byTerritory.has(tid)) byTerritory.set(tid, []);
  byTerritory.get(tid).push(f);
}

// Gruppering: stora mängder små enheter slås ihop (region eller k-medel på mittpunkter).
function kmeans(pts, k) {
  const cs = [pts[0]];
  while (cs.length < k) {
    let best = null, bd = -1;
    for (const p of pts) {
      const d = Math.min(...cs.map((c) => (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2));
      if (d > bd) { bd = d; best = p; }
    }
    cs.push(best);
  }
  let assign = [];
  for (let it = 0; it < 25; it++) {
    assign = pts.map((p) => { let bi = 0, bd = Infinity; cs.forEach((c, i) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; });
    for (let i = 0; i < k; i++) {
      const m = pts.filter((_, j) => assign[j] === i);
      if (m.length) cs[i] = [m.reduce((s, p) => s + p[0], 0) / m.length, m.reduce((s, p) => s + p[1], 0) / m.length];
    }
  }
  return assign;
}

const feats = [];
const groupInfo = new Map(); // grupp → { tid, names: [], area }
for (const [tid, list] of byTerritory) {
  const area = list.reduce((s, f) => s + (f.properties.area_sqkm || 0), 0) || 1000;
  const target = Math.max(1, Math.min(120, Math.round(Math.sqrt(area) / 10)));
  let keyOf;
  if (list.length <= target) keyOf = (f, i) => String(i);
  else {
    const regions = new Set(list.map((f) => f.properties.region).filter(Boolean));
    if (regions.size >= Math.max(2, target / 3) && regions.size <= target * 1.5) keyOf = (f, i) => f.properties.region || "x" + i;
    else {
      const pts = list.map((f) => [f.properties.longitude * Math.cos((f.properties.latitude * Math.PI) / 180), f.properties.latitude]);
      const a = kmeans(pts, target);
      keyOf = (f, i) => "k" + a[i];
    }
  }
  list.forEach((f, i) => {
    const g = `${tid}|${keyOf(f, i)}`;
    if (!groupInfo.has(g)) groupInfo.set(g, { tid, members: [], region: null });
    const gi = groupInfo.get(g);
    gi.members.push({ name: f.properties.name, area: f.properties.area_sqkm || 0, region: f.properties.region, unit: f.properties.geonunit, admName: f.properties.name });
    if (keyOf(f, i) === f.properties.region) gi.region = f.properties.region;
    feats.push({ type: "Feature", properties: { g }, geometry: f.geometry });
  });
}

console.log("admin1-enheter", feats.length, "provinser", groupInfo.size);
const topo = topology({ p: { type: "FeatureCollection", features: feats } }, 2e5);
const geomsByGroup = new Map();
for (const g of topo.objects.p.geometries) {
  if (!g.type) continue;
  const k = g.properties.g;
  if (!geomsByGroup.has(k)) geomsByGroup.set(k, []);
  geomsByGroup.get(k).push(g);
}
const groups = [...geomsByGroup.keys()].sort();
const merged = groups.map((k) => ({ ...mergeArcs(topo, geomsByGroup.get(k)), properties: { g: k } }));
topo.objects = { p: { type: "GeometryCollection", geometries: merged } };
const pre = presimplify(topo);
const simple = simplify(pre, quantile(pre, Number(process.env.Q ?? 0.025)));
const geoms = simple.objects.p.geometries;

// Bågar → ägare (provinsindex) för gränser och kust.
const arcOwners = new Map();
geoms.forEach((g, i) => {
  for (const poly of g.arcs) for (const ring of poly) for (const a of ring) {
    const idx = a < 0 ? ~a : a;
    if (!arcOwners.has(idx)) arcOwners.set(idx, []);
    arcOwners.get(idx).push(i);
  }
});
const pairArcs = new Map();
const coastal = new Set();
for (const [arc, owners] of arcOwners) {
  const u = [...new Set(owners)];
  const key = u.length === 1 ? `${u[0]}|~` : `${Math.min(u[0], u[1])}|${Math.max(u[0], u[1])}`;
  if (u.length === 1) coastal.add(u[0]);
  if (u.length > 2) continue;
  if (!pairArcs.has(key)) pairArcs.set(key, []);
  pairArcs.get(key).push([arc]);
}

// Id:n per territorium: "SWE.0", "SWE.1" ...
const counters = {};
const ids = groups.map((g) => { const tid = groupInfo.get(g).tid; counters[tid] = (counters[tid] ?? -1) + 1; return `${tid}.${counters[tid]}`; });
const pfc = feature(simple, simple.objects.p);
pfc.features.forEach((f, i) => { f.properties = { id: ids[i] }; });
const bgeoms = [...pairArcs].map(([key, arcs], k) => {
  const [a, b] = key.split("|");
  return { type: "MultiLineString", arcs, properties: { a: ids[+a], b: b === "~" ? "~" : ids[+b] } };
});
const bfc = feature(simple, { type: "GeometryCollection", geometries: bgeoms });
const out = topology({ p: pfc, b: bfc }, 1e5);

// Mittpunkt: tyngdpunkt för största delpolygonen (plant, i grader).
function ringArea(r) { let s = 0; for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return s / 2; }
function ringCentroid(r) {
  let x = 0, y = 0, a = 0;
  for (let i = 0; i < r.length - 1; i++) { const c = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; a += c; x += (r[i][0] + r[i + 1][0]) * c; y += (r[i][1] + r[i + 1][1]) * c; }
  if (Math.abs(a) < 1e-9) return r[0];
  return [x / (3 * a), y / (3 * a)];
}
function inRing(pt, r) {
  let ins = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i][1] > pt[1]) !== (r[j][1] > pt[1]) && pt[0] < ((r[j][0] - r[i][0]) * (pt[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) ins = !ins;
  }
  return ins;
}
const polysOf = (g) => (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []);
const contains = (g, pt) => polysOf(g).some((poly) => inRing(pt, poly[0]) && !poly.slice(1).some((h) => inRing(pt, h)));

const nb = neighbors(geoms);
const provinces = pfc.features.map((f, i) => {
  const gi = groupInfo.get(groups[i]);
  const polys = polysOf(f.geometry);
  let best = polys[0]?.[0] ?? [[0, 0], [0, 0]], ba = -1;
  for (const p of polys) { const a = Math.abs(ringArea(p[0])); if (a > ba) { ba = a; best = p[0]; } }
  let [x, y] = ringCentroid(best);
  if (!contains(f.geometry, [x, y])) [x, y] = best[Math.floor(best.length / 3)];
  const biggest = [...gi.members].sort((a, b) => b.area - a.area)[0];
  const area = gi.members.reduce((s, m) => s + m.area, 0);
  const name = gi.region && gi.members.length > 1 ? gi.region : biggest.name;
  return { id: ids[i], name, t: gi.tid, x: +x.toFixed(2), y: +y.toFixed(2), area, pop: 0, n: nb[i], c: coastal.has(i) ? 1 : 0, members: gi.members };
});

// Städer → befolkningsvikt och huvudstad.
const cap = {};
for (const f of places.features) {
  const p = f.properties, pt = [p.longitude, p.latitude];
  const cand = provinces.filter((q) => Math.abs(q.x - pt[0]) < 25 && Math.abs(q.y - pt[1]) < 25);
  const hit = cand.find((q) => contains(pfc.features[provinces.indexOf(q)].geometry, pt))
    ?? cand.sort((a, b) => (a.x - pt[0]) ** 2 + (a.y - pt[1]) ** 2 - (b.x - pt[0]) ** 2 - (b.y - pt[1]) ** 2)[0];
  if (!hit) continue;
  hit.pop += (p.pop_max || 0) / 1e6;
  if (p.adm0cap === 1 && !cap[hit.t]) { cap[hit.t] = hit.id; hit.capital = p.name; }
}

const outProvinces = provinces.map((q) => {
  const weight = +(1 + Math.sqrt(q.area) / 40 + Math.min(12, q.pop * 1.5) + (q.capital ? 4 : 0)).toFixed(1);
  return [q.id, q.name, q.t, q.x, q.y, weight, q.n, q.c, q.capital ?? ""];
});

// Självständighetsrörelser: provinser väljs via admin 1-namn, region eller geonunit.
const SEPARATISTS = [
  { id: "CAT", name: "Catalonia", parent: "ESP", flag: "es-ct", match: (m) => m.region === "Cataluña" },
  { id: "SCO", name: "Scotland", parent: "GBR", flag: "gb-sct", match: (m) => m.unit === "Scotland" },
  { id: "KRD", name: "Kurdistan", parent: "IRQ", flag: null, match: (m) => m.region === "Kurdistan" },
  { id: "QUE", name: "Quebec", parent: "CAN", flag: null, match: (m) => m.name === "Québec" },
  { id: "FLA", name: "Flanders", parent: "BEL", flag: null, match: (m) => m.region === "Flemish" },
  { id: "GRL", name: "Greenland", parent: "DNK", flag: "gl", territory: "GRL" },
  { id: "NCL", name: "New Caledonia", parent: "FRA", flag: "nc", territory: "NCL" },
  { id: "PRI", name: "Puerto Rico", parent: "USA", flag: "pr", territory: "PRI" },
  { id: "SML", name: "Somaliland", parent: "SOM", flag: null, territory: "SOL" },
  { id: "SAH", name: "Sahrawi Republic", parent: "MAR", flag: "eh", territory: "SAH" },
  { id: "SRP", name: "Republika Srpska", parent: "BIH", flag: null, match: (m) => m.region === "Repuplika Srpska" },
  { id: "TRN", name: "Transnistria", parent: "MDA", flag: null, match: (m) => /Transnistria|Stîngă Nistrului/.test(m.name) },
  { id: "BIA", name: "Biafra", parent: "NGA", flag: null, match: (m) => ["Abia", "Ebonyi", "Anambra", "Enugu", "Imo"].includes(m.name) },
  { id: "BGV", name: "Bougainville", parent: "PNG", flag: null, match: (m) => m.name === "North Solomons" },
  { id: "FRO", name: "Faroe Islands", parent: "DNK", flag: "fo", territory: "FRO" },
];
const separatists = SEPARATISTS.map((s) => {
  const ps = provinces.filter((q) => (s.territory ? q.t === s.territory : (q.t === s.parent || territories.find((t) => t.id === q.t)?.owner === s.parent) && q.members.some(s.match)));
  return { id: s.id, name: s.name, parent: s.parent, flag: s.flag, provinces: ps.map((q) => q.id) };
}).filter((s) => s.provinces.length);
for (const s of SEPARATISTS) if (!separatists.find((x) => x.id === s.id)) console.warn("Ingen provins för", s.name);

fs.writeFileSync(path.join(root, "public/data/map.topo.json"), JSON.stringify(out));
fs.writeFileSync(path.join(root, "src/data/generated/provinces.json"), JSON.stringify(outProvinces));
fs.writeFileSync(path.join(root, "src/data/generated/separatists.json"), JSON.stringify(separatists));
for (const s of separatists) if (s.flag) fs.copyFileSync(path.join(root, "node_modules/flag-icons/flags/4x3", s.flag + ".svg"), path.join(root, "public/flags", s.flag + ".svg"));
console.log("provinser", provinces.length, "gränssegment", bgeoms.length, "huvudstäder", Object.keys(cap).length,
  "map.topo.json", (fs.statSync(path.join(root, "public/data/map.topo.json")).size / 1024).toFixed(0), "KB",
  "provinces.json", (fs.statSync(path.join(root, "src/data/generated/provinces.json")).size / 1024).toFixed(0), "KB");
console.log("separatister", separatists.map((s) => `${s.name}:${s.provinces.length}`).join(" "));
