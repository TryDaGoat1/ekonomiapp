// Close-up towns at their real size. Each settlement gets a deterministic plan: an irregular,
// winding wall with gates and towers, streets from the gates to the market, house plots along
// the streets, a church or cathedral, a citadel for capitals and castles, a moat for walled
// cities, and for ports a harbour basin with quays, piers and moored ships.
// The geometry is built once per settlement in km around the settlement centre and cached;
// drawing is a handful of Path2D fills with a level of detail chosen by on-screen size.

import { hash2 } from "../core/rng";
import type { Settlement } from "../sim/types";
import type { World } from "../world/world";

/** Rough urban population around 1450 (estimates; the countryside is not counted). */
const URBAN_1450: Record<string, number> = {
  Paris: 120000, Venice: 100000, Milan: 90000, Naples: 70000, Ghent: 60000, Genoa: 60000, Constantinople: 45000,
  Granada: 50000, Lisbon: 50000, London: 45000, Florence: 40000, Bruges: 40000, Cologne: 40000, Seville: 40000,
  Rouen: 40000, Valencia: 40000, Moscow: 40000, Edirne: 35000, Bologna: 35000, Rome: 35000, Bursa: 35000,
  Barcelona: 30000, Prague: 30000, Lyon: 30000, Palermo: 30000, Toulouse: 25000, Nuremberg: 25000, Lübeck: 25000,
  Vienna: 25000, Verona: 25000, Padua: 25000, Novgorod: 25000, Fez: 60000, Tunis: 40000, Aleppo: 50000,
  Augsburg: 20000, Bordeaux: 20000, Danzig: 20000, Córdoba: 25000, Toledo: 25000, Zaragoza: 20000, Valladolid: 20000,
  Breslau: 20000, Strasbourg: 20000, Thessaloniki: 25000, Hamburg: 16000, Kraków: 15000, Buda: 15000, Magdeburg: 15000,
  Brussels: 30000, Dijon: 12000, Nancy: 8000, Rennes: 12000, Frankfurt: 9000, Munich: 13000, Dresden: 5000,
  Stettin: 8000, Bremen: 15000, Brunswick: 15000, Kassel: 5000, Heidelberg: 5000, Bern: 5000, Zürich: 5000,
  Turin: 10000, York: 10000, Edinburgh: 10000, Copenhagen: 5000, Bergen: 7000, Stockholm: 6000, Königsberg: 10000,
  Riga: 8000, Poznań: 7000, Lwów: 8000, Vilnius: 10000, Smolensk: 15000, Kiev: 10000, Pskov: 15000, Tver: 15000,
  Trebizond: 20000, Ankara: 10000, Konya: 15000, "Diyarbakır": 15000, Nicosia: 15000, Tlemcen: 30000,
  Antwerp: 20000, Amsterdam: 8000, Bristol: 10000, Norwich: 9000, Dublin: 5000, "Orléans": 15000, Tours: 15000,
  Nantes: 12000, Reims: 12000, Montpellier: 15000, "Málaga": 15000, Pisa: 10000, Siena: 15000, Ferrara: 25000,
  Leipzig: 8000, Ragusa: 6000, Candia: 10000, Kaffa: 30000, Mainz: 6000, Utrecht: 10000, Arras: 10000, Metz: 15000,
};

export function urbanPop(s: Settlement): number {
  const h = hash2(s.id, 7, 991);
  return URBAN_1450[s.name] ?? (s.kind === "city" ? 10000 + h * 8000 : s.kind === "town" ? 2500 + h * 3500 : s.kind === "castle" ? 600 + h * 600 : 300 + h * 300);
}

/** Walled-area radius in km: about 25,000 people per km² in big cities, sparser in small towns. */
export function baseRadius(s: Settlement): number {
  const u = urbanPop(s);
  const density = u > 40000 ? 25000 : u > 10000 ? 19000 : 13000;
  return Math.sqrt(u / density / Math.PI);
}

type Pt = [number, number];

