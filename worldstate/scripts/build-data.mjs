// Bygger spelets geodata och basdata från källfiler i data-src/.
// Källor: Natural Earth 1:50m admin 0 (public domain), mledoze/countries (ODbL).
// Körs manuellt: `pnpm data:build`. Resultatet checkas in.
import fs from "node:fs";
import path from "node:path";
import { topology } from "topojson-server";
import { presimplify, simplify, quantile } from "topojson-simplify";
import { feature, mesh, neighbors } from "topojson-client";

const root = path.resolve(import.meta.dirname, "..");
const src = (f) => path.join(root, "data-src", f);
const ne = JSON.parse(fs.readFileSync(src("ne_50m_admin_0_countries.geojson"), "utf8"));
const mledoze = JSON.parse(fs.readFileSync(src("countries.json"), "utf8"));

// Spelbara stater: FN-medlemmar + Vatikanstaten, Palestina, Taiwan, Kosovo.
const EXTRA = new Set(["VAT", "PSE", "TWN", "UNK"]);
const states = mledoze.filter((c) => c.unMember || EXTRA.has(c.cca3));
const stateIds = new Set(states.map((c) => c.cca3));

const SOV = { US1: "USA", GB1: "GBR", FR1: "FRA", NL1: "NLD", DN1: "DNK", FI1: "FIN", AU1: "AUS", NZ1: "NZL", CH1: "CHN" };
// De facto-/omstridda områden: [ägare vid start, omstridd av]
const SPECIAL = { KOS: ["UNK", "SRB"], SAH: ["MAR", null], SOL: ["SOM", null], CYN: ["CYP", "TUR"], KAS: ["IND", "PAK"], ATA: [null, null] };

const territories = [];
const nePop = {}, neGdp = {}, neMeta = {};
for (const f of ne.features) {
  const p = f.properties;
  const tid = p.ADM0_A3;
  let owner = null, disputedBy = null;
  if (SPECIAL[tid]) [owner, disputedBy] = SPECIAL[tid];
  else if (stateIds.has(tid)) owner = tid;
  else if (stateIds.has(p.ISO_A3_EH)) owner = p.ISO_A3_EH;
  else owner = SOV[p.SOV_A3] ?? null;
  if (tid !== "ATA" && !owner) throw new Error("Ingen ägare för " + tid);
  const isCore = owner === tid || p.ISO_A3_EH === owner || tid === "KOS";
  if (isCore) {
    nePop[owner] = p.POP_EST; neGdp[owner] = p.GDP_MD;
    neMeta[owner] = { income: p.INCOME_GRP, economy: p.ECONOMY, mapColor: p.MAPCOLOR9, labelRank: p.LABELRANK, labelX: p.LABEL_X, labelY: p.LABEL_Y, minLabel: p.MIN_LABEL };
  }
  territories.push({ id: tid, name: p.NAME, owner, disputedBy, labelX: p.LABEL_X, labelY: p.LABEL_Y, minLabel: p.MIN_LABEL });
  f.properties = { id: tid };
}

const topo = topology({ t: ne }, 1e5);
const pre = presimplify(topo);
const simple = simplify(pre, quantile(pre, 0.12));
const tObj = simple.objects.t;
const geoms = tObj.geometries;

// Gränser per par av territorier, så att kartan kan dölja inre gränser när länder slås ihop.
const nb = neighbors(geoms);
const borders = [];
for (let i = 0; i < geoms.length; i++) {
  for (const j of nb[i]) {
    if (j <= i) continue;
    const a = geoms[i], b = geoms[j];
    const m = mesh(simple, tObj, (x, y) => (x === a && y === b) || (x === b && y === a));
    if (m.coordinates.length) borders.push({ type: "Feature", properties: { a: a.properties.id, b: b.properties.id }, geometry: m });
  }
}
const coast = mesh(simple, tObj, (x, y) => x === y);
const territoriesFc = feature(simple, tObj);
const out = topology({ t: territoriesFc, b: { type: "FeatureCollection", features: borders } }, 1e5);
const coastTopo = topology({ c: { type: "Feature", properties: {}, geometry: coast } }, 1e5);

fs.mkdirSync(path.join(root, "public/data"), { recursive: true });
fs.writeFileSync(path.join(root, "public/data/world.topo.json"), JSON.stringify(out));
fs.writeFileSync(path.join(root, "public/data/coast.topo.json"), JSON.stringify(coastTopo));

// Basdata per land.
const countries = states.map((c) => {
  const id = c.cca3;
  const cur = Object.entries(c.currencies ?? {})[0];
  return {
    id,
    iso2: c.cca2.toLowerCase(),
    name: c.name.common,
    officialName: c.name.official,
    capital: c.capital?.[0] ?? "",
    languages: Object.values(c.languages ?? {}),
    currency: cur ? { code: cur[0], name: cur[1].name } : null,
    region: c.region,
    subregion: c.subregion ?? "",
    borders: (c.borders ?? []).filter((b) => stateIds.has(b)),
    area: c.area,
    landlocked: c.landlocked,
    latlng: c.latlng,
    altNames: [...new Set([...(c.altSpellings ?? []), c.demonyms?.eng?.m].filter((s) => s && s.length > 3))],
    population: nePop[id] ?? null,
    gdpMusd: neGdp[id] ?? null,
    ...(neMeta[id] ?? {}),
  };
});
fs.mkdirSync(path.join(root, "src/data/generated"), { recursive: true });
fs.writeFileSync(path.join(root, "src/data/generated/countries.json"), JSON.stringify(countries));
fs.writeFileSync(path.join(root, "src/data/generated/territories.json"), JSON.stringify(territories));

// Teckendata för kartetiketter: public/data/glyphs.json byggs från openmaptiles/fonts
// (Open Sans Semibold, Apache 2.0) – se data-src/README för hämtning.

// Flaggor (lipis/flag-icons, MIT) – bara de som behövs.
fs.mkdirSync(path.join(root, "public/flags"), { recursive: true });
for (const c of countries) {
  const code = c.id === "UNK" ? "xk" : c.iso2;
  fs.copyFileSync(path.join(root, "node_modules/flag-icons/flags/4x3", code + ".svg"), path.join(root, "public/flags", c.iso2 + ".svg"));
}
console.log(`stater ${countries.length}, territorier ${territories.length}, gränser ${borders.length}`);
for (const f of ["world.topo.json", "coast.topo.json"]) console.log(f, (fs.statSync(path.join(root, "public/data", f)).size / 1024).toFixed(0), "KB");
