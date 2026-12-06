// Deterministic weather from space-time noise and season.

import { dayOfYear, daylight } from "../core/calendar";
import { valueNoise } from "../core/rng";

export type Weather = "clear" | "cloudy" | "rain" | "storm" | "snow" | "fog";

export function weatherAt(seed: number, x: number, y: number, minute: number): Weather {
  const t = minute / 1440;
  const doy = dayOfYear(minute);
  const winter = Math.cos(((doy - 15) / 365) * Math.PI * 2); // 1 mid-January, -1 mid-July
  const north = y / 3200;
  const wet = valueNoise(x / 500 + t * 0.35, y / 500 - t * 0.2, seed);
  const fogN = valueNoise(x / 200 - t * 0.5, y / 200, seed + 5);
  const cold = winter * 0.5 + north * 0.6 - 0.1;
  if (wet > 0.66) {
    if (cold > 0.45) return "snow";
    return wet > 0.83 ? "storm" : "rain";
  }
  const hour = (minute % 1440) / 60;
  if (fogN > 0.78 && (hour < 10 || hour > 20) && winter > -0.3) return "fog";
  return wet > 0.5 ? "cloudy" : "clear";
}

/** Ground wetness 0..1 from rain in the last days (mud). */
export function mudAt(seed: number, x: number, y: number, minute: number): number {
  let m = 0;
  for (let d = 0; d < 3; d++) {
    const w = weatherAt(seed, x, y, minute - d * 1440);
    if (w === "rain" || w === "storm") m += d === 0 ? 0.5 : 0.25;
    if (w === "snow") m += 0.2;
  }
  return Math.min(1, m);
}

export const WEATHER_INFO: Record<Weather, { name: string; move: number; vision: number; ranged: number; powder: number }> = {
  clear: { name: "Clear", move: 1, vision: 1, ranged: 1, powder: 1 },
  cloudy: { name: "Overcast", move: 1, vision: 0.9, ranged: 1, powder: 1 },
  rain: { name: "Rain", move: 0.8, vision: 0.6, ranged: 0.8, powder: 0.35 },
  storm: { name: "Storm", move: 0.6, vision: 0.4, ranged: 0.55, powder: 0.15 },
  snow: { name: "Snow", move: 0.6, vision: 0.6, ranged: 0.85, powder: 0.6 },
  fog: { name: "Fog", move: 0.95, vision: 0.3, ranged: 0.6, powder: 1 },
};

export function visionMult(seed: number, x: number, y: number, minute: number): number {
  const w = WEATHER_INFO[weatherAt(seed, x, y, minute)].vision;
  const light = daylight(minute);
  return w * (0.35 + 0.65 * light);
}
