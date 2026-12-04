/** Deterministisk slumpgenerator (mulberry32). Tillståndet lagras i världen så att sparfiler är reproducerbara. */
export function nextRandom(state: { rngState: number }): number {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Stabil hash av en sträng till [0,1) – för deterministiskt "brus" utan att förbruka RNG. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

export function pick<T>(state: { rngState: number }, arr: readonly T[]): T {
  return arr[Math.floor(nextRandom(state) * arr.length)];
}

export function chance(state: { rngState: number }, p: number): boolean {
  return nextRandom(state) < p;
}
