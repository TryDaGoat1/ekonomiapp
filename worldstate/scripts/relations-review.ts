import { getRelation } from "@/engine/relations";
import type { WorldState } from "@/engine/types";
export { relationReport } from "@/engine/relationGen";

const SAMPLE = ["USA", "CHN", "RUS", "DEU", "IND", "SWE", "TUR", "SAU", "BRA", "IRN"];
export function getRelationPairsForReview(w: WorldState): string[] {
  return SAMPLE.map((a) => a.padEnd(4) + SAMPLE.map((b) => String(a === b ? "--" : getRelation(w, a, b)).padStart(4)).join(""));
}