export interface TownGeo {
  R: number; // nominal radius km
  ext: number; // furthest wall point km
  wall: Pt[];
  ground: Path2D;
  suburbs: Path2D;
  streets: Path2D;
  roads: Path2D;
  houses: Path2D[] | null; // by roof colour, built on first close-up
  makeHouses: (budgetMs: number) => Path2D[] | null;
  plaza: Path2D;
  church: Path2D;
  churchRoof: Path2D;
  keep: Path2D | null;
  moat: Path2D | null;
  gates: number[];
  river: Path2D | null;
  riverW: number;
  harbour: { water: Path2D; quay: Path2D; piers: Path2D; ships: Path2D; sails: Path2D } | null;
  quays: Path2D | null;
  boats: Path2D | null;
}

const cache = new Map<number, TownGeo>();
export const clearTownCache = (): void => cache.clear();

export function townGeo(world: World, s: Settlement, capital: boolean): TownGeo {
  const key = s.id * 8 + (capital ? 4 : 0) + s.fort;
  let g = cache.get(key);
  if (!g) { g = build(world, s, capital); cache.set(key, g); }
  return g;
}

const H = (s: Settlement, a: number, b: number) => hash2(s.id * 31 + a, b, 4242);

function build(world: World, s: Settlement, capital: boolean): TownGeo {
  const R = baseRadius(s);
  const cx = s.x, cy = s.y;
  const water = (x: number, y: number) => world.isWater(cx + x, cy + y);
  // ---- wall outline: low-frequency wobble, stretched along an axis, pulled back from water
  const aspect = 1 + H(s, 1, 1) * 0.55, axis = H(s, 2, 1) * Math.PI;
  const p1 = H(s, 3, 1) * 6.28, p2 = H(s, 4, 1) * 6.28, p3 = H(s, 5, 1) * 6.28;
  const N = Math.max(18, Math.min(80, Math.round(R * 70)));
  const wall: Pt[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    let r = R * (1 + 0.13 * Math.sin(2 * a + p1) + 0.08 * Math.sin(3 * a + p2) + 0.05 * Math.sin(5 * a + p3) + (H(s, i, 9) - 0.5) * 0.06);
    let x = Math.cos(a) * r * Math.sqrt(aspect), y = Math.sin(a) * r / Math.sqrt(aspect);
    [x, y] = [x * Math.cos(axis) - y * Math.sin(axis), x * Math.sin(axis) + y * Math.cos(axis)];
    // shore: shrink toward the centre until on land
    let k = 1;
    while (k > 0.3 && water(x * k, y * k)) k -= 0.07;
    r = k; wall.push([x * r, y * r]);
  }
  const ext = Math.max(...wall.map(([x, y]) => Math.hypot(x, y)));
  const poly = (pts: Pt[], p = new Path2D()) => { pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); return p; };
  const inside = (x: number, y: number) => { let c = false; for (let i = 0, j = N - 1; i < N; j = i++) { const [xi, yi] = wall[i], [xj, yj] = wall[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };

  // ---- river through town
  let riverPts: Pt[][] = [];
  for (const line of world.riverLines) {
    let run: Pt[] = [];
    for (let i = 0; i < line.length; i++) {
      const lx = line[i][0] - cx, ly = line[i][1] - cy;
      const prev = i ? [line[i - 1][0] - cx, line[i - 1][1] - cy] as Pt : null;
      const next = i < line.length - 1 ? [line[i + 1][0] - cx, line[i + 1][1] - cy] as Pt : null;
      // keep a point when it or a segment touching it passes near the town
      const near = Math.hypot(lx, ly) < ext * 2.5 || (prev && segNear([prev, [lx, ly]], 0, 0) < ext * 2.5) || (next && segNear([[lx, ly], next], 0, 0) < ext * 2.5);
      if (near) run.push([lx, ly]);
      else if (run.length) { if (run.length > 1) riverPts.push(run); run = []; }
    }
    if (run.length > 1) riverPts.push(run);
  }
  // only rivers that actually cross the walled area
  riverPts = riverPts.filter((r) => segNear(r, 0, 0) < ext * 1.2);
  const riverW = Math.max(0.05, Math.min(0.2, R * 0.12));
  let river: Path2D | null = null;
  if (riverPts.length) { river = new Path2D(); for (const r of riverPts) r.forEach(([x, y], i) => (i ? river!.lineTo(x, y) : river!.moveTo(x, y))); }

  // ---- gates and main streets
  const nStreets = s.kind === "castle" ? 2 : Math.min(7, 3 + Math.round(R * 3) + (H(s, 6, 1) > 0.5 ? 1 : 0));
  const gates: number[] = [];
  for (let i = 0; i < nStreets; i++) {
    const g = Math.floor(((i + H(s, i, 21) * 0.6) / nStreets) * N) % N;
    if (!gates.includes(g) && !water(wall[g][0] * 1.15, wall[g][1] * 1.15)) gates.push(g);
  }
  if (!gates.length) gates.push(0);
  const market: Pt = [(H(s, 7, 1) - 0.5) * R * 0.2, (H(s, 8, 1) - 0.5) * R * 0.2];
  const streetLines: Pt[][] = [];
  for (const g of gates) {
    const [gx, gy] = wall[g];
    const pts: Pt[] = [];
    const steps = 8;
    const bend = (H(s, g, 31) - 0.5) * 0.5;
    for (let t = 0; t <= steps; t++) {
      const u = t / steps;
      const nx = -(gy - market[1]), ny = gx - market[0];
      const w = Math.sin(u * Math.PI) * bend + Math.sin(u * Math.PI * 3 + g) * 0.04;
      pts.push([market[0] + (gx - market[0]) * u + nx * w, market[1] + (gy - market[1]) * u + ny * w]);
    }
    streetLines.push(pts);
  }
  // inner ring street (the line of an older wall) and cross lanes
  const ring: Pt[] = wall.map(([x, y], i) => [market[0] + (x - market[0]) * (0.52 + 0.06 * Math.sin(i)), market[1] + (y - market[1]) * (0.52 + 0.06 * Math.sin(i))]);
  ring.push(ring[0]);
  if (R > 0.18) streetLines.push(ring);
  const lanes = Math.round(R * 14);
  for (let i = 0; i < lanes; i++) {
    const a = H(s, i, 41) * Math.PI * 2, r0 = R * (0.25 + H(s, i, 42) * 0.35), r1 = r0 + R * (0.25 + H(s, i, 43) * 0.3);
    const da = (H(s, i, 44) - 0.5) * 0.6;
    streetLines.push([[market[0] + Math.cos(a) * r0, market[1] + Math.sin(a) * r0], [market[0] + Math.cos(a + da / 2) * (r0 + r1) / 2, market[1] + Math.sin(a + da / 2) * (r0 + r1) / 2], [market[0] + Math.cos(a + da) * r1, market[1] + Math.sin(a + da) * r1]]);
  }
  // roads leaving the gates, lined by suburbs for larger towns
  const roadLines: Pt[][] = gates.map((g) => {
    const [gx, gy] = wall[g], d = Math.hypot(gx, gy) || 1;
    const out: Pt[] = [[gx, gy]];
    for (let t = 1; t <= 6; t++) { const k = 1 + t * 0.25; out.push([gx * k + (H(s, g, 50 + t) - 0.5) * 0.05, gy * k + (H(s, g, 60 + t) - 0.5) * 0.05]); }
    void d;
    return out;
  });
  const streets = new Path2D(), roads = new Path2D();
  for (const l of streetLines) l.forEach(([x, y], i) => (i ? streets.lineTo(x, y) : streets.moveTo(x, y)));
  for (const l of roadLines) l.forEach(([x, y], i) => (i ? roads.lineTo(x, y) : roads.moveTo(x, y)));

  // ---- house plots on a jittered grid: dense along streets, gardens behind
  const area = polyArea(wall);
  // plot size from the population: about six people per house, so 12-17 m plots
  let gsz = Math.sqrt((3.6 * area) / urbanPop(s));
  gsz = Math.max(gsz, Math.sqrt((area * 3.2) / 60000)); // at most ~60k grid cells
  const plazaR = 0.03 + R * 0.06;
  const allLines = streetLines;
  const segs: [number, number, number, number][] = [];
  for (const l of allLines) for (let i = 1; i < l.length; i++) segs.push([l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]]);
  const roadSegs: [number, number, number, number][] = [];
  for (const l of roadLines) for (let i = 1; i < l.length; i++) roadSegs.push([l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]]);
  const nearest = (x: number, y: number, list: [number, number, number, number][]): [number, number] => {
    let best = 1e9, ang = 0;
    for (const [ax, ay, bx, by] of list) {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
      const d = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (d < best) { best = d; ang = Math.atan2(dy, dx); }
    }
    return [best, ang];
  };
  const addHouse = (p: Path2D, x: number, y: number, ang: number, w: number, h: number) => {
    const c = Math.cos(ang), sn = Math.sin(ang);
    const pts: Pt[] = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    pts.forEach(([a, b], i) => { const px = x + a * c - b * sn, py = y + a * sn + b * c; if (i) p.lineTo(px, py); else p.moveTo(px, py); });
    p.closePath();
  };
  const sw = gsz * 0.9; // street half-gap
  const lim = ext * 1.8;
  // spatial buckets so each plot only looks at nearby streets
  type Seg = [number, number, number, number];
  const bucket = (list: Seg[], B: number) => {
    const m = new Map<number, Seg[]>();
    for (const sg of list) {
      const x0 = Math.floor(Math.min(sg[0], sg[2]) / B) - 1, x1 = Math.floor(Math.max(sg[0], sg[2]) / B) + 1;
      const y0 = Math.floor(Math.min(sg[1], sg[3]) / B) - 1, y1 = Math.floor(Math.max(sg[1], sg[3]) / B) + 1;
      for (let bx = x0; bx <= x1; bx++) for (let by = y0; by <= y1; by++) { const k = bx * 100003 + by; let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(sg); }
    }
    return (x: number, y: number) => m.get(Math.floor(x / B) * 100003 + Math.floor(y / B));
  };
  const streetB = bucket(segs, 0.08), roadB = bucket(roadSegs, 0.08);
  const riverSegs: Seg[] = [];
  for (const r of riverPts) for (let k = 1; k < r.length; k++) riverSegs.push([r[k - 1][0], r[k - 1][1], r[k][0], r[k][1]]);
  const riverB = bucket(riverSegs, 0.25);
  const near = (x: number, y: number, get: (x: number, y: number) => Seg[] | undefined): [number, number] => {
    const l = get(x, y);
    return l ? nearest(x, y, l) : [1, axis];
  };
  // incremental layout, row by row, so a large city never stalls a frame
  let row = -lim;
  const houses = [new Path2D(), new Path2D(), new Path2D()];
  const makeHouses = (budgetMs: number): Path2D[] | null => {
    const t0 = performance.now();
    while (row < lim) {
      const gy = row;
      row += gsz;
      // which x ranges of this row are inside the wall (scanline)
      const xs: number[] = [];
      for (let a = 0, b = N - 1; a < N; b = a++) {
        const [xa, ya] = wall[a], [xb, yb] = wall[b];
        if ((ya > gy) !== (yb > gy)) xs.push(xa + ((gy - ya) * (xb - xa)) / (yb - ya));
      }
      xs.sort((p, q) => p - q);
      const inRow = (x: number) => { let c = false; for (const v of xs) { if (v < x) c = !c; else break; } return c; };
      for (let gx = -lim; gx < lim; gx += gsz) {
        const i = Math.round(gx / gsz) * 7919 + Math.round(gy / gsz);
        const x = gx + (hash2(s.id, i, 3) - 0.5) * gsz * 0.5, y = gy + (hash2(s.id, i, 4) - 0.5) * gsz * 0.5;
        let ang: number, d: number;
        if (inRow(x)) {
          if (Math.hypot(x - market[0], y - market[1]) < plazaR) continue;
          [d, ang] = near(x, y, streetB);
          if (d < sw * 0.55) continue; // the street itself
          const keep = d < sw * 2.2 ? 1 : d < sw * 4 ? 0.8 : 0.5;
          if (hash2(s.id, i, 5) > keep) continue;
        } else {
          if (s.kind === "castle" || R < 0.15) continue;
          [d, ang] = near(x, y, roadB);
          if (d < sw * 0.55 || d > sw * 2.6) continue;
          if (hash2(s.id, i, 5) > 0.7) continue;
        }
        if (water(x, y)) continue;
        if (riverSegs.length && near(x, y, riverB)[0] < riverW * 0.6 + gsz * 0.3) continue;
        const w = gsz * (0.85 + hash2(s.id, i, 6) * 0.2), h = gsz * (0.7 + hash2(s.id, i, 7) * 0.25);
        const r8 = hash2(s.id, i, 8);
        const col = Math.hypot(x, y) < R * 0.45 ? (r8 < 0.7 ? 0 : 1) : r8 < 0.35 ? 0 : r8 < 0.7 ? 1 : 2;
        addHouse(houses[col], x, y, ang, w, h);
      }
      if (performance.now() - t0 > budgetMs) return null;
    }
    return houses;
  };
  // ---- ground, suburbs, plaza
  const ground = poly(wall);
  const suburbs = new Path2D();
  if (s.kind !== "castle" && R >= 0.15) for (const l of roadLines) { suburbs.moveTo(l[0][0], l[0][1]); for (const p of l) suburbs.lineTo(p[0], p[1]); }
  const plaza = new Path2D();
  plaza.ellipse(market[0], market[1], plazaR, plazaR * 0.75, axis, 0, Math.PI * 2);

  // ---- church: nave with apse, oriented east
  const cl = s.kind === "city" ? Math.min(0.14, 0.05 + R * 0.08) : 0.035;
  const ch: Pt = [market[0] + plazaR * 1.6, market[1] - plazaR * 0.6];
  const church = new Path2D(), churchRoof = new Path2D();
  church.rect(ch[0] - cl / 2, ch[1] - cl * 0.18, cl, cl * 0.36);
  church.rect(ch[0] - cl * 0.12, ch[1] - cl * 0.34, cl * 0.16, cl * 0.68); // transept
  church.moveTo(ch[0] + cl / 2, ch[1]); church.arc(ch[0] + cl / 2, ch[1], cl * 0.18, -Math.PI / 2, Math.PI / 2);
  churchRoof.moveTo(ch[0] - cl / 2, ch[1]); churchRoof.lineTo(ch[0] + cl / 2, ch[1]); churchRoof.moveTo(ch[0] - cl * 0.04, ch[1] - cl * 0.34); churchRoof.lineTo(ch[0] - cl * 0.04, ch[1] + cl * 0.34);
  churchRoof.rect(ch[0] - cl / 2 - cl * 0.1, ch[1] - cl * 0.1, cl * 0.12, cl * 0.2); // west tower

  // ---- citadel: on the wall for castles and capitals
  let keep: Path2D | null = null;
  if (s.kind === "castle" || capital) {
    keep = new Path2D();
    const wi = gates.length ? (gates[0] + Math.floor(N / 2)) % N : 0;
    const [kx0, ky0] = wall[wi];
    const kx = kx0 * (s.kind === "castle" ? 0.15 : 0.8), ky = ky0 * (s.kind === "castle" ? 0.15 : 0.8);
    const ks = s.kind === "castle" ? Math.max(0.04, R * 0.35) : Math.min(0.12, 0.04 + R * 0.06);
    keep.rect(kx - ks / 2, ky - ks / 2, ks, ks);
    for (const [ox, oy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { keep.moveTo(kx + (ox * ks) / 2 + ks * 0.12, ky + (oy * ks) / 2); keep.arc(kx + (ox * ks) / 2, ky + (oy * ks) / 2, ks * 0.12, 0, Math.PI * 2); }
    keep.rect(kx - ks * 0.18, ky - ks * 0.18, ks * 0.36, ks * 0.36); // donjon
  }

  // ---- moat: the wall pushed outward
  let moat: Path2D | null = null;
  if (s.fort >= 2 && s.kind !== "castle") {
    const off = Math.max(0.018, R * 0.035);
    moat = poly(wall.map(([x, y]) => { const d = Math.hypot(x, y) || 1; return [x * (1 + off / d), y * (1 + off / d)] as Pt; }));
  }

  // ---- harbour toward the nearest water
  let harbour: TownGeo["harbour"] = null;
  if (s.port) {
    let best: [number, number] | null = null;
    for (let dist = ext * 0.6; dist < ext + 9 && !best; dist += 0.25) for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2; if (water(Math.cos(a) * dist, Math.sin(a) * dist)) { best = [a, dist]; break; } }
    if (best) {
      const [ha, hd] = best;
      // wall points facing the water
      const arc = wall.map((p, i) => [i, angDiff(Math.atan2(p[1], p[0]), ha)] as const).filter(([, d]) => Math.abs(d) < 0.55).sort((a, b) => a[1] - b[1]).map(([i]) => wall[i]);
      const depth = Math.max(0.08, R * 0.4);
      const inner = arc.map(([x, y]) => { const d = Math.hypot(x, y) || 1; return [x * (1 + 0.012 / d), y * (1 + 0.012 / d)] as Pt; });
      const outer = arc.map(([x, y]) => { const d = Math.hypot(x, y) || 1; return [x * (1 + depth / d), y * (1 + depth / d)] as Pt; });
      const wpath = poly([...inner, ...outer.reverse()]);
      const reach = ext + depth;
      if (hd > reach * 0.9) { // a dug channel to open water
        const cw = Math.max(0.03, R * 0.05);
        const nx = -Math.sin(ha) * cw, ny = Math.cos(ha) * cw;
        const a0: Pt = [Math.cos(ha) * reach * 0.95, Math.sin(ha) * reach * 0.95], a1: Pt = [Math.cos(ha) * (hd + 0.6), Math.sin(ha) * (hd + 0.6)];
        poly([[a0[0] + nx, a0[1] + ny], [a1[0] + nx, a1[1] + ny], [a1[0] - nx, a1[1] - ny], [a0[0] - nx, a0[1] - ny]], wpath);
      }
      const quay = new Path2D();
      inner.forEach(([x, y], i) => (i ? quay.lineTo(x, y) : quay.moveTo(x, y)));
      const piers = new Path2D(), ships = new Path2D(), sails = new Path2D();
      const np = Math.max(2, Math.min(7, Math.round(R * 6)));
      for (let i = 0; i < np && inner.length > 1; i++) {
        const t = (i + 0.5) / np, idx = Math.min(inner.length - 2, Math.floor(t * (inner.length - 1)));
        const [x, y] = inner[idx], d = Math.hypot(x, y) || 1, ux = x / d, uy = y / d;
        const L = depth * (0.45 + H(s, i, 71) * 0.25), pw = 0.008;
        poly([[x - uy * pw, y + ux * pw], [x - uy * pw + ux * L, y + ux * pw + uy * L], [x + uy * pw + ux * L, y - ux * pw + uy * L], [x + uy * pw, y - ux * pw]], piers);
        // ships moored alongside: a cog is about 25 m
        for (let j = 0; j < 2; j++) {
          if (H(s, i * 3 + j, 72) < 0.25) continue;
          const sl = 0.022 + H(s, i * 3 + j, 73) * 0.012, sb = sl * 0.32;
          const side = j ? 1 : -1, along = L * (0.35 + j * 0.35);
          const bx = x + ux * along - uy * side * (pw + sb * 0.7), by = y + uy * along + ux * side * (pw + sb * 0.7);
          const c = ux, sn = uy;
          const hull: Pt[] = [[-sl / 2, -sb / 2], [sl * 0.3, -sb / 2], [sl / 2, 0], [sl * 0.3, sb / 2], [-sl / 2, sb / 2]];
          poly(hull.map(([a, b]) => [bx + a * c - b * sn, by + a * sn + b * c] as Pt), ships);
          sails.moveTo(bx + 0.002 * c - sb * 0.7 * sn, by + 0.002 * sn + sb * 0.7 * c); sails.lineTo(bx + 0.002 * c + sb * 0.7 * sn, by + 0.002 * sn - sb * 0.7 * c);
        }
      }
      harbour = { water: wpath, quay, piers, ships, sails };
    }
  }
  // river towns: stone quays along the banks inside the walls, with boats moored at them
  let quays: Path2D | null = null, boats: Path2D | null = null;
  if (!harbour && riverPts.length && s.kind !== "castle") {
    quays = new Path2D(); boats = new Path2D();
    let k = 0;
    for (const r of riverPts) {
      for (let i = 1; i < r.length; i++) {
        const [ax, ay] = r[i - 1], [bx, by] = r[i];
        const L = Math.hypot(bx - ax, by - ay), steps = Math.ceil(L / 0.02);
        const ux = (bx - ax) / (L || 1), uy = (by - ay) / (L || 1);
        let open = false;
        for (let t = 0; t <= steps; t++) {
          const x = ax + (bx - ax) * (t / steps), y = ay + (by - ay) * (t / steps);
          const inn = inside(x, y);
          if (inn && !open) { quays.moveTo(x, y); open = true; } else if (inn) quays.lineTo(x, y); else open = false;
          if (inn && t % 3 === 0 && H(s, k++, 81) < 0.35) {
            const side = H(s, k, 82) < 0.5 ? 1 : -1, sl = 0.02, sb = 0.006;
            const bx2 = x - uy * side * riverW * 0.32, by2 = y + ux * side * riverW * 0.32;
            poly(([[-sl / 2, -sb / 2], [sl * 0.3, -sb / 2], [sl / 2, 0], [sl * 0.3, sb / 2], [-sl / 2, sb / 2]] as Pt[]).map(([a2, b2]) => [bx2 + a2 * ux - b2 * uy, by2 + a2 * uy + b2 * ux] as Pt), boats);
          }
        }
      }
    }
  }
  return { R, ext, wall, ground, quays, boats, suburbs, streets, roads, houses: null, makeHouses, plaza, church, churchRoof, keep, moat, gates, river, riverW, harbour };
}

