// Town plans shared by the simulation and the renderer: urban size and the walled outline
// with its gates. Pure geometry from the world and the settlement, so it also runs in tests.

import { hash2 } from "../core/rng";
import type { World } from "../world/world";
import type { Settlement } from "./types";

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
const H = (s: Settlement, a: number, b: number) => hash2(s.id * 31 + a, b, 4242);

/** Wall outline around the settlement centre (km, relative) and the vertex indices of its gates. */
export function wallPlan(world: World, s: Settlement): { wall: Pt[]; gates: number[] } {
  const R = baseRadius(s);
  const cx = s.x, cy = s.y;
  const water = (x: number, y: number) => world.isWater(cx + x, cy + y);
  // low-frequency wobble, stretched along an axis, pulled back from water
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
  const nStreets = s.kind === "castle" ? 2 : Math.min(7, 3 + Math.round(R * 3) + (H(s, 6, 1) > 0.5 ? 1 : 0));
  const gates: number[] = [];
  for (let i = 0; i < nStreets; i++) {
    const g = Math.floor(((i + H(s, i, 21) * 0.6) / nStreets) * N) % N;
    if (!gates.includes(g) && !water(wall[g][0] * 1.15, wall[g][1] * 1.15)) gates.push(g);
  }
  if (!gates.length) gates.push(0);
  return { wall, gates };
}