function angDiff(a: number, b: number): number { return ((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI; }
function polyArea(p: Pt[]): number { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(a / 2); }
function segNear(line: Pt[], x: number, y: number): number {
  let best = 1e9;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}

const ROOF = ["#a4513a", "#9c6a48", "#b9806a"];

/** House plots are expensive to lay out, so only a few milliseconds are spent on them per frame. */
const frame = { t0: 0, budget: 6, pending: false };
export function townFrameStart(): void { frame.t0 = performance.now(); frame.pending = false; }
/** True when some visible town still waits for its houses (draw another frame). */
export const townPending = (): boolean => frame.pending;

/**
 * Draws a town. ctx must be in screen pixels; (sx, sy) is the centre on screen and sc px per km.
 * `intact` is the share of wall standing (breaches show as gaps).
 */
export function drawTownGeo(ctx: CanvasRenderingContext2D, g: TownGeo, s: Settlement, sx: number, sy: number, sc: number, intact: number): void {
  const px = g.R * sc; // on-screen radius
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(sc, sc);
  const lw = (p: number) => p / sc; // pixels to km
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  // suburbs and approach roads
  if (px > 30) {
    ctx.strokeStyle = "rgba(196,170,120,0.9)"; ctx.lineWidth = Math.max(lw(1.5), 0.012); ctx.stroke(g.roads);
    ctx.strokeStyle = "rgba(150,110,72,0.28)"; ctx.lineWidth = Math.max(lw(4), g.R * 0.12); ctx.stroke(g.suburbs);
  }
  if (g.moat && px > 20) { ctx.strokeStyle = "#7f9eab"; ctx.lineWidth = Math.max(lw(1.5), 0.014); ctx.stroke(g.moat); }
  if (g.harbour) { ctx.fillStyle = "#8fb0bd"; ctx.fill(g.harbour.water); }
  // built-up ground inside the walls
  ctx.fillStyle = px > 90 ? "rgba(196,176,140,0.95)" : "rgba(150,108,74,0.75)";
  ctx.fill(g.ground);
  if (g.river) {
    if (g.quays && px > 60) { ctx.strokeStyle = "#8a8172"; ctx.lineWidth = g.riverW + Math.max(lw(2), 0.012); ctx.stroke(g.quays); }
    ctx.strokeStyle = "#8fb0bd"; ctx.lineWidth = g.riverW; ctx.stroke(g.river);
    if (g.boats && px > 160) { ctx.fillStyle = "#6b4a2a"; ctx.strokeStyle = "#2b1d10"; ctx.lineWidth = lw(0.8); ctx.fill(g.boats); ctx.stroke(g.boats); }
  }
  if (px > 50) {
    ctx.strokeStyle = "rgba(226,208,170,1)"; ctx.lineWidth = Math.max(lw(1), 0.008); ctx.stroke(g.streets);
  }
  if (px > 70 && !g.houses) { const left = frame.budget - (performance.now() - frame.t0); if (left > 0) g.houses = g.makeHouses(left); }
  if (px > 70 && !g.houses) frame.pending = true;
  if (px > 70) {
    if (g.houses) for (let i = 0; i < 3; i++) { ctx.fillStyle = ROOF[i]; ctx.fill(g.houses[i]); }
    if (px > 900 && g.houses) { ctx.strokeStyle = "rgba(60,35,20,0.55)"; ctx.lineWidth = lw(0.7); for (const h of g.houses) ctx.stroke(h); }
    ctx.fillStyle = "#d9c9a6"; ctx.fill(g.plaza);
    ctx.fillStyle = "#cfc6b4"; ctx.strokeStyle = "#4a3c2c"; ctx.lineWidth = lw(1); ctx.fill(g.church); ctx.stroke(g.church);
    if (px > 250) { ctx.strokeStyle = "#7d6f5c"; ctx.lineWidth = lw(1); ctx.stroke(g.churchRoof); }
  } else if (px > 14) {
    // middle distance: a church spot gives the town a centre
    ctx.fillStyle = "#cfc6b4"; ctx.fill(g.church);
  }
  if (g.harbour && px > 40) {
    ctx.strokeStyle = "#8a8172"; ctx.lineWidth = Math.max(lw(2), 0.008); ctx.stroke(g.harbour.quay);
    ctx.fillStyle = "#8a6a44"; ctx.fill(g.harbour.piers);
    if (px > 160) { ctx.fillStyle = "#6b4a2a"; ctx.strokeStyle = "#2b1d10"; ctx.lineWidth = lw(0.8); ctx.fill(g.harbour.ships); ctx.stroke(g.harbour.ships); ctx.strokeStyle = "#efe7d2"; ctx.lineWidth = Math.max(lw(1.2), 0.002); ctx.stroke(g.harbour.sails); }
  }
  if (g.keep) { ctx.fillStyle = "#9a9384"; ctx.strokeStyle = "#3a2c1c"; ctx.lineWidth = lw(1); ctx.fill(g.keep); ctx.stroke(g.keep); }
  // walls: a real thickness (about 5 m with the wall-walk), towers and gatehouses
  if (s.fort >= 1) {
    const stone = s.fort >= 2;
    const thick = Math.max(lw(1.6), stone ? 0.005 : 0.003);
    const N = g.wall.length;
    const towerEvery = Math.max(1, Math.round(0.07 / Math.max(1e-6, (2 * Math.PI * g.R) / N)));
    const standing = (i: number) => hash2(s.id, i, 41) <= intact + 0.1;
    const path = new Path2D();
    for (let i = 0; i < N; i++) {
      if (!standing(i)) continue;
      const a = g.wall[i], b = g.wall[(i + 1) % N];
      path.moveTo(a[0], a[1]); path.lineTo(b[0], b[1]);
    }
    ctx.strokeStyle = stone ? "#5f594f" : "#5e4126"; ctx.lineWidth = thick * 1.6; ctx.stroke(path);
    ctx.strokeStyle = stone ? "#a39d90" : "#8a6638"; ctx.lineWidth = thick; ctx.stroke(path);
    if (px > 40) {
      const tw = Math.max(lw(2.5), stone ? 0.008 : 0.005);
      const towers = new Path2D(), gatesP = new Path2D();
      for (let i = 0; i < N; i++) {
        const [x, y] = g.wall[i];
        if (g.gates.includes(i)) { gatesP.rect(x - tw * 1.2, y - tw * 1.2, tw * 2.4, tw * 2.4); continue; }
        if (stone && i % towerEvery === 0 && standing(i)) { towers.moveTo(x + tw, y); towers.arc(x, y, tw, 0, Math.PI * 2); }
      }
      ctx.fillStyle = stone ? "#8f897d" : "#7a5a36"; ctx.strokeStyle = "#3a2c1c"; ctx.lineWidth = lw(1);
      ctx.fill(towers); ctx.stroke(towers); ctx.fill(gatesP); ctx.stroke(gatesP);
    }
  }
  ctx.restore();
}
